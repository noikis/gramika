# Phase 2 — LLM analysis engine and manual benchmark

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Implemented and verified locally with mocks. Human benchmark and quality approval pending.

**Repository location:** `docs/personal-mistake-analysis/02-analysis-engine.md`  
**Dependencies:** [specification.md](specification.md), completed [Phase 1](01-taxonomy.md), reviewed taxonomy registry and benchmark fixtures.

## 1. Objective and scope

Implement a standalone, directly testable LLM analysis engine that takes approved strict correction pairs and returns structured, validated, classified mistakes. Extend the existing manual benchmark infrastructure so the human owner can evaluate Gemma 4 and alternative inexpensive models independently of the correction benchmark. The engine is not responsible for database access, job scheduling, user-facing statistics or reporting. Those are later phases.

Follow `AGENTS.md` and `docs/architecture.md`. Inspect current code before editing. Do not change correction/explanation prompts, existing model behavior, text-diff semantics or unrelated features. Do not implement independent correction verification, missed-error detection, exercises, confidence scores or a hybrid extraction pipeline as an initial requirement.

**Agents must never initiate live OpenRouter requests**, directly or indirectly, including manual benchmarks, scripts, application routes and tests. Implement the benchmark for the human to run, and verify it using a mocked transport. Browser automation and expensive agent operations require the permissions specified in `AGENTS.md`.

## 2. Relevant repository locations

```text
apps/server/src/
├── correction/                   # existing; preserve behavior
├── explanation/                  # existing; preserve behavior
├── openrouter/                   # reuse transport and provider metadata
├── insights/
│   ├── taxonomy/                 # delivered by Phase 1
│   ├── analysis/
│   │   ├── service.ts
│   │   ├── prompt.ts
│   │   ├── validation.ts
│   │   └── batch.ts
│   ├── constants.ts
│   ├── types.ts
│   └── index.ts
└── benchmark/
    ├── analysis-cli.ts
    ├── analysis-run.ts
    └── analysis-report.ts
apps/server/benchmark-fixtures/analysis/
apps/server/test/
```

Names are approved logical boundaries, not instructions to create empty scaffolding. Inspect existing `benchmark`, transport types/response parsing, config, logging and mock transport patterns. Keep internal contracts server-side. Add npm scripts following existing conventions; no automatic benchmark execution on install, build, test or application startup.

## 3. Analysis engine contract

Provide a typed injectable service with a bounded batch input and independently validated output per item. The caller supplies stable correlation IDs, the original text, exact corrected text, language and model/taxonomy/prompt configuration. All items in a provider request belong to one user and one language; the processor will enforce ownership in Phase 3, and the engine must reject mixed groups when supplied grouping metadata. Do not expose identity or other private metadata to the provider when not needed. Keep user model preferences for corrections independent of the analysis model.

Initial approach: **direct LLM analysis**. Send both full texts for each item, compact language-specific taxonomy instructions and a structured response contract. Prefer an inexpensive Gemma 4 variant through OpenRouter. Exact model identifier, provider constraints and parameters are selected through the manual benchmark and recorded, not assumed from historical model names. Use configuration for the analysis model and limits. Compare a small number of inexpensive alternatives through the benchmark. A hybrid diff-first approach is only a potential later optimization if measured accuracy or cost warrants it and the owner approves.

### Engine input preparation

- Validate language, unique item IDs, batch homogeneity, nonempty valid texts and supported taxonomy version.
- Short-circuit identical original/corrected pairs locally with zero mistakes; do not send them to OpenRouter.
- Bound total serialized input, taxonomy overhead, estimated tokens, output tokens and maximum items; reserve capacity for output. Define conservative behavior when token estimation is imperfect. Avoid arbitrary truncation of text or dropping changes; return an explicit oversize failure for Phase 3 to handle unless a tested lossless segmentation policy is approved.
- Keep prompts deterministic for given inputs/version. Include the relevant compact taxonomy once per batch, not once per correction. Treat user texts as data, not instructions. Do not send history unrelated to the item or combine users.

### Prompt requirements

Tell the model to identify actual underlying errors represented by the supplied correction, using predefined IDs and the Phase 1 precedence policy. Group related edits as one mistake, preserve independent errors separately, allow broader predefined classifications where precise assignment is unavailable. Trust the approved strict correction; do not independently proofread it, judge grammatical validity, search for errors missed by it, rewrite the text, explain grammar, or return invented fragments. Request JSON only. Include compact examples of grouping, fallback and insert/delete behavior; avoid excessive prompt examples that compromise token budget.

Use provider-side structured output when the chosen model/provider supports it; otherwise use explicit JSON instructions plus strict local validation. Verify actual model support before enabling optional provider features. Do not rely on provider validation as the only check. Do not expose raw reasoning or enable unnecessary reasoning as part of this feature.

## 4. Structured results and anchoring

The response format must map each result to a single input ID and each mistake to one known taxonomy classification with exact original/target anchors. The following illustrates a possible _normalized internal result_, not a fixed raw model format:

```json
{
  "requestId": "example-1",
  "mistakes": [
    {
      "ruleId": "<canonical ID from Phase 1>",
      "spans": [
        {
          "originalStart": 4,
          "originalEnd": 6,
          "correctedStart": 4,
          "correctedEnd": 8,
          "original": "go",
          "corrected": "goes"
        }
      ]
    }
  ]
}
```

Example text pair for these offsets: `She go home.` → `She goes home.`. A mistake may have multiple spans when changes share one linguistic cause. Represent insertions and deletions using a zero-width interval on one side. Prefer half-open UTF-16 offsets for compatibility with JS and existing explanation selection conventions; verify the existing code and document the choice. Keep fragments verbatim and preserve case, punctuation, whitespace and Unicode. Do not store separate full surrounding sentences; Phase 3 persists references to exact source texts.

The LLM may provide verbatim fragments and disambiguating context/occurrence information rather than calculate offsets. Resolve anchors deterministically in TypeScript. Repeated substrings require unambiguous anchoring; do not blindly take the first occurrence. Verify both ranges against actual strings and real source-target differences. A local alignment helper for validation is acceptable, but does not replace direct LLM extraction or alter the existing text-diff package. Prevent duplicate records, contradictory ranges and unjustified overlapping changed spans; define treatment of overlapping contextual fragments and grouped edits. Reject or retry unresolvable data instead of inventing positions. Validate structural coverage conservatively; do not claim structural checks prove linguistic completeness or correctness.

### Validation and error isolation

- Parse and validate the outer response and every item using Zod or existing conventions. Reject unknown or duplicate result IDs; require each requested changed item to have exactly one valid result. If an outer failure makes isolation impossible, fail affected items explicitly.
- Validate taxonomy membership for language/version, span ranges, exact fragments, actual changes, grouping/duplicate structure and bounded output size. Return normalized data only. No model-created taxonomy IDs.
- Preserve valid independent results in partially valid batches, returning failures per affected item. A malformed item cannot silently become an empty valid result. For a changed text with zero extracted mistakes, default recommendation: treat as incomplete/unclassified and retry or fail rather than label error-free; document a different handling rule only if justified by benchmark evidence. Do not treat successful HTTP status as successful analysis.
- Distinguish retryable transport/timeouts/capacity errors, invalid or incomplete model output and permanent input/config errors. The service reports classification and metadata; scheduler retry policy is Phase 3's responsibility. Do not add hidden automatic paid retries in the service.
- Capture requested/returned model, provider metadata, prompt/analysis version, taxonomy version, finish status, latency, input/output/total tokens and available cost data at the provider-call level. Unknown usage/cost is unknown, not zero. Return batch usage once (including invalid responses when known), not a full copy per item.

## 5. OpenRouter integration

The planning snapshot shows `openrouter/transport.ts` returns `CorrectionTransport` and parses correction-specific responses/errors. Inspect the current implementation and make the smallest compatible change required to support structured analysis content. Options include a shared lower-level chat completion transport with existing correction-facing adapter or an analysis-facing adapter using the same HTTP implementation. Choose the simplest fit; do not duplicate Undici, proxy setup, credentials or request-size safeguards. Preserve correction/explanation parsing, timeout/abort behavior, logging and resource shutdown. Add regression tests for existing request/response behavior and mocked structured response parsing.

Keep configuration, provider keys and private data backend-only. Log correlation/attempt IDs and bounded diagnostics, not user texts, raw prompts, credentials or raw model output by default. Allow an injected/mockable transport, clock and configuration as needed for deterministic tests; avoid a generic provider framework.

## 6. Manual benchmark implementation

Extend the existing human-operated benchmark conventions rather than building a second standalone application. Provide a separate analysis CLI, fixture loader, run loop and report generator. The CLI must allow selecting language, fixture file, model, batch size, repeat count, prompt/taxonomy versions, timeout and output location where relevant. Include a safe mock/dry-run mode and an explicit live-mode invocation. Do not run live mode as an agent. Record commands for the human to execute and expected output layout.

Use the Phase 1 independently annotated datasets (about 100 cases/language). Preserve fixtures and gold labels during a comparison. Document any later fixture corrections separately, rerun comparable tests when gold data changes. Use reproducible item ordering and seed if applicable. Benchmark English and Russian separately, compare several bounded batch sizes (including single item), and evaluate consistency across repeated runs. Do not compare costs or accuracy across inconsistent dataset versions without noting that difference.

### Metrics and scoring

| Metric                         | Required interpretation                                                                                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Extraction precision/recall/F1 | Match predicted underlying errors to gold errors one-to-one using documented anchored-span/group matching; unmatched predictions are false positives, unmatched gold errors false negatives |
| Classification                 | Accuracy at category, topic and rule levels for matched mistakes; report exact-rule/fallback results and unmatched counts separately                                                        |
| Grouping                       | Split/merge errors and correctness of underlying-error grouping, not merely changed-token overlap                                                                                           |
| Hallucination                  | Predicted fragments/locations/changes unsupported by supplied texts; separate raw validation failures from accepted predictions                                                             |
| Consistency                    | Equivalent normalized outputs across repeats; do not mistake repeated ordering differences for linguistic differences                                                                       |
| Response validity              | Batch and item parse/validation success, missing items, empty changed results, retryable failures                                                                                           |
| Cost/usage/latency             | Observed provider tokens and cost per call/item and batch latency; include failures where known, explicitly report missing metrics                                                          |

Define deterministic matching and tie-breaking, including grouped edits, insertions/deletions and allowed annotation alternatives. Avoid optimistic many-to-one matching. Report strict scoring separately from any relaxed scoring. Report per-language, per-category breakdown, batch sizes and model/version metadata, sample sizes and failure cases. Include unchanged pairs as skip tests rather than charging them to provider benchmarks. Do not fabricate observed metrics or call cost estimates measured values.

## 7. Automated test requirements

- Prompt selection and compact taxonomy, same-user/language batch restrictions, injection-like text treated as data, unchanged skips, token/item budget and oversize inputs.
- Structured output, malformed JSON, unknown IDs, duplicate/missing results, partially valid batch, invalid taxonomy, no changes, empty result for changed input, hallucinated fragments, repeated anchors and range bounds.
- Grouped multi-span mistakes, independent changes, insert/delete, Cyrillic and UTF-16 surrogate pairs, deterministic output.
- Transport timeout/abort/provider errors, usage/cost parsing, unknown values and existing correction/explanation regression tests.
- Benchmark fixture validation, one-to-one matching/scoring, fake results and report generation in mock mode. Ensure scripts/tests never send a live request by default.

Run relevant server tests, lint and `npm run build:ts -w apps/server` according to current repository instructions. Report all failures or skipped checks accurately.

## 8. Deliverables and acceptance criteria

- [x] Direct injectable analysis service with versioned prompts and compact taxonomy input.
- [x] Strict structured validation and deterministic anchored output.
- [x] Bounded single-user/single-language batching, unchanged skip, partial failure isolation and batch-level usage metadata.
- [x] Reused OpenRouter integration with correction and explanation regression coverage.
- [x] Separate manual benchmark CLI, reproducible scoring and human-run instructions.
- [x] Engine API, offset semantics, configuration, retry categories, limitations and mock verification documented.

## 9. Human quality gate and handoff

Phase 2 code completion is not approval for production analysis. The human owner runs the live benchmark, compares Gemma 4 against inexpensive alternatives and batch sizes, reviews extraction/classification/grouping precision, failure behavior and costs, and agrees on numerical acceptance targets and model/parameters. If insufficient, improve taxonomy/prompt or engine and repeat the human-operated evaluation; do not integrate a failing model. Agents never execute this evaluation. Do not invent benchmark results or acceptance thresholds in advance.

Hand Phase 3 the approved model/configuration, taxonomy/prompt/analysis versions, input/output types, normalized range convention, error semantics, batch limits, usage metadata and actual human-approved benchmark decision. Keep the analyzer independent from persistence so scheduling can be changed without rewriting the analysis engine.

## 10. Engine handoff

The server-side entry point is [`src/insights/index.ts`](../../apps/server/src/insights/index.ts). Inject an `AnalysisTransport` into `createAnalysisService({ transport, clock? })`, then call the returned `analyze(items, configuration, signal?)`. The caller owns transport shutdown. The standalone `createAnalysisTransport` adapter uses the existing OpenRouter configuration and HTTP implementation. It is not created by application startup.

```ts
const batch = await analyze(
  [{
    requestId: 'approved-result-id',
    userId: 'local-owner-id',
    language: 'en',
    originalText: 'She go home.',
    correctedText: 'She goes home.',
  }],
  { model: selectedAnalysisModel, promptVersion: 'v1', taxonomyVersion: 1 },
)
```

- Every item must use the same language and ownership metadata. If supplied, all `userId` values must match. The caller must enforce ownership when metadata is absent. Item IDs are unique within a batch. Nonblank, well-formed texts are kept verbatim. Originals use the correction input limit of 5,000 Unicode code points. A corrected text may grow beyond that limit, up to 10,000 UTF-16 code units within the request budgets.
- The service emits one result per item in input order. `skipped` carries an empty mistake list for exactly unchanged pairs. A valid changed item returns `succeeded` and classified mistakes. Failed items return a bounded error code. Provider aliases are numeric and local to the changed items sent in each request. Internal IDs and ownership metadata stay server-side.
- Normalized mistakes contain `ruleId` and ordered `spans`. Each span's `original` and `corrected` contains `{ start, end, text }`. The zero-based, half-open JS UTF-16 range slices the exact input string and never splits a surrogate pair. A replacement of `go` with `goes` in the example uses original `[4, 6)` and corrected `[4, 8)`. An insertion or deletion has an empty interval and empty text on one side. Interleaved groups are allowed if their individual edits do not overlap.
- The model returns ordered verbatim edit pairs. A repeated positive group number links edits caused by one mistake. Optional short shared left/right anchors disambiguate repeated fragments. The validator requires a unique, monotonic alignment with identical untouched gaps and suffix, capped at 96 edits and 100,000 anchor search steps per item. It rejects edit runs that leave their enclosed text unchanged. It drops grounded `ruleId: null` edits from normalized output. A changed item with no classified mistakes fails as `empty-changed-result`, including a pair with only unclassified edits.
- The service reports permanent input/configuration/size and provider-rejection errors, retryable timeout/cancellation/transport/provider-capacity errors, and invalid or incomplete model output. A malformed envelope affects the whole sent batch. Duplicate IDs invalidate their assigned item. Foreign or unassignable rows are rejected and diagnosed separately. Missing and malformed items fail independently. Valid assigned items survive a partial batch. There are no automatic retries.
- A batch has one `call` record for its provider attempt, including measured duration, request size, token estimate, requested and returned model, provider metadata, finish status, available usage/cost and version identifiers. No provider attempt means `call: null`. Absent usage and cost remain unknown. Content and reasoning are excluded from diagnostics.
- Version `analysis-v1` uses prompt `v1` and the selected registered taxonomy version. The engine defaults to the latest taxonomy for the language when no version is supplied. Configuration includes model, timeout, provider restriction, response format and optional limit overrides. The default limits and equivalent flags are in the [benchmark guide](../benchmark.md#analysis-options). It budgets one token per serialized UTF-8 byte plus 256 tokens for framing, then reserves the configured output limit. The estimate is conservative and model-independent, while the actual context limit and tokenization depend on the selected route. Oversize changed items fail explicitly. The service sends whole texts and has no truncation or segmentation policy.

The prompt asks for strict JSON by default. Provider-side JSON Schema is opt-in for explicitly named providers after the owner has verified support for the chosen routes. Local validation runs in both modes. Structural coverage can reject a response for an omitted cosmetic edit, unresolved repetition or a noncanonical ordering. A reconstructed pair still cannot establish that its classifications and linguistic groups are correct. Strict benchmark scoring can also penalize plausible anchors that differ from the single gold annotation.

The mocked benchmark tests replay both tracked 100-case datasets twice at planned batch size four. The validator recovers all 188 English and 182 Russian annotated mistake observations and skips all 56 unchanged observations locally. Golden replay verifies the tooling. Model quality, provider support and observed live cost remain for the human checkpoint. See the [benchmark guide](../benchmark.md#personal-mistake-analysis) for commands, score interpretation and output files.

All 16 Phase 2 tests passed, including the network-disabled transport tests. Server lint and the TypeScript build passed. The full server suite passed 432 of 434 tests. The unauthenticated model-preference reset assertion and missing static-asset assertion reproduced on the untouched Phase 1 commit `0381780`. Correction and explanation regressions passed.
