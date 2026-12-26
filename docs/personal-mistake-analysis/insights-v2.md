# Gramika — Insights v2

## NLP-based Analysis Engine Replacement

**Status:** Proposed implementation specification  
**Repository:** https://github.com/noikis/gramika  
**Languages:** English and Russian  
**Deployment:** Existing homelab  
**Previous implementation:** Insights v1, considered unsuitable for production.

## 1. Objective

Replace the existing LLM-based grammatical error analysis engine with local, reproducible NLP-based analysis.

The objectives are to:

- Eliminate generative LLM calls from Insights.
- Eliminate model-generated JSON parsing failures.
- Improve reproducibility.
- Reduce analysis complexity and operating costs.
- Use established linguistic error annotation libraries.
- Remove unnecessary custom classification infrastructure.
- Preserve the quality and independence of the primary correction functionality.

Insights remains a secondary application feature. Its implementation must not compromise the accuracy, availability or latency of the primary correction functionality.

## 2. Architectural principles

- The primary correction engine remains unchanged.
- Insights processing remains asynchronous.
- Analysis is performed locally.
- English and Russian use independent NLP engines.
- Native NLP classifications are the source of classification data.
- Gramika remains responsible for orchestration, persistence, statistics and presentation.
- No backward compatibility with Insights v1 is required.
- Prefer simplicity over speculative extensibility.
- Do not introduce additional linguistic verification engines at this stage.

## 3. NLP engines

### English

Use ERRANT — Grammatical Error Annotation Toolkit.

Repository: https://github.com/chrisjbryant/errant

ERRANT provides:

- Tokenization through spaCy.
- Morphological and syntactic analysis.
- Linguistically informed alignment.
- Edit extraction.
- Edit grouping.
- Grammatical error classification.

Use the officially supported English spaCy model.

### Russian

Use RuERRANT, the Russian adaptation of ERRANT.

Package: https://pypi.org/project/ru-errant/

Use its supported Russian spaCy model and native classification system.

Before integration, verify package availability, dependency compatibility, licensing, model loading and actual annotation behavior.

Do not develop a custom Russian annotation engine.

## 4. Architecture

The existing Gramika TypeScript backend remains a modular monolith.

Introduce two independent Python NLP services:

- `nlp-en`: ERRANT and its dependencies.
- `nlp-ru`: RuERRANT and its dependencies.

Both services expose the same internal HTTP interface.

Use separate Docker containers to isolate Python dependencies and avoid conflicts between packages exposing the same module namespace.

All three application containers run on the existing homelab.

The NLP services must:

- Be stateless.
- Load their models once at startup.
- Operate without external inference APIs.
- Require no access to Gramika's database.
- Require no knowledge of user accounts.
- Return results using ordinary Python JSON serialization.
- Expose readiness and health endpoints.
- Be accessible only through the internal application network.

Gramika remains the sole owner of application data and processing state.

## 5. Processing workflow

1. The user submits a text for correction.
2. The existing correction engine produces a Strict correction.
3. The corrected text is returned to the user immediately through the existing workflow.
4. The correction becomes eligible for Insights according to existing eligibility rules.
5. The Insights scheduler retrieves the original and corrected text.
6. If both texts are identical, complete the analysis locally without invoking an NLP service.
7. Otherwise, select the appropriate NLP service using the stored correction language.
8. Send the original and corrected text to the selected service.
9. The NLP engine aligns the texts, extracts edits and classifies them.
10. Gramika validates and persists the resulting annotations.
11. Existing analytics aggregate the stored annotations.

An NLP service failure must never affect the primary correction request.

## 6. Taxonomy

Remove the custom Insights v1 linguistic taxonomies from the active implementation.

Use the native ERRANT and RuERRANT classifications without translating them into a custom Gramika classification system.

For example, ERRANT can produce:

- `R:VERB:SVA` — Subject-verb agreement.
- `R:VERB:TENSE` — Verb tense.
- `R:NOUN:NUM` — Noun number.
- `U:DET` — Unnecessary determiner.
- `M:PREP` — Missing preposition.

Preserve the complete native classification code.

English and Russian classifications do not need to be identical.

Gramika may maintain presentation metadata containing:

- Human-readable labels.
- Translations.
- Display groupings.
- Descriptions of native categories.

Presentation metadata must not perform linguistic reclassification or introduce unsupported specificity.

All native classifications must be displayed, including generic, unknown or miscellaneous categories.

An unfamiliar category must not cause analysis failure. Display its native code when no corresponding human-readable label exists.

## 7. Stylistic improvements and linguistic uncertainty

ERRANT and RuERRANT annotate differences between original and corrected texts. They do not independently establish whether every change was necessary.

A Strict correction may contain:

- Genuine grammatical corrections.
- Spelling and punctuation corrections.
- Lexical corrections.
- Optional stylistic improvements.
- Unnecessary changes.
- Incorrect corrections.

Consequently, a native NLP annotation must not be interpreted as definitive proof that the original text contained a linguistic error.

### Initial implementation policy

- Display all returned annotations.
- Do not introduce category exclusions.
- Do not introduce LanguageTool.
- Do not introduce another LLM for verification.
- Do not introduce a custom confidence-scoring system.
- Do not require the user to judge linguistic correctness.

Use terminology such as “detected corrections” or “potential mistakes” where appropriate.

Statistics must not imply that every annotation is a confirmed grammatical mistake.

Preserve the existing individual observation dismissal and reporting functionality.

User dismissal affects personal statistics but does not constitute authoritative linguistic verification.

### Future investigation

Evaluate the distinction between necessary corrections and stylistic improvements separately after obtaining benchmark results.

Do not make solving this problem a prerequisite for implementing the initial NLP proof of concept.

## 8. Strict correction prompt

Do not modify the production Strict prompts as part of this implementation.

A separate experiment may evaluate whether clarifying the distinction between linguistic errors and stylistic preferences reduces unnecessary changes.

Any proposed prompt modification must be benchmarked against the current production prompt.

Evaluate:

- Genuine errors corrected.
- Genuine errors missed.
- Unnecessary changes.
- Introduced errors.
- Naturalness.
- Meaning preservation.
- Tone and register preservation.

A prompt modification must not be adopted merely because it improves Insights statistics.

Primary correction quality takes precedence over Insights.

## 9. NLP service API

Both services expose a common versioned API.

### Endpoints

- `GET /health`
- `GET /ready`
- `POST /v1/annotate`

### Request

```json
{
  "language": "en",
  "items": [
    {
      "id": 1,
      "original": "He go to school.",
      "corrected": "He goes to school."
    }
  ]
}
```

### Illustrative response

```json
{
  "engine": "errant",
  "engineVersion": "installed-version",
  "modelVersion": "installed-version",
  "results": [
    {
      "id": 1,
      "status": "succeeded",
      "edits": [
        {
          "type": "R:VERB:SVA",
          "original": {
            "start": 3,
            "end": 5,
            "text": "go"
          },
          "corrected": {
            "start": 3,
            "end": 7,
            "text": "goes"
          }
        }
      ]
    }
  ]
}
```

The API contract must support:

- Insertions.
- Deletions.
- Replacements.
- Word-order changes.
- Empty source or target spans.
- Multiple annotations.
- Multiple sentences and paragraphs.
- Individual item failures.
- Engine and model version identification.

Response examples are illustrative. Verify native annotation output before finalizing the contract.

Use bounded request sizes and validate every request.

Do not send user IDs, account metadata or unrelated correction history.

## 10. Text alignment and offsets

Use the NLP engine's native alignment and grouping functionality.

Do not introduce a conventional text diff as the primary grammatical error extraction mechanism.

Annotation positions must refer to the exact original and corrected texts stored by Gramika.

Requirements:

- Preserve original text and whitespace.
- Convert token positions into character positions.
- Define character offsets using JavaScript-compatible UTF-16 code units.
- Use zero-based, end-exclusive spans.
- Validate that extracted fragments match their corresponding source text.
- Handle Unicode, emoji, Cyrillic and combining characters.
- Handle repeated words and ambiguous alignments.
- Support sentence splitting and merging.
- Do not pair sentences solely by their numerical positions.
- Do not silently discard unsupported text changes.

Formatting-only differences may be recorded separately and must not automatically become grammatical annotations.

Where reliable alignment cannot be established, report the limitation or fail the affected item rather than inventing positions.

Do not perform additional linguistic grouping unless the native engine supports it or benchmarking demonstrates its necessity.

## 11. Backend integration

Inspect the current repository before implementing changes.

Reuse the existing Insights infrastructure where appropriate, including:

- User opt-in settings.
- Correction eligibility.
- Correction approval and dismissal.
- Deduplication.
- Historical backfill.
- Persistent processing state.
- Daily and manual processing.
- Retry handling.
- Individual observation feedback.
- Analytics.
- Weekly reports.
- Account data isolation.

Relevant existing components include:

```text
apps/server/src/insights/
apps/server/src/insights/analysis/
apps/server/src/insights/analytics/
apps/server/src/insights/scheduler.ts
apps/server/src/insights/processing-config.ts
apps/server/src/insights/processing-types.ts
apps/server/src/database/repositories/
apps/server/src/app-resources.ts
packages/contracts/src/insights.ts
```

Remove Insights-specific dependencies on:

- OpenRouter analysis transport.
- LLM analysis prompts.
- Structured model-output configuration.
- Token estimation.
- Token limits.
- Monetary analysis budgets.
- Provider selection.
- Model-generated JSON parsing and recovery.
- Paid-processing circuit breakers.
- Custom linguistic taxonomies.

Do not remove shared OpenRouter functionality used by correction, explanation or other application features.

Do not introduce unrelated architectural changes.

## 12. Background processing

Retain the existing persistent scheduler instead of introducing a separate task queue.

Initially process one batch at a time with bounded concurrency.

Preserve:

- Eligibility verification before processing.
- Eligibility verification before publishing results.
- Persistent claims and lease recovery.
- Retry limits and backoff.
- Graceful shutdown.
- Idempotent persistence.
- Partial batch success.
- Protection against duplicate observations.

A failure in one language engine must not unnecessarily prevent processing in the other language.

Replace monetary limits with operational limits:

- Maximum batch size.
- Maximum request size.
- Maximum text length.
- Request timeout.
- Maximum retry attempts.
- Bounded resource consumption.

Choose initial values using measured NLP performance rather than existing LLM token budgets.

## 13. Persistence

Adapt the existing SQLite schema to the native NLP analysis format.

Each completed analysis should retain:

- Source correction identity.
- Language.
- Analysis engine identity.
- Engine version.
- NLP model version.
- Analysis implementation version.
- Processing status.
- Analysis timestamp.
- Processing duration.

Each annotation should retain:

- Native classification code.
- Original span.
- Corrected span.
- Existing dismissal and feedback information where applicable.

The database must distinguish between:

- Identical original and corrected text.
- Changed text with returned annotations.
- Changed text without returned annotations.
- Incomplete or failed analysis.

A changed text with zero annotations must not be presented as proof of error-free writing.

Avoid storing duplicate copies of full correction texts unnecessarily.

Do not store raw user text in ordinary service logs.

## 14. Removal of Insights v1

Insights v1 is considered an unsuccessful prototype.

No backward compatibility with its classifications, prompts, analysis engine or derived statistics is required.

Remove obsolete v1 implementation code after the v2 implementation has been validated.

Preserve:

- User accounts.
- Original correction history.
- Successful correction results.
- Unrelated application data.
- Applied database migration history.

Use new migrations where necessary. Never rewrite previously applied migrations.

Proposed migration policy:

- Reset obsolete derived Insights analysis records.
- Rebuild Insights observations using the new NLP engines.
- Preserve user-level Insights preferences where meaningful.
- Do not mix v1 and v2 observations.

Any destructive reset of existing Insights records, feedback or reports requires explicit approval before execution.

## 15. Analytics and frontend

Reuse the existing Insights interface and analytics architecture where practical.

Adapt the interface to native English and Russian classifications.

Support:

- Annotation counts.
- Classification frequencies.
- Recurring correction patterns.
- Writing statistics.
- Historical trends.
- Analysis coverage.
- Individual annotation inspection.
- Dismissal and reporting.
- Weekly reports.

Statistics must remain language-specific.

Clearly distinguish analysis coverage from linguistic classification coverage.

Do not describe incomplete analysis as complete.

Do not introduce CEFR estimation, mastery scores, exercises or learning recommendations as part of this rewrite.

## 16. Deployment

Extend the existing Docker Compose configuration with:

- `nlp-en`
- `nlp-ru`

Both NLP services must use pinned Python dependencies and pinned model versions.

Build the required models into the deployment images so model downloads are not necessary during ordinary startup.

Initially use one worker process per NLP container.

Load models once and reuse them across requests.

Do not publish public ports for NLP services.

Keep deployment configuration consistent with the existing Gramika infrastructure.

### Preliminary hardware budget

| Resource | English service | Russian service |
| -------- | --------------: | --------------: |
| CPU      |          1 core |       1–2 cores |
| RAM      |     512 MB–1 GB |        1.5–2 GB |
| GPU      |            None |            None |

Combined initial provisioning target:

- 2 CPU cores for low-concurrency processing.
- 4 GB of available RAM.
- Approximately 5 GB of available storage.

These are estimated resource budgets, not measured minimum requirements.

Benchmark actual resource consumption on the existing homelab before setting production resource limits.

## 17. Logging and observability

Record operational metadata:

- Engine identity and version.
- Model version.
- Request duration.
- Batch size.
- Number of successful items.
- Number of failed items.
- Number of annotations.
- Failure codes.
- Retry count.
- Service availability.

Provide sufficient diagnostic information to investigate failed analyses.

Do not expose correction contents through ordinary application logs.

Detailed diagnostic data containing user text must have an explicit access and retention policy.

## 18. Benchmarking

Benchmark the NLP engines before integrating them into production processing.

Reuse existing English and Russian analysis fixtures where appropriate.

Extend them with manually reviewed original/corrected text pairs covering:

- Genuine grammatical errors.
- Correct sentences.
- Stylistic changes.
- Optional punctuation.
- Lexical substitutions.
- Multiple interacting errors.
- Repeated fragments.
- Word-order changes.
- Sentence splitting and merging.
- Informal writing.
- Complex Russian morphology.
- Incorrect LLM corrections.
- Unicode and formatting differences.

Evaluate each language independently.

### Linguistic metrics

- Edit extraction precision and recall.
- Classification accuracy.
- Edit grouping accuracy.
- Stylistic false positives.
- Unclassified annotations.
- Unsupported changes.
- Reproducibility.

### Technical metrics

- Model initialization time.
- Idle RAM consumption.
- Peak RAM consumption.
- CPU consumption.
- Processing latency.
- Throughput.
- Batch failure isolation.

Do not manufacture benchmark results or assume that published academic accuracy transfers directly to Gramika.

Define production acceptance thresholds after reviewing the initial benchmark results.

Respect the repository's existing restrictions on human-operated paid benchmarks. Do not execute live OpenRouter calls.

## 19. Implementation phases

### Phase 1 — Independent NLP proof of concept

- Install ERRANT and RuERRANT in isolated environments.
- Verify dependencies and licensing.
- Verify supported models.
- Inspect native classifications.
- Implement the common API.
- Verify annotation behavior.
- Measure hardware consumption.

### Phase 2 — Linguistic evaluation

- Prepare representative English and Russian fixtures.
- Evaluate native annotation accuracy.
- Investigate stylistic false positives.
- Verify multi-sentence alignment.
- Document known limitations.
- Obtain human approval before production integration.

### Phase 3 — Backend replacement

- Replace the v1 analysis engine.
- Simplify processing configuration.
- Adapt the existing scheduler.
- Integrate both NLP services.
- Adapt persistence.
- Implement validation and failure handling.

### Phase 4 — Analytics and cleanup

- Adapt native classification presentation.
- Update analytics and reports.
- Remove obsolete v1 infrastructure.
- Prepare the approved Insights data migration.
- Complete integration and regression tests.
- Update architecture and deployment documentation.

## 20. Acceptance criteria

Insights v2 is ready for production consideration when:

- Both NLP services operate locally.
- English and Russian corrections can be analyzed independently.
- No generative LLM is used by Insights.
- All native classifications can be displayed.
- Annotation positions are validated.
- Individual failures do not corrupt successful analyses.
- Existing correction functionality remains unchanged.
- NLP service outages do not affect correction requests.
- Analysis is persistent and idempotent.
- Statistics clearly communicate their limitations.
- Existing correction history remains intact.
- Resource consumption is measured on the homelab.
- Linguistic benchmark results are reviewed and approved.
- Automated regression tests pass.

## 21. Out of scope

- Natasha integration.
- LanguageTool integration.
- LLM-based annotation verification.
- Custom linguistic taxonomies.
- Custom NLP model training.
- Additional languages.
- Mandatory user ratings.
- Correction prompt modifications.
- Frontend redesign.
- New learning functionality.
- Unrelated infrastructure changes.

## 22. Known limitations

Insights v2 improves the reliability of the analysis mechanism but does not establish linguistic ground truth.

ERRANT and RuERRANT may misclassify changes, group edits incorrectly or interpret stylistic improvements as errors.

The correctness of the reference correction remains an important dependency.

These limitations must be documented and measured rather than hidden behind invented confidence scores or definitive claims about the user's grammatical knowledge.
