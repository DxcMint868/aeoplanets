# Backend apprenticeship — lab and continuity record

Prepared 2026-10-22. Course vault: `~/projects/aeoplanets/00 Course Home.md`.
Agent protocol: `~/projects/aeoplanets/01 Agent Handoff.md`.
Portable learner brief/runbook: `labs/c01e01/README.md`.

## C01E01 verified boundary

The lab controller starts two independent Node workers against an isolated
PostgreSQL 16 Docker container and the actual shared schema. Workers invoke
`assessmentEngine.runFullScan`; real storage/result writing and fake-provider
response parsing remain active. Secondary perception/coverage/readability methods
are replaced only in lab worker memory to avoid unrelated analysis and external
website fetching. No application-source defect or fix was introduced.

This does not test HTTP, authorization, quota reservations or billing. A result
row is a question/provider result, not a scan job. The adapter's interval events
observe the successful initial status write and resolution of the engine promise.

## Verification record

- `npm ci --offline --no-audit --no-fund`: installed successfully.
- `npm run lab:c01e01 -- up`: disposable DB/schema ready.
- `npm run lab:c01e01 -- reproduce`: controls pass; one-question baseline 4 rows,
  concurrent same-brand wave 8 rows, different-brand wave 4 rows each. Interval
  overlap peaks respectively 1, 2, 2.
- `npm run lab:c01e01 -- verify`: exits 1 as expected for the unsolved invariant.
- Three additional reproduction runs completed successfully with the same
  failing target invariant and healthy controls.
- `npm run test:unit`: 193/193 pass.
- `npm run check`: fails in untouched client/server/shared files; no lab-file
  diagnostics. This session did not establish a new clean whole-project baseline.

Raw local evidence/logs are regenerated directly in `labs/c01e01/` and individually Git-ignored. Fake waits
make coordinated overlap reproducible; there is no barrier forced inside the
production critical path. Finite repeated runs are not an exhaustive proof.

## Continuity and safety

Repo AGENTS.md points future course agents to the external progress ledger and
coaching protocol. The vault uses Obsidian wikilinks and includes the roadmap,
episode, runbook, journal template, concepts, decisions and session log. Future
chapters are explicitly planned, not falsely marked as prepared. No solution
note is included. The vault is outside Git; back it up separately if desired.

The controller ignores ambient production env/DB credentials, uses a labelled
container on a random localhost port, and removes only that container on `down`.
It reseeds only synthetic owner data in its dedicated DB. A local controller
lock prevents two lab commands from racing during reseeding. No host DB or
existing container is reused. The lab DB is disposable, with no persistent host
volume. Learner edits belong in source, not the disposable database.
