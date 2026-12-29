import { Logger } from "@nestjs/common";

import { type Message, Notifier } from "./notifier.js";

/** For development and tests: logs the message, address included, and sends nothing. Never used in production. */
export class ConsoleNotifier extends Notifier {
  private readonly logger = new Logger(ConsoleNotifier.name);

  send({ to, subject, text }: Message): Promise<void> {
    this.logger.log({ to, subject, text }, "Email that would be sent");
    return Promise.resolve();
  }
}
