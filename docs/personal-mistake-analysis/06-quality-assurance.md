# Phase 6 — Integration, quality assurance and release readiness

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Approved phase scope; implementation not started.  
**Repository location:** `docs/personal-mistake-analysis/06-quality-assurance.md`  
**Dependencies:** [Master specification](specification.md) and completed Phases [1](01-taxonomy.md), [2](02-analysis-engine.md), [3](03-persistence-and-processing.md), [4](04-analytics-and-api.md) and [5](05-frontend.md), including human benchmark and visual approvals.

## 1. Objective

Verify the integrated Personal Mistake Analysis feature against the approved product and architectural requirements. Identify and fix scoped defects, check security and data integrity, validate resource and processing behavior, and update documentation to reflect the actual implementation. Deliver evidence for a human release decision, not an automatic production deployment.

Read `AGENTS.md`, the master specification and all phase handoffs. Review actual changed files and current repository tests. The specification is the approved feature scope; code and tests describe implemented behavior, but a deviation from the specification is not automatically acceptable. Do not silently relax requirements to make tests pass. Report material deviations to the owner.

## 2. Boundaries and safety constraints

- Never initiate a live OpenRouter request as an agent, directly or indirectly, including through scheduled jobs, benchmarks, UI testing or integration tests. The human owner alone executes paid benchmarks. Do not use real private correction history as fixtures or start processing a real populated user database. Use temporary databases, synthetic fixtures and mocked providers; explicitly disable automatic paid processing in test and benchmark environments.
- Obtain explicit permission for Playwright/browser automation and expensive agent operations according to `AGENTS.md`. Permission to design a UI or run normal tests does not authorize paid inference or browser automation. If permission is unavailable, state which checks remain unexecuted.
- Do not deploy, migrate a live database, change production configuration or credentials, or add services. Do not rewrite applied migrations. Keep SQLite and the existing modular monolith; no Redis, BullMQ or separate worker.
- Preserve correction/rewrite/explanation prompts and existing functionality, including text-diff behavior. No feature expansion into exercises, flashcards, notifications, gamification, CEFR/mastery scoring, lessons, partial approval, full History redesign, missed-error detection, automatic weakness expiration or model/taxonomy-triggered reanalysis.

## 3. Verify phase handoffs and approval gates

Before testing, collect implementation evidence from each phase:

| Phase             | Evidence required                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 — Taxonomy      | EN/RU taxonomy IDs and versions, precedence guidelines, fallback semantics, sources and annotation/coverage report for about 100 examples per language              |
| 2 — Engine        | Analyzer contract, versions, anchor semantics, batch limits, manual benchmark commands and scoring, human-executed results and approved quality/model/parameters    |
| 3 — Persistence   | Migration and schema IDs, representative/deduplication policy, dates, eligibility, scheduler, retries, budget and shutdown configuration, account deletion behavior |
| 4 — Analytics/API | Actual endpoint contracts, metric definitions, report schedule/timezone/threshold policy, coverage and immutable snapshot behavior, authorization tests             |
| 5 — Frontend      | Approved visual design, localization and routes, mocked UI tests, source navigation and query invalidation/polling behavior                                         |

Confirm that the benchmark approval applies to the actual model, prompt, taxonomy and meaningful batch parameters used by the implemented engine. If a material change invalidates that evidence, request a new human-operated benchmark and approval. Do not substitute mocked scores for live model quality evidence. Confirm final visual implementation matches the approved design; identify deviations requiring human review. Missing approval is a release blocker, not a reason to run a paid benchmark or silently approve a design yourself.

## 4. End-to-end mocked integration scenarios

Use a temporary SQLite database initialized through actual application migrations, deterministic time, authenticated synthetic accounts, the actual Fastify app and repositories, real analytics/report logic and mocked analysis transport/service as appropriate. Where feasible, exercise the HTTP contracts used by the frontend. Cover normal paths and failure/race paths; add tests only where existing tests do not provide equivalent evidence. Keep tests repeatable and independent of real external services.

### Scenario A — opt-in, historical backfill and unique submissions

1. Seed one account with EN and RU strict successful history, unchanged texts, rewrites, failed/pending correction requests, exact duplicates, normalized duplicate originals, alternatives and soft-deleted results. Seed a second account with overlapping texts and a userless legacy row.
2. Verify analysis is off initially. Daily scheduling and manual trigger must not send provider requests for disabled users. Existing correction workflow remains available.
3. Opt in. Trigger processing; verify manual acknowledgment is prompt, eligible historical backlog is newest-first and incrementally visible, and batches never mix owners or languages. Verify unchanged results complete locally without provider calls. Userless, rejected and ineligible rows never enter the pipeline.
4. Return deterministic mock structured results, including grouped edits and fallback classifications. Confirm durable completion, anchored mistakes, correct coverage and exactly one contribution per unique submission. Other account data remains isolated.
5. Request/reuse alternatives and duplicate texts. Verify no inflated counts, no unnecessary analysis, and stable submission dates despite cache reuse. Disable/re-enable; verify completed pairs are reused and only eligible remaining work resumes.

### Scenario B — approval, dismissal and representative changes

1. Dismiss an entire strict result before analysis; verify no provider call for that result. If another approved alternative exists, verify the documented deterministic replacement policy, with one contribution maximum.
2. Analyze a selected result, then dismiss it. Confirm History still contains the result, live analytics exclude its contribution, and records are retained. Restore it and verify reuse if selected, with no repeat call for a completed pair. Test restoring an alternative while another representative remains eligible.
3. Dismiss/restore an individual analyzed mistake. Verify counts, recurrence and rates update immediately without changing the result's approval or issuing an LLM request.
4. Report a mistake without dismissing it. Verify persisted independent feedback, unchanged statistics and no provider calls. Reported feedback is not an implicit correction or training operation.
5. Soft-delete the source and verify exclusion from processing/live metrics and safe source navigation. Retain analysis records consistent with the soft-delete policy; account deletion must remove owned analysis data including feedback/reports. Check mixed alternatives and duplicate parent records.

### Scenario C — independent analytics expectations

Use synthetic gold data with explicitly computed totals, not an assertion that the API equals a second invocation of the same implementation. For example, seed three completed distinct English submissions with 50, 30 and 20 words, where A contains two mistakes of rule R and one punctuation error, B contains one R and C is unchanged. Add ineligible duplicate/rewrite/dismissed/pending/failed rows. Expect three included texts, 100 original words, four included mistakes, rate 4 per 100 words, and error-free fraction 1/3. Rule R has three occurrences in two texts and is occasional. With punctuation excluded, expect three included mistakes, unchanged denominators and rate 3. Add a fourth distinct eligible submission containing R and verify the recurrence threshold crosses three affected texts. Verify dismissal/restoration can reverse that threshold.

Test all 7/30/90-day/all-time period boundaries, category filters, no data, zero denominators, observed zero errors, fallback labels and taxonomy version resolution. Verify recency prioritization uses the last 30 days and stable tie-breaks without erasing old weaknesses. Test distinct affected texts vs. raw occurrences, period counts vs. all-time recurrence, incomplete coverage and language separation. Verify dates reflect original submission chronology rather than analysis completion or cache access. No metric implies CEFR, proficiency, mastery or proof of error-free writing.

### Scenario D — weekly report generation and immutable snapshots

Use a deterministic clock and the actual report timezone policy. Seed two comparable weeks of completed activity plus incomplete and low-sample cases; include an unchanged observation, late historical analysis and a rule crossing the recurrence threshold. Run the scheduled report generation for the previous completed week, after bounded available analysis processing. Verify one snapshot per owner/language/week, correct localized template payload and comparison semantics, meaningful new-weakness detection (not mistaken historical backfill), correct filter/coverage metadata and no LLM call during generation or reads.

Test Monday boundary, first activation, reactivation, disabled settings, a week with no activity, incomplete/no completed data, previous rate zero, small sample, missed schedule and repeated execution/restart. Compare snapshot payload before and after a later dismissal/restoration, settings change, soft deletion and backfill; it must remain unchanged. Reports are accessible in Insights without notifications, email, push or unread-notification infrastructure. Account deletion must remove reports.

### Scenario E — failures, recovery and budget

Mock timeout, provider capacity/unavailable response, malformed JSON, unknown taxonomy ID, hallucinated range, missing/duplicate result IDs, empty changed result and mixed valid/invalid batch items. Confirm valid independent results are persisted, only failed eligible items are retried, no partial invalid mistake records become completed, and retry exhaustion is visible. Verify backoff prevents tight loops and manual retry cannot bypass limits.

Simulate process interruption after claim, after a mock provider request starts, and around atomic persistence. Reopen the temporary database with normal recovery; verify stale claims cannot overwrite completed results and repeated processing cannot duplicate contributions. Model external costs honestly: no claim of exactly-once billing; usage charged once per recorded provider batch, including known failed-attempt usage and unknown-cost policy. Test configured budget exhaustion, restart and reset/resume, oversize texts, and fairness/bounded backlog processing.

Race opt-out, dismissal and deletion against an in-flight batch. Ensure no newly ineligible provider work begins, no ineligible contribution is published, valid reusable work is preserved according to policy, and incurred cost is recorded. Exercise graceful shutdown: stop scheduling/claiming, drain/abort within bounds, then close transport/database; no use of closed resources. Verify normal correction routes remain responsive with an analysis request waiting on mock transport.

## 5. Security and privacy review

Test authenticated ownership for every Insights, settings, progress, retry, mistake, report, approval and source-navigation operation. Include unauthenticated requests, user A attempting user B's IDs, foreign nested model request IDs, mismatched source/correction ownership, deleted and userless legacy rows, manipulated query parameters and oversized input. Reject invalid IDs, unsupported languages/versions and unsafe pagination/filter values. Never authorize from client-supplied user IDs or a repository's optional owner argument that could accidentally become unscoped.

Ensure raw LLM output, prompts, credentials, private correction text and other users' data do not leak through logs, errors, analytics payloads, benchmark artifacts or UI cache across auth changes. Treat original/corrected text as untrusted prompt data; verify the model request cannot change system instructions or create unsupported classifications, and returned content is safely rendered as text rather than executable markup. Confirm provider calls remain server-side. Inspect all code paths that can trigger paid analysis; opt-in, eligibility, idempotency, budgets and manual retry bounds must be enforced by the backend, not UI-only controls.

Verify account deletion removes analysis data through the supported account lifecycle without breaking foreign keys or leaving orphaned private records. Confirm disabled analysis pauses processing rather than deleting records, and historical snapshot retention does not override account deletion. Use existing authorization, logging and security conventions; do not expand into unrelated platform security refactoring.

## 6. Database and migration verification

- Test migration from an empty database and a synthetic database populated with realistic old-version rows, including authenticated users, correction/rewrite history, model requests, cached results, explanations and soft-deleted history. Use the supported migration pipeline. Preserve IDs, texts, dates, existing relationships and default approval semantics.
- Verify Drizzle schema, migrations, snapshots and journal are synchronized and earlier migrations are unmodified. Inspect any table reconstruction: it must be justified by SQLite limitations and preserve all data/constraints/indexes. Prefer additive changes and supported `ALTER TABLE`.
- Verify foreign-key integrity, uniqueness for normalized identities/analysis and report keys, correct use of nullability, and TypeScript/Zod validation of evolving enums. Check migration rerun/reopen behavior and application startup against migrated databases.
- Review worker and aggregate queries for unnecessary full-history materialization, unbounded pagination, missing owner predicates or accidental repeated cost joins. Inspect query plans on representative synthetic datasets where useful. Document measured results and conditions, not invented production scale claims.

## 7. Resource, performance and operational behavior

Gramika runs as a small modular monolith. Do not introduce infrastructure to make a benchmark look better. Check with bounded synthetic workloads and mocked provider latency that correction requests are not blocked by analysis; no SQLite transaction spans a network await, no uncontrolled parallel provider calls, and no unbounded retry or polling loop. Verify global single-batch analysis, bounded input/output and backlog processing, manual priority/fairness, schedule catch-up, and budget-respecting work after restart.

Compare relevant baseline and integrated local behavior under the same test conditions when practical (correction latency with mock transport, SQLite queries, analysis batch progress, memory/resource growth). Distinguish measured local mock performance from production inference latency/cost. Report test size, environment and limitations. Do not invent numerical performance gates beyond the approved benchmark thresholds. Fix demonstrable regressions with focused changes; larger architectural changes require owner approval.

Verify separate analysis diagnostics for attempts, failures, retries, latency, usage and costs, including unknown costs. Review configuration defaults, timezone/schedule, limits and failure messages for safe behavior; no paid work before opt-in. Ensure operational documentation explains how to pause, resume and diagnose the feature without disabling unrelated correction functionality.

## 8. Frontend and regression verification

Use existing test conventions and mocked API fixtures. Where human permission for browser automation exists, verify desktop/mobile layouts, supported themes and EN/RU/FR interface locales against the approved design. Otherwise use component tests and document any unverified visual/browser checks. Test long labels, Cyrillic/Unicode text, keyboard navigation, focus, contrast and readable charts. Confirm Insights and History are independent pages, language selector does not alter correction workspace, and UI supports disabled/empty/loading/active/backfill/paused/failed/insufficient-data states without false zero metrics.

Verify opt-in/settings, manual and retry controls, bounded polling, query invalidation, auth-account cache isolation, hierarchy and exact source result navigation, independent mistake actions, whole-result approval and mixed alternative filtering, report list/details and immutable snapshots. No paid call is permitted through frontend testing. Test existing workflows: authentication, English and Russian correction, strict and gentle-rewrite modes, model selection, history/search/delete, alternative/cached results, text-diff, explanations, dictionary, translation and speech. Do not redesign History or alter unrelated features while fixing Insights regressions.

## 9. Required repository checks

Inspect current `package.json` scripts and `AGENTS.md`; execute applicable existing safe commands from the repository root, using mocked external providers and temporary databases. Expected commands from planning snapshot:

```bash
npm test -w apps/server
npm run lint -w apps/server
npm run build:ts -w apps/server
npm test -w apps/web
npm run lint -w apps/web
npm run build -w apps/web
```

Run relevant shared-package checks if provided. Confirm no command can initiate live paid requests before running it. Do not execute live benchmark commands. Record each command, exit result and meaningful failure/skip reason. Fix in-scope failures and rerun affected checks; do not delete, weaken or skip valid regressions to obtain green tests. Report pre-existing failures separately with evidence when distinguishable. Use only approved tooling; no unnecessary separate audit agents or expensive operations.

## 10. Documentation and release handoff

Update relevant repository documentation to reflect implemented behavior, not aspirational plans. Include architecture and actual folder layout, migrations/schema conventions, endpoint/contracts reference, scheduler configuration and timezone, retry/budget/cost semantics, progress and known limitations, taxonomy versioning/precedence, word-count/date/filter/recurrence definitions, report generation and immutable snapshots, and safe human-only manual benchmark instructions. Update `.env.example` with non-secret configuration placeholders/default descriptions as appropriate; never insert real credentials or change production config. Preserve existing `AGENTS.md` restrictions. Record implementation decisions delegated by the master specification and any approved deviations. Keep future TODOs (including notifications, missed-error detection and other excluded learning work) explicitly out of current feature scope.

Deliver a concise release-readiness report with:

- Tested commit/branch, summary of changed files and migrations, phase handoff evidence and human benchmark/design approval references.
- Acceptance matrix mapping master §17 criteria to concrete tests, observations and pass/fail/unverified status. Include security, ownership, deduplication, coverage, snapshot and recovery evidence.
- Commands/results, environment and performance observations, known limitations, unresolved issues and severity. Distinguish mock results from human-measured live benchmark results.
- Configuration/migration/backup considerations for a later human-authorized deployment. Provide safe operational notes, not an executed deployment. Do not promise rollback of a database migration without a tested recovery path; document backup/restore implications.

## 11. Final acceptance and release gates

- [ ] Master specification behavior verified end to end; no silent deviation or out-of-scope feature.
- [ ] Human-approved analysis benchmark and visual design correspond to implemented versions; no live provider call was initiated by agents.
- [ ] Existing and fresh migrations pass; owner isolation, data retention and account deletion are correct.
- [ ] Deduplication, result approval, individual feedback and language-specific statistics meet requirements; unchanged texts incur no analysis call; pending/failed data is not misrepresented.
- [ ] Daily/manual scheduler, recovery, partial failures, bounded retries, budgets and shutdown are verified; no Redis/BullMQ/worker service.
- [ ] Weekly reports are accurate, programmatic, coverage-aware, immutable and notification-free.
- [ ] UI and existing feature regressions verified with appropriate permissions/mocks; unverified checks clearly identified.
- [ ] Required tests/lint/build and documentation completed or accurately reported; no unresolved release-blocking defect or missing required approval.

If a blocking issue remains, mark the feature not release-ready, describe the evidence and required next action. Do not declare release-ready merely because the implementation exists. Human owner reviews the final report and decides whether to authorize deployment separately. No production modification is authorized by this phase.
