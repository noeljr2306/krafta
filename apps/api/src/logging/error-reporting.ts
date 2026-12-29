import { Injectable, type OnApplicationShutdown } from "@nestjs/common";
import * as Sentry from "@sentry/node";

import type { Env } from "../config/env.js";
import { ApiException } from "../errors/api-exception.js";

const FLUSH_MS = 2_000;
/** The only log fields that leave the server. The rest stay in the logs, found by request ID or time. */
const SENT_FIELDS = ["requestId", "method", "path", "status", "event", "operation"] as const;
const EMAIL = /[^\s@"'`<>()=]+@[^\s@"'`<>()]+/g;

/**
 * Sends errors to Sentry when SENTRY_DSN is set. Only errors: Sentry's defaults, which also collect request
 * bodies, headers, client addresses and console output, are off.
 */
export function startErrorReporting(env: Env, transport?: Sentry.NodeOptions["transport"]): void {
  if (!env.SENTRY_DSN) return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT,
    defaultIntegrations: false,
    // `strict` keeps Node's behaviour of stopping after an unhandled rejection.
    integrations: [Sentry.onUncaughtExceptionIntegration(), Sentry.onUnhandledRejectionIntegration({ mode: "strict" })],
    dataCollection: { userInfo: false },
    includeServerName: false,
    beforeSend: withoutEmails,
    transport,
  });
}

/** Called for every log entry at level `error` or above, so that logging an error is all a service has to do. */
export function reportLogEntry(args: readonly unknown[], bindings: Record<string, unknown>): void {
  if (!Sentry.isInitialized()) return;
  const fields = (typeof args[0] === "object" && args[0] !== null ? args[0] : {}) as Record<string, unknown>;
  const error = args[0] instanceof Error ? args[0] : fields.err;
  // Whoever threw it has already logged the cause.
  if (error instanceof ApiException) return;

  const text = args.find((arg) => typeof arg === "string") ?? "Error without a message";
  const request = bindings.req as { id?: unknown } | undefined;
  const known: Record<string, unknown> = { requestId: request?.id, ...fields };
  const extra = Object.fromEntries(SENT_FIELDS.filter((name) => known[name] !== undefined).map((name) => [name, known[name]]));
  if (error instanceof Error) Sentry.captureException(error, { extra: { ...extra, log: text } });
  else Sentry.captureMessage(text, { level: "error", extra });
}

/** Database errors can quote the value that caused them. */
function withoutEmails(event: Sentry.ErrorEvent): Sentry.ErrorEvent {
  const clean = (text: string | undefined) => text?.replace(EMAIL, "[email]");
  event.message = clean(event.message);
  for (const exception of event.exception?.values ?? []) exception.value = clean(exception.value);
  return event;
}

/** Waits for errors that are still being sent when the server stops. */
@Injectable()
export class ErrorReporting implements OnApplicationShutdown {
  async onApplicationShutdown(): Promise<void> {
    if (Sentry.isInitialized()) await Sentry.flush(FLUSH_MS);
  }
}
