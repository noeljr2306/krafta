import type { IncomingMessage } from "node:http";

import type { Params } from "nestjs-pino";
import type { DestinationStream, LoggerOptions } from "pino";

import type { Env } from "../config/env.js";
import { reportLogEntry } from "./error-reporting.js";

/** Pino's number for `error`. */
const ERROR_LEVEL = 50;

const SECRET_FIELDS = [
  "password",
  "hashedPassword",
  "passwordHash",
  "token",
  "accessToken",
  "refreshToken",
  "authorization",
  "cookie",
];

/** Secret fields at the top level of a log entry and up to two levels down. */
const REDACTED_PATHS = SECRET_FIELDS.flatMap((field) => [field, `*.${field}`, `*.*.${field}`]);

/** Query strings can carry tokens, so only the path is logged. */
export function pathOnly(url: string | undefined): string {
  return (url ?? "").split("?", 1)[0] ?? "";
}

export function loggerOptions(env: Env, destination?: DestinationStream): Params {
  const options = {
    level: env.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: "[redacted]" },
    hooks: {
      logMethod(args, method, level) {
        if (level >= ERROR_LEVEL) reportLogEntry(args, this.bindings());
        method.apply(this, args);
      },
    } satisfies LoggerOptions["hooks"],
    genReqId: (req: IncomingMessage) => req.id,
    // Headers and bodies are left out: they hold credentials and personal data.
    serializers: {
      req: (req: { id: unknown; method: string; url: string }) => ({
        id: req.id,
        method: req.method,
        path: pathOnly(req.url),
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    ...(env.NODE_ENV === "development" && !destination
      ? { transport: { target: "pino-pretty", options: { singleLine: true } } }
      : {}),
  };
  return { pinoHttp: destination ? [options, destination] : options };
}
