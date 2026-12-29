import { Injectable } from "@nestjs/common";

import { Env } from "../config/env.js";
import { type HoldInput, type PaymentOperation, PaymentProvider } from "./payment-provider.js";

/**
 * Moves no real money. It succeeds at once, except for the operations named in
 * SIMULATED_PAYMENT_FAILURES. It remembers nothing: the reference follows from the key,
 * so repeating a hold gives the same one, also after a restart.
 */
@Injectable()
export class SimulatedPaymentProvider extends PaymentProvider {
  readonly name = "simulated";

  constructor(private readonly env: Env) {
    super();
  }

  hold({ idempotencyKey }: HoldInput): Promise<{ reference: string }> {
    return this.answer("hold", { reference: `sim_${idempotencyKey}` });
  }

  release(): Promise<void> {
    return this.answer("release", undefined);
  }

  refund(): Promise<void> {
    return this.answer("refund", undefined);
  }

  private answer<T>(operation: PaymentOperation, result: T): Promise<T> {
    return this.env.SIMULATED_PAYMENT_FAILURES.includes(operation)
      ? Promise.reject(new Error(`Simulated ${operation} failure`))
      : Promise.resolve(result);
  }
}
