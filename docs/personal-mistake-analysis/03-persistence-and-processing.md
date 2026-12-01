# Phase 3 — Persistence, correction approval and background processing

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Implemented. The owner confirmed benchmark approval. Runtime activation requires the approved engine configuration and explicit spending limits.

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

- [x] Fastify and SQLite own the scheduler, claims and storage. Verification uses mocked provider calls.
- [x] The additive migration preserves existing data and keeps Drizzle metadata synchronized.
- [x] The durable worker processes eligible unique results, recovers expired claims and exposes progress.
- [x] Approval, dismissal, restoration and settings are covered before, during and after analysis.
- [x] Cost, retry, scheduling and large-text policies are documented and tested.
- [x] Phase 3 and migration checks pass. The full regression results and unrelated failures are recorded below.

## 10. Handoff to Phase 4

### Storage and account lifecycle

Migration [0011_analysis-persistence.sql](../../apps/server/drizzle/0011_analysis-persistence.sql) adds `model_requests.analysis_approved` with a true default and a virtual normalized-original column on `corrections`. Both changes use SQLite `ALTER TABLE ... ADD`. The migration creates analysis tables, supporting indexes and triggers, then verifies foreign-key integrity. The Drizzle journal and snapshot advance to 0011. Existing correction results, cache lookup, history and explanation tables retain their existing fields and behavior.

- `analysis_settings` persists per-user preferences. `analysis_activations` stores each enabled interval as UTC epoch milliseconds, inclusive at the start and exclusive at the end. A null end represents the current activation.
- `analysis_submissions` stores a stable correction anchor, original writing date, current representative request and its exact-pair analysis. `correction_analyses` records the pair's provenance, job status, retries and engine versions. `mistakes` stores rule IDs, exact UTF-16 half-open spans and dismissal.
- `analysis_scopes` keeps a cursor, manual flag and fair scheduling position per owner and language. The correction-success trigger adds a small durable marker for previously opted-in scopes. Discovery reads up to 64 history rows and 64 dirty markers per turn. Scope, date, correction-result and normalized equality indexes support the scan and lookups.
- `analysis_attempts` records one anonymous ledger entry per claimed batch. `analysis_attempt_items` links the attempt to the exact representative requests dispatched and their analysis jobs. The active-attempt unique index allows one open claim across database connections.
- Better Auth account deletion uses the existing authenticated `POST /api/auth/delete-user` route. A database trigger removes legacy history and explanation records under the existing foreign keys. Settings, activation intervals, observations, mistakes and attempt associations cascade in the same statement. The remaining batch ledger contains model and cost metadata without user or request IDs. Feedback and weekly reports need additive Phase 4 tables with the same deletion behavior.

### Identity and observation contract

Submission identity uses owner, language and binary equality on the normalized original. Normalization converts CRLF and lone CR to LF and trims ECMAScript whitespace from the two ends. A generated-column index makes exact matching independent of hashing. Group identity and its date are anchored to the earliest matching correction by `createdAt` and correction ID at discovery, including soft-deleted duplicates. The anchor stays stable after dismissal, cache use, processing or representative replacement. Ordering assumes ordinary app writes use their original submission timestamp. Imported or backdated records added after discovery keep the established group date.

The current approved, owned, successful Strict result stays selected while eligible. When it drops out, the repository prefers an eligible alternative with a completed exact-pair analysis, then parent creation time, parent ID, request start time and request ID. Restoring a result leaves a still-eligible replacement selected. It can reuse any completed analysis for its exact original and corrected strings within the same owner's language and submission. Exact-pair lookup compares both strings and serializes inserts with SQLite writes. Pair provenance identifies the initial exact source, and attempt items identify the eligible request used for each dispatch. Anchors and mistake dismissal follow the exact pair across identical copies. The observation identifies the current eligible parent and request for navigation. An unchanged pair completes locally with zero mistakes.

Use the following internal interfaces with the authenticated owner and a language:

- `SqliteDatabase.analysisSettings.get/update/activations` reads and applies partial preference updates and exposes the activation timeline. Defaults are analysis off, punctuation included, recency prioritization on and weekly reports off. Apply reporting eligibility to the activation intervals. A reactivation opens a new interval and preserves historical observations. Phase 4 defines the reporting behavior for partial weeks that overlap an interval.
- `SqliteDatabase.insights.getApproval/setApproval` accepts owned, successful Strict results under live parents. `setMistakeDismissed` changes the owned mistake independently of its result's approval. History soft deletion reconciles the known representative in the same transaction.
- `SqliteDatabase.insights.completedObservations(scope, { from?, to? })` returns the one current completed eligible observation per submission, with its active mistakes and exact text pair. Dates use the stable writing timestamp and a half-open range. Phase 4 keeps eligible completed observations readable after opt-out and shares the selected-result boundary with slimmer aggregate and exploration queries.
- `createAppResources(...).analysisProcessing` exposes a settings and processing service in Phase 4. Manual work still uses the scoped Phase 3 queue and requires opt-in. Progress counts unique eligible writing submissions, including unmaterialized history. `pending` includes `retryPending`, and completed includes unchanged and reused work. `processing` and `failed` are separate states. Coverage counts remain available while disabled. Worker state is `disabled`, `ready`, `paused-budget` or `paused-configuration`. See the [Phase 4 API](phase-4-handoff.md#processing-and-settings) for acknowledgment and status contracts.

Word count is reproducible from the exact observation original. Choose the shared EN/RU word tokenization in Phase 4 before storing or aggregating counts. Resolve stored rules with the observation's language and taxonomy version. Use completed observations as the denominator for mistake statistics, with pending and failed work represented in coverage. Phase 4 also owns public endpoints, shared contracts, reporting snapshots and mistake feedback.

### Worker and operating configuration

The scheduler runs in Fastify. It catches up the latest daily slot in UTC, then records that slot durably. A restart in the same slot resumes unfinished work. New or newly eligible history enters the next daily pass or an accepted manual run. Due retries can run between daily passes. The worker takes one batch per turn, spreads turns across owner/language scopes by their least recently served position and gives manual work up to three consecutive turns before a scheduled scope with work gets a turn. Inactive polling runs every 15 seconds. The worker yields for 25 ms between productive turns.

| Environment setting | Default and behavior |
| --- | --- |
| `INSIGHTS_PROCESSING_ENABLED` | Off. Set to `true` only with the approved engine configuration, limits and existing OpenRouter configuration. The application requires an explicit injected analysis transport to run the scheduler in tests. |
| `INSIGHTS_ANALYSIS_CONFIGURATION` | Required JSON object with the approved `model`. Supports the Phase 2 `limits`, `timeoutMs`, `providers`, `responseFormat`, `promptVersion` and `taxonomyVersion`. The owner supplies the approved values at deployment. Values omitted from this object use the Phase 2 defaults, including eight items, 24,576 request bytes, 32,768 estimated total tokens and 4,096 maximum output tokens. |
| `INSIGHTS_DAILY_UTC` | `02:00` UTC, a configurable low-traffic default. |
| `INSIGHTS_DAILY_BUDGET_USD` | Required positive USD cap across analysis batches, reset at UTC midnight. |
| `INSIGHTS_MAX_CALL_USD` | Required positive USD reservation per call, at most the daily cap. Use a conservative amount for the approved model route and input/output limits. Both price fields accept up to six decimal places. |
| `INSIGHTS_MAX_ATTEMPTS` | 3 automatic attempts per pair under the ordinary retry policy. Lowering the cap moves queued automatic retries that have reached it to failed. |
| `INSIGHTS_MANUAL_RETRIES` | 1 additional attempt per pair for retryable failures after automatic exhaustion. Repeated triggers share this allowance. |
| `INSIGHTS_RETRY_BASE_SECONDS` | 300 seconds, doubling after each failed attempt up to 24 hours. |
| `INSIGHTS_CONFIGURATION_REVISION` | Optional revision string. Change it after correcting a provider rejection caused by credentials or external routing when engine parameters stay the same. A change to the validated engine parameters also clears the gate for that configuration. |

Phase 2 enforces the request limits and exact spans. Configuration must fit the taxonomy, prompt and smallest possible pair for both languages. Oversize pairs receive a permanent issue and can be seen as failed work. A provider HTTP 413 marks the affected batch as oversized and leaves other work eligible. Other permanent provider rejections pause dispatch for that configuration to avoid repeating costly failures. Once the configuration key changes, the affected pairs can dispatch a recovery attempt even at the automatic cap and with manual retries disabled. The rejected call stays in the spending ledger, and recovery still checks the current budget and eligibility. The scheduler retries transient provider failures and invalid or missing items under the ordinary retry policy. Claim and dispatch both enforce the current automatic attempt limit, retry deadline, and manual allowance. Changed texts that fit are grouped by owner and language.

A batch reserves the configured charge before dispatch. The ledger counts the provider-reported cost once, including billed failures, and rounds known charges up to USD millionths for the budget comparison. Unknown cost retains the full reservation for the dispatch day. Attempts demonstrably canceled before transport release the reservation. After interruption the scheduler waits for the lease to expire before recovering. Dispatch renews the lease for the engine timeout plus 15 seconds. A late outcome can settle an interrupted charge once, while the stale claim cannot write insights. Actual upstream fees can exceed an operator's estimate, and a crash can lose a billed provider response.

Fastify shutdown stops claiming, aborts the in-flight analysis and gives the worker up to one second to stop waiting for the result. Resources close after the worker settles the claim or leaves it for lease recovery. Valid independently returned pairs can be retained after an opt-out, dismissal or soft deletion. The current eligibility query controls visibility. A physically deleted account cannot regain records from an in-flight reply.

### Verification

The Phase 3 tests use temporary SQLite databases, deterministic clocks, the actual Better Auth deletion path and an injected Phase 2 transport. They exercise migration compatibility, paged discovery, identity, atomic rollback, retries, expiry, partial output, fair scheduling, spending and shutdown. Drizzle generation confirms that the current schema matches the migration snapshot. See [analysis-persistence.test.ts](../../apps/server/test/analysis-persistence.test.ts) and [repository-migrations.test.ts](../../apps/server/test/repository-migrations.test.ts).

All 23 focused Phase 3 and repository migration checks passed. SQLite query plans used the new normalized-original, history cursor and dirty-scope indexes. Both workspaces passed lint and build, and the web suite passed 86 tests. The full server suite passed 445 of 450 checks. The model-preference reset and missing-static-asset assertions also failed on clean local master `931b07b`. Three unchanged text-diff report tests failed during Windows file replacement. Isolated report tests reproduced `EPERM` while renaming temporary JSON or Markdown files.
