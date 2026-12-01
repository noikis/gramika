# Phase 5 — Frontend, Insights and user experience

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Functional scope approved; visual design not yet approved; implementation not started.  
**Repository location:** `docs/personal-mistake-analysis/05-frontend.md`  
**Dependencies:** [Master specification](specification.md), completed Phases [1](01-taxonomy.md)–[4](04-analytics-and-api.md), stable backend API contracts and mock data.

## 1. Objective

Deliver the user-facing Insights experience, including opt-in settings, personal writing statistics, mistake exploration and feedback, weekly reports and whole-result approval/dismissal in the correction workspace and History. Preserve Gramika's existing functionality and design language. Analysis is an additional capability, not a mandatory step before using the writing assistant.

The approved product requirements define _what_ the UI must do. They do not freeze its visual layout. A design review and explicit human approval are required before implementing the final UI. Do not treat illustrative mockups from the planning discussion as approved designs.

## 2. Scope and repository constraints

Read `AGENTS.md`, `docs/architecture.md`, `docs/DESIGN.md`, and master specification §§3–5, 10–14. Inspect current frontend structure and shared contracts before editing. The existing frontend uses React, Vite, TypeScript, TanStack Query, localized interface strings and shared UI components. Reuse its patterns and styling conventions, including light/dark mode where already supported. Avoid unrelated restructuring, a new UI framework, state architecture or component library. Reuse `packages/text-diff` unchanged; no changes to diff semantics, editor behavior, correction prompts, model selection or language-workspace behavior except the explicitly required result-approval controls.

The UI supports EN/RU correction-analysis languages, independent of RU/EN/FR interface locales. Do not add French text analysis. No exercises, flashcards, gamification, notifications, proficiency/mastery scores, grammar lessons/explanations, per-edit approval, learning-profile reset or full History redesign.

Do not invoke live OpenRouter calls, even while testing the application. Use mocked API responses/transport and synthetic fixtures. Playwright/browser automation requires explicit human permission under `AGENTS.md`; Google Stitch may only be used when explicitly authorized. Follow the existing approval requirements for expensive agent operations. Do not deploy or edit production settings.

## 3. Design deliverable and approval gate

Before implementation, prepare a compact design proposal aligned with the actual application shell and shared design system. Show mobile and desktop layouts in representative existing themes, not just an isolated generic dashboard. Include:

| Screen / state                | What the design must demonstrate                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Disabled / first use          | Opt-in explanation, privacy/cost-relevant historical AI analysis disclosure, no automatic activation               |
| Active overview               | Language selector, date/category filters, totals, coverage, trend and recurring weaknesses with sensible hierarchy |
| Historical backfill           | Incremental results and progress, manual trigger, incomplete/paused/failed states without blocking normal app use  |
| Mistake exploration           | Category → topic → rule drill-down, source context, individual dismissal/restore/report actions                    |
| Weekly reports                | List and report detail; comparison and insufficient-data states                                                    |
| Settings                      | Master opt-in, punctuation, recency prioritization and weekly reports                                              |
| Existing correction / History | Per-result approval, alternate results and approval filter with minimal targeted changes                           |

Use realistic synthetic data including long text, Cyrillic, many topics, no errors and incomplete coverage. Explain navigation and interaction decisions. Preserve the existing visual design system and application navigation. Avoid introducing ornamental badges, dashboard clutter, misleading progress colors or gratuitous gamification. Request explicit visual approval before building the selected design; record approved design references in the handoff. If user requests design revisions, resolve them before implementing the affected screens. Do not call Google Stitch or run browser automation merely because they might help; get required permission first.

## 4. Information architecture

Add **Insights** to the main application navigation. History and Insights remain separate pages: History answers “what did I write/check?” and Insights answers “what mistakes am I making repeatedly?”. Keep one Insights page with a correction-language selector (English/Russian); never merge the two profiles. The selected analysis language is independent of the interface locale and should not unintentionally switch or overwrite the user's existing correction workspace.

Suggested information architecture (exact tab/route structure delegated to approved design):

```text
Insights
├── Overview
│   ├── Writing statistics and coverage
│   ├── Observed mistake-rate trends
│   └── Recurring weaknesses
├── Mistakes
│   ├── Category / topic / rule navigation
│   ├── Filtered mistake list and source context
│   └── Dismiss / restore / report
├── Weekly reports
│   ├── Report list
│   └── Report detail
└── Settings
    ├── Analysis enabled
    ├── Include punctuation
    ├── Prioritize recent mistakes
    └── Weekly reports enabled
```

Support meaningful browser navigation/back behavior and existing route conventions. Persist only appropriate UI preferences according to existing patterns; server preferences and source results remain authoritative. Do not add a separate global state manager for Insights without a demonstrated need. Follow the current mobile navigation rather than crowding controls into a new toolbar.

## 5. Activation, preferences and processing UX

Analysis is disabled by default. When disabled, present an understandable feature introduction, an explicit activation control and a concise explanation that eligible existing and future strict corrections are analyzed using an AI model through the backend. No analysis trigger should occur simply by opening the page or changing interface language. Respect owner-scoped backend preferences.

Enable/disable and other preferences must use backend settings operations. Disabling pauses automatic/manual analysis and preserves stored results. Re-enabling resumes eligible backlog; no second charge for completed pairs. Decide during visual approval how previously stored insights are visible while disabled; never imply data was deleted. Coordinate defaults with Phase 4: only the master opt-in is fixed false initially; initial punctuation/recency/report preferences are delegated and must match backend behavior.

| Control                    | Expected behavior                                                                                     |
| -------------------------- | ----------------------------------------------------------------------------------------------------- |
| Enable analysis            | Explicit user opt-in; reveal processing state and eligible historical coverage                        |
| Disable analysis           | Stop scheduling new analysis, preserve stored records; show truthful state of in-flight work          |
| Include punctuation        | Filter display/aggregate results only, no reanalysis; explain stored data is retained                 |
| Prioritize recent mistakes | Reorder by latest 30-day activity according to backend ranking; older weaknesses remain available     |
| Weekly reports enabled     | Independently controls automatic reports; no notifications or deletion of saved reports               |
| Analyze now                | Asynchronous manual trigger with immediate acknowledgment, no blocking full-screen spinner            |
| Retry failed analysis      | Invoke bounded backend retry operation for eligible failures only; respect budget/status restrictions |

Display historical and active processing progress from backend state, not a synthetic timer or locally inferred completed count. Show language-specific and global progress only with clear scope. Indicate pending/processing/completed/failed/budget-paused/disabled or unavailable status, including incomplete coverage and a usable retry/error state. Already completed results should be available incrementally. The user can leave Insights or continue correcting text while work runs. Repeated clicks must not imply extra jobs; disable/relabel the action where appropriate and rely on backend idempotency.

## 6. Overview and analytics presentation

Consume Phase 4 metrics, do not implement a second analytics algorithm in the browser. Display unique texts, words checked, included mistakes, mistakes per 100 words, error-free text percentage, category/topic frequency, recurring weaknesses and observed trends. Support periods of 7, 30 and 90 days and all time, and mistake-category filters. Provide clear units and scope. All percentages/counts come from the backend using the same representative/deduplication and filtering policy.

- Display both occurrences and distinct affected submissions in weakness details; recurrence is backend-determined at three distinct submissions. Do not relabel an occasional mistake as recurring because it appears repeatedly within one text.
- Preserve all-time recurrence vs. period-specific counts according to the agreed backend policy. Recent prioritization changes ranking, not the historical data itself. Do not hide older weaknesses permanently.
- Keep word/text denominators stable under category filtering as specified by the backend. Clarify that “error-free” means no included detected mistakes in this sample, not that the text is proven correct.
- Missing denominator, insufficient data, pending analysis and true zero are distinct. Avoid misleading progress percentages, zero-valued placeholder charts or claims of improvement when there is no adequate comparison. Display coverage and relevant counts alongside rates.
- Trends describe observed mistakes per original words, not grammatical accuracy, CEFR or mastery. Avoid implying that using a grammatical construction less often proves the user has learned it.
- Ensure charts are responsive, accessible, usable without relying solely on color and have readable labels or a textual equivalent. Reuse existing UI/chart utilities if suitable; add dependencies only when justified and approved under repository rules.

## 7. Mistake exploration and individual feedback

Support hierarchical navigation from category to topic to rule and then concrete mistakes. Present the taxonomy labels (including broader fallback classifications and historical IDs) in the current interface locale. Preserve original and corrected snippets in their actual text language. Provide backend-supported filtering and pagination; do not download all user history to compute totals or sort/filter locally.

For each mistake, show enough surrounding source context to be meaningful, the underlying classification, date and source link. Use original/corrected spans resolved by the backend, including insertions, deletions and grouped edits. Do not duplicate or regenerate correction text with AI. Reuse existing diff presentation where practical without changing its semantics. Open the exact source correction and associated model result in the existing History/workspace flow, not merely an arbitrary alternative for the same original. Handle deleted/unavailable source links safely.

Provide independent actions:

- **Dismiss mistake:** excludes that individual mistake from live statistics, leaves the record recoverable and does not change result approval.
- **Restore mistake:** re-includes it if its parent is eligible; make dismissed items discoverable through an appropriate filter or view.
- **Report mistake:** sends independent feedback to Gramika; does not by itself dismiss the mistake, change the text or call an LLM. Follow the minimal backend feedback contract.

Explain the difference in concise localized UI copy. Refresh affected overview, distribution, weaknesses and detail queries after successful mutations. Do not imply historical weekly reports will be updated. Handle repeated clicks, network errors and failed mutations without presenting success before confirmation; if optimistic updates are used, roll them back and reconcile authoritative backend state.

## 8. Correction workspace and History changes

Approval is attached to each successful strict **model result**, not the original-text parent. Results are approved by default. Expose whole-result dismissal/restoration in the correction workspace and History, including alternative results. A dismissed result remains visible in History and can be restored. Do not imply that dismissal deletes the original text or automatically rejects other alternatives. Do not add approve/dismiss controls to individual changed words or support partial approval.

History should show approval state and filter by approval status. Follow the Phase 4 contract for submissions containing mixed approved/dismissed alternatives, and make the semantics explicit in the design. Keep status distinct from correction failure, rewrite mode, soft deletion and mistake-analysis progress. Provide accessible controls and clear action wording without disrupting the existing primary correction experience. Controls should target the exact model-request ID and must not trigger a new correction or analysis request except that restoring an unanalyzed result may make it eligible for later scheduled work. Restoring a completed pair does not cause reanalysis.

Make only necessary functional History changes. Full History redesign is separately scoped future work. Preserve existing search, delete, detail navigation, cached results, local language workspaces, result tabs, translation, dictionary, explanations and speech behavior. Refresh history/workspace state and Insights-related queries after successful approval mutations; ensure a dismissed representative does not leave stale displayed statistics.

## 9. Weekly report UI

Show a dedicated list and detail view for programmatically generated weekly reports, filtered by correction language and paginated via backend. Show reporting period, generated date if useful, coverage, writing statistics, previous-week comparison where available, top mistakes, recurring/new weaknesses and supported observed changes. Render structured snapshot data and localized templates without recalculating it from live statistics. Historical reports retain their original filters and figures after later dismissals or settings changes; label this where needed. Missing/partial comparison states should be comprehensible.

Reports are simply available in Insights. Do not add notification badges, notification center, email, push, unread-report tracking as notification infrastructure or weekly delivery automation beyond existing report generation. Users can disable future generation without deleting previous reports.

## 10. Frontend integration and localization

Inspect actual `apps/web/src/pages/`, `components/`, `hooks/`, `api/`, `i18n/`, shared UI and route composition. Suggested boundaries: Insights page and feature components, typed API client and TanStack Query hooks, targeted changes to existing history/correction components, and localized strings. Exact file names follow current repository patterns, not a mandatory directory tree. Use `packages/contracts` schemas/types rather than duplicating incompatible API models. Avoid hardcoded taxonomy names; obtain labels/keys and preserve historical fallback handling. Provide EN/RU/FR interface translations, including plurals, dates, number formatting, empty/error states, filters, settings, report templates and action accessibility labels.

Use query keys scoped by authenticated account, correction language, period and filters. Prevent previous-account data from persisting through auth changes; follow existing authenticated cache handling. Poll analysis status only while useful/active, with bounded intervals and cleanup when no longer needed, then refetch relevant results when work completes or status changes. Do not poll indefinitely on disabled/idle/budget-paused/terminal failure states. Use targeted invalidation after manual trigger, approval, dismissal/restoration, settings and feedback operations. Handle backend errors using current application patterns. Do not call OpenRouter directly from frontend, use WebSockets/SSE or add speculative caching infrastructure.

Support loading, empty history, no included mistakes, low sample, unavailable data, incomplete backfill, unsupported/failed item, budget pause, API failure and mobile narrow widths. Maintain keyboard navigation, focus management for sheets/dialogs, screen-reader labels, usable touch targets and appropriate contrast. Check long Russian labels and localized French strings; text and controls must not overflow.

## 11. Verification and acceptance criteria

Use existing frontend test conventions, mocked API fixtures and authorized local testing only. Cover language/locale independence, opt-in and settings round trips, processing states/manual trigger and bounded polling, query invalidation, disabled/empty/error states, hierarchy, filter/pagination, exact source navigation, mistake dismiss/restore/report, mixed approval alternatives and weekly snapshots. Test that pending data is not rendered as zero, archived reports are not recalculated, and no notification feature is present. Cover auth changes, regression of correction workspaces, history, diff, and other existing functionality. Browser automation requires explicit permission; if not granted, report the corresponding visual verification as unexecuted rather than claiming it passed. No live paid requests.

- [ ] Human visual approval obtained and documented before final UI implementation.
- [ ] Separate responsive Insights and History pages; EN/RU analysis and RU/EN/FR localization preserved.
- [ ] Opt-in, all settings, manual processing, progress and retries function with real contracts and mocked data.
- [ ] Overview, hierarchical mistakes, feedback and weekly reports meet approved behavior and show meaningful coverage/limitations.
- [ ] Whole-result approval works for alternative strict results; History filter works; no partial approval or full redesign.
- [ ] Existing feature behavior, shared components and diff semantics remain intact; no notification/learning additions.
- [ ] Relevant frontend/server tests, lint and builds pass or failures/skipped checks are accurately reported.

## 12. Handoff to Phase 6

Provide approved design references, route/component map, API/query key conventions, localization coverage, test fixtures and results, known visual limitations, backend contract adjustments (if any), and explicit list of deferred work. Document what was manually or automatically verified and with which mocks/permissions. Leave the feature ready for integrated verification, not automatically deployed. Phase 6 checks the full user journey and release gates.
