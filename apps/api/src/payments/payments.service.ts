import { Injectable, Logger } from "@nestjs/common";
import { LedgerEntryType, type Prisma } from "@prisma/client";

import { ApiException } from "../errors/api-exception.js";
import { PrismaService } from "../prisma/prisma.service.js";
import { LEGACY_PROVIDER, type PaymentOperation, PaymentProvider } from "./payment-provider.js";

const PROVIDER_TIMEOUT = 10_000;
/** Long enough to wait for another request's provider call, and then make one. */
const TRANSACTION_TIMEOUT = 30_000;

type Settlement = Exclude<PaymentOperation, "hold">;
const ENTRY_TYPE = { release: LedgerEntryType.RELEASE, refund: LedgerEntryType.REFUND } as const;

/** Moves one booking's money, inside the transaction that changes its status. */
export interface Money {
  hold(amount: number): Promise<void>;
  /** Pays out the amount that was held. */
  release(): Promise<void>;
  /** Returns the amount that was held to the customer. */
  refund(): Promise<void>;
}

/**
 * The only place that calls the payment provider and writes the ledger. Entries are only added, never changed.
 *
 * The provider is called before the commit, so a failed call undoes the booking change. If the commit fails
 * after a successful call, the booking is unchanged and trying again sends the same key, which cannot move
 * the money twice. See "Payments" in docs/architecture.md.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly provider: PaymentProvider,
  ) {}

  /** `work` must change the booking before it moves money. That locks the row, so only one request gets that far. */
  async transaction<T>(bookingId: string, work: (tx: Prisma.TransactionClient, money: Money) => Promise<T>): Promise<T> {
    const settle = async (tx: Prisma.TransactionClient, operation: Settlement) => {
      const reference = await this.settle(tx, bookingId, operation);
      if (reference !== null) moved.push({ operation, reference });
    };
    const moved: { operation: PaymentOperation; reference: string }[] = [];
    try {
      return await this.prisma.$transaction(
        (tx) =>
          work(tx, {
            hold: async (amount) => {
              const reference = await this.hold(bookingId, amount);
              moved.push({ operation: "hold", reference });
              await tx.ledgerEntry.create({
                data: { bookingId, type: LedgerEntryType.HOLD, amount, provider: this.provider.name, reference },
              });
            },
            release: () => settle(tx, "release"),
            refund: () => settle(tx, "refund"),
          }),
        { timeout: TRANSACTION_TIMEOUT },
      );
    } catch (error) {
      if (moved.length > 0) {
        this.logger.error({ bookingId, moved, err: error }, "The provider moved money, but the booking was not saved");
      }
      throw error;
    }
  }

  private async hold(bookingId: string, amount: number): Promise<string> {
    const { reference } = await this.call("hold", bookingId, () =>
      this.provider.hold({ idempotencyKey: `hold:${bookingId}`, bookingId, amount }),
    );
    return reference;
  }

  /** Returns the reference of the hold, or null when the provider was not involved. */
  private async settle(
    tx: Prisma.TransactionClient,
    bookingId: string,
    operation: Settlement,
  ): Promise<string | null> {
    const hold = await tx.ledgerEntry.findFirst({ where: { bookingId, type: LedgerEntryType.HOLD } });
    if (!hold) {
      this.logger.error({ bookingId, operation }, "Refused: the ledger has no hold for this booking");
      throw new ApiException("INVALID_TRANSITION", "There is no record of money held for this booking");
    }
    const { amount, provider, reference } = hold;

    // Before the call, so that the unique index stops a second payout while no money has moved.
    await tx.ledgerEntry.create({ data: { bookingId, type: ENTRY_TYPE[operation], amount, provider, reference } });
    if (provider === LEGACY_PROVIDER) return null;

    await this.call(operation, bookingId, async () => {
      if (provider !== this.provider.name || !reference) throw new Error(`Cannot ${operation} a hold made by ${provider}`);
      await this.provider[operation]({ idempotencyKey: `${operation}:${bookingId}`, reference, amount });
    });
    return reference;
  }

  /** A timeout counts as a failure. The money may still have moved, which trying again settles. */
  private async call<T>(operation: PaymentOperation, bookingId: string, request: () => Promise<T>): Promise<T> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("The payment provider did not answer in time")), PROVIDER_TIMEOUT);
    });
    try {
      return await Promise.race([request(), timeout]);
    } catch (error) {
      this.logger.error({ bookingId, operation, err: error }, "Payment provider call failed");
      throw new ApiException("PAYMENT_PROVIDER_ERROR", "The payment did not go through. Please try again");
    } finally {
      clearTimeout(timer);
    }
  }
}
