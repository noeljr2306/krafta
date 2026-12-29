/** What a provider can be asked to do. Also the values of SIMULATED_PAYMENT_FAILURES. */
export const PAYMENT_OPERATIONS = ["hold", "release", "refund"] as const;
export type PaymentOperation = (typeof PAYMENT_OPERATIONS)[number];

/** In the ledger, for entries made by the data conversion. No provider ever held that money. */
export const LEGACY_PROVIDER = "legacy";

interface Call {
  /** The same for every attempt at one operation. See `PaymentProvider`. */
  idempotencyKey: string;
  /** In whole naira. */
  amount: number;
}
export type HoldInput = Call & { bookingId: string };
export type SettleInput = Call & { reference: string };

/**
 * Holds customers' money and pays it out. Every implementation must:
 * - repeat the first result, without moving money again, when a key is used twice;
 * - refuse to both release and refund one hold;
 * - throw when the money did not move, or when it cannot tell.
 */
export abstract class PaymentProvider {
  /** Stored in the ledger. */
  abstract readonly name: string;
  abstract hold(input: HoldInput): Promise<{ reference: string }>;
  abstract release(input: SettleInput): Promise<void>;
  abstract refund(input: SettleInput): Promise<void>;
}
