import { plainToInstance, Transform } from "class-transformer";
import { IsIn, IsInt, IsString, Matches, Max, Min, validateSync } from "class-validator";

const LOG_LEVELS = ["fatal", "error", "warn", "info", "debug", "trace", "silent"] as const;

/** Every environment variable the API reads. Injectable wherever settings are needed. */
export class Env {
  @IsIn(["development", "test", "production"])
  NODE_ENV: "development" | "test" | "production" = "development";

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
}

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
  const known = ["NODE_ENV", "PORT", "LOG_LEVEL", "DATABASE_URL"] as const;
  const provided = Object.fromEntries(known.filter((key) => source[key]).map((key) => [key, source[key]]));

  const env = plainToInstance(Env, provided, { exposeDefaultValues: true });
  const problems = validateSync(env).map((error) =>
    provided[error.property] === undefined
      ? `${error.property} is required`
      : (Object.values(error.constraints ?? {})[0] ?? `${error.property} is invalid`),
  );
  if (problems.length > 0) throw new InvalidEnvError(problems);
  return env;
}
