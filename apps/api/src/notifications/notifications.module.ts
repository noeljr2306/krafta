import { Module } from "@nestjs/common";

import { Env } from "../config/env.js";
import { ConsoleNotifier } from "./console-notifier.js";
import { EmailNotifier } from "./email-notifier.js";
import { NotificationsService } from "./notifications.service.js";
import { Notifier } from "./notifier.js";

@Module({
  providers: [
    NotificationsService,
    {
      provide: Notifier,
      // `parseEnv` makes sure that both are set or neither, and that production has them.
      useFactory: ({ RESEND_API_KEY, EMAIL_FROM }: Env) =>
        RESEND_API_KEY && EMAIL_FROM ? new EmailNotifier(RESEND_API_KEY, EMAIL_FROM) : new ConsoleNotifier(),
      inject: [Env],
    },
  ],
  exports: [NotificationsService],
})
export class NotificationsModule {}
