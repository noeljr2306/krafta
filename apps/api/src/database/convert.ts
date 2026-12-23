import type { Booking, Prisma, PrismaClient } from "@prisma/client";

export const STEPS = ["technicians", "emails", "bookings"] as const;
export type Step = (typeof STEPS)[number];

export interface RowCounts {
  users: number;
  technicians: number;
  bookings: number;
  reviews: number;
  ledgerEntries: number;
}

export interface ConversionReport {
  before: RowCounts;
  after: RowCounts;
  /** Number of rows changed or added, by kind of change. */
  changes: Record<string, number>;
  /** Rows left alone for someone to check. They name IDs only, never emails. */
  exceptions: string[];
}

type Tx = Prisma.TransactionClient;
type Log = Pick<ConversionReport, "changes" | "exceptions">;

const HOURS_48 = 48 * 60 * 60 * 1000;

class DryRun extends Error {}

/**
 * Converts old data to the new columns, in one transaction. A step only touches rows
 * that still need it, so running it again changes nothing.
 * Without `apply` the same work is done and then rolled back, so the report is exact.
 */
export async function convertData(
  prisma: PrismaClient,
  steps: readonly Step[],
  { apply }: { apply: boolean },
): Promise<ConversionReport> {
  let report: ConversionReport | undefined;
  try {
    await prisma.$transaction(
      async (tx) => {
        // Reads continue. Writes wait, so no row changes between reading and converting it.
        await tx.$executeRaw`LOCK TABLE "User", "Technician", "Booking", "Review", "LedgerEntry" IN SHARE ROW EXCLUSIVE MODE`;
        const before = await countRows(tx);
        const log: Log = { changes: {}, exceptions: [] };
        if (steps.includes("technicians")) await convertTechnicians(tx, log);
        if (steps.includes("emails")) await convertEmails(tx, log);
        if (steps.includes("bookings")) await convertBookings(tx, log);
        report = { before, after: await countRows(tx), ...log };
        if (!apply) throw new DryRun();
      },
      { maxWait: 10_000, timeout: 10 * 60_000 },
    );
  } catch (error) {
    if (!(error instanceof DryRun)) throw error;
  }
  if (!report) throw new Error("The conversion did not run");
  return report;
}

async function countRows(tx: Tx): Promise<RowCounts> {
  return {
    users: await tx.user.count(),
    technicians: await tx.technician.count(),
    bookings: await tx.booking.count(),
    reviews: await tx.review.count(),
    ledgerEntries: await tx.ledgerEntry.count(),
  };
}

function count(log: Log, change: string, by = 1): void {
  if (by > 0) log.changes[change] = (log.changes[change] ?? 0) + by;
}

async function convertTechnicians(tx: Tx, log: Log): Promise<void> {
  const technicians = await tx.technician.findMany({
    select: {
      id: true,
      bio: true,
      city: true,
      skills: true,
      categories: true,
      skillList: true,
      categoryList: true,
      isVerified: true,
      applicationStatus: true,
    },
    orderBy: { id: "asc" },
  });

  for (const row of technicians) {
    const data: Prisma.TechnicianUpdateInput = {};

    if (row.isVerified && row.applicationStatus === "REJECTED") {
      // The old app never writes this. After the switch it means the API rejected them.
      log.exceptions.push(`Technician ${row.id}: verified but REJECTED, status left unchanged`);
    } else if (row.isVerified && row.applicationStatus !== "APPROVED") {
      data.applicationStatus = "APPROVED";
      count(log, "technicians set to APPROVED");
    } else if (!row.isVerified && row.applicationStatus !== "DRAFT" && (!row.bio.trim() || !row.city.trim())) {
      data.applicationStatus = "DRAFT";
      count(log, "technicians set to DRAFT");
    }

    const skills = splitList(row.skills);
    if (row.skillList.length === 0 && skills.length > 0) {
      data.skillList = skills;
      count(log, "technicians given skillList");
    }
    const categories = splitList(row.categories);
    if (row.categoryList.length === 0 && categories.length > 0) {
      data.categoryList = categories;
      count(log, "technicians given categoryList");
    }

    if (Object.keys(data).length > 0) await tx.technician.update({ where: { id: row.id }, data, select: { id: true } });
  }
}

function splitList(text: string): string[] {
  return [...new Set(text.split(",").map((item) => item.trim()).filter(Boolean))];
}

async function convertEmails(tx: Tx, log: Log): Promise<void> {
  const users = await tx.user.findMany({
    where: { email: { not: null } },
    select: { id: true, email: true },
    orderBy: { id: "asc" },
  });

  const byEmail = new Map<string, { id: string; email: string }[]>();
  for (const { id, email } of users) {
    if (email === null) continue;
    const key = email.toLowerCase();
    byEmail.set(key, [...(byEmail.get(key) ?? []), { id, email }]);
  }

  for (const [email, owners] of byEmail) {
    const [owner] = owners;
    if (owners.length > 1) {
      log.exceptions.push(`Users ${owners.map(({ id }) => id).join(", ")}: same email apart from capitals, left unchanged`);
    } else if (owner && owner.email !== email) {
      await tx.user.update({ where: { id: owner.id }, data: { email }, select: { id: true } });
      count(log, "emails set to lowercase");
    }
  }
}

async function convertBookings(tx: Tx, log: Log): Promise<void> {
  // "ESCROW" was the default, so before payment it does not mean the customer chose it.
  const unchosen = await tx.booking.updateMany({
    where: {
      status: { in: ["PENDING", "ACCEPTED", "REJECTED", "CANCELLED"] },
      paymentMethod: "ESCROW",
      escrowStatus: "NONE",
    },
    data: { paymentMethod: null },
  });
  count(log, "bookings with an unchosen payment method cleared", unchosen.count);

  const bookings = await tx.booking.findMany({
    where: { OR: [{ status: { in: ["PAID", "DISPUTED", "COMPLETED"] } }, { escrowStatus: { not: "NONE" } }] },
    include: { ledgerEntries: { select: { type: true } } },
    orderBy: { id: "asc" },
  });

  for (const booking of bookings) {
    const expected = expectedLedger(booking);
    if (typeof expected === "string") {
      log.exceptions.push(`Booking ${booking.id}: ${expected}`);
      continue;
    }
    if (booking.status === "PAID" && booking.escrowStatus === "NONE") {
      await tx.booking.update({ where: { id: booking.id }, data: { escrowStatus: "HELD" }, select: { id: true } });
      count(log, "PAID bookings set to HELD");
    }
    const existing = new Set(booking.ledgerEntries.map(({ type }) => type));
    const missing = expected.filter(({ type }) => !existing.has(type));
    if (missing.length === 0) continue;
    await tx.ledgerEntry.createMany({ data: missing });
    for (const { type } of missing) count(log, `ledger ${type} entries added`);
  }
}

/** The ledger entries a booking should have, or the reason it needs a manual check. */
function expectedLedger(booking: Booking): Prisma.LedgerEntryCreateManyInput[] | string {
  const { status, escrowStatus, paymentMethod, priceQuoted } = booking;
  if (paymentMethod === "CASH") {
    return escrowStatus === "NONE" && status === "COMPLETED" ? [] : `cash booking is ${status} with escrow ${escrowStatus}`;
  }
  if (status === "COMPLETED" && escrowStatus === "NONE") {
    return "COMPLETED as escrow, but nothing shows that money was held";
  }

  let settlement: "RELEASE" | "REFUND" | undefined;
  if (status === "COMPLETED" && escrowStatus === "RELEASED") settlement = "RELEASE";
  else if (status === "CANCELLED" && escrowStatus === "REFUNDED") settlement = "REFUND";
  else if (
    !(status === "PAID" && (escrowStatus === "HELD" || escrowStatus === "NONE")) &&
    !(status === "DISPUTED" && escrowStatus === "DISPUTED")
  ) {
    return `status ${status} does not match escrow ${escrowStatus}`;
  }

  if (priceQuoted === null || priceQuoted <= 0) return `${status} without a price`;

  const base = { bookingId: booking.id, amount: priceQuoted, provider: "legacy" };
  // The old app set the deadline to 48 hours after payment.
  const heldAt = booking.escrowDeadline ? new Date(booking.escrowDeadline.getTime() - HOURS_48) : booking.requestedAt;
  const hold = { ...base, type: "HOLD" as const, createdAt: heldAt };
  return settlement
    ? [hold, { ...base, type: settlement, createdAt: booking.completedAt ?? booking.updatedAt }]
    : [hold];
}
