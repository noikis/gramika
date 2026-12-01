# Phase 4 — Analytics, weekly reports and backend API

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Implemented. See the [API handoff](phase-4-handoff.md) and [implementation verification](#implementation-verification).

**Repository location:** `docs/personal-mistake-analysis/04-analytics-and-api.md`  
**Dependencies:** [Master specification](specification.md), [Phase 1](01-taxonomy.md), [Phase 2](02-analysis-engine.md) with human quality approval, and completed [Phase 3](03-persistence-and-processing.md).

## 1. Objective

Turn the persisted analysis facts into accurate, explainable statistics and programmatically generated weekly reports. Expose all feature operations through authenticated Fastify endpoints and shared Zod contracts. Deliver a complete backend for Phase 5, with no dependency on LLM calls for querying statistics or generating reports.

Read `AGENTS.md`, `docs/architecture.md`, the master specification §§3–5 and 8–14, and all prior phase handoffs. Inspect the current repository. Reuse the approved Phase 3 identity, eligibility, provenance and lifecycle policies. Do not invent a parallel deduplication policy in the analytics layer.

Do not implement frontend design, grammar explanations, exercises, flashcards, notifications (including in-app notifications), CEFR or mastery scores, automatic weakness expiration or profile reset. No Redis, new monitoring platform or aggregate cache initially. Agents must never execute live OpenRouter requests, including by triggering analysis routes. Test with temporary databases and mocked transports; follow repository restrictions on browser automation and expensive agent operations.

## 2. Logical backend layout

```text
apps/server/src/
├── insights/
│   ├── analytics/
│   │   ├── service.ts
│   │   ├── statistics.ts
│   │   └── weaknesses.ts
│   ├── reports/
│   │   ├── service.ts
│   │   └── generator.ts
│   ├── scheduler.ts                  # extend weekly trigger
│   └── index.ts
├── database/
│   ├── repositories/
│   │   ├── insights-repository.ts
│   │   ├── report-repository.ts
│   │   ├── analysis-repository.ts    # reuse
│   │   ├── analysis-settings-repository.ts
│   │   └── history-repository.ts     # approval filtering/source lookup
│   └── schema.ts                     # additive feedback/report tables if needed
├── routes/
│   ├── insights.ts
│   ├── analysis-settings.ts
│   └── history.ts                    # targeted extensions
└── app.ts                            # explicit registration
packages/contracts/src/
├── insights.ts
├── analysis-settings.ts
├── history.ts                        # targeted extensions
├── correction.ts                     # targeted extensions if needed
└── index.ts
```

This layout describes responsibilities, not mandatory files. Follow existing route, repository and service conventions; avoid generic analytics abstractions. Any further migration must be additive, synchronize Drizzle metadata and preserve existing data. Evolving enum/business validation stays in TypeScript/Zod.

## 3. Shared analytical observation model

Define one reusable query/service boundary that returns the eligible observations used by overview, trends, weaknesses, mistake details and weekly reports. Scope all data to the authenticated user and selected correction language. A unique submission is defined by Phase 3 normalization and representative-result policy. Exactly one approved, successful, non-deleted strict representative may contribute per normalized original submission. Rewrites, dismissed model results, userless legacy rows and soft-deleted sources never contribute. Alternatives and cache hits cannot inflate counts. Preserve valid completed analysis if a user disables the feature; do not make a read operation resume processing.

Each completed observation must provide stable original-submission date, word count of the original text, exact selected model-result provenance and associated classified mistakes, excluding individually dismissed mistakes. Unchanged eligible texts are completed zero-change observations with no provider call. Pending, processing, failed or unresolved changed-text analyses are excluded from mistake-rate and error-free denominators. A historical completed but no longer selected result does not contribute. Preserve report snapshots separately.

Provide coverage independently from the metrics: eligible unique submissions and the completed/remaining breakdown from Phase 3. Use the same period/language scope for coverage and its statistics; distinguish global historical processing progress from period-specific coverage. No misleading zero rates when analysis is incomplete or there is no data.

## 4. Core statistics and algorithms

For each selected language and period, define `S` as the set of unique eligible completed observations, `W` as their sum of original word counts, and `M` as included underlying mistake records associated with `S` after user/category filters. Each grouped mistake counts once, regardless of changed words/spans. The backend calculates rather than storing these live aggregates.

| Metric                           | Definition                                                                                                    |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Unique texts                     | `count(S)`                                                                                                    |
| Words checked                    | `W`                                                                                                           |
| Mistakes                         | `count(M)`                                                                                                    |
| Mistakes per 100 words           | `100 * count(M) / W`, unavailable when `W = 0`                                                                |
| Error-free texts (%)             | `100 * count(observations in S with no included mistakes) / count(S)`, unavailable if `S` is empty            |
| Category/topic/rule distribution | Group `M` by canonical taxonomy hierarchy; each primary mistake contributes once to each appropriate ancestor |
| Affected texts for a rule/topic  | Count distinct submission identities containing at least one included mistake in that group                   |
| Recurring weakness               | Rule observed in at least 3 distinct eligible submissions, as defined below                                   |
| Trends                           | Consistent counts, words, rate and coverage per time bucket, overall and by topic                             |

Use a documented consistent word tokenizer suitable for English and Russian; coordinate with Phase 3 so persisted word counts and computed counts are identical. Define Unicode, apostrophes, hyphenated words, numbers, whitespace and punctuation behavior. A reasonable candidate is a tested Unicode-aware tokenizer or `Intl.Segmenter`, provided conventions are stable and compatible with the runtime. Count original words, not corrected words. Do not allow arbitrary rounding to affect ranking or change detection; round only for output/display. An observed rate is not percent grammatical accuracy and can exceed 100 mistakes per 100 words.

### Filtering and time semantics

Support 7, 30 and 90 days and all time, and mistake-category filters. Use stable original-submission dates, not analysis time or cache last-used time. Choose and document inclusive/exclusive boundaries (prefer `[start, end)`), timezone/date conventions, rolling-vs-calendar window and bucket granularity. Keep periods consistent between endpoints. Use stable ordering and pagination; do not double-count boundary timestamps. English and Russian remain completely separate statistics regardless of interface locale.

Punctuation is always analyzed and stored; the setting excludes punctuation from live included mistake counts, distributions, rates, weaknesses and future report calculations. Other category filters apply consistently to returned scoped metrics. Word and text denominators do not shrink merely because a category is absent from a text. Label the error-free metric as applying to included categories when filtered. Settings/filter changes cause no analysis jobs. Preserve access to excluded mistake records when appropriate to explore or restore them; make inclusion status explicit rather than presenting them as counted observations.

### Worked aggregate test case

For one user/language in a selected period, assume three eligible completed submissions A, B and C containing 50, 30 and 20 original words. A has two mistakes for rule R and one punctuation mistake; B has one R; C is unchanged. Add a duplicate of A, a rewrite, a failed analysis and a dismissed result; none are new included observations. With punctuation enabled, expect 3 texts, 100 words, 4 mistakes, 4 mistakes per 100 words, one of three texts error-free, R occurrences = 3 and R affected texts = 2 (not recurring). With punctuation disabled, expect 3 mistakes per 100 words, same denominators and R still occasional. Adding R in a genuinely distinct fourth eligible submission crosses the recurrence threshold. Include such independently calculable fixtures in tests.

## 5. Recurring weaknesses and prioritization

Count occurrences and distinct affected submissions separately. Repeating a rule five times in one essay is five occurrences but one affected submission. The recurrence threshold is three distinct eligible submissions with the same rule, not three textual edits or three alternative results. Use the canonical rule ID with historical taxonomy resolution; fallback classifications must be visibly broad, not mislabeled as precise rules. Decide and document how fallback IDs aggregate and whether they can qualify as recurring broad weaknesses without pretending to identify a specific rule. Do not silently drop valid stored fallback records.

There is no automatic expiration or decay of historical weaknesses. Explicit data changes may reduce the distinct eligible submission count below threshold. Recency prioritization is only a ranking preference: when enabled, rank by activity in the latest 30 days, then all-time frequency; when disabled, rank by all-time frequency. Use a deterministic tie-breaker, e.g. canonical ID. Keep old weaknesses accessible. Do not introduce a mastery score.

Recommended delegated date-filter semantics: classify recurrence using the full eligible history and report period-specific counts separately; make the distinction explicit in API fields and UI guidance. Do not silently redefine a recurring weakness when a user changes date range. Apply category/punctuation filters consistently. Document the ranking scope with selected periods, the exact 30-day cutoff and whether affected text counts or occurrences break ties. Validate with fixtures where older and recent rankings differ.

A reduction in mistake rate is an observed writing trend, not proof of mastery. Provide counts/word denominators alongside topic rates. Missing data, zero observed mistakes and unobserved grammatical constructions are different; do not estimate CEFR or infer ability from avoidance of a topic.

## 6. Mistake exploration and feedback

Return paginated, owner-scoped mistake records with classification, source language, stable date, exact original/corrected spans, dismissal state and source correction/model-request IDs. Use taxonomy labels or label keys, including historic taxonomy versions. Retrieve context from existing source text, not an independently generated explanation or duplicated full sentence. Handle insertions/deletions and multiple spans. Do not expose dismissed/soft-deleted or foreign source data through a stale ID. Define explicit behavior for viewing saved dismissed mistakes and restoring them; dismissal affects only the selected mistake, not its siblings or the correction's approval.

Persist reporting separately from dismissal. A report is user feedback that the mistake/classification is incorrect. It causes no LLM call, correction rewrite or automatic model training; reporting alone does not exclude it from statistics. Choose a minimal feedback contract (reason optional if useful) and idempotency policy, validate ownership and input size, and do not implement a moderation dashboard in this MVP. Dismiss/restore must be idempotent and reflect immediately in subsequent live aggregate reads. Historical snapshots remain unchanged.

## 7. Weekly reports

Generate programmatically using the shared analytics algorithms and localized templates; no LLM for generation, wording or reading. Generate automatically on Monday for the previous completed week, independently per user/language, after processing available pending work for that period. Honor both the master opt-in and separate weekly-report setting. Generate only for weeks with eligible completed activity, including unchanged observations. No retroactive reports for weeks before activation; no report for an empty week. Do not create any notification badge, inbox, message, email or push delivery as part of this phase.

### Snapshot contents

- User/language, reporting period, generated timestamp, filter preferences and coverage at generation, report schema/version if needed.
- Unique completed texts, words, total mistakes and mistakes per 100 words.
- Previous-week comparison where both samples are adequate; store counts and denominators supporting the comparison.
- Most frequent categories/topics, recurring weaknesses and newly detected recurring weaknesses.
- Observed increases/decreases where meaningful and comparable; explicit insufficient-data or incomplete-coverage state otherwise.

Store one immutable historical snapshot per user/language/week using a unique identity and idempotent insert. Do not overwrite it after later dismissals, restoration, settings changes, deletion or backfill. Account deletion still removes the user's reports. Prefer structured snapshot data plus localization/template keys, rather than a hardcoded English prose document, so Phase 5 can render RU/EN/FR interface locales while preserving the original statistics and semantic claims. Version the snapshot format if required for readability of older reports.

### Generation and comparison policy

Choose and document week boundaries/timezone, partial activation week behavior, minimum comparison word/text sample, meaningful change thresholds, incomplete coverage cutoff and missed schedule recovery. Coordinate with Phase 3 scheduling and activation metadata. Recommended MVP behavior: after bounded processing of available weekly work, store one honest snapshot with available completed coverage if there is analyzed activity. Include counts of missing analyses; do not block forever or silently rewrite an issued report when backfill completes. If no completed activity exists, distinguish it from no eligible activity and document whether a later catch-up can create the first report. Do not create reports retroactively before opt-in. The master spec leaves exact thresholds delegated; select simple documented defaults, not arbitrary proficiency claims.

Calculate comparisons from unrounded rates using the same category/filter policy for both weeks. If previous rate is zero, a relative percent increase is undefined; show absolute change or a no-comparison state rather than divide by zero. If either period lacks sufficient coverage/sample, avoid directional improvement claims. New recurring weaknesses should be attributable to crossing the threshold in actual submission chronology: derive threshold-crossing dates from distinct eligible submissions, and distinguish previously existing historical weaknesses newly visible because of backfill. Test late analysis of old texts and partial history. If coverage cannot support a reliable new-weakness statement, indicate uncertainty instead of inventing one.

## 8. Backend API contracts

Follow existing Fastify route registration, authentication, Zod/shared contracts, HTTP error formats and response conventions. Exact endpoint names and method conventions are delegated; the table below is an illustrative REST-style surface, not a requirement to duplicate existing routes. Keep route handlers thin: validate, authorize, call services, map errors. Avoid raw SQL or provider logic in route handlers. All user identity comes from the authenticated session, never a request-supplied owner ID. Missing authentication is a denial, not an unscoped repository query.

| Operation                 | Suggested route / behavior                                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Read/update settings      | `GET/PATCH /api/insights/settings` — all four preferences, partial updates, current processing behavior                               |
| Manual trigger            | `POST /api/insights/analysis` — immediate acknowledgment/status (e.g. accepted), idempotent, opt-in and budget aware                  |
| Progress                  | `GET /api/insights/analysis/status` — owned counts and states, language filter, coverage and safe retry information                   |
| Retry                     | `POST /api/insights/analysis/retry` — bounded eligible failed items, respects limits                                                  |
| Overview and trends       | `GET /api/insights/overview` — language, period, category, coverage, metrics/distribution/trend series; split endpoints if justified  |
| Weaknesses/details        | `GET /api/insights/weaknesses` — rank, occurrences, affected texts, classification path, recent/all-time counts and filters           |
| Taxonomy                  | `GET /api/insights/taxonomy` — supported language/version, labels or keys, hierarchy; not internal prompt instructions                |
| Mistakes                  | `GET /api/insights/mistakes` — bounded pagination, language/date/category/topic/rule/dismissed filters, context and source references |
| Mistake dismissal/restore | e.g. `PATCH /api/insights/mistakes/:id` with desired dismissal state                                                                  |
| Report a mistake          | e.g. `POST /api/insights/mistakes/:id/report` — independent feedback                                                                  |
| Weekly reports            | `GET /api/insights/reports` and detail route — owned paginated immutable snapshots, language scope                                    |
| Result approval           | Extend existing correction/history APIs to set desired approval of a specific successful strict `model_request`                       |
| History integration       | Extend existing list/search/detail contracts with result-level approval, approval filtering and exact source result navigation        |

Use shared request/response schemas and discriminated processing/error states. Ensure the UI can distinguish disabled, idle, processing, incomplete, budget-paused, failed and complete states, as well as insufficient-data metrics. Support meaningful date/rule details and historical version lookup without requiring the frontend to compute business rules. Validate and bound pagination, IDs, strings, language, dates, filters and manual trigger requests. Establish stable tie-breaks and documented pagination behavior for changing data. Provide bounded response sizes; avoid sending all correction history in an overview response.

No synchronous wait for analysis in manual endpoint, no WebSockets/SSE, no aggregate caching for MVP. Use polling-friendly status; Phase 5 polls only when needed. Implement all authorization checks across joins, not merely top-level record IDs. Never expose raw provider reasoning, credentials, private text in logs, internal errors or other owners' data. Userless legacy rows are not accessible as personal Insights. Keep existing API behavior except explicitly required additive extensions.

## 9. Verification and acceptance criteria

Use independently calculated test fixtures and temporary SQLite databases. Tests must cover:

- Metrics, zero denominators, unchanged observations, duplicates/alternatives, pending/failed/rewrite/dismissed/soft-deleted exclusions, punctuation toggle, date boundaries and English/Russian isolation.
- Canonical historical taxonomy resolution, grouping counts, distinct submission recurrence threshold, ranking ties, recency toggle, old weaknesses retained, category filters and period-specific vs all-time counts.
- Mistake dismissal/restore immediate aggregation changes, independent report feedback, source provenance and pagination.
- Weekly generation Monday/period boundaries, disabled preferences, no activity, partial activation, incomplete coverage, low sample, zero comparison baseline, historical backfill and threshold crossing, idempotent restart, immutable snapshots, account removal.
- API authentication, unauthorized and cross-user IDs (including joins and sources), invalid inputs, pagination bounds, manual/retry idempotency and budget behavior, sanitized errors and no provider calls during analytics/report reads or generation.
- Regression of existing correction/history/cache/explanation behavior and shared contracts. Verify actual query paths on representative synthetic data; no speculative performance layer.

Completion checklist:

- [x] One consistent, owner-scoped analytical observation definition underlies all endpoints and reports.
- [x] All approved metrics, time filters, hierarchy, recurrence and ranking behavior are implemented and independently tested.
- [x] Weekly reports are localized-template-ready immutable snapshots, coverage-aware and generated without AI/notifications.
- [x] Protected endpoints and shared Zod contracts support all frontend operations, including result approval and source navigation.
- [x] Feedback/reporting is independent of dismissal. This phase is backend-only.
- [x] Relevant server tests, lint, TypeScript build and regression checks pass, or failures are recorded below. Verification used mocked transports.

## 10. Handoff to Phase 5

Provide the endpoint/contract reference, representative API response examples for disabled/empty/processing/incomplete/normal/error states, taxonomy localization keys/version behavior, metric definitions, filters, stable date/word-count conventions, weekly report templates/snapshot schema, settings defaults and source-navigation IDs. Document approval filtering for mixed alternatives and how the frontend should invalidate/poll queries. Identify any unresolved visual/presentation choices without changing approved behavior. Supply test results and mock data suitable for frontend development; never require paid API calls for UI testing.

The [implementation handoff](phase-4-handoff.md) documents the API and delegated policies. The [synthetic responses](phase-4-mock-responses.json) can be used as frontend fixtures.

## Implementation verification

The 43 targeted Insights, taxonomy, Phase 3 worker, and SQLite migration checks passed. They include the 13 Phase 4 cases and a 384-submission fixture whose actual SQL plans used the scoped submission, normalized-original, and mistake indexes. Drizzle generation confirmed that the schema and migration snapshot agree. Both workspaces passed lint and build, and the web suite passed all 86 tests.

The full server suite passed 462 of 466 checks. The model-preference reset and missing-static-asset assertions are known baseline failures from [Phase 3 verification](03-persistence-and-processing.md#verification). Two existing text-diff benchmark report tests failed during temporary-file replacement on Windows with `EPERM`. All Insights and relevant History, correction, and explanation regressions passed. Provider interactions in verification used mocks.

After the compatibility and retry fixes, 50 targeted server tests passed, including three new regressions. Server lint and build passed. The full server suite passed 464 of 469 checks, with the two known baseline assertions and three existing text-diff benchmark test failures, including Windows `EPERM` errors.
