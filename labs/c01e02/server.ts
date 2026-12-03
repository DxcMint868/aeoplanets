// Dedicated HTTP exercise adapter: no production auth, routes, or billing.
import { createServer } from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

if (process.env.AEOPLANETS_LAB !== "c01e02" || process.env.FAKE_AI !== "1") {
  throw new Error("This server runs only in C01E02 fake mode");
}
const { pool } = await import("../../server/db");
const { storage } = await import("../../server/storage");
const { perceptionAnalyzer } = await import("../../server/perception-analyzer");
const { coverageAnalyzer } = await import("../../server/coverage-analyzer");
const { readabilityAuditor } = await import("../../server/readability-auditor");
perceptionAnalyzer.analyze = async () => {};
coverageAnalyzer.analyze = async () => {};
readabilityAuditor.audit = async () => {};
const { admitScan } = await import("./admission");
const context = new AsyncLocalStorage<string>();
const emit = (event: string, data: Record<string, unknown> = {}) =>
  process.send?.({ event, time: Date.now(), pid: process.pid, ...data });
const updateBrand = storage.updateBrand.bind(storage);
storage.updateBrand = async (...args: Parameters<typeof updateBrand>) => {
  const result = await updateBrand(...args);
  if (args[1].scanStatus === "running" || args[1].scanStatus === "running:0/1") {
    await pool.query(`INSERT INTO lab_e02_events (attempt_id, event, brand_id)
      VALUES ($1, 'scan_started', $2)`, [context.getStore(), args[0]]);
  }
  return result;
};
const pending = new Set<Promise<void>>();
const server = createServer(async (req, res) => {
  const match = /^\/brands\/(\d+)\/scan$/.exec(req.url ?? "");
  if (req.method !== "POST" || !match) { res.writeHead(404).end(); return; }
  const brandId = Number(match[1]);
  const key = req.headers["idempotency-key"];
  if (typeof key !== "string" || !key || key.length > 200) {
    res.writeHead(400).end("Idempotency-Key required"); return;
  }
  const attemptId = randomUUID();
  try {
    // Fixed synthetic identity; never trust a user-supplied owner in a real app.
    const brand = await storage.getBrand(brandId);
    if (!brand || brand.userId !== "course-c01e02") { res.writeHead(404).end(); return; }
    await pool.query(`INSERT INTO lab_e02_events (attempt_id, request_key, brand_id, event)
      VALUES ($1, $2, $3, 'http_attempt')`, [attemptId, key, brandId]);
    await context.run(attemptId, async () => {
      const admitted = await admitScan({ ownerId: brand.userId, brandId, requestKey: key });
      // Track detached work immediately; failures are evidence, never swallowed as success.
      const tracked = admitted.completion.then(async () => {
        await pool.query(`INSERT INTO lab_e02_events (attempt_id, request_key, brand_id, event, operation_id)
          VALUES ($1, $2, $3, 'callback_completed', $4)`, [attemptId, key, brandId, admitted.operationId]);
        emit("settled", { attemptId, operationId: admitted.operationId });
      }, async (error) => {
        await pool.query(`INSERT INTO lab_e02_events (attempt_id, request_key, brand_id, event, detail)
          VALUES ($1, $2, $3, 'callback_failed', $4)`, [attemptId, key, brandId, String(error)]);
        emit("work_failed", { error: String(error) });
      });
      pending.add(tracked);
      void tracked.finally(() => pending.delete(tracked)).catch((error) => emit("work_failed", { error: String(error) }));
      await pool.query(`INSERT INTO lab_e02_events (attempt_id, request_key, brand_id, event, operation_id)
        VALUES ($1, $2, $3, 'accepted', $4)`, [attemptId, key, brandId, admitted.operationId]);
      res.writeHead(202, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ operationId: admitted.operationId }));
    });
  } catch (error) {
    emit("request_failed", { attemptId, error: String(error) });
    if (!res.headersSent) res.writeHead(500);
    res.end(JSON.stringify({ error: String(error) }));
  }
});
server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  if (address && typeof address !== "string") emit("ready", { port: address.port });
});
process.on("message", async (message) => {
  if (message !== "stop") return;
  server.close();
  await Promise.all(pending);
  await pool.end();
  process.disconnect?.();
});
