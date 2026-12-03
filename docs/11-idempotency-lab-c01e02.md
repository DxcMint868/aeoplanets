# C01E02 verification record

Prepared 2026-11-10. Learner brief: `labs/c01e02/README.md`.
Vault: `~/projects/aeoplanets/C01E02 Incident Brief.md`.

## Boundary

New, explicitly minimal lab HTTP admission adapter; real scan engine, storage,
shared schema and PostgreSQL. This is not the production Express/auth/billing
route. No production symbol modified. FAKE_AI enabled with downstream analysis
and website fetches disabled only inside adapter process memory.

A local proxy receives a complete upstream 202, waits for observed scan entry,
then drops the caller connection without forwarding the response. Original work
continues. The driver retries the same key in-flight, then after completion and
a graceful adapter restart retaining the DB. New intent and unrelated-brand
controls must still execute. This tests response loss and replay, not mid-job crash.

## Recorded commands

- `npm run lab:c01e02 -- up`: ready; real shared schema pushed to disposable DB.
- `npm run lab:c01e02 -- reproduce`: valid controls; target replay contract fails.
- `npm run lab:c01e02 -- verify`: independently repeated; expected exit 1.
- A second reproduce run repeated checkpoints 4 / 4 / 8 / 12 / 4 saved answers:
  baseline; original+in-flight retry; completed replay; new intent; unrelated brand.
- Stable operation identity and completed-replay assertions fail in the starting
  exercise adapter. No solution is supplied in `admission.ts`.
- Unit suite passes. Whole-project TypeScript check still fails in untouched
  files; no `labs/c01e02` diagnostics observed. Not a whole-project clean bill.

## Evidence and safety

All code, evidence and logs together in `labs/c01e02/`; generated files ignored.
Six HTTP attempts recorded separately from checkpoints and saved answer counts.
Audit table is instrumentation, not an authoritative operation/idempotency ledger.
Controller ignores ambient DB/provider credentials and does not load `.env`.
Separate labelled container `aeoplanets-c01e02-lab`, random loopback port, no
host volume. Graceful process/proxy cleanup on normal completion; a forced kill
may require confirming adapters stopped and removing the stale controller lock.

Learner implementation scope starts at `labs/c01e02/admission.ts`. Production
integration, billing, tenant isolation and concurrent cross-replica replay remain
separate exercises/review gates. Learner-added tables must be provisioned and
reset appropriately for repeatable runs; driver does not assume their schema.
