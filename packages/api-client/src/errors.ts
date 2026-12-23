export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public fieldErrors: Record<string, string[]> = {},
  ) {
    super(message);
    this.name = "ApiError";
  }

  get isUnauthorized() {
    return this.status === 401;
  }

  get isValidation() {
    return this.status === 400 || this.status === 422;
  }
}

export const isApiError = (error: unknown): error is ApiError =>
  error instanceof ApiError;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFieldErrors(value: unknown): Record<string, string[]> {
  if (!isRecord(value)) return {};

  return Object.fromEntries(
    Object.entries(value).flatMap(([field, messages]) => {
      if (typeof messages === "string") return [[field, [messages]]];
      if (
        Array.isArray(messages) &&
        messages.every((message): message is string => typeof message === "string")
      ) {
        return [[field, messages]];
      }
      return [];
    }),
  );
}

export async function toApiError(response: Response): Promise<ApiError> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }

  const errorBody = isRecord(payload) && isRecord(payload.error) ? payload.error : {};
  const code =
    typeof errorBody.code === "string" ? errorBody.code : "UNKNOWN";
  const message =
    typeof errorBody.message === "string"
      ? errorBody.message
      : response.statusText || `Request failed with status ${response.status}`;

  return new ApiError(
    response.status,
    code,
    message,
    toFieldErrors(errorBody.details),
  );
}
