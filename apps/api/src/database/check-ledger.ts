import { type Booking, BookingStatus, EscrowStatus, type LedgerEntry, LedgerEntryType, PaymentMethod, type PrismaClient } from "@prisma/client";

const { HOLD, RELEASE, REFUND } = LedgerEntryType;

/** What each escrow status needs. `NONE` is separate, because several statuses can have it. */
const EXPECTED: Record<Exclude<EscrowStatus, "NONE">, { status: BookingStatus; entries: LedgerEntryType[] }> = {
  HELD: { status: BookingStatus.PAID, entries: [HOLD] },
  DISPUTED: { status: BookingStatus.DISPUTED, entries: [HOLD] },
  RELEASED: { status: BookingStatus.COMPLETED, entries: [HOLD, RELEASE] },
  REFUNDED: { status: BookingStatus.CANCELLED, entries: [HOLD, REFUND] },
};

type Row = Pick<Booking, "id" | "status" | "escrowStatus" | "paymentMethod"> & {
  ledgerEntries: Pick<LedgerEntry, "type" | "amount" | "provider" | "reference">[];
};

/** Lists every booking whose ledger, escrow status and status do not agree. Only reads. */
export async function checkLedger(prisma: PrismaClient): Promise<{ checked: number; problems: string[] }> {
  // One query with one snapshot, so that a payment made meanwhile is not reported.
  const rows = await prisma.$transaction(
    (tx) =>
      tx.booking.findMany({
        select: {
          ...{ id: true, status: true, escrowStatus: true, paymentMethod: true },
          ledgerEntries: { select: { type: true, amount: true, provider: true, reference: true } },
        },
        orderBy: { id: "asc" },
      }),
    { isolationLevel: "RepeatableRead", timeout: 60_000 },
  );
  const problems = rows.flatMap((row) => problemsOf(row).map((problem) => `Booking ${row.id}: ${problem}`));
  return { checked: rows.length, problems };
}

function problemsOf({ status, escrowStatus, paymentMethod, ledgerEntries }: Row): string[] {
  const problems: string[] = [];
  const cash = paymentMethod === PaymentMethod.CASH;
  const statusMatches =
    escrowStatus === EscrowStatus.NONE
      ? status !== BookingStatus.PAID && status !== BookingStatus.DISPUTED && (status !== BookingStatus.COMPLETED || cash)
      : status === EXPECTED[escrowStatus].status && !cash;
  if (!statusMatches) problems.push(`${cash ? "cash booking is " : ""}${status} with escrow ${escrowStatus}`);

  const expected = escrowStatus === EscrowStatus.NONE ? [] : EXPECTED[escrowStatus].entries;
  const list = (types: LedgerEntryType[]) => [...types].sort().join(" and ") || "nothing";
  const found = list(ledgerEntries.map(({ type }) => type));
  if (found !== list(expected)) problems.push(`escrow ${escrowStatus} needs ${list(expected)}, but the ledger has ${found}`);

  const hold = ledgerEntries.find(({ type }) => type === HOLD);
  const settlement = ledgerEntries.find(({ type }) => type !== HOLD);
  if (hold && settlement) {
    const differs = (["amount", "provider", "reference"] as const).filter((field) => hold[field] !== settlement[field]);
    if (differs.length > 0) problems.push(`${settlement.type} and HOLD differ in ${differs.join(", ")}`);
  }
  return problems;
}
