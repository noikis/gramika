# Phase 3 — Persistence, correction approval and background processing

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Approved phase scope; implementation not started.  
**Repository location:** `docs/personal-mistake-analysis/03-persistence-and-processing.md`  
**Dependencies:** [Master specification](specification.md), [Phase 1](01-taxonomy.md), [Phase 2](02-analysis-engine.md), and explicit human approval of live benchmark quality and model parameters.

## 1. Objective

Integrate the validated analysis engine into the existing Fastify/SQLite backend. Persist opt-in preferences, correction-result approval, analysis identities, processing state, classified mistakes and provider attempts. Implement recoverable daily and manual processing, progressive historical backfill and spending controls, without adding infrastructure or affecting the ordinary correction path.

The result of this phase is a working, testable analysis pipeline with injectable dependencies, not yet the complete Insights API or frontend. Phase 4 owns analytics, reports and public API composition; agree on service/repository contracts at the handoff.

## 2. Constraints and prerequisites

Read `AGENTS.md`, `docs/architecture.md`, the current schema, repositories, migration history, app resource lifecycle, correction caching, authentication and the Phase 2 handoff. The planning snapshot was master commit `9cb62d94cae863aec05d944f065b0779c2bffe17`; current code takes precedence for file names and integration details. Do not copy stale schema assumptions.

Keep the modular monolith, SQLite/Drizzle and the existing OpenRouter integration. No Redis, BullMQ, separate worker service, database migration to PostgreSQL, generic queue framework or unrelated refactoring. Do not change correction/explanation prompts or text-diff behavior. No exercises, notifications, proficiency estimates, partial approval or full History redesign.

All external calls in automated tests must be mocked. Never call OpenRouter live as an agent, directly or indirectly, including by starting an enabled scheduler on existing real data. Do not run live benchmarks or change live databases/configuration. Follow repository permissions for browser automation and expensive operations.

## 3. Integration layout

```text
apps/server/src/
├── database/
│   ├── schema.ts
│   ├── sqlite-database.ts
│   ├── migrations.ts                  # extend only if necessary
│   └── repositories/
│       ├── correction-repository.ts   # targeted changes
│       ├── history-repository.ts      # targeted changes as needed
│       ├── analysis-settings-repository.ts
│       ├── analysis-repository.ts
│       └── insights-repository.ts    # shared eligibility/query boundary as needed
├── insights/
│   ├── analysis/                     # Phase 2; reuse
│   ├── taxonomy/                     # Phase 1; reuse
│   ├── scheduler.ts
│   ├── constants.ts
│   ├── types.ts
│   └── index.ts
├── app.ts
├── app-resources.ts
├── config.ts
└── logging/
apps/server/drizzle/                   # additive migrations and synchronized metadata
apps/server/test/                      # focused tests using existing conventions
```

File names are logical suggestions. Keep persistence code in database repositories, processing policy in Insights and resource composition in the existing application lifecycle. Do not create empty placeholders for later-phase modules.

## 4. Persistence design

Design the exact Drizzle schema and indexes after inspecting the current implementation. Use additive, non-destructive migrations and supported `ALTER TABLE` operations. Do not rewrite applied migrations or hand-edit historical snapshots. Synchronize migration SQL, schema, snapshots and journal. Preserve essential primary/foreign keys, unique constraints, nullability and existing data. Evolving domain enums and business validation belong in TypeScript/Zod, not new SQL CHECK constraints. Verify migration against fresh and populated databases, and test referential integrity.

| Logical record                      | Required information and invariants                                                                                                                                                                   |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `corrections` (existing)            | Owner, original text, language, stable original submission date, existing soft-delete state; preserve history/cache semantics                                                                         |
| `model_requests` (existing, extend) | Whole-result approval flag (default approved), exact source correction and corrected text, mode, success state; expose approval only as appropriate                                                   |
| `analysis_settings`                 | One per user, master opt-in false by default, punctuation/recency/report preferences and activation metadata sufficient for future weekly reporting                                                   |
| `correction_analyses`               | User/language/submission identity, exact pair provenance, durable job status, word count or reproducible word-count input, model/prompt/taxonomy/analysis versions, timestamps, retry and claim state |
| `mistakes`                          | Parent analysis, canonical rule ID, exact original and corrected fragment(s)/range(s), dismissal status; no duplicated full context                                                                   |
| `analysis_attempts`                 | Provider-call/batch attempt identity, associated items, timing, outcome, requested/returned model, available tokens/cost, sanitized error information                                                 |
| `mistake_reports`                   | Independent user feedback linked to owned mistake; Phase 4 provides the feedback operation                                                                                                            |
| `weekly_reports`                    | Unique per user/language/period, immutable snapshot and coverage metadata; Phase 4 supplies generation and access                                                                                     |

Create reporting/feedback tables in this phase only where their schema is sufficiently established with Phase 4; otherwise leave a documented additive migration for Phase 4. Exact table names, normalized relationships and attempt-to-item association are delegated. Do not store provider batch cost as a full charge on every correction. Avoid storing secrets/raw prompts/responses or duplicate source text when a stable reference is available.

Use indexes that support owner/language scope, eligibility, pending claims, retry availability, normalized identity lookup, stable dates and rule filtering. Avoid speculative indexes; inspect representative queries. Record the chosen identity/uniqueness constraints, status transition invariants and account-deletion behavior.

## 5. Settings and correction approval

Analysis is opt-in and disabled initially. A missing settings row must have the same behavior as disabled analysis. Enabling includes past and future eligible corrections. Disabling pauses scheduled and manual work and preserves results; re-enabling resumes pending work, without automatically reanalyzing completed results. Record enough activation information for Phase 4 to avoid pre-activation weekly reports. Specify behavior of reactivation/partial weeks without resetting historical data. Other settings default values are delegated; coordinate them with Phase 5, use one backend source of truth, and do not let an omitted value overwrite an existing preference.

Store approval on individual `model_requests`, not their parent `corrections`. Successful results are approved by default, including existing results after migration. Provide owned strict-result approval/dismiss/restore operations at the repository/service level; Phase 4 exposes the public routes. Do not implement per-edit acceptance. Dismissing one result does not delete the parent or dismiss other alternatives. Preserve existing soft deletion semantics. Rewrites and failed/pending requests never enter analysis, regardless of default column value.

Dismissing before processing skips that result. Dismissing after processing preserves stored analysis but immediately removes that result from live contributions. Restoration must reuse stored identical-pair analysis whenever eligible. A different approved representative may be selected under the policy below; it must not inflate counts. Reporting a mistake and dismissing it remain independent actions. Account removal must remove all owned analysis data (including reports/feedback), even where existing parent foreign keys do not cascade; coordinate with existing account deletion behavior and test the actual supported path. Never process userless legacy rows as personal data.

## 6. Deduplication and representative selection

A unique submission is `(owner, language, normalized original text)` where normalization converts line endings consistently and trims only leading/trailing whitespace. Preserve capitalization, punctuation and meaningful internal text. Do not deduplicate across users or languages, or use fuzzy matching. If hashing for indexing, verify normalized text equality to handle collisions. Preserve existing correction/cache semantics; the deduplication layer is for Insights only.

Distinguish two identities:

- **Submission identity** determines how often a text contributes to statistics. One unique submission can contribute at most one eligible completed result.
- **Pair identity** determines whether a completed analysis can be reused. It must refer to the same user's exact original and corrected strings and language, with provenance for the exact result. Normalized-original equivalence alone is not sufficient to reuse offsets. Model/taxonomy upgrades do not trigger automatic reanalysis.

Document and implement deterministic representative selection before building the worker. Recommended MVP policy (implementation decision, subject to master constraints):

1. Retain the previously selected approved, successful, non-deleted strict representative while eligible, even if an alternative is requested later.
2. If it becomes ineligible, choose a replacement deterministically from the remaining approved eligible strict results. Prefer a reusable completed analysis when practical, then a stable ordering (e.g. creation timestamp plus ID). An alternative can require analysis if it is now the chosen representative and no exact-pair result exists.
3. If all alternatives are ineligible, exclude the submission; retain all stored analyses. Restoring a result must reuse its completed analysis if selected. Document whether restoration changes an already eligible replacement; avoid switching or new provider calls merely because another result is restored/requested.
4. Exact duplicate parent records, cached requests and alternatives must not contribute separately. Specify how to handle a deleted duplicate parent when another eligible duplicate remains. The contributing result must always be linked to an eligible source. Never resurrect deleted data in navigation or processing.
5. An unchanged approved strict representative contributes one zero-mistake observation without an LLM call. Apply the same deterministic selection rules to changed and unchanged alternatives. Do not infer error-free status from rejected/failed/unanalyzed results.

Use a stable original writing/submission date for all duplicates/alternatives, not `lastUsedAt`, retry time or analysis completion time. Document the stable date choice when duplicates span several days or a representative is replaced. Ensure Phase 4 queries use the same policy for date filtering, coverage, recurrence and weekly reports. For exact-pair reuse across equivalent results, maintain correct provenance and user dismissal semantics; do not silently transfer anchors between non-identical texts.

### Eligibility predicate

Before processing a changed item, require: authenticated owned identity, enabled analysis, non-deleted parent, succeeded model request, strict mode, approved result, selected unique submission representative, no reusable completed pair, and an eligible processing/retry state. Apply consistent ownership and data eligibility checks at query time and immediately before commit/publication. Unchanged eligible results complete locally. The master opt-in controls processing; do not use disabling as a deletion operation. Visibility of preserved insights while disabled is coordinated with Phase 5.

## 7. Background processing algorithm

Use existing Fastify process and SQLite-backed durable state, with one active analysis batch globally for MVP. The scheduler chooses _when_ to process; the Phase 2 engine performs _how_ to analyze. Do not hold a write transaction across an await/network request.

### Scheduling and backfill

- Run daily at a configurable server-side time, preferably overnight. Choose and document timezone, next-run calculation and catch-up when a scheduled run is missed. Prevent repeated daily execution after restart. Persist enough state for correct recovery.
- Opt-in makes the entire history eligible progressively, newest first. Process bounded batches; make completed observations available incrementally. Do not truncate the historical horizon arbitrarily. New eligible submissions join the backlog. Define fair selection across users/languages so a single large history or repeated manual trigger cannot starve the rest indefinitely.
- Manual trigger acknowledges immediately and marks eligible work for processing; prioritize manual requests over ordinary scheduled work without interrupting an active batch. Repeated clicks are idempotent and do not duplicate jobs or bypass limits. Disabled users cannot start manual processing. Provide bounded manual retry of failed items respecting configured retry and spending limits.
- Separate users and languages in each provider batch. Delegate batch size/token calculation to the Phase 2 engine/configuration. Oversize texts must be handled explicitly (document bounded segmentation if valid, otherwise a visible unsupported/failed item), never silently truncated or endlessly retried.

### Claim and execute

1. Select eligible pending/due-retry representatives, optionally reuse completed exact-pair analyses or complete unchanged observations locally.
2. Atomically claim the selected changed items in a short SQLite transaction using guarded state transitions and a unique claim/attempt identity. Enforce global single-batch execution. Do not claim more than the batch and budget can support.
3. Re-check current eligibility, configuration and budget before starting the provider request. Persist attempt metadata/state sufficiently for recovery and cost tracking. Do not expose private text in logs.
4. Await the injected Phase 2 service outside the transaction. Record usage/cost once at batch level. Persist valid independent results and their mistakes atomically per item (or in a short transaction with independent validation); complete only the items whose results are valid and claim is current.
5. Retry only invalid/missing or otherwise failed eligible items according to policy. Ignore stale claims and prevent duplicate inserts/contributions. If eligibility changed while in flight, preserve valid completed work if safe and useful for reuse, but never publish its ineligible contribution; do not schedule new work for disabled users. Record incurred costs even when results are not published.
6. Update progress and continue only within configured limits. On budget pause or no work, yield the scheduler and allow normal HTTP traffic.

### States, recovery and retries

Use a simple durable lifecycle such as pending → processing → completed, or processing → retry-pending → processing / failed. Approval, deletion and settings remain independent of analysis state. Explicitly classify permanent vs transient failure; use bounded exponential backoff and attempt limits for transient provider errors/invalid results. Avoid tight retry loops and retries on bad configuration until corrected. Expose useful sanitized failure status and a bounded manual retry path. Unchanged/skipped duplicates must not inflate provider attempts. Record a recoverable claim token or equivalent guard so late results cannot overwrite newer work.

On startup, recover interrupted claims without resetting successful work. Define how unresolved attempts and unknown provider charges are represented. A crash or timeout can cause a billed request whose result was lost; do not promise exactly-once billing. Guarantee idempotent stored facts and contributions, not exactly-once external effects. Stop scheduling/claiming on shutdown, drain or abort in-flight work within a documented bound, then close transport and database in the existing resource lifecycle. Ensure no async work accesses closed resources. Do not run automatic paid processing in tests or benchmark execution.

## 8. Spending, observability and progress

Separate analysis budgets from correction spending. Choose configurable limits, windows, retry limits, timeout and token/item caps; document defaults and rationale using Phase 2 observations. Do not hardcode a price assumption as actual usage. Check/reserve a conservative estimated maximum charge before dispatch where possible; account for actual billed usage once per provider call, including known failed-attempt charges. Define handling of unknown/missing costs (e.g. conservative reservation or pause), rather than counting them as free. A budget gate prevents additional calls, not retroactive provider charges. Pause when exhausted; resume at reset/availability, with manual trigger unable to circumvent it. Keep budget state durable or reconstructible from attempts across restarts. Scope limits clearly (global analysis budget and any per-user bound chosen); avoid unrelated quota infrastructure.

Track sanitized attempts, latency, failures, retries, token usage, known costs and unknown-cost counts independently from corrections. Expose service-level per-user/language progress and coverage for Phase 4: total unique eligible submissions, completed (including unchanged/reused), pending, processing, failed, and paused/disabled state. Define denominators so duplicates/rewrites do not count as extra work. Show incomplete coverage separately; never treat failed or pending items as zero mistakes. Progress may change when eligibility changes. No WebSockets or notifications.

## 9. Tests and acceptance criteria

Use deterministic clocks, injected mocked analysis service/transport and temporary databases. Cover:

- Fresh/populated migrations, existing result approval defaults, preservation of existing rows/cache/history, Drizzle metadata and foreign-key integrity.
- Disabled-by-default settings, enable/backfill newest-first, disable/re-enable, preserved results, unchanged local completion, no provider calls for ineligible/userless/duplicate/rewrite/failed requests.
- User/language isolation, normalized duplicate line endings/outer whitespace, preserved internal text/case/punctuation, duplicate parents, alternatives with differing outputs, stable dates, representative dismissal/restoration and reuse without repeated calls.
- Atomic claim and commit, concurrent manual/scheduled triggers, single active batch, invalid partial results, idempotent result persistence, stale claims, no transaction across provider await.
- Recovery after interruption, retry timing and exhaustion, manual retry bounds, missed schedule catch-up, graceful shutdown, opt-out/dismiss/delete while in flight, budget pause/resume and unknown cost handling.
- Usage counted once per batch, progress correctness and deletion/ownership. Account deletion follows the supported account lifecycle and removes analysis data.

Completion checklist:

- [ ] Existing backend remains a modular monolith; no new queue infrastructure, no live provider calls.
- [ ] Additive migration and repository layer preserve existing data and enforce ownership/identity invariants.
- [ ] Durable worker processes only eligible unique results, can resume after restart, and exposes bounded progress.
- [ ] Approval/dismissal/restoration and settings behave consistently before, during and after analysis.
- [ ] Cost, retry, scheduling and large-text policies are documented and tested.
- [ ] Relevant tests/lint/build and regressions pass, or unexecuted/failing checks are explicitly reported.

## 10. Handoff to Phase 4

Provide schema/migration identifiers, repository/service contracts, eligibility and representative policy, stable date and word-count convention (coordinate final analytics tokenization before relying on stored counts), progress-state meanings, activation history, cost/attempt semantics, configuration defaults, tests and known limitations. Ensure Phase 4 can query exactly one completed eligible observation per submission and its non-dismissed mistakes without duplicating SQL semantics. Phase 4 adds reports and protected API endpoints and must reuse these invariants rather than define another analysis identity. No deployment or paid operation is authorized by this specification.
