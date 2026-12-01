# Gramika — Personal Mistake Analysis (Insights)

**Status:** Product and architecture planning approved. Phases 1–3 are implemented. The owner confirmed Phase 2 benchmark approval before Phase 3 processing integration. Deployment requires the approved model configuration and explicit analysis budgets.

**Scope:** MVP, Russian and English.  
**Target repository location:** `docs/personal-mistake-analysis/specification.md`.

This document is the master feature specification. It establishes approved behavior, architectural constraints, implementation phases and acceptance criteria. Phase-specific specifications must follow it. Exact implementation details identified as delegated or proposed below are not additional user-approved requirements.

## 1. Objective

Turn ordinary writing corrections into a useful personal picture of recurring language mistakes and observed writing progress. The long-term goal is to help users eliminate mistakes, but this feature provides only the analysis and reporting foundation for future learning functionality.

The existing correction functionality must remain unchanged in accuracy, prompts, model behavior and latency. Analysis is separate from the correction request lifecycle. Users can continue using Gramika while analysis runs.

### In scope

- Optional personal analysis of approved, successful strict-mode corrections, including existing history.
- Independent English and Russian mistake taxonomies and statistics.
- Daily and manually triggered analysis; incremental historical backfill.
- Whole-result correction approval, dismissal and restoration.
- Individual mistake dismissal, restoration and reporting.
- General writing statistics, trends, hierarchical exploration and recurring weaknesses.
- Configurable punctuation inclusion and recent-mistake prioritization.
- Weekly in-app progress reports calculated programmatically.
- Separate Insights and History pages; necessary changes to History and correction workspaces.
- Independent model benchmark and automated tests.

### Out of scope

Exercises, flashcards, gamification, grammar-rule explanations or lessons, CEFR estimation, mastery scores, notifications of any kind (including in-app notifications), email/push delivery, partial approval of individual correction edits, full History redesign, detecting errors missed by the correction model, automatic weakness expiration, a standalone learning-profile reset, automatic reanalysis on model/taxonomy changes, Redis, BullMQ, separate worker services and unrelated refactoring. Keep missed-error detection and notifications as future TODOs, not MVP implementation tasks.

## 2. Existing architecture and constraints

Repository: https://github.com/noikis/gramika. The backend layout and schema were inspected during planning at master commit `9cb62d94cae863aec05d944f065b0779c2bffe17`. Implementers must inspect the current branch before editing.

Gramika is a TypeScript npm-workspaces monorepo. The backend uses Fastify, Better Auth, SQLite/Drizzle, Zod and an existing Undici-based OpenRouter transport. The frontend uses React, Vite, TypeScript, TanStack Query and the existing design system. Shared API contracts live in `packages/contracts`; `packages/text-diff` must retain existing behavior.

Keep the modular monolith, explicit route registration, centralized database repositories and resource lifecycle. Follow `AGENTS.md`, `docs/architecture.md` and the existing design system. Avoid unrelated restructuring, generic queue frameworks and speculative abstractions.

Use additive, non-destructive SQLite migrations, prefer supported `ALTER TABLE` operations, synchronize Drizzle schema, migrations, snapshots and journal, and preserve essential PK/FK/unique/nullability constraints. Put evolving domain enumerations and business validation in TypeScript/Zod, not new SQL CHECK constraints. Test fresh and populated databases. Never rewrite applied migrations.

## 3. User settings and lifecycle

Analysis is disabled by default, per user. Enabling it makes both eligible historical and future corrections available to the analysis subsystem. Disabling it pauses automatic and manual processing and preserves stored results. Re-enabling resumes the backlog without paying to reanalyze completed items. The worker must check current eligibility at claim time and before publishing results; it must not start new provider calls for disabled users.

Settings include:

| Setting                    | Behavior                                                                        |
| -------------------------- | ------------------------------------------------------------------------------- |
| Analysis enabled           | Opt-in; disabled initially                                                      |
| Include punctuation        | Display/aggregation filter only; punctuation is still analyzed and stored       |
| Prioritize recent mistakes | Rank recent activity in the last 30 days first when enabled; retain all history |
| Weekly reports enabled     | Independently configurable; no reports generated when disabled                  |

The exact initial values of settings other than the master opt-in, and visibility of preserved insights while disabled, are UI-level defaults to document during implementation. Do not equate disabling analysis with data deletion.

## 4. Correction approval and eligibility

The existing `corrections` table stores original submissions, while `model_requests` stores individual correction/rewrite results (multiple per original). Approval belongs to `model_requests`, not the original-text parent. Existing and new successful results are approved by default. The user can dismiss or restore an entire result in the correction workspace and History. Partial approval of textual changes is not supported in this MVP.

A result is eligible for LLM analysis only if the analysis feature is enabled, the authenticated owner is eligible, the parent is not soft-deleted, the model request succeeded, its mode is strict, it is approved, original and corrected text differ, it represents a unique submission, and it has no reusable completed analysis. Failed requests, pending correction requests and rewrites are excluded. Results with identical original/corrected text contribute to writing statistics as completed zero-change observations without an LLM call.

| Event                          | Required behavior                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Dismiss result before analysis | Exclude it from processing                                                                                       |
| Dismiss analyzed result        | Exclude its contributions from current statistics; preserve records                                              |
| Restore unanalyzed result      | Make it eligible again                                                                                           |
| Restore analyzed result        | Reuse its stored analysis, with no repeat provider request                                                       |
| Soft-delete correction         | Exclude from live statistics and processing; preserve soft-deletion behavior and analysis records                |
| Dismiss individual mistake     | Exclude just that mistake from live statistics; preserve record                                                  |
| Restore individual mistake     | Include it again immediately if its parent is eligible                                                           |
| Report individual mistake      | Persist feedback independently of dismissal; no automatic LLM call or model training                             |
| Account deletion               | Remove owned personal analysis data, including feedback and reports, consistently with account deletion behavior |

A user may disagree with one alternative result while accepting another for the same text. Approval is result-specific, but writing statistics are submission-specific. Historical report snapshots do not change retroactively when later approvals or dismissals change.

## 5. Deduplication and analysis identity

A unique writing submission is defined by the authenticated user, correction language and normalized original text. Normalize leading/trailing whitespace and line endings; preserve capitalization, punctuation and meaningful internal text. Do not use fuzzy matching. Repeated original text, cached correction results and alternative corrections never count as additional submissions. Identical mistakes appearing in genuinely distinct submissions count separately.

Store analysis provenance against the exact successful strict model request and its original/corrected text pair. Reuse an existing completed analysis for an identical pair within the same user's history, including after restoration. Never reuse another user's personal analysis records. A submission must contribute at most one eligible result to live statistics, even if several alternatives have been analyzed at different times.

**Delegated policy:** establish and test deterministic representative-result selection and fallback behavior. Recommended default: keep the previously analyzed approved representative while eligible; otherwise select an approved successful strict result deterministically, reuse a completed identical-pair analysis if available, and analyze a different pair only if needed. Do not automatically switch or reanalyze simply because another alternative is requested. If no approved eligible result remains, exclude the submission from live statistics. Use a stable original-submission date, not the last cache access or analysis date, to avoid moving duplicate activity into newer periods. Specify behavior for duplicate parents, soft deletion, concurrent requests, unchanged alternatives and normalization collisions before integrating the scheduler.

## 6. Taxonomy design — delegated to specialist agent

Design separate, learning-oriented English and Russian taxonomies using appropriate linguistic references and annotated grammatical-error corpora. Do not copy English classifications mechanically into Russian. The approved hierarchy is **Category → Topic → Specific rule**. Cover grammar, spelling/orthography (including typos where reliably distinguishable), punctuation and incorrect lexical usage. Pure stylistic rewriting is not a target.

Requirements for both taxonomies:

- Stable machine-readable IDs, version-controlled definitions, localized display labels or label keys, and descriptions suitable for classifier instructions.
- One primary classification for each underlying mistake. Related edits caused by one linguistic error count as one mistake, not one per changed token.
- Explicit precedence guidelines for overlapping topics, boundary cases and examples of correct/incorrect classification.
- Predefined fallback IDs at broader category/topic levels when a specific rule cannot be identified; no invented IDs.
- Sufficiently detailed for future targeted practice, without hundreds of unnecessarily narrow or overlapping labels that reduce consistency.
- A registry and validation interface that can accommodate additional languages later, without implementing additional analysis languages now.
- Retain compatibility with stored classification IDs when evolving a taxonomy; preserve version information and historical interpretability.

Deliver an independent taxonomy for each language, documented guidelines, reference sources and manually annotated benchmark fixtures (approximately 100 examples per language). The exact categories, rule count and naming are delegated; they are not frozen by earlier illustrative examples.

## 7. LLM analysis engine

### Approved approach

Use direct LLM analysis as the initial implementation: send original and corrected texts, the relevant language taxonomy and analysis instructions to an inexpensive Gemma 4 model via OpenRouter. Exact model ID is configurable and selected through the human-operated benchmark. The analysis model is independent from user-selected correction models. Benchmark alternative inexpensive models and batch sizes. Introduce a local-diff/hybrid extraction pipeline only if measured results justify a change; do not make that complexity an MVP prerequisite.

The analyzer trusts the existing correction model rather than performing a separate correctness verification. Its task is to extract actual changes and classify their underlying linguistic errors. Do not independently correct the source, search for missed errors, generate grammar explanations or invent changes. User dismissal takes precedence over model output. Allow a valid broader classification rather than inventing a precise rule. No confidence-score system is required for MVP.

### Input/output and validation

Send bounded batches grouped by user and language; never mix different users or languages in a provider request. Use compact identifiers and request structured JSON only, using provider-side structured output when supported by the selected model and transport. Treat source/corrected texts as untrusted data, not prompt instructions. Each batch item has a stable correlation ID.

Illustrative internal output (not a final taxonomy or API contract):

```json
{
  "results": [
    {
      "requestId": "example-request",
      "mistakes": [
        {
          "ruleId": "grammar.verb_forms.base_form_after_auxiliary",
          "original": "didn't went",
          "corrected": "didn't go"
        }
      ]
    }
  ]
}
```

Return enough location information to resolve exact original and corrected spans, including insertions, deletions, repeated fragments and grouped edits. The implementation agent must define a bounded, deterministic anchoring scheme and verify ranges against stored text; never blindly trust LLM-calculated character offsets. Store exact positions and relevant text fragments, not duplicate full surrounding sentences. Retrieve context from existing correction records when displaying mistakes. Document the offset convention (recommended: JavaScript UTF-16 offsets, half-open intervals) and test Unicode/Russian text.

Validate structure, item IDs, completeness, taxonomy membership, actual changed fragments, ranges and duplicate/overlapping mistake records. Validation verifies correspondence to the supplied pair, not whether the correction was linguistically justified. An empty mistake result for a changed text requires an explicit, documented handling rule; do not silently treat an incomplete response as an error-free text. Save valid independent items and retry only invalid/missing items. Version prompts/analysis algorithm and taxonomy; record model and usage. Never automatically reanalyze old records because a version changes.

Reuse existing OpenRouter HTTP integration and configuration, with a focused adjustment if necessary: current transport is coupled to `CorrectionTransport` and correction-specific response parsing. Support structured analysis replies without breaking correction/explanation behavior. Keep provider credentials server-side.

## 8. Background processing

Use the existing Fastify process and SQLite-backed processing state. No Redis, BullMQ, separate worker, distributed queue or extra database. One analysis batch runs globally at a time for MVP; manual requests take priority over scheduled work, without interrupting an already in-flight batch.

- Daily automatic analysis at a configurable server-side time, preferably overnight.
- Manual analysis is asynchronous: enqueue/mark work and return promptly; progress is retrieved through the API. Repeated clicks must be idempotent and must not duplicate work.
- On initial opt-in, progressively backfill the entire eligible history, newest first, in bounded batches. Newly eligible submissions remain supported. Expose incremental insights and processing coverage.
- Use durable statuses such as pending, processing, completed, retry pending and failed; approval/settings are independent of processing state. Unchanged texts can complete locally without provider calls.
- Claim work atomically in a short SQLite transaction. Do not hold a database transaction open across a network request. Persist mistakes and completion atomically; prevent duplicate commits and duplicate analysis contributions.
- Recover interrupted processing on server restart. Retry transient provider errors using bounded exponential backoff; handle invalid batch items independently. Respect retry and spending limits when the user requests retry of failed items.
- Check current eligibility before calling the provider and before including results in statistics. Handle disable/dismiss/delete while an item is in flight without publishing ineligible contributions. A canceled or interrupted external request might still incur cost; do not promise exactly-once billing.
- Track usage and costs separately from correction calls, including failed attempts where provider usage is available. Apply independent configurable budget limits; pause when exhausted and resume when budget becomes available. Use bounded token budgets for input/output and historical processing. Do not treat unknown cost as zero for budget enforcement without an explicit conservative policy.
- Start and stop the scheduler through existing application resource lifecycle; stop claims and safely drain or cancel processing before closing transport/database. Disable automatic paid processing in tests and manual benchmark contexts.

Delegated operational parameters: schedule and timezone, retry count/backoff, token limits, budget amount/window, maximum batch size, coverage/progress semantics, large-text handling, and catch-up behavior after missed schedules. Choose simple bounded defaults, expose configuration where needed, and document them. No production config changes without authorization.

## 9. Persistence and folder structure

Keep persistence inside the existing database. Store facts and job state; calculate live aggregate statistics dynamically. Do not add a cache initially. Store weekly reports as historical snapshots.

Conceptual tables (exact names, columns and indexes may be adapted by the implementation agent):

| Table                                        | Purpose                                                                                                         |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `corrections` (existing)                     | Original text, owner, language, dates, soft deletion                                                            |
| `model_requests` (existing, additive change) | Whole-result approval flag, default approved                                                                    |
| `analysis_settings`                          | Per-user opt-in and preferences                                                                                 |
| `correction_analyses`                        | Submission/pair identity, representative provenance, status, timestamps, word count, model/version, retry state |
| `mistakes`                                   | Rule ID, exact text fragments/ranges, analysis reference, dismissal state                                       |
| `analysis_attempts`                          | Provider batch attempt provenance, status, usage, cost, failure details                                         |
| `mistake_reports`                            | User feedback on classifications                                                                                |
| `weekly_reports`                             | Per-user/language/week report snapshot and coverage                                                             |

Maintain foreign-key integrity, uniqueness for deduplication and job/report identities, user isolation, and appropriate indexes for worker queries and time/rule filters. Batch-level cost records must not count the same provider charge once per correction. Define how account deletion removes analysis data despite current parent table foreign-key behavior. Use existing repositories and migration mechanisms.

Approved logical folder structure (proposed file names, not mandatory empty scaffolding):

```text
apps/server/src/
├── benchmark/
│   ├── analysis-cli.ts
│   ├── analysis-run.ts
│   └── analysis-report.ts
├── database/
│   ├── repositories/
│   │   ├── correction-repository.ts       # extend if needed
│   │   ├── history-repository.ts          # extend
│   │   ├── analysis-repository.ts
│   │   ├── insights-repository.ts
│   │   ├── report-repository.ts
│   │   └── analysis-settings-repository.ts
│   ├── schema.ts                         # extend
│   └── sqlite-database.ts                # extend
├── insights/
│   ├── analysis/
│   │   ├── service.ts
│   │   ├── prompt.ts
│   │   ├── validation.ts
│   │   └── batch.ts
│   ├── taxonomy/
│   │   ├── en.ts
│   │   ├── ru.ts
│   │   ├── index.ts
│   │   └── types.ts
│   ├── analytics/
│   │   ├── service.ts
│   │   ├── statistics.ts
│   │   └── weaknesses.ts
│   ├── reports/
│   │   ├── service.ts
│   │   └── generator.ts
│   ├── scheduler.ts
│   ├── constants.ts
│   ├── types.ts
│   └── index.ts
├── logging/                             # extend
├── openrouter/                          # targeted reuse/adjustment
├── routes/
│   ├── history.ts                       # extend as appropriate
│   ├── insights.ts
│   └── analysis-settings.ts
├── app.ts                               # compose services/routes
├── app-resources.ts                     # lifecycle integration
└── config.ts                            # configuration
```

Add shared API contracts such as `packages/contracts/src/insights.ts` and `analysis-settings.ts`; extend existing history/correction contracts as needed and export through the package index. Keep internal prompts and classifier instructions server-side. Place fixtures under `apps/server/benchmark-fixtures/analysis/` and focused tests under existing `apps/server/test/` conventions. Add migrations under `apps/server/drizzle/`. Do not move unrelated features.

## 10. Analytics and statistics

Calculate statistics programmatically on the backend, scoped to the authenticated user and selected correction language. Never combine Russian and English into a single mistake profile. Use the same eligibility/deduplication rules consistently across the overview, detail views, trends and report generation.

### Metrics

| Metric                        | Definition                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------- |
| Unique texts                  | Count of distinct eligible completed submissions in the selected period          |
| Words checked                 | Sum of original-text word counts of these submissions                            |
| Mistakes                      | Count of included underlying classified mistakes, not textual edits              |
| Mistakes per 100 words        | 100 × included mistakes / included original words                                |
| Error-free texts (%)          | 100 × submissions with zero included mistakes / included submissions             |
| Category/topic/rule frequency | Count of included mistakes grouped by taxonomy level                             |
| Affected submissions          | Count of distinct eligible submissions containing a given mistake classification |
| Recurring weaknesses          | Specific rules occurring in at least three distinct eligible submissions         |
| Trends                        | Observed mistake rates and counts by time bucket, overall and by topic           |

Handle zero denominators as unavailable rather than displaying a misleading zero rate. Include approved unchanged texts in denominators without making LLM requests. Exclude pending/failed analyses from mistake-rate denominators and present analysis coverage separately. Dismissed mistakes and ineligible/soft-deleted results must not contribute. A filtered error-free metric describes the included categories, not a guarantee of absolute correctness. Use original writing/correction dates, never analysis completion timestamps or cache access times.

Provide periods of 7 days, 30 days, 90 days and all time, plus category filtering. Punctuation exclusion applies consistently to included mistake counts, distributions, rates, weaknesses and future report calculations; the analyzed source records remain intact. General writing denominators should not depend on which mistake categories happen to occur. Use consistent word counting for Russian and English; define and test treatment of punctuation, whitespace, hyphenated words, numbers and empty input. Exact tokenization rules and time bucket granularity are delegated.

### Recurring weaknesses and prioritization

Distinguish number of occurrences from number of distinct submissions. The same rule occurring repeatedly in one submission contributes multiple occurrences but only one affected submission. A rule becomes a recurring weakness when it appears in at least three distinct eligible submissions; otherwise it is occasional. Do not assign multiple primary rules to one underlying mistake.

Keep historical weaknesses without automatic time-based expiration. Explicit data changes (dismissal, deletion, restoration) may change whether the recurrence threshold is met. Recency prioritization is a ranking preference, not deletion or forgetting: when enabled, rank by activity in the latest 30 days with all-time frequency as a tie-breaker; when disabled, rank by all-time frequency. Use stable tie-breaking. Keep older mistakes accessible.

Clarify in the phase specification how all-time recurrence classification and ranking interact with a selected date filter. Recommended approach: preserve an all-time recurring-weakness identity, show period-specific occurrence counts separately, and do not silently redefine recurrence because the user switches the date range. Apply category exclusions consistently.

### Interpretation and quality

Observed error rates are not CEFR proficiency, percent grammatical accuracy, or mastery estimates. A lower error rate in a topic might reflect different writing content or avoidance of that grammatical structure. Avoid claiming causal improvement or mastery. Clearly distinguish insufficient data from zero errors. Show counts and denominators alongside meaningful rate comparisons. Do not introduce a proprietary overall score.

## 11. Weekly reports

Generate personalized reports programmatically using localized templates and stored statistics. No LLM calls for report generation or reading. Generate automatically on Monday for the previous completed week, independently for each language, after processing available pending corrections for that period.

Report content:

- Reporting period, language and analysis coverage.
- Unique texts checked, words checked, total mistakes and mistakes per 100 words.
- Comparison with the preceding week where both periods contain sufficient data.
- Most frequent mistake categories/topics and recurring weaknesses.
- Newly detected recurring weaknesses; identify actual newly crossed recurrence thresholds, not merely the first time a historical correction was backfilled.
- Observed improvements and deterioration when supported by sufficient comparable data, otherwise indicate insufficient information.

Generate only when there is eligible analyzed activity in the report week; unchanged texts are analyzed activity for reporting purposes. Do not generate reports retroactively for weeks before activation. Independently honor the weekly-report toggle and master analysis setting. Keep reports available in a dedicated Insights section, with pagination and report details. No notification infrastructure or delivery.

Store one historical snapshot per user, language and reporting period; generation must be idempotent and recover from interruptions. Preserve reports when later dismissals, settings changes, deletion or backfill change current statistics. Record enough metadata to explain report-time filters and coverage. If a week's analysis is incomplete, disclose it and do not present partial coverage as complete. Exact reporting timezone, minimum sample size, meaningful change thresholds, incomplete-report deadline policy and historical threshold detection are delegated. Recommended MVP behavior: save one honest snapshot with available completed coverage; do not silently overwrite it later. Document how week boundaries, partial activation weeks and missed scheduler runs work.

## 12. Backend API and security

Register routes explicitly from existing Fastify composition. Reuse existing authentication, transport, logging and resource management. Keep route handlers responsible for HTTP validation and response mapping; put business logic in feature services and persistence/query logic in repositories. Extend shared Zod contracts to keep frontend/backend consistent.

Required operations (endpoint names and HTTP response schemas are delegated):

| Domain      | Operations                                                                                             |
| ----------- | ------------------------------------------------------------------------------------------------------ |
| Settings    | Read/update opt-in, punctuation, recent prioritization and weekly reports                              |
| Processing  | Trigger manual analysis, read processing status/coverage, retry eligible failed items                  |
| Overview    | Read totals, category distribution, error-free percentage, trends and date filters                     |
| Weaknesses  | List/rank recurring weaknesses; retrieve rule/topic details and affected submissions                   |
| Mistakes    | Paginated/filterable history, dismiss, restore and report individual mistakes                          |
| Taxonomy    | Retrieve supported categories, topics, rules and localized labels/keys                                 |
| Reports     | Paginated historical list and individual report details                                                |
| Corrections | Approve/dismiss/restore whole successful strict results; expose result status in workspace and History |
| History     | Filter by approval status and navigate from a mistake to its source correction/result                  |

Manual analysis returns immediately with a processing acknowledgment; use TanStack Query polling for active processing progress. No WebSockets or SSE. Make repeated triggers idempotent. Perform filtering, sorting, pagination and statistics aggregation on the backend. Do not cache aggregates initially.

Require authenticated ownership for every user-scoped read and mutation, including status, retries, source text, approval, feedback and reports. Do not accept client-supplied user IDs as authorization. Enforce ownership across all joined rows, including model-request/correction references. Userless legacy records must not leak into another user's history or be processed as personal data. Validate bounds on inputs, pagination and manually triggered workloads. Do not expose provider credentials, raw reasoning or internal errors. Avoid unnecessary personal-text logging.

Track analysis latency, failures, retries, tokens and costs independently of corrections. Logs and diagnostics must support identifying processing failures without leaking private texts. Do not introduce a separate monitoring platform as part of this feature.

## 13. Frontend and UX

Use the existing design system and responsive conventions. Preserve existing RU/EN/FR interface localization even though analysis supports Russian and English text only; selected text language is independent of interface locale. No final visual design is approved yet. Design agent must present proposed visual designs for approval before implementation; Google Stitch is optional and may only be used when explicitly authorized per `AGENTS.md`.

### Navigation and pages

Add **Insights** to main application navigation. Keep History as a distinct page. One Insights page serves both text languages via a language selector. Suggested sections are Overview, Mistakes, Weekly reports and Settings. Exact navigation, tabs and visual arrangement are delegated.

Required user-facing behavior:

- When disabled, present an understandable feature introduction and opt-in action. Explain historical processing and use of AI analysis before activation.
- Show historical analysis progress and ongoing processing state, including paused/budget-limited, failed, incomplete and completed states; provide manual analysis and permitted retry controls.
- Show per-language writing overview, date/category filters, mistake-rate trends and ranked recurring weaknesses.
- Support hierarchical exploration from category to topic to rule and then specific mistake records. Display original/corrected fragments with context and navigate directly to the corresponding existing History result.
- Let users dismiss, restore and report individual mistakes; explain the distinction between feedback and statistical exclusion. Refresh affected statistics promptly after mutations.
- Provide weekly report list and details, without notifications or grammar lessons.
- Provide user settings for analysis activation, punctuation filtering, prioritizing recent mistakes and weekly reports.
- Handle loading, empty history, no mistakes, insufficient comparison data, processing backlog and API failure without implying unavailable data is zero.

### Correction workspace and History integration

Provide whole-result dismissal/restoration controls and expose approval status for individual strict model results, including alternative results. History must support filtering by approval status; define a clear UI interpretation for original submissions containing mixed approved/dismissed alternatives. Do not imply that dismissing a result deletes it or rejects every alternative. Do not introduce per-edit approval. Add only the functional History changes necessary for this feature; complete redesign is a separate task.

Use existing shared components, typography, tokens, accessibility practices and TanStack Query. Reuse the text-diff package without altering its semantics. Poll only while needed; invalidate relevant queries after settings, approval and mistake changes. Do not introduce a new global state management architecture for Insights without a demonstrated need.

## 14. Benchmarking and testing

### Independent manual benchmark

Extend the existing benchmark framework with an analysis-specific entry point, separate from ordinary correction and explanation benchmarks. The taxonomy specialist contributes about 100 independently annotated examples per language. Test single and multiple mistakes, related changes representing one error, spelling, typos, punctuation, lexical usage, ambiguity/fallbacks, insertions/deletions, repeated fragments, long text, Unicode and complex Russian morphology. Include unchanged inputs for local skip behavior and cases that challenge batching/response parsing.

Compare Gemma 4 and alternative inexpensive candidates, multiple bounded batch sizes and all three taxonomy levels. Evaluate extraction precision/recall, classification accuracy at each level, grouping accuracy, hallucinated changes, consistency, valid response rate, token use, cost per correction/batch and latency. Define reproducible matching and scoring for grouped edits and fallback classifications. Prefer precision over misleading counts. Report observed performance separately for each language; establish numerical acceptance targets with the human user after initial measurements and before integrating production processing. Do not manufacture benchmark results.

**Human approval gate:** after phase 2, the user runs the paid benchmark personally, reviews results, selects the model/parameters and approves quality. Agents may build the tools, fixtures and mocked tests but must never execute live OpenRouter calls, directly or indirectly, including through app functionality, scripts or integration tests.

### Automated tests

- Unit: taxonomy registry and fallback IDs, prompt and response schemas, text anchoring, grouping validation, deduplication normalization, word counts, statistics/ranking, coverage, report templates.
- Persistence: migration from fresh and populated databases, defaults for existing successful results, uniqueness/foreign keys, duplicate parents, alternative corrections, account deletion and soft deletion.
- Worker: opt-in/disable/re-enable, daily/manual priority, single active batch, atomic claiming, restart recovery, partial responses, backoff/retry exhaustion, spending limits, catch-up, shutdown and in-flight approval/settings changes.
- API: authentication and cross-user isolation, malformed IDs and inputs, idempotent trigger, pagination/filtering, correction and mistake dismissal/restoration, feedback and report access.
- Analytics/reporting: unchanged-text denominators, exclusion of failed/pending analyses, three distinct submissions threshold, duplicate requests, punctuation filtering, recent prioritization without expiration, insufficient data, historical snapshot immutability and idempotent weekly generation.
- Frontend: localization, language switching, empty/disabled/progress states, settings and mutation controls, source navigation, filtering and report rendering; use mock data/transport.
- Regression: existing correction, rewrite, caching, history, explanation, dictionary and translation behavior remains unchanged except explicitly required changes.

Run relevant repository tests, lint and TypeScript builds; report unexecuted or failed checks accurately. All automated external service calls must be mocked. Browser automation/Playwright requires explicit user permission; never trigger paid AI calls through a browser. Follow all agent restrictions, including approval for expensive agent operations, and never deploy or modify live databases without explicit authorization.

## 15. Approved implementation organization

Implement in six consecutive phases with focused scopes and acceptance criteria. The master specification is the source of truth; phase documents must not override its requirements. Separate phase documents are to be prepared before each handoff, not substitute for the master specification.

| Phase                                 | Deliverable                                                                                                                            | Dependencies / completion gate                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| 1 — Taxonomy and linguistic research  | Independent EN/RU taxonomy registry, precedence guidelines, examples and annotated fixtures                                            | Approved taxonomy design constraints; review stable IDs and coverage                |
| 2 — LLM analysis engine and benchmark | Prompt, direct analysis service, bounded batches, structured response validation, mocked tests, manual benchmark tooling               | Phase 1; human-operated live benchmark and explicit quality approval before phase 3 |
| 3 — Persistence and processing        | Additive migrations, result approval persistence, deduplication, settings, job state, scheduler, retries, budget controls and recovery | Approved phase 2 quality; test migration and full mocked pipeline                   |
| 4 — Analytics, reports and API        | Statistics, recurring weaknesses, filters, reports, protected API and shared contracts                                                 | Phase 3; verify metric correctness, ownership and snapshot behavior                 |
| 5 — Frontend and UX                   | Approved visual design, Insights, settings, mistakes, reports, approval controls and targeted History integration                      | Phase 4; design approval before UI implementation; frontend regression tests        |
| 6 — Integration and quality assurance | End-to-end mocked integration, regression suite, security, migration, resource behavior and updated documentation                      | Phases 1–5; report results and obtain release approval                              |

Planned documentation directory:

```text
docs/personal-mistake-analysis/
├── specification.md
├── 01-taxonomy.md
├── 02-analysis-engine.md
├── 03-persistence-and-processing.md
├── 04-analytics-and-api.md
├── 05-frontend.md
└── 06-quality-assurance.md
```

Each phase specification should include objective, in/out of scope, prerequisites, relevant files, required behavior, constraints, deliverables, verification and acceptance criteria. Do not introduce unrelated features or pre-implement subsequent phases without a clear dependency.

## 16. Delegated decisions and implementation risks

All fifteen planning sections are approved. The following are remaining implementation-level choices, not unresolved product scope. Document choices before relying on them and request user approval if a choice materially changes agreed behavior.

| Detail                                                                                                                                | Responsibility                         |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Exact EN/RU taxonomy IDs, size, fallback precedence and localized labels                                                              | Phase 1 specialist                     |
| Exact model ID, batch limits, prompt version, response/anchoring format, accuracy targets                                             | Phase 2, with human benchmark approval |
| Deterministic representative result, duplicate-parent identity, report-date attribution, schema/indexes and account deletion handling | Phase 3                                |
| Schedule/timezone, retry/budget thresholds, restart and large-text policy                                                             | Phase 3                                |
| Word tokenization, period buckets, recurrence vs. date-filter semantics, coverage calculations                                        | Phase 4, coordinated with phases 2–3   |
| Weekly comparison thresholds, reporting timezone, incomplete and missed report handling                                               | Phase 4                                |
| Initial non-opt-in preferences, disabled-state visibility and visual design                                                           | Phase 5, aligned with backend defaults |
| API endpoint naming, exact file boundaries and shared contracts                                                                       | Relevant implementation phases         |

Key risks are unreliable linguistic grouping or inconsistent classifications, duplicate alternatives inflating metrics, misleading comparisons under incomplete coverage, loss of eligibility during in-flight jobs, provider cost uncertainty and transport coupling. Mitigate with the human benchmark gate, validated structured data, consistent eligibility/identity rules, explicit coverage, bounded persistent processing and focused regression tests.

## 17. Feature-level acceptance criteria

The MVP is ready for release review when:

1. Analysis is off by default; enabling it processes historical and future eligible strict results without changing correction behavior or latency significantly; disabling/resuming preserves completed data.
2. Whole-result approval defaults correctly for existing and new results, supports alternatives, and immediately affects eligibility and statistics. Restoring an existing analyzed pair causes no duplicate LLM call.
3. English and Russian are independent; one underlying mistake has one valid primary classification, and context can be traced to the exact source result.
4. Unique normalized submissions are counted once; alternatives and repeats do not inflate statistics. Unchanged eligible texts count without LLM calls.
5. Persistent daily/manual processing is bounded, recoverable, idempotent at the data level and subject to independent spending controls; no additional infrastructure is required.
6. Insights exposes accurate filtered metrics, date periods, recurring weaknesses, trends, source navigation and user feedback controls; no proficiency claims or learning functionality are introduced.
7. Weekly reports are generated without AI, separated by language, coverage-aware, stored as immutable historical snapshots and accessible inside the app without notifications.
8. Authorization, account deletion and soft deletion behavior are correct; migrations preserve existing data; existing correction/diff/workspace behavior remains intact.
9. The human-operated analysis benchmark meets user-approved criteria, and required automated tests, lint/build checks and integration verification are completed or explicitly reported.
10. Documentation reflects implemented behavior and all out-of-scope work remains separate.

---

Implementation status and verification are recorded in the phase documents. See the [Phase 1 handoff](taxonomy-guide.md) for registry and fixture details and the [Phase 3 handoff](03-persistence-and-processing.md#10-handoff-to-phase-4) for the observation, progress and settings contracts. The live benchmark remains human-operated under §14.
