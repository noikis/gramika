# Phase 1 — English and Russian mistake taxonomies

**Project:** Gramika Personal Mistake Analysis (Insights)  
**Status:** Approved phase scope; implementation not started.  
**Repository location:** `docs/personal-mistake-analysis/01-taxonomy.md`  
**Prerequisite:** Read [specification.md](specification.md), particularly §§2, 6, 14–16, and the repository's `AGENTS.md`.

## 1. Objective

Design and implement independent, learning-oriented mistake taxonomies for English and Russian. Deliver a deterministic registry, linguistic classification guidelines and annotated gold-standard benchmark fixtures for Phase 2. The classifier will consume the taxonomy, not invent it. The eventual Insights UI will aggregate by category, topic and rule; future learning features may reuse the rules, but are not part of this phase.

The specialist agent is responsible for detailed linguistic decisions. The examples in the master specification and planning discussion are illustrative, not an approved exhaustive taxonomy. Do not treat an English taxonomy as a template that must be translated into Russian.

## 2. Scope and constraints

- Research established grammatical error classifications and learner corpora for each language. Select and adapt their useful concepts for learner-facing analysis of strict corrections, rather than copying an evaluation taxonomy mechanically.
- Design both taxonomies, documented classification precedence, stable IDs, version metadata, registry and fixtures.
- Do not implement the LLM engine, database, scheduler, analytics, UI, exercises or grammar lessons. Do not modify the existing correction/explanation prompts or text-diff behavior.
- No live OpenRouter calls, even for fixture generation or validation. No automated browser use without explicit approval; do not invoke other agents or expensive operations without required permission. Read current repository instructions first.

## 3. Research and design procedure

1. Review the current strict English/Russian correction prompts, supported language contracts and existing benchmark conventions. Establish what counts as an error in strict mode, including the boundary between incorrect word usage and optional style.
2. Research English and Russian separately. Starting points for investigation (verify relevance and licensing): English ERRANT (`https://github.com/chrisjbryant/errant`), Russian Learner Corpus publications, and LORuGEC (`https://github.com/ReginaNasyrova/LORuGEC`). Prefer original papers, corpus documentation and authoritative grammar references. Explain which ideas were adopted or rejected. Do not import external data/code without checking licenses and attribution; original synthetic fixtures are acceptable and preferred for privacy.
3. Create a candidate hierarchy for each language. Audit coverage, overlap and ambiguity, and refine until each classification has a clear meaning and examples. Keep the vocabulary compact enough to pass as instructions to an inexpensive LLM in a bounded batch.
4. Review the same example against competing classifications to establish deterministic primary-classification precedence. Include examples in which multiple textual changes are manifestations of one underlying error.
5. Implement a typed registry and validation tests. Prepare the fixtures and handoff documentation. No paid benchmark is run in this phase.

## 4. Taxonomy requirements

The approved hierarchy is **Category → Topic → Specific rule**. Cover grammar, spelling/orthography, punctuation and genuinely incorrect lexical usage. Distinguish typos from spelling where the evidence supports that distinction; do not infer intent from a single ambiguous misspelling. Optional style, acceptable dialect variants and harmless formatting are not learning errors. The downstream analyzer will trust approved strict corrections, so the gold fixtures should primarily contain valid corrections rather than require independent proofreading.

### Language-specific coverage guidance (not fixed labels)

| Domain        | English considerations                                                                                                                             | Russian considerations                                                                                                                           |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Grammar       | Articles/determiners, tense/aspect, auxiliary constructions, verb forms, agreement, prepositions, noun countability, pronouns, word order, clauses | Case selection, government, declension, agreement, gender/number, conjugation, aspect, verbs of motion, numerals, prepositions, clause structure |
| Orthography   | Misspelling, capitalization, word boundaries, contractions, hyphens, distinguishable typos                                                         | Vowels/consonants, prefixes/suffixes, endings, Н/НН, НЕ/НИ, Ь/Ъ, -тся/-ться, word boundaries, hyphens, capitalization, distinguishable typos     |
| Punctuation   | Clause/list punctuation, apostrophes, sentence boundaries, quotations                                                                              | Сложные предложения, однородные члены, вводные конструкции, обращения, обособление, тире, двоеточие, прямая речь                                 |
| Lexical usage | Wrong word, collocation, fixed expression, word formation when appropriate                                                                         | Wrong word, paronyms, collocations, idioms, word formation when appropriate                                                                      |

Resolve overlaps rather than duplicating the same rule across several topics. Russian case selection, government, inflection and agreement deserve explicit boundaries; English tense vs. verb form, possessives vs. apostrophes, prepositions vs. collocations, and spelling vs. typo likewise. Prefer one canonical classification per actual cause. Avoid a giant collection of lexical exceptions or excessively narrow rules that the model cannot distinguish consistently.

### Primary classification and grouping

One underlying mistake receives exactly one primary classification. Several changed spans may form one mistake. Independent errors in a sentence remain separate. Repeated occurrences of the same error at different locations may count separately; later analytics will distinguish occurrences from affected submissions.

Illustrative EN case: `She didn't went.` → `She didn't go.` should have a rule about the base form after an auxiliary, not two errors about tense and verb form. Illustrative RU case: `Я познакомился с красивая девушка.` → `Я познакомился с красивой девушкой.` may represent one wrong case-selection error expressed by two inflected words. Establish the exact classification and boundaries in your own documented taxonomy.

### Fallbacks and versioning

- Provide explicit category/topic-level fallback IDs (e.g. a topic's unspecified-rule ID). A fallback must map to a known path and be distinguishable from a specific rule. Do not make up labels at inference time.
- Document when a broader classification is appropriate and when to use a specific rule. No numeric confidence scores.
- IDs are stable machine identifiers, not localized labels. Use an unambiguous canonical ID or path; include language and version in lookup context. Prevent collisions within each language/version.
- Preserve the meaning of historical IDs: version changes must not silently repurpose or orphan old IDs. Establish how historical versions remain resolvable; no automatic reanalysis of past records.
- Provide localized labels or label keys, with source labels and translator context sufficient for RU/EN/FR interface localization. Phase 5 owns final translations and presentation; analysis text languages remain EN/RU only.

## 5. Registry and expected code layout

Follow existing TypeScript style. Suggested layout:

```text
apps/server/src/insights/taxonomy/
├── types.ts
├── en.ts
├── ru.ts
└── index.ts
apps/server/benchmark-fixtures/analysis/
├── en.json
└── ru.json
apps/server/test/taxonomy.test.ts
```

Document the taxonomy design, classification guidelines, source attribution and fixture format under the feature documentation directory or another agreed repository documentation location. Exact filenames and field names may follow existing conventions. Do not create a separate npm package or database-backed registry.

The registry must expose supported language/version lookup, ordered categories/topics/rules, canonical ID resolution to its hierarchy, fallback detection, labels/keys and compact classifier-facing descriptions. Keep examples and long research notes separate from the compact prompt representation. Include a deterministic export usable by Phase 2. Unsupported languages/versions/IDs must fail explicitly. Validate structural integrity (unique IDs, parents, nonempty labels/descriptions and valid fallbacks) with tests.

## 6. Annotated benchmark datasets

Deliver approximately 100 independently annotated examples per language. Use synthetic, licensed or explicitly permitted material; never export private user corrections. Each example includes a stable fixture ID, language, exact original and corrected texts, expected mistakes (one entry per underlying error), canonical taxonomy ID, exact anchored source/target fragments or ranges, and a short annotation note for ambiguous/grouped cases. Include version metadata and document the annotation convention. Coordinate location format with Phase 2; recommended half-open JS UTF-16 ranges, with empty intervals for insertions/deletions and multiple spans for grouped edits. The gold annotations must be fixed before model evaluation, not generated from the model being evaluated.

Cover at minimum:

- Single and multiple independent errors; multiple changed words for one error; repeated same-rule errors within one text.
- All major categories in each language, including punctuation, lexical usage, orthography, and relevant morphology/syntax.
- Overlapping topics, fallback cases, ambiguous boundaries, insertion/deletion, repeated identical fragments, long/multi-sentence inputs, Cyrillic and Unicode.
- Unchanged original/corrected pairs (expected local skip and zero mistakes). Include clear cases of non-error formatting or questionable corrections separately if useful for boundary tests; do not turn Phase 2 into independent verification.
- Cases with several batch items, so benchmark scoring can verify identity and item isolation.

Review fixtures for grammatical correctness and deterministic expected classifications. Where more than one interpretation is defensible, resolve via the written precedence policy or explicitly mark allowed gold alternatives for scoring (Phase 2 must report strict and allowed-alternative scoring distinctly). Do not count unreviewed synthetic labels as verified human annotations: document who/what produced and reviewed them, and flag cases needing human linguistic review before the quality gate. Record coverage by category/topic and limitations; 100 examples do not establish exhaustive rule coverage.

## 7. Verification and acceptance criteria

- [ ] Independent EN and RU taxonomies exist with the approved hierarchy, stable IDs, versions, appropriate fallback IDs and no arbitrary classifier-generated labels.
- [ ] Registry tests cover valid/invalid language, version and ID, parent resolution, fallback semantics, deterministic ordering and uniqueness.
- [ ] Written overlap/precedence rules and grouping examples make the primary classification reproducible in both languages.
- [ ] Approximately 100 annotated examples per language pass structural and anchor validation; coverage, annotation provenance and outstanding human-review needs are documented.
- [ ] A compact prompt-ready representation is available; its size is measured locally or estimated explicitly without live provider calls.
- [ ] No changes to unrelated features or live API usage. Relevant server tests, lint and TypeScript build pass or failures are reported accurately.

## 8. Handoff to Phase 2

Provide taxonomy versions, registry API, fixture format and paths, precedence guidelines, source references/licensing, coverage report, unresolved ambiguities, and test results. Identify the exact artifact versions that the benchmark should use. Human review of taxonomy quality and gold labels precedes relying on live benchmark results. Do not start Phase 2 or run a live benchmark as part of this task unless separately authorized; live OpenRouter execution is always human-only.
