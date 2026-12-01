# Phase 1 taxonomy guide and benchmark handoff

The server registry contains English v1 and Russian v1. Each has four categories with independent topic and rule inventories. The English inventory emphasizes determiner and verb constructions, and the Russian inventory emphasizes morphological relations, orthography, and punctuation governed by syntax.

## Registry and versioning

The [English v1 JSON](../../apps/server/src/insights/taxonomy/en.v1.json) and [Russian v1 JSON](../../apps/server/src/insights/taxonomy/ru.v1.json) are standalone review files. Each contains the language, version, ordered hierarchy, labels, descriptions, and exact fallback IDs. The [server registry](../../apps/server/src/insights/taxonomy/index.ts) validates both files with Zod when loaded and exposes read-only definitions.

| Export | Contract |
| --- | --- |
| `supportedTaxonomyLanguages` | Ordered supported language codes, currently `en` and `ru`. |
| `getTaxonomyVersions(language)` | Registered version numbers in ascending order. |
| `getTaxonomy(language, version?)` | Ordered category, topic and rule definitions. Omitting the version selects the latest. |
| `resolveTaxonomyId(language, version, id)` | Exact category, topic and terminal rule. A category fallback has a null topic. |
| `formatClassifierTaxonomy(language, version)` | Deterministic plain text listing every allowed terminal ID. Fallback rows carry their group labels. Specific-rule rows carry short explanations in the text language. |

Unknown languages, versions, and terminal IDs raise `RangeError`. Category and topic IDs themselves are for grouping. Use `category.topic.rule` for a specific result, `category.topic.other` for a topic fallback, or `category.other` for a category fallback. Use `rule.kind` to distinguish all three. Persist and resolve the complete `(language, taxonomyVersion, ruleId)` tuple.

Register new versions alongside older definitions. Keep historical versions resolvable and reserve every established ID for its original meaning. Use a new ID when a rule's meaning changes. Use a new version for changes to accepted paths or classifier meanings. Changes in presentation can retain the same label keys. A new default version applies to new analysis under the later processing policy. Historical classifications keep their recorded version.

Labels are authored in the taxonomy's text language. Keys use `insights.taxonomy.<language>.<id>`. The source labels, rule definitions, and the parent path give translators context for English, French, and Russian interface labels. For fallback labels, keep the parent visible so that “Unspecified” identifies the right grouping. Phase 5 owns final localization.

| Export | Specific rules | Topics | Category and topic fallbacks | UTF-16 code units | UTF-8 bytes |
| --- | ---: | ---: | ---: | ---: | ---: |
| English v1 | 37 | 14 | 18 | 4,565 | 4,565 |
| Russian v1 | 49 | 16 | 20 | 5,561 | 8,601 |

The measurements are local `string.length` and `Buffer.byteLength(string, 'utf8')` on the formatter output including its heading and fallback instruction. They exclude fixture texts, examples, and the future analysis instructions. The selected model's tokenizer will determine actual token use.

## Classification and grouping

1. Compare the exact original/corrected pair. Classify changes made by the supplied Strict correction. Treat clear violations of grammar, orthography, punctuation, and accepted word use as errors. Leave style preferences, accepted dialect or register, optional punctuation and harmless typography outside the learning taxonomy. Examples include an optional serial comma, a valid British collective-noun plural, quotation glyph changes, and ordinary Russian `е` where `ё` is optional. Identical texts have zero mistakes and are local-skip controls.
2. Identify the smallest linguistic cause that accounts for the changed spans. Give it one primary ID. Group changes when one repair licenses the others, such as a case change propagated through a noun phrase or both marks delimiting one expression. Separate repairs that can be justified independently, even when adjacent or enclosed in the span of a grouped mistake. Repeated occurrences with separate controllers count individually.
3. Use a specific rule only when the text and the supplied correction support it. If the topic is identifiable but its available rules fail to explain the change reliably, use that topic's `.other`. If only the category is identifiable, use its `.other`. A fallback still represents an observable error. It gives no license to count optional edits, infer intent, or add a new ID.
4. For a known intended word, use the spelling rule when its written form is wrong. Use the transposition rule only for one reversal of adjacent letters in a nonword that restores the contextually established word. A single substitution, omission, or doubled letter is insufficient evidence of a typing mechanism under v1. Classify an actual valid-word substitution by its contextual error, such as lexical choice for an established meaning mismatch. Record the observable pattern and leave the writer's intent open.

An annotation can use a contiguous span for tightly connected reordered or rebuilt wording, or several spans to preserve intervening unchanged material. An independent inner repair can be anchored between the two spans of a grouped pair. See `en-080` and `ru-080`.

The insertion of sentence-initial `It` in `en-014` is one missing-subject repair. If the verb was originally capitalized, group the dependent change to lowercase with the subject insertion.

### English precedence

| Overlap | Classify by the decisive evidence |
| --- | --- |
| Article, determiner, noun number and countability | An article-only repair goes under `grammar.determiners.article`. An otherwise appropriate mass noun paired with the wrong quantifier goes under `grammar.determiners.determiner` (`fewer luggage → less luggage`). `childs → children` repairs a count noun plural. A count/mass mismatch in the intended sense goes under `grammar.nouns.countability` and absorbs dependent determiner changes. `many valuable equipments → much valuable equipment` has one error. |
| Agreement, tense/aspect and verb form | An existing finite verb or auxiliary that mismatches its subject goes under agreement (`Does these chairs fold? → Do these chairs fold?`). Choose tense/aspect when the construction changes the temporal or aspectual reading. With the construction already appropriate, `can plays → can play` and `did not arrived → did not arrive` are auxiliary-construction errors, and `has went → has gone` is a participle error. Wrong gerund or infinitive complementary to a lexical head goes under nonfinite forms. |
| Question structure and auxiliaries | A missing auxiliary and the base form it requires are one auxiliary-construction repair (`Where you locked it? → Where did you lock it?`). If an embedded question wrongly keeps main-clause inversion and do-support, choose word order for the full dependent repair (`what did I want → what I wanted` in `She asked me ...`). |
| Possession and apostrophes | An apostrophe-only repair to an overtly expressed genitive is orthography (`Danas cup → Dana's cup`). Building the possessive noun phrase is grammar (`the bicycle Nina → Nina's bicycle`). An apostrophe-only repair to a contraction is also orthography. A pronoun form change like `we → us` remains grammar. |
| Preposition and word combination | Use grammatical prepositions for productive relations such as time or location (`on noon → at noon`). Use lexical selection when an individual word governs the accompaniment (`discussed about → discussed`). Use collocation for a conventional pairing with otherwise valid words (`do a decision → make a decision`), and fixed expression for a malformed idiom or fixed phrase. Use derivation for the wrong member of a word family. |
| Commas and sentence boundaries | A comma splice or missing break between autonomous sentences uses the boundary rule, even if a semicolon supplies the repair. Use clause commas for structural separators inside one sentence and parentheticals for paired boundaries of a nonessential relative or appositive. A comma in a numbered reference such as `p., 12` belongs to `punctuation.other`. A redundant object in a degree clause belongs to `grammar.syntax.other` in v1. |

### Russian precedence

| Overlap | Classify by the decisive evidence |
| --- | --- |
| Government, preposition, agreement and inflection | If a missing or changed head-selected construction drives a dependent case or prepositional form, use `grammar.case.head_government` (`похож с отцом → похож на отца`, `любоваться заката → любоваться закатом`). An unchanged preposition that itself selects another case takes `preposition_case` (`к станцию → к станции`). When the noun is already in the required case and only its dependent mismatches, use `grammar.agreement.modifier` (`фотографии старый города → фотографии старого города`). Use `syntactic_case` when the required case comes from a syntactic role such as subject. Use `inflection` for a malformed realization of an otherwise identifiable case (`на этих стулах → на этих стульях`). |
| Government and grouping | In `с новая соседка → с новой соседкой`, the source words agree with each other. The unchanged preposition requires instrumental and both words change for that single cause. If the original head and modifier show separable mistakes, label them separately only when the original and the correction establish each relation. Russian treats head-selected prepositional constructions as government. Productive relations such as `в поверхность → на поверхность` go under grammatical prepositions. |
| Number, gender, agreement and numerals | When the noun itself has the wrong number or gender, include changes to its agreeing dependents in that mistake. If the noun is appropriate, classify the mismatching modifier or predicate. A numeral's own faulty form takes `grammar.numerals.declension`. The wrong dependent noun form selected by the numeral takes `grammar.numerals.noun_form`. |
| Tense, aspect, motion and conjugation | Use aspect for a perfective/imperfective choice, including the imperfective selected after `начал`. Use motion for an identifiable directional pair (`хожу → иду` in one ongoing trip toward a destination) or a transparent change of spatial prefix. Some habitual contexts license a directional form. Widen to the relevant fallback when evidence fixes the topic but fails to distinguish its rules. A malformed stem such as `ехает → едет` takes conjugation. A changed ending that repairs a mismatch with the subject takes agreement. An ending-vowel-only repair with intact stem and unambiguous person and number, as in `дышут → дышат`, uses the orthographic ending rule. |
| `-тся/-ться`, `НЕ/НИ`, and word spacing | `не хочет учится → не хочет учиться` takes the spelling rule for `-тся/-ться` because the infinitive is clear from the construction and only the conventional written ending is wrong. Use the grammatical infinitive rule when a genuinely different form is required (`хочет читает → хочет читать`). The choice of `не` or `ни` in an established construction has precedence over general spelling. A boundary-only edit with the same particle or prefix takes the negation spacing rule. Use the general spacing rule for `во время → вовремя` in a context that means “on time”. |
| Structural punctuation and direct speech | Classify commas, colons, or dashes by their function. A mark between clauses inside one complex sentence uses `complex`. Delimiters for introductions, direct address, or a detached construction use their dedicated rule, even if there are two marks. A dependent capital letter in `Свет погас мы ... → Свет погас. Мы ...` belongs to the sentence-boundary repair. An obligatory colon and quote delimiters in one direct-speech construction form one group. An extraneous subject–predicate comma has the structural topic fallback. Punctuation inside a numbered reference has the category fallback. |

## Research and reuse

- ERRANT separates common surface error types and motivates explicit edit alignment. Gramika uses the underlying linguistic cause for learning and keeps insertion, deletion and replacement in the anchors. ERRANT software is MIT-licensed. The W&I+LOCNESS data in the shared task have noncommercial terms. [ERRANT paper](https://aclanthology.org/P17-1074/) · [ERRANT repository license](https://github.com/chrisjbryant/errant) · [BEA-2019 dataset terms](https://www.cl.cam.ac.uk/research/nl/bea2019st/)
- Cambridge's description of person and number agreement informed the boundary between finite agreement and related verb-form errors. [English Grammar Today](https://dictionary.cambridge.org/us/grammar/british-grammar/subject-verb-agreement)
- The Russian Learner Corpus motivated the separation of government and agreement. V1 merges government across head parts of speech and merges modifier agreement across features to avoid labels that compete over the same edit. The historical corpus and its derived data serve as research references here. The cited paper is CC BY-NC 4.0. [Russian Learner Corpus paper](https://aclanthology.org/2024.lrec-main.1241/)
- LORuGEC motivated explicit Russian orthography and punctuation rules and the use of unchanged controls. Its diagnostic focus would overrepresent particular problems if copied as a product taxonomy. The experiment code repository carries Apache-2.0. Treat the worksheet and any other data artifacts as separate reuse decisions. Normative Russian treatment of `НЕ/НИ`, `Н/НН`, and structurally required punctuation follows the distinctions supported by the academic reference. [LORuGEC paper](https://aclanthology.org/2025.bea-1.38/) · [Code repository license](https://github.com/AlexeySorokin/LORuGEC/blob/main/LICENSE) · [Lopatin academic reference](https://gramota.ru/biblioteka/spravochniki/pravila-russkoy-orfografii-i-punktuatsii)

The [research proposal](deep-research-on-taxonomy.md) informed the design. Its downloadable attachments were unavailable. The checked-in fixtures are newly written synthetic text. They use no external corpus sentences or code, private corrections, or annotations from the model being evaluated. The observed transposition rule, functional punctuation grouping, distinction between possessive formation and apostrophe spelling, and reduced set of overlapping Russian morphology labels take precedence over the proposal.

## Fixture format and coverage

Use the [English fixture v1](../../apps/server/benchmark-fixtures/analysis/en.json) and [Russian fixture v2](../../apps/server/benchmark-fixtures/analysis/ru.json), both with taxonomy v1. Russian fixture v2 isolates the lexical replacement in `ru-045` and makes the habitual cycling context explicit in `ru-032`. Each file declares the language, fixture version, taxonomy version, and provenance. Stable item IDs are `en-001` through `en-100` and `ru-001` through `ru-100`. Each item carries exact texts, language, and `expectedMistakes`. Each mistake carries one `ruleId`, one or more paired `spans`, and a `note` when grouping or a boundary warrants explanation. Every span's `original` and `corrected` anchors have `start`, `end`, and exact `text`.

Offsets are zero-based, half-open JS UTF-16 ranges, and preserve case, normalization, whitespace and line endings exactly as stored. An insertion has an empty original anchor, and a deletion has an empty corrected anchor. Include a space in an anchor if the edit adds or removes it. To anchor an ambiguous repeated fragment, use its actual range in the source and target. Whole-word anchors are appropriate for lexical or morphological replacements. Punctuation may use one-character spans. Changes outside the annotated spans are forbidden in these fixtures. Anchors are evaluation data. Production model anchoring and scoring are specified separately in Phase 2.

The four batch arrays in each file list fixture IDs in scenario order. They include changed and unchanged inputs and distinct originals with the same corrected text. Correlate by the fixture ID even when the texts or fragments repeat. A later benchmark can use these arrays to exercise item isolation and local skipping in addition to its performance comparisons.

| Coverage | English | Russian |
| --- | ---: | ---: |
| Text pairs | 100 | 100 |
| Unchanged controls | 14 | 14 |
| Items with multiple independent errors | 8 | 5 |
| Mistakes with multiple span pairs | 4 | 6 |
| Total annotated mistakes | 94 | 91 |
| Covered topics | 14 of 14 | 16 of 16 |
| Covered specific rules | 37 of 37 | 49 of 49 |
| Explicit topic and category fallback examples | 1 each | 1 each |
| Longest source (UTF-16 code units) | 630 | 580 |

The following counts are mistakes by topic. The category fallback is counted directly under punctuation. Topic fallbacks are included in their topic totals.

| Category | English topics | Russian topics |
| --- | --- | --- |
| Grammar | **50**. Determiners 5, nouns 5, pronouns 5, verbs 21, prepositions 3, syntax 11. | **46**. Case 9, agreement 9, nominals 5, verbs 10, motion 3, numerals 4, syntax 6. |
| Lexical usage | **11**. Choice 4, combinations 7. | **6**. Choice 3, combinations 3. |
| Orthography | **20**. Word 8, boundaries 4, capitalization 3, apostrophes 5. | **25**. Word 12, boundaries 3, negation 4, verb endings 3, capitalization 3. |
| Punctuation | **13**. Structure 8, marks 4, category fallback 1. | **14**. Structure 10, marks 3, category fallback 1. |

Additional edge coverage includes adjacent punctuation and spelling, repeated errors with identical source and target fragments, Cyrillic/Latin confusables, emoji before anchors, decomposed accents, and LF/CRLF. These are diagnostic examples. Their relative counts do not estimate real-world prevalence, and many rules have only one example. The fixtures provide no accuracy, latency, or cost measurements for any model.

## Annotation provenance and human review

The implementing agent independently composed the synthetic pairs, assigned rules and spans case by case, and reviewed the labels. The automated tests verify structural agreement with the registry and exact alignment. Independent human linguistic review is required before using the fixtures as verified gold at the benchmark quality gate. Keep the fixture version fixed for a comparison, and record a new fixture version if expected corrections, groups or labels change.

`reviewNote` flags priorities for that review. Each case has an explicit strict annotation. The current datasets contain no alternate gold labels.

- English `en-040` needs the intended lexical context confirmed. `en-067` needs the introductory clause comma reviewed. `en-092` tests preservation of British collective-noun agreement.
- Russian `ru-017` tests grouped propagation of a noun's gender. `ru-047` tests word formation versus spelling. `ru-084` tests the selected sentence boundary in an asyndetic pair. `ru-089` and `ru-090` are controls for meaning and the optional use of `ё`.
- In the broader review, check English countability against article choice and lexical against grammatical prepositions. Check Russian government versus agreement, aspect versus motion, `НЕ/НИ`, and mandatory versus optional punctuation. These distinctions most affect consistency when the evidence is limited.

## Verification

The eight focused [registry](../../apps/server/test/taxonomy.test.ts) and [fixture](../../apps/server/test/analysis-taxonomy-fixtures.test.ts) tests pass. Server lint and the TypeScript build pass. The previous full server suite passed 416 of 418 tests. Both failures also reproduced in a local snapshot of `master` at `4dbbaeb`. The unauthenticated model-preference test expects the stored fallback to be reset, and the missing-static-asset test expects HTTP 404 where the SPA fallback serves HTTP 200. No live provider requests were involved.
