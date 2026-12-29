import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { type Message, Notifier } from "./notifier.js";

const ENDPOINT = "https://api.resend.com/emails";
const TIMEOUT_MS = 5_000;

/** Sends through Resend. Every attempt at one message has the same key, so a repeat cannot deliver it twice. */
export class EmailNotifier extends Notifier {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    /** Pauses before the second and later attempts, in milliseconds. */
    private readonly retryDelays: readonly number[] = [1_000, 3_000],
  ) {
    super();
  }

  async send(message: Message): Promise<void> {
    const key = randomUUID();
    for (const delay of [...this.retryDelays, null]) {
      const problem = await this.attempt(message, key);
      if (!problem) return;
      if (!problem.retry || delay === null) throw new Error(`The email was not accepted: ${problem.reason}`);
      await sleep(delay);
    }
  }

  /** Undefined when the email was accepted. */
  private async attempt({ to, subject, text }: Message, key: string): Promise<{ reason: string; retry: boolean } | undefined> {
    let response: Response;
    try {
      response = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
          // Resend refuses requests without one.
          "User-Agent": "notifications/1.0",
        },
        body: JSON.stringify({ from: this.from, to, subject, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      return { reason: error instanceof Error ? error.name : "no answer", retry: true };
    }
    // The body is not read: its message can contain an email address.
    await response.body?.cancel().catch(() => undefined);
    if (response.ok) return undefined;
    const { status } = response;
    // 409: an earlier attempt, whose answer never arrived, is still being handled.
    return { reason: `status ${status}`, retry: status === 409 || status === 429 || status >= 500 };
  }
}
