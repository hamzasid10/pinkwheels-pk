export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number | undefined;

  constructor(status: number, code: string, message: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export const invalidInput = () => new ApiError(400, "INVALID_INPUT", "Invalid request body.");
export const unauthorized = () => new ApiError(401, "UNAUTHORIZED", "A valid session is required.");
export const authFailed = () =>
  new ApiError(401, "AUTH_FAILED", "Authentication failed. Check your credentials or code.");
export const forbidden = () =>
  new ApiError(403, "FORBIDDEN", "This account cannot access the requested resource.");
export const unavailable = () =>
  new ApiError(
    503,
    "BACKEND_UNAVAILABLE",
    "Authentication or data service is temporarily unavailable.",
  );
export const upstreamInvalid = () =>
  new ApiError(502, "UPSTREAM_ERROR", "The backend returned an unexpected response.");
