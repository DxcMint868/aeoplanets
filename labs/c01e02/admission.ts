/**
 * EXERCISE IMPLEMENTATION BOUNDARY (not imported by the deployed app).
 * This minimal adapter has no request-replay contract yet. Implement yours here.
 * Keep the real scan engine; do not edit the driver to manufacture a pass.
 */
import { randomUUID } from "node:crypto";
import { assessmentEngine } from "../../server/assessment-engine";

export async function admitScan(input: {
  ownerId: string;
  brandId: number;
  requestKey: string;
}): Promise<{ operationId: string; completion: Promise<void> }> {
  return {
    operationId: randomUUID(),
    completion: assessmentEngine.runFullScan(input.brandId),
  };
}
