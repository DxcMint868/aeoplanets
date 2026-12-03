# Manual rescan adversarial evidence — 2026-11-11

No production implementation changes or fixes. No solution sketch. This tests latest working-tree code, not `labs/c01e02/admission.ts`.

## Boundary

`adversarial.ts` extracts the current `/api/brands/:id/scan` handler verbatim, changing only its dynamic-import seam to supply the real engine. It uses real production idempotency middleware, admission state, database reservations, background lifecycle, scan engine and storage. Synthetic owner header replaces authentication; reservation estimates are fixed at 1000 micro-USD; secondary analyzers are no-ops; AI providers use FAKE_AI. Synthetic rows only. No `.env` loading. Existing services untouched.

This is focused handler integration, **not full authenticated application HTTP verification**. The listener restart is **not an OS-process restart**. Fake reservations are not provider charges.

## Reproduced incidents (ranked)

1. **P1 — production browser build fails.** `node_modules/.bin/vite build --outDir /tmp/opencode/aeoplanets-adversarial-build` exits 1: `randomUUID` is not exported by Vite's browser external for `node:crypto`, `client/src/lib/queryClient.ts:3`. Evidence: `adversarial-build.log`.
2. **P1 — dashboard manual rescan rejected.** Actual `apiRequest('POST','/api/brands/1/scan',undefined,'stable-key')` emits `headers: {}`. Same request shape through real middleware returns 400, no reservations, no answers. With `{}` data, repeated calls using the same supplied key emit distinct UUID headers. Pointers: `client/src/lib/queryClient.ts:13-28`, `client/src/pages/dashboard.tsx:1419-1424`. Evidence: `adversarial-client.log`, first integration checkpoint.
3. **P1 — Redis write denial crashes process after acceptance.** On disposable Redis only, set maxmemory to 1 byte; focused real-middleware probe returns 202 and appends a synthetic durable effect, then exits 1 on unhandled Redis OOM rejection. Expected: no process death after accepting a job; observed: acknowledgment followed by process death. This focused case proves middleware process failure, not interrupted real-engine work. Pointer: `server/middlewares/idempotency.ts:33-49`. Evidence: `adversarial-redis-oom.log`, `adversarial-redis-effects.jsonl`.
4. **P1 — completed replay repeats durable work.** One key: baseline 4 answers/1 completed reservation; same-key completed replay 8/2; replay after closing/reopening HTTP listener 12/3. All HTTP 202. Expected for one intent: remain 4/1. Cache TTL was still approximately 24 hours. Pointers: `server/middlewares/idempotency.ts:24-49`, `server/routes.ts:2298-2316`. No expiry needed to reproduce. Evidence: `adversarial-evidence.json` and `adversarial-run.log`.
5. **P2 — concurrent replay duplicates durable reservations.** Eight same-key requests all return 202; completed jobs increase 3→11, answers 12→16. Seven engine calls skip while one scan runs. Expected: one reservation for one intent. Observed: eight separate durable jobs, seven marked completed without their own scan. No claim of eight scans or actual billing. Pointers: same route/middleware, `server/assessment-engine.ts:339-349`, `server/services/ai-jobs/admission.ts:214-254`.
6. **P2 — rejected Redis read accepts uncached work.** Destroy only the probe's Redis client; request logs ClientClosedError, still returns 202 and writes synthetic effect. Pointer: middleware `:53-55`. Evidence: `adversarial-redis-disconnected.log`. This is a rejected-read probe, not proof that every network outage fails open.

## Controls

- New key on same brand: answers 16→20, completed reservations 11→12 (legitimate new work preserved).
- Same key on another owned brand: four answers, one reservation there (observed; does not establish correct replay scoping).
- Another synthetic owner requesting first owner's brand: 403, no additional answers/jobs.
- Repeated missing-brand requests: 404, no additional answers/jobs.
- Redis unavailable at import: 5-second timeout exits 124 without import completion; startup-delay observation only, not indefinite-hang proof.

## Exact reproduction

Containers created for this run (still running for inspection; no existing containers stopped/deleted):

```bash
docker run -d --name aeoplanets-idempotency-adversarial-20261111-pg --label aeoplanets.test=idempotency-adversarial -e POSTGRES_USER=lab -e POSTGRES_PASSWORD=lab -e POSTGRES_DB=idempotency_adversarial -p 127.0.0.1::5432 postgres:16-alpine
docker run -d --name aeoplanets-idempotency-adversarial-20261111-redis --label aeoplanets.test=idempotency-adversarial -p 127.0.0.1::6379 redis:8.2.3-alpine
env -i PATH="$PATH" HOME="$HOME" DATABASE_URL="postgresql://lab:lab@$(docker port aeoplanets-idempotency-adversarial-20261111-pg 5432/tcp)/idempotency_adversarial" node_modules/.bin/drizzle-kit push --force
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test node --import tsx labs/c01e02/adversarial.ts
env -i PATH="$PATH" HOME="$HOME" NODE_ENV=test node --import tsx labs/c01e02/adversarial-client.ts
env -i PATH="$PATH" HOME="$HOME" REDIS_URL="redis://$(docker port aeoplanets-idempotency-adversarial-20261111-redis 6379/tcp)" node --import tsx labs/c01e02/adversarial-redis.ts --disconnected
docker exec aeoplanets-idempotency-adversarial-20261111-redis redis-cli CONFIG SET maxmemory 1
env -i PATH="$PATH" HOME="$HOME" REDIS_URL="redis://$(docker port aeoplanets-idempotency-adversarial-20261111-redis 6379/tcp)" node --import tsx labs/c01e02/adversarial-redis.ts
# Expected preceding command exit 1. Restore only this disposable Redis setting:
docker exec aeoplanets-idempotency-adversarial-20261111-redis redis-cli CONFIG SET maxmemory 0
env -i PATH="$PATH" HOME="$HOME" REDIS_URL=redis://127.0.0.1:1 timeout 5s node --import tsx --input-type=module -e "await import('./server/services/cache.ts'); console.log('IMPORT_COMPLETED')"
```

Re-running integration adds fresh synthetic brands; output reports their IDs. Saved evidence files are replaced on rerun, so copy them first if retaining this run matters.

## Not established

No real tenant cache-hit leak reproduced; ordinary requests did not demonstrate a working cache-hit replay path. Payload mismatch/retention/crash-window/real process restart and quota-denial behavior remain unverified. Do not claim that current 403 control establishes cache-hit tenant safety. No live provider spending, customer data, or production endpoint was used. GitNexus index refreshed for this checkout; no existing application symbols edited. Analyzer also regenerated managed GitNexus instructions/skill files.
