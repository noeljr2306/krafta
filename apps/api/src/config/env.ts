import { plainToInstance, Transform } from "class-transformer";
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUrl,
  Matches,
  Max,
  Min,
  MinLength,
  validateSync,
} from "class-validator";

import { isLocalHost } from "../database/hosts.js";
import { PAYMENT_OPERATIONS, type PaymentOperation } from "../payments/payment-provider.js";

/** Anything but true or false is refused, so that a typo cannot switch a job on or off unnoticed. */
const toBoolean = ({ value }: { value: unknown }) => (value === "true" ? true : value === "false" ? false : value);

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

/** The S3-compatible store with the private bucket. */
export class StorageEnv {
  @IsUrl(
    { protocols: ["http", "https"], require_protocol: true, require_tld: false },
    { message: "S3_ENDPOINT must be an http:// or https:// URL" },
  )
  S3_ENDPOINT!: string;

  @IsString()
  @IsNotEmpty()
  S3_REGION: string = "us-east-1";

  @IsString()
  @IsNotEmpty()
  S3_BUCKET!: string;

  @IsString()
  @IsNotEmpty()
  S3_ACCESS_KEY_ID!: string;

  @IsString()
  @IsNotEmpty()
  S3_SECRET_ACCESS_KEY!: string;
}

/** Every environment variable the API reads. Injectable wherever settings are needed. */
export class Env extends StorageEnv {
  /** Production unless stated, so that a server where it was forgotten is still checked as one. */
  @IsIn(["development", "test", "production"])
  NODE_ENV: "development" | "test" | "production" = "production";

  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT: number = 4000;

  @IsIn(LOG_LEVELS)
  LOG_LEVEL: (typeof LOG_LEVELS)[number] = "info";

  @IsString({ message: "DATABASE_URL is required" })
  @Matches(/^postgres(ql)?:\/\/.+/, { message: "DATABASE_URL must be a postgresql:// URL" })
  DATABASE_URL!: string;

  /** Signs access and refresh tokens. Changing it signs everyone out. */
  @IsString()
  @MinLength(32, { message: "JWT_SECRET must be at least 32 characters" })
  JWT_SECRET!: string;

  /** Number of reverse proxies in front of the API. Rate limits use the client IP they report. */
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  @Max(10)
  TRUST_PROXY: number = 0;

  /** Shared only with the web server to authenticate forwarded Vercel client addresses. */
  @IsOptional()
  @IsString()
  @MinLength(32, { message: "WEB_IP_SIGNING_SECRET must be at least 32 characters" })
  WEB_IP_SIGNING_SECRET?: string;

  /** Operations that the simulated payment provider refuses, separated by commas, to try out failures. */
  @Transform(({ value }) => String(value).split(",").map((item) => item.trim()).filter(Boolean))
  @IsIn(PAYMENT_OPERATIONS, { each: true })
  SIMULATED_PAYMENT_FAILURES: PaymentOperation[] = [];

  /** Lets the job release held money 48 hours after the work was marked done, or after the scheduled time if later. */
  @Transform(toBoolean)
  @IsBoolean({ message: "AUTO_RELEASE_ENABLED must be true or false" })
  AUTO_RELEASE_ENABLED: boolean = false;

  /** Lets the job delete ID documents by the rule in docs/backend/id-documents.md. */
  @Transform(toBoolean)
  @IsBoolean({ message: "ID_RETENTION_ENABLED must be true or false" })
  ID_RETENTION_ENABLED: boolean = false;

  /** Sends notifications by email. Without it they are only logged, which production does not allow. */
  @IsOptional()
  @Matches(/^[\x21-\x7e]+$/, { message: "RESEND_API_KEY must not contain spaces or special characters" })
  RESEND_API_KEY?: string;

  /** The sender, on a domain verified at Resend: `no-reply@example.com` or `Name <no-reply@example.com>`. */
  @IsOptional()
  @IsEmail({ allow_display_name: true }, { message: "EMAIL_FROM must be an email address, optionally as Name <address>" })
  EMAIL_FROM?: string;

  /** Accepts the simulated provider in production, where bookings would be marked paid without real money. */
  @Transform(toBoolean)
  @IsBoolean({ message: "ALLOW_SIMULATED_PAYMENTS must be true or false" })
  ALLOW_SIMULATED_PAYMENTS: boolean = false;

  /** Serves /docs and /docs-json, which list every route. When not set, they are served except in production. */
  @IsOptional()
  @Transform(toBoolean)
  @IsBoolean({ message: "API_DOCS_ENABLED must be true or false" })
  API_DOCS_ENABLED?: boolean;

  /** Sends errors to Sentry. Without it they are only logged. */
  @IsOptional()
  @IsUrl(
    { protocols: ["http", "https"], require_protocol: true, require_tld: false },
    { message: "SENTRY_DSN must be an http:// or https:// URL" },
  )
  SENTRY_DSN?: string;

  /** Separates staging from production in Sentry. NODE_ENV is `production` on both. */
  @IsString()
  SENTRY_ENVIRONMENT: string = "production";
}

const STORAGE_KEYS = ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"];
const KEYS = [
  ...["NODE_ENV", "PORT", "LOG_LEVEL", "DATABASE_URL", "JWT_SECRET", "TRUST_PROXY", "WEB_IP_SIGNING_SECRET", "SIMULATED_PAYMENT_FAILURES"],
  ...["AUTO_RELEASE_ENABLED", "ID_RETENTION_ENABLED", "RESEND_API_KEY", "EMAIL_FROM"],
  ...["ALLOW_SIMULATED_PAYMENTS", "API_DOCS_ENABLED", "SENTRY_DSN", "SENTRY_ENVIRONMENT"],
  ...STORAGE_KEYS,
];

/** Secrets from .env.example, which are public. */
const EXAMPLE_JWT_SECRET = "local-development";
const EXAMPLE_S3_SECRET = "krafta-local-secret";

export class InvalidEnvError extends Error {
  constructor(readonly problems: string[]) {
    super(`Invalid environment variables:\n${problems.map((problem) => `  - ${problem}`).join("\n")}`);
    this.name = "InvalidEnvError";
  }
}

/**
 * Checks the variables and returns them typed. An empty value counts as missing.
 * Messages name the variable but never include its value, which may be a secret.
 */
export function parseEnv(source: Record<string, string | undefined>): Env {
  const { env, problems } = parse(Env, KEYS, source);
  const { NODE_ENV, RESEND_API_KEY, EMAIL_FROM } = env;
  if (NODE_ENV === "production" || RESEND_API_KEY || EMAIL_FROM) {
    if (!RESEND_API_KEY) problems.push("RESEND_API_KEY is required");
    if (!EMAIL_FROM) problems.push("EMAIL_FROM is required");
  }
  if (NODE_ENV === "production") {
    if (!env.WEB_IP_SIGNING_SECRET) problems.push("WEB_IP_SIGNING_SECRET is required");
    // The simulated provider is the only one so far. Remove this check when a real one is added.
    if (!env.ALLOW_SIMULATED_PAYMENTS) {
      problems.push("ALLOW_SIMULATED_PAYMENTS must be true in production, because no real payment provider exists yet");
    }
    if (source.SIMULATED_PAYMENT_FAILURES) problems.push("SIMULATED_PAYMENT_FAILURES must not be set in production");
    if (source.JWT_SECRET?.startsWith(EXAMPLE_JWT_SECRET)) {
      problems.push("JWT_SECRET must not be the example value in production");
    }
    if (source.S3_SECRET_ACCESS_KEY === EXAMPLE_S3_SECRET) {
      problems.push("S3_SECRET_ACCESS_KEY must not be the example value in production");
    }
    // Signed URLs and the files themselves would otherwise cross the network unencrypted.
    if (URL.canParse(env.S3_ENDPOINT)) {
      const { protocol, hostname } = new URL(env.S3_ENDPOINT);
      if (protocol === "http:" && !isLocalHost(hostname)) problems.push("S3_ENDPOINT must use https:// in production");
    }
  }
  if (problems.length > 0) throw new InvalidEnvError(problems);
  return env;
}

/** Only the file store settings, for scripts that need nothing else from the API's settings. */
export function parseStorageEnv(source: Record<string, string | undefined>): StorageEnv {
  const { env, problems } = parse(StorageEnv, STORAGE_KEYS, source);
  if (problems.length > 0) throw new InvalidEnvError(problems);
  return env;
}

function parse<T extends object>(
  type: new () => T,
  keys: string[],
  source: Record<string, string | undefined>,
): { env: T; problems: string[] } {
  const provided = Object.fromEntries(keys.filter((key) => source[key]).map((key) => [key, source[key]]));
  const env = plainToInstance(type, provided, { exposeDefaultValues: true });
  const problems = validateSync(env).map((error) =>
    provided[error.property] === undefined
      ? `${error.property} is required`
      : (Object.values(error.constraints ?? {})[0] ?? `${error.property} is invalid`),
  );
  return { env, problems };
}
