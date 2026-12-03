# C01E02 — “Did my scan start?”

## Incident brief

A customer clicks Scan. The server accepts the work, but the response never
reaches the customer. The caller retries the same action. Later, after the scan
finishes and the server restarts, that same action is retried again.

Your task: make retrying **one logical customer action** safe without preventing
a genuinely new scan of the same brand. This episode extends C01E01's concurrency
work; it is not Chapter 2's worker-crash/recovery exercise.

## Start

From the repository root, with Node 22+, npm dependencies and Docker available:

```bash
npm run lab:c01e02 -- up
npm run lab:c01e02 -- reproduce
```

Then open **`labs/c01e02/evidence.json`**. Everything for this episode is here:

```text
labs/c01e02/
  README.md       incident, runbook and contract
  admission.ts    YOUR implementation boundary (starts deliberately minimal)
  server.ts       lab HTTP adapter and scan instrumentation
  lab.ts          controller, response-dropping proxy and assertions
  evidence.json   generated HTTP/proxy timeline and database audit
  server.log      generated scan/adapter output
  schema.log      generated schema setup output
```

Generated evidence/logs are Git-ignored, not stored in another directory.

## What the experiment does

One question per brand, four fake providers per actual scan body.
Six HTTP attempts total; the output is **checkpoints**, not a scan list:

1. Brand 1: healthy baseline, one attempt.
2. Brand 2, action A: accept a request; proxy receives the complete upstream
   202, observes scan entry, discards the response and disconnects the caller.
3. Brand 2, action A: retry immediately while the original is running.
4. Wait for callbacks to settle; shut down the adapter gracefully. Start a new
   adapter process using the **same PostgreSQL database**.
5. Brand 2, action A: retry after completion/restart.
6. Brand 2, action B: deliberately request a new scan; this MUST still run.
7. Brand 3: unrelated healthy operation, one attempt.

Steps 2/3/5 are three deliveries of **one** logical action. Baseline, new action
and unrelated action each add one attempt: six total. Adapter restart happens
after work settles, so this does not test mid-work crash recovery yet.

## Required contract

- Every accepted delivery of action A identifies the same logical operation.
- Replaying A in-flight or after completion/restart adds no duplicate scan answers.
- Brand 2 has four saved answers after all deliveries of A, then eight after B.
- New action B has a distinct operation identity and really executes.
- Brand 1 and brand 3 controls each produce four answers.
- HTTP failures, callback failures and missing evidence cannot count as success.

The key supplied in the HTTP header identifies a caller's action, not every HTTP
attempt. Operation ID is the server's identity for admitted work. The baseline
adapter does not yet guarantee stable operation identity. Defining the contract
is part of the exercise, not a claim the deployed app already offers it.

## Implementation scope — start here

**`labs/c01e02/admission.ts` → `admitScan()`** is your exercise implementation.
It receives owner, brand and request key, and returns an operation ID and a
completion promise. Keep the actual `assessmentEngine.runFullScan` execution.

This new adapter intentionally starts without replay handling. It does **not**
undo or patch your C01E01 fix. Keep your production engine unchanged unless you
identify a separately justified need to change it. A production integration is
a later reviewed step, not silently assumed from this lab.

You may add persistence/migrations and supporting files for the exercise. Ensure
`up` provisions any additions, and repeated `reproduce` runs reset your synthetic
episode state. The driver does not know about tables you introduce. Implement
reset support explicitly; don't leave old records referring to reseeded brands.

Don't alter the assertions or drop the completed-retry/new-intent controls to
make a pass. If your proposed API needs a different outcome, discuss it before
changing the adapter/driver contract. No need to fill in a worksheet: bring your
observed timeline, proposed guarantee and implementation when ready.

## Commands

```bash
npm run lab:c01e02 -- verify
npm run lab:c01e02 -- evidence
npm run lab:c01e02 -- sql
npm run lab:c01e02 -- down
```

- `verify`: exits 1 for the unsolved replay contract; all controls must pass.
- `reproduce`: exits 0 when the experiment works, even if the target invariant fails.
- `evidence`: prints the saved JSON.
- `sql`: interactive psql inside this episode's DB.
- `down`: removes only this episode's labelled container and disposable data.
  Source and generated evidence remain. `up` rebuilds the DB.

`reproduce` resets synthetic data and overwrites evidence. Save a copy before
another run if comparing outcomes. Only one controller may run at once. After
a forced kill, confirm its adapter processes stopped before removing the stale
`labs/c01e02/controller.lock` file. Normal runs stop their adapters and proxy.

## Inspect the actual database

Inside `sql`:

```sql
-- Actual saved provider answers, grouped by brand and provider.
SELECT brand_id, model_id, COUNT(*) AS saved_answers
FROM visibility_runs
GROUP BY brand_id, model_id ORDER BY brand_id, model_id;

-- HTTP deliveries, accepted operation IDs, observed scan entry, callback outcomes.
SELECT id, at, event, brand_id, request_key, attempt_id, operation_id
FROM lab_e02_events ORDER BY id;
```

`lab_e02_events` is **instrumentation**, not an idempotency implementation or
authoritative job ledger. `callback_completed` means a callback resolved; it
doesn't prove it executed a scan. `scan_started` observes the engine's initial
status write. Neither status nor callback completion replaces persisted-effect
checks. Proxy/client evidence is in `transportEvents` in the JSON, including the
202 that was withheld and the client's connection-reset error.

## Scope and safety

Real: local HTTP requests, response loss at a local proxy, independent adapter
processes before/after restart, PostgreSQL/shared schema, real scan engine,
provider fixture parsing and persisted visibility answers.

Lab-only: minimal HTTP admission wrapper, fixed synthetic owner, request-key
header contract and audit table. **This is not the production Express route.**
Auth, quotas/billing, secondary analysis/website fetches, multi-tenant isolation,
concurrent duplicate admission across replicas, expiry and mid-scan crashes are
excluded here. They belong to later episodes. No paid AI calls are made.

The controller ignores ambient DATABASE_URL, provider credentials and `.env`.
PostgreSQL runs in `aeoplanets-c01e02-lab`, labelled `aeoplanets.course=c01e02`,
on a random localhost port without a host data volume. C01E01 and host databases
are not used. Never aim this harness at a real customer database.

## Deferred reading

After your first design, compare with Malcolm Featonby's AWS Builders' Library
account, [Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/).
This is an industry engineering account, not a claim we reproduced an AWS outage.
No solution or instructor answer key is bundled.
