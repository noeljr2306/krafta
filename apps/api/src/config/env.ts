import { plainToInstance, Transform } from "class-transformer";
import { IsIn, IsInt, IsString, Matches, Max, Min, MinLength, validateSync } from "class-validator";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

/** Every environment variable the API reads. Injectable wherever settings are needed. */
export class Env {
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
}

/** The start of the JWT_SECRET in .env.example, which is public. */
const EXAMPLE_SECRET = "local-development";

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
  const known = ["NODE_ENV", "PORT", "LOG_LEVEL", "DATABASE_URL", "JWT_SECRET", "TRUST_PROXY"] as const;
  const provided = Object.fromEntries(known.filter((key) => source[key]).map((key) => [key, source[key]]));

  const env = plainToInstance(Env, provided, { exposeDefaultValues: true });
  const problems = validateSync(env).map((error) =>
    provided[error.property] === undefined
      ? `${error.property} is required`
      : (Object.values(error.constraints ?? {})[0] ?? `${error.property} is invalid`),
  );
  if (env.NODE_ENV === "production" && provided.JWT_SECRET?.startsWith(EXAMPLE_SECRET)) {
    problems.push("JWT_SECRET must not be the example value in production");
  }
  if (problems.length > 0) throw new InvalidEnvError(problems);
  return env;
}
