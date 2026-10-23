# C01E01 — One brand, two scans

## Incident

Two independently running scan callers target one brand. Both appear to execute,
while the brand exposes a single status. Investigate whether the persisted
results support that observation and decide what guarantee the engine should offer.

**Exercise contract:** at most one full scan executes per brand at a time;
competing invocations in this wave must not produce two full result sets.
Unrelated brands must retain concurrency. This is an exercise requirement,
not a claim about the original project's intended product behavior.

## Runbook

Requirements: Node 22+, Docker daemon access, npm dependencies (`npm ci`).
Run from the checkout root. Docker may need to pull `postgres:16-alpine`.

```bash
npm run lab:c01e01 -- up
npm run lab:c01e01 -- reproduce
npm run lab:c01e01 -- verify
```

- `up`: creates a labelled, disposable PostgreSQL container with a random
  loopback port and pushes the **real shared schema** into it.
- `reproduce`: reseeds four synthetic brands and runs three scenarios; a
  successful experiment can report an invariant failure and still exit 0.
- `verify`: the same experiment, but exits 1 if the target invariant fails.
- `evidence`: prints `labs/c01e01/evidence.json`.
- `sql`: opens psql inside the lab container (interactive terminal required).
- `down`: removes only this labelled lab container and its disposable data.
  Evidence files remain. Use `up` to rebuild it.

Never substitute your own `DATABASE_URL`: the controller deliberately ignores
ambient database URLs and provider credentials. It does not load `.env`.
Do not run another controller against this lab while one is active.

## What is real? What is excluded?

Real: two independent Node OS processes, PostgreSQL, shared schema,
`assessmentEngine.runFullScan`, storage methods, prompt processing, provider
fan-out/parsing in FAKE_AI mode, and visibility-result writes.

Excluded: Express/auth/HTTP admission, billing reservations, actual AI,
perception/coverage/readability analysis and website fetches. Lab adapters
replace those three downstream methods **only in their own worker processes**.
The repository's application source is not patched.

The controller starts ready workers together. Fake provider waits make overlap
observable; there is **no forced barrier inside a production critical section**.
This is a repeatable coordinated test, not an exhaustive concurrency proof.

## Evidence

Three waves: one scan (brand 1), two invocations for brand 2, then one invocation
each for brands 3 and 4. Each brand has one active question and four fake providers.

- `labs/c01e01/evidence.json`: scenario events, request IDs, OS PIDs, timestamps,
  result counts and control checks.
- `labs/c01e01/{baseline,same-brand,different-brands}.log`: worker output.
- `labs/c01e01/schema.log`: schema setup diagnostics.

`entered` observes a successful initial `running:0/1` write. `finished` observes
the engine promise resolving. Overlap is an observed scan-body interval—not a
new production job record or proof of precise CPU scheduling. Worker timestamps
come from the same host; they are not a distributed clock protocol.

Useful SQL (inside `sql`):

```sql
SELECT brand_id, model_id, count(*)
FROM visibility_runs
GROUP BY brand_id, model_id ORDER BY brand_id, model_id;

SELECT id, domain, scan_status FROM brands ORDER BY id;
```

## Your first assignment — no code yet

1. Run the lab. State what the controls establish and what they do not.
2. Trace the engine entry and relevant reads/writes. Draw two caller timelines.
3. Explain whether final `completed` status is sufficient evidence of one scan.
4. Choose the competing caller's behavior and justify it.
5. Propose a design, including its scope across processes and different brands.

Bring your explanation to the coach before implementation. Ask for hint level 1
if stuck; do not ask an agent to auto-fix this exercise.

## Acceptance and limitations

Keep baseline and different-brand controls green. Same-brand wave should enter
at most one scan body and produce one baseline-sized result set. Add tests for
your chosen caller-visible behavior and a later legitimate scan.

The initial verifier expects normal worker completion. If you deliberately
choose a typed conflict/error contract, extend the adapter to recognize that
specific outcome and log it; do not swallow arbitrary failures. If your design
changes where scan entry is observed, update instrumentation with a review.
Never remove the invariant or weaken the controls to get a green test.

Crash recovery, HTTP retries and quota accounting are later episodes. A green
run here is not production sign-off. This episode has no intentionally introduced
production bug and ships no fix.
