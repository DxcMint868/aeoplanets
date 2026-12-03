import type { Response } from "express";

export const AI_JOB_IN_FLIGHT = "AI_JOB_IN_FLIGHT" as const;

export interface InFlightAiJob {
  jobId: string;
  feature: string;
  brandId: number;
  startedAt: string;
  expiresAt: string;
}

/**
 * Thrown by the reservation service when the same owner already holds a live
 * reservation for this feature and brand. This is single-flight, not replay:
 * the caller is told about the running job instead of queuing more work.
 */
export class AiJobInFlightError extends Error {
  readonly code = AI_JOB_IN_FLIGHT;

  constructor(readonly job: InFlightAiJob) {
    super(`An AI job for ${job.feature} is already running for this brand`);
    this.name = "AiJobInFlightError";
  }
}

export function isAiJobInFlightError(error: unknown): error is AiJobInFlightError {
  return error instanceof AiJobInFlightError;
}

export function aiJobInFlightResponse(job: InFlightAiJob) {
  const label = job.feature.replace(/_/g, " ");
  return {
    code: AI_JOB_IN_FLIGHT,
    message: `A ${label} is already in progress for this brand. Follow the running job instead of starting another one.`,
    job,
  };
}

/**
 * Map an in-flight rejection onto HTTP 409 so clients can attach to the running
 * job rather than retrying blindly. Returns false for unrelated errors.
 */
export function sendAiJobInFlightError(res: Response, error: unknown): boolean {
  if (!isAiJobInFlightError(error)) return false;
  res.setHeader("Cache-Control", "no-store");
  res.status(409).json(aiJobInFlightResponse(error.job));
  return true;
}
