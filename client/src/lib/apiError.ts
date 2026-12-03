export const AI_USAGE_CAP_REACHED = "AI_USAGE_CAP_REACHED";
export const AI_JOB_IN_FLIGHT = "AI_JOB_IN_FLIGHT";

export interface InFlightAiJob {
  jobId: string;
  feature: string;
  brandId: number;
  startedAt: string;
  expiresAt: string;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly responseMessage: string,
    public readonly code?: string,
    public readonly body?: unknown,
  ) {
    // Preserve the existing format for consumers that inspect Error.message.
    super(`${status}: ${responseMessage}`);
    this.name = "ApiError";
  }
}

export function apiErrorFromResponse(
  status: number,
  statusText: string,
  body: string,
): ApiError {
  let message = body || statusText;
  let code: string | undefined;
  let parsedBody: unknown;

  try {
    const parsed = JSON.parse(body) as { message?: unknown; code?: unknown };
    parsedBody = parsed;
    if (typeof parsed.message === "string") message = parsed.message;
    if (typeof parsed.code === "string") code = parsed.code;
  } catch {
    // Keep non-JSON response text as-is.
  }

  return new ApiError(status, message, code, parsedBody);
}

export function getApiErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.responseMessage;
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

export function isAiUsageCapError(error: unknown): boolean {
  return error instanceof ApiError && error.code === AI_USAGE_CAP_REACHED;
}

export function isAiJobInFlightError(error: unknown): error is ApiError {
  return error instanceof ApiError && error.code === AI_JOB_IN_FLIGHT;
}

/** Extract the running job from a 409 AI_JOB_IN_FLIGHT response, if present. */
export function getInFlightAiJob(error: unknown): InFlightAiJob | null {
  if (!isAiJobInFlightError(error)) return null;
  const job = (error.body as { job?: unknown } | undefined)?.job;
  if (!job || typeof job !== "object") return null;
  const candidate = job as Partial<InFlightAiJob>;
  if (typeof candidate.jobId !== "string") return null;
  return candidate as InFlightAiJob;
}
