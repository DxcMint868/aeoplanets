// Lab-only process adapter. Never imported by the application.
import { performance } from "node:perf_hooks";

if (process.env.AEOPLANETS_LAB !== "c01e01" || process.env.FAKE_AI !== "1") {
  throw new Error("This adapter runs only inside the C01E01 lab");
}

const { storage } = await import("../../server/storage");
const { pool } = await import("../../server/db");
const { perceptionAnalyzer } = await import("../../server/perception-analyzer");
const { coverageAnalyzer } = await import("../../server/coverage-analyzer");
const { readabilityAuditor } = await import("../../server/readability-auditor");
const { assessmentEngine } = await import("../../server/assessment-engine");

// Exclude downstream analysis and website fetching, not scan admission/results.
perceptionAnalyzer.analyze = async () => {};
coverageAnalyzer.analyze = async () => {};
readabilityAuditor.audit = async () => {};

const brandId = Number(process.argv[2]);
const requestId = process.argv[3];
const emit = (event: string, extra: Record<string, unknown> = {}) => {
  process.send?.({ event, requestId, brandId, pid: process.pid,
    time: performance.timeOrigin + performance.now(), ...extra });
};

// Observe successful initial status writes; preserve all arguments/results.
// No barrier inside application code and no extra DB locks/delays here.
const updateBrand = storage.updateBrand.bind(storage);
storage.updateBrand = async (...args: Parameters<typeof updateBrand>) => {
  const result = await updateBrand(...args);
  if (args[0] === brandId && args[1].scanStatus === "running:0/1") emit("entered");
  return result;
};

process.once("message", async (message) => {
  if (message !== "go") return;
  emit("invoked");
  let failed = false;
  try {
    await assessmentEngine.runFullScan(brandId);
    emit("finished");
  } catch (error) {
    failed = true;
    emit("failed", { error: error instanceof Error ? error.message : String(error) });
  } finally {
    await pool.end();
    process.disconnect?.();
    process.exitCode = failed ? 1 : 0;
  }
});
emit("ready");
