<!-- gitnexus:start -->
# GitNexus — Code Intelligence

This project is indexed by GitNexus as **aeoplanets** (6542 symbols, 17196 relationships, 349 execution flows).

> Index stale? Run `node .gitnexus/run.cjs analyze --index-only` from the project root — it auto-selects an available runner. No `.gitnexus/run.cjs` yet? Bootstrap with `npx`, `bunx`, or `pnpm dlx` — e.g. `bunx gitnexus@latest analyze` (npm 11 npx crash; #1939).

## Always Do

- **MUST run impact before editing.** Use `impact({target: "symbolName", direction: "upstream"})` or `node .gitnexus/run.cjs impact "symbolName" --direction upstream --repo .`; report callers, processes, and risk. Never substitute grep for graph analysis.
- **MUST analyze graph changes before committing.** Use `detect_changes({scope: "all"})` (MCP) or `node .gitnexus/run.cjs detect-changes --scope all --repo .` (CLI fallback). `partial: true` or `truncated: true` is not a clean check — a zero means unseen, not unaffected; re-run it. For regression review: `detect_changes({scope: "compare", base_ref: "main"})` or `node .gitnexus/run.cjs detect-changes --scope compare --base-ref "main" --repo .`.
- MUST warn on HIGH/CRITICAL `risk` pre-edit; never use `riskSharedAxes` to waive a HIGH/CRITICAL `risk` warning. Compare File/symbol: MCP File omits axes; Graph-RAG expands File.
- **MUST treat `risk: UNKNOWN` as unresolved, not as low.** An empty caller set is not evidence the symbol is unused — it can also mean the callers are not resolvable by the index (plain-object property access, dynamic dispatch, cross-language calls). `impact` pairs `UNKNOWN` with a `riskNote` saying so. Confirm with a text search before treating the symbol as safe to change or delete; do not proceed on the strength of a zero.
- **MUST use `query({search_query: "concept"})` for concepts/flows, `context({name: "symbolName"})` for a named symbol, or `impact` for blast radius, on read-only callers, dependencies, imports, or execution flow.** Graph first; text search only for empty/`UNKNOWN`/literals.
- For security review, `explain({target: "fileOrSymbol"})` lists taint findings (source→sink flows; needs `analyze --pdg`).

## Never Do

- NEVER edit a function, class, or method before MCP/CLI impact analysis.
- NEVER ignore HIGH or CRITICAL risk warnings from impact analysis, and never read `UNKNOWN` as an all-clear — it means the walk could not answer, which is the one verdict that requires confirming by other means.
- NEVER rename symbols with find-and-replace — use `rename` which understands the call graph.
- NEVER commit before MCP/CLI graph change analysis.

## Resources

| Resource | Use for |
| --- | --- |
| `gitnexus://repo/aeoplanets/context` | Codebase overview, check index freshness |
| `gitnexus://repo/aeoplanets/clusters` | All functional areas |
| `gitnexus://repo/aeoplanets/processes` | All execution flows |
| `gitnexus://repo/aeoplanets/process/{name}` | Step-by-step execution trace |

## CLI

| Task | Read this skill file |
| --- | --- |
| Understand architecture / "How does X work?" | `.claude/skills/gitnexus-exploring/SKILL.md` |
| Blast radius / "What breaks if I change X?" | `.claude/skills/gitnexus-impact-analysis/SKILL.md` |
| Trace bugs / "Why is X failing?" | `.claude/skills/gitnexus-debugging/SKILL.md` |
| Rename / extract / split / refactor | `.claude/skills/gitnexus-refactoring/SKILL.md` |
| Tools, resources, schema reference | `.claude/skills/gitnexus-guide/SKILL.md` |
| Index, status, clean, wiki CLI commands | `.claude/skills/gitnexus-cli/SKILL.md` |

<!-- gitnexus:end -->

## Guided Backend Apprenticeship — Read Before Course Work

Min is the learner; agents prepare reproducible incidents and coach, **not auto-fix**.
For course/lab work, first read these external Obsidian vault notes in order:
1. `~/projects/aeoplanets/01 Agent Handoff.md` — coaching and spoiler rules.
2. `~/projects/aeoplanets/02 Progress Ledger.md` — current episode/checkpoint/hints.
3. `~/projects/aeoplanets/09 Session Log.md` — verified work and next action.
4. Current incident brief and `~/projects/aeoplanets/03 Lab Runbook.md`.

Course map: `~/projects/aeoplanets/00 Course Home.md`.
Canonical vault entry: `~/projects/aeoplanets/index.md`; expanded planned retry
and duplicate-effect exercises: `~/projects/aeoplanets/Idempotency Track.md`.
Portable entry/runbook: `labs/README.md` and `labs/c01e01/README.md`.
If the external vault is absent, report that; do not invent progress or overwrite
learner work. Future sessions must update the ledger/log, preserve hint gating,
and not launch other agent sessions unless asked. Planned episodes are not yet labs.

## Knowledge Persistence (all agent sessions)

Any agent session that discovers durable project knowledge — verified API behavior, integration quirks, conventions, decisions and their rationale — MUST append a dated one-line entry to the **Project Knowledge Log** section at the end of this file before ending the session, and write the full finding into a dedicated `docs/NN-*.md` file when it deserves more than one line. Entries are append-only: never delete or rewrite existing ones. Never record secrets, credentials, or customer-specific data.

## Project Knowledge Log

- 2026-09-22 Perplexity integration: official SDK `@perplexity-ai/perplexity_ai` 0.38.5 installed (manifests carry registry entry, integrity-verified). Probe findings in `docs/08-perplexity-agent-api-probe.md` — response schema, TokenUsage mapping, `reasoning_tokens ⊂ output_tokens` (never map it to `thinkingTokens`), tool-cost aggregates, `annotations` always empty (use `search_results` items for citations).
- 2026-09-22 npm on this machine ETIMEDOUTs on node egress (curl works) — install via tarball-offline when adding packages here.
- 2026-09-22 Formula reproduction verified: our `computeCostMicroUsdFromRate` + website rates matches Perplexity's `usage.cost.total_cost` to −2 µUSD, IF the sonar pricing entry sets `cacheWritePerMTok = 0.25` explicitly (omitting it triggers the 1.25× fallback → ~5% overbill). Cache-write rate = input rate; not published, derived. Estimation stays token × current-rate; provider-billed `usage.cost.total_cost` is for actuals only. See `docs/08`.
- 2026-09-22 Sonar pricing entry added to `DEFAULT_AI_MODEL_PRICING.perplexity` with explicit `cacheWritePerMTok: 0.25` (schema-validated; `npm run check` errors pre-existing, none from this change). Same trap applies to any future provider reporting cache writes but billing ≠ Anthropic's 1.25× (OpenAI GPT-5.6+ already reads `cache_write_tokens`).
- 2026-09-22 AI pricing changes need code default AND migration: system-config boot-seeds a one-time snapshot of `DEFAULT_AI_MODEL_PRICING` into `system_config`; `getModelPricing` consults only that DB snapshot per model (absent model → generic fallback, never code default). Also: `jsonb_set` with a nested path silently no-ops when an intermediate key is missing (only the final element is created) — add nested keys with `|| jsonb_build_object` subtree merge (validated live, see `docs/08` + `migrations/0011`).
- 2026-09-22 Perplexity runner implemented (commits d48351a..24aa36f): `runPerplexity` in `server/llm-runner.ts` — `preset: "low"` + `model: "perplexity/sonar"`, 120s client timeout, `instructions` param for system prompt, `citationPresent` from structured `search_results`/`fetch_url_results` items only, `thinkingTokens` never set. Wired unconditionally into `runPromptAcrossModels` (default map) — weekday rotation untouched. Runner-path smoke verified live: 4/4 providers through `runPromptAcrossModels`, perplexity result `rawResponse: "The capital of France is Paris."`. `npm run check` has 48 pre-existing errors (none from this work); unit suite 101/101.
- 2026-09-22 Perplexity surfaces expanded: perception analyzer now runs 3 engines (it was secretly 2 — `getPerceptionFromAnthropic` was dead code, left unwired); news generator swapped to grounded `perplexity/sonar` (gpt-4o-mini had zero web access). Free-form JSON from sonar is unparseable without `response_format: { type: "json_schema" }` structured output (verified live, docs/08). Text aggregation shared via `server/services/perplexity-output.ts`. Brand/competitor research deliberately NOT Perplexity-fied — already web-grounded via Gemini `googleSearch`; parked pending product clarification.
- 2026-09-23 Sonar `[web:N]` inline citation markers verified live (docs/08): 1-based index into the flattened cross-batch `search_results` sequence, 12/12 semantically correct, emitted spontaneously in analysis-style prompts (not in scan-style). Rendering them requires persisting citations — currently dropped at the runner boundary (CO-002 storage ticket, cross-provider jsonb recommended).
- 2026-09-25 Page guide popover video: hover close is controlled in `PageHeading`; native video uses play/pause/end events, while YouTube embeds require `enablejsapi=1` and the IFrame Player API to report play/pause/end so the popover stays open during playback.
- 2026-09-26 Generic Postgres: `server/db.ts` now uses `pg` Pool + `drizzle-orm/node-postgres` (no Neon websocket/ws shim); `pg` moved to dependencies; advisory lock in `stripe-routes.ts` keeps `pool.connect()` since `pg_advisory_lock` is session-scoped and must lock/unlock on one connection.
- 2026-09-28 DataForSEO live cost probe (3 paid tasks, ~$0.008): AI Mode live/advanced bills $0.004/task (matches config); organic live/advanced with depth 10 + `load_async_ai_overview` bills $0.002/task with or without an overview surface present (overview default corrected 5_000 → 2_000 micro-USD). Organic `depth` is now sent explicitly as 10 in `requireRequest`; the AI Mode request model has no depth parameter (vendor default applies). SDK serializes unset optional crawl fields as explicit nulls — payload assertions must include them.
- 2026-09-29 FAKE_AI stress mode (branch `feature/fake-ai-stress-mode`, docs/09): `FAKE_AI=1` swaps every AI provider call for `setTimeout` delay + deterministic schema-valid fixtures (`server/services/fake-ai.ts`, never imports SDKs). Visibility fakes run through the real `extractInfo`; tickets reuse rule-based fallback; reports keep real metrics; weakness refreshes still write `ai_cache`. Bypasses `executeAiCall` (no usage rows/quota burn). Knobs: `FAKE_AI_DELAY_MS` (default 120), `MIN/MAX_MS` range, `FAKE_AI_ERROR_RATE` chaos. Keyless-safe except OpenAI SDK constructor throws without key — volume route fakes before constructing. GoogleGenAI constructor tolerates missing key. `npx tsc` error set identical before/after; unit suite 189/189 incl. 16 new fake-ai tests. Fake rows identifiable via `FAKE_AI` marker + `*.example.com` domains.
- 2026-09-29 FAKE_AI stress driver (`npm run stress:fake`, scripts/fake-ai-stress.ts): concurrent hammer of scan/daily/news/reports/fixtures with per-op latency stats; refuses unless FAKE_AI=1; chaos-marked failures counted separately; optional `fullscan` op runs real end-to-end scans via DATABASE_URL + --brand-ids. Soak: 1000/1000 ops, 0 fails, ~2100 ops/s at 16 concurrency. `npx tsc` now 50 errors (was 51 — fixed own Set-spread in fake-ai test; rest pre-existing); unit suite 193/193. Local PG on 5432 requires unknown SCRAM password — DB-backed integration/fullscan verification not possible on this machine.

- 2026-10-22 Backend apprenticeship C01E01 prepared without application edits: isolated PostgreSQL + two-process real-engine reproduction repeatedly yields baseline 4 / competing same-brand 8 visibility rows; different-brand concurrency controls pass. HTTP/billing excluded. Lab/runbook in `labs/`, verification in `docs/10-backend-apprenticeship-lab.md`; spoiler-gated course continuity vault at `~/projects/aeoplanets` (outside Git).

- 2026-10-22 Course usability convention: keep generated episode evidence/logs beside its source in `labs/c01e01/` (individually Git-ignored), not a separate hidden `.lab/` tree; Min prefers a single navigable episode folder.

- 2026-11-10 Min requested recurring idempotency exercises; planned scope in `~/projects/aeoplanets/Idempotency Track.md` covers lost responses, concurrent replay, identity/tenant conflicts, retention, crash windows and duplicate effects. C01 planned entitlement episode moves E03→E06; no executable labs renamed or newly verified. Latest learner wait-and-reuse implementation remains unreviewed, not established as unfinished.

- 2026-11-10 C01E02 built and reproduced: `npm run lab:c01e02 -- up|reproduce|verify`; local lost-response proxy + minimal lab HTTP admission wrapper around unchanged real engine. Baseline/in-flight/completed-replay/new-intent/unrelated answer counts 4/4/8/12/4; healthy controls pass, replay verifier intentionally fails. Learner boundary `labs/c01e02/admission.ts`; not production HTTP/auth/billing. Details `docs/11-idempotency-lab-c01e02.md`; vault checkpoint updated to C01E02.

- 2026-11-11 Redis local infrastructure: production `redis` client installed; `compose.yaml` runs loopback-only Redis with AOF persistence, named volume and PING healthcheck; app image verifies client retention. The HTTP idempotency middleware is the first consumer; it stays a convenience cache, never the source of truth. See `docs/12-local-redis.md`.

- 2026-11-11 Isolated manual-rescan adversarial evidence (production middleware/extracted handler + real reservation/engine, fake AI): completed same-key retries persisted 4→8→12 answers, eight concurrent retries created eight jobs but one answer batch; client/build and Redis-write process failures also reproduced. Evidence/boundaries: `labs/c01e02/adversarial-report.md`; no fixes, no full authenticated-app or OS-restart claim.

- 2026-12-03 Manual-rescan single-flight implemented inside `reserveAiJob` (Postgres, after the per-account advisory lock): a live `reserved` row for the same owner+feature+brand raises `AiJobInFlightError` → HTTP 409 `AI_JOB_IN_FLIGHT` with the running job handle; `singleFlight` defaults on whenever `brandId` is set. Idempotency middleware now caches only status < 400 so a 409 cannot poison a key for 24h. Verified: 8 concurrent same-key requests → `202 + 409×7`, answers 4→8, jobs 1→2; replay-after-completion, new-intent, cross-user 403 unchanged. Single-flight is not replay. Open findings: 8 other routes still map in-flight to 500; `RESERVATION_TTL_MS` (1h) bounds the block window; Redis down at boot blocks server start; Redis OOM loses the idempotency record.

## Project Docs Index

- `docs/12-local-redis.md` — local Redis startup, persistence, safety and packaged app configuration

- `docs/01-architecture-overview.md` — system architecture
- `docs/02-data-flow-diagram.md` — data flow
- `docs/03-third-party-dependencies.md` — third-party dependencies
- `docs/04-known-limitations-and-risks.md` — known limitations and risks
- `docs/05-stripe-billing.md` — Stripe billing
- `docs/07-openai-search-model-migration.md` — OpenAI search model migration
- `docs/08-perplexity-agent-api-probe.md` — measured Perplexity Agent API record: endpoint, request/response schema, usage→TokenUsage mapping, tool-cost semantics, pricing implications
- `docs/09-fake-ai-stress-mode.md` — FAKE_AI zero-token harness: env knobs, per-feature coverage, what stays real, verification record
- `docs/10-backend-apprenticeship-lab.md` — course continuity, C01E01 verified lab boundary and setup record
- `docs/11-idempotency-lab-c01e02.md` — C01E02 lost-response/retry lab verification and scope
