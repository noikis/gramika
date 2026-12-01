# Gramika Phase One Taxonomy Research — Rebuilt Package

## Deliverables and verification

The research package has been rebuilt from scratch and, this time, the artefacts were actually created and programmatically reopened before I am giving you the links. The package contains a **44-rule English taxonomy, a 53-rule Russian taxonomy, and 120 synthetic benchmark fixtures: 60 English and 60 Russian**. Every benchmark span in `benchmark-seed.json` was generated using the proposed JavaScript-compatible UTF-16 half-open convention and verified by slicing the original/corrected string back to the declared fragment.

The Gramika master specification was available during this research run and confirms the important constraints we established: independent English/Russian taxonomies, the `Category → Topic → Specific rule` hierarchy, one primary classification per underlying error, broader fallbacks, classification of only changes actually made by the strict correction, grouping of linguistically dependent edits, and exclusion of stylistic rewriting. fileciteturn0file3 fileciteturn0file5 The separate `01-taxonomy.md` file was **not discoverable through the accessible File Library**, so I am not claiming to have consulted that file during this redo.

All requested deliverables are available separately:

- [Download gramika-phase1-research.md](sandbox:/mnt/data/gramika-phase1-research/gramika-phase1-research.md)
- [Download taxonomy-proposal.json](sandbox:/mnt/data/gramika-phase1-research/taxonomy-proposal.json)
- [Download classifier-taxonomy-en.txt](sandbox:/mnt/data/gramika-phase1-research/classifier-taxonomy-en.txt)
- [Download classifier-taxonomy-ru.txt](sandbox:/mnt/data/gramika-phase1-research/classifier-taxonomy-ru.txt)
- [Download benchmark-seed.json](sandbox:/mnt/data/gramika-phase1-research/benchmark-seed.json)
- [Download benchmark-seed-en.md](sandbox:/mnt/data/gramika-phase1-research/benchmark-seed-en.md)
- [Download benchmark-seed-ru.md](sandbox:/mnt/data/gramika-phase1-research/benchmark-seed-ru.md)
- [Download manifest.json](sandbox:/mnt/data/gramika-phase1-research/manifest.json)
- [Download self-contained rebuild-package.py](sandbox:/mnt/data/gramika-phase1-research/rebuild-package.py)
- [Download the complete ZIP package](sandbox:/mnt/data/gramika-phase1-research-package.zip)

The fallback `rebuild-package.py` embeds the complete canonical contents of the seven requested files rather than placeholders. If attachment delivery ever misbehaves again, that one script can reconstruct the individual files locally without another research run.

## Research basis and resulting design

For English, ERRANT is the strongest direct precedent for this product problem. Bryant, Felice and Briscoe designed ERRANT specifically to take an original/corrected English pair, extract edits and classify them under a dataset-independent error framework. Their evaluation found human experts rated its extracted/classified edits “Good” or “Acceptable” in at least 95% of evaluated cases. citeturn762064search0 ERRANT's established inventory includes distinctions such as determiner, punctuation, spelling, noun number/possessive, verb form, subject–verb agreement, tense and word order, which strongly supports using a compact rather than encyclopaedic product taxonomy. citeturn157324search14turn157324search5

The BEA-2019 shared task subsequently used ERRANT for evaluation and introduced W&I+LOCNESS to cover a substantially wider range of learner and native English proficiency than older GEC benchmarks. citeturn762064search1turn762064search3 Cambridge's English Grammar Today independently supports distinctions among determiners, pronouns, prepositions, finite and non-finite verb forms, verb complementation patterns, relative clauses, negation and subject–verb agreement, while also explicitly treating collocation as an important lexical learning dimension. citeturn125673search0turn125673search1turn125673search2 That is why the Gramika proposal separates grammatical prepositions from lexically governed collocations rather than putting every preposition replacement under one label.

Russian required a genuinely different design rather than an English translation. The Russian Learner Corpus explicitly focuses on learner strategies and syntactic relations such as **agreement and government**, and its simplified automatic annotation inventory covers phenomena including word order, tense, noun number and gender, government, case agreement, person/number/gender agreement, reflexivity, aspect, conjunctions, prepositions, invalid inflection, lexical choice, constructions, orthography and spelling. citeturn762064search2turn157324search9 Rozovskaya and Roth's RULEC-GEC work likewise treats Russian as a morphologically rich GEC problem and shows why grammatical morphology deserves first-class representation rather than being collapsed into generic “grammar”. citeturn762064search4

LORuGEC provides a complementary rule-oriented Russian resource. Its 2025 release contains **48 rule-labelled rules, 348 validation sentences and 612 test sentences**, with substantial emphasis on spelling and punctuation. citeturn762064search5turn157324search13 This influenced the Russian taxonomy's more explicit treatment of `НЕ/НИ`, `-тся/-ться`, word boundaries/hyphenation, complex-sentence punctuation, detached constructions and homogeneous members.

For normative Russian orthography and punctuation, the research uses Gramota.ru's academic resources as orientation. Gramota describes the 1956 spelling/punctuation rules as the formally operative rules while also publishing an updated academic reference intended to reflect contemporary usage and writing practice. citeturn200030search5turn200030search6 Its punctuation guidance also explicitly distinguishes structurally determined punctuation from cases permitting contextual or authorial choice, which is important for avoiding false “mistakes” in Gramika. citeturn125673search7

The final design therefore uses four high-level categories in each language — grammar, lexical usage, orthography and punctuation — but **does not force equivalent topic inventories underneath them**. Russian gets dedicated case/government, agreement, aspect, motion-verb, numeral and orthographic structures that do not have meaningful one-to-one English equivalents.

## Canonical taxonomy

The exact canonical representation, including category records, topic records, parent IDs, descriptions, version metadata, fallbacks and offset convention, is in [taxonomy-proposal.json](sandbox:/mnt/data/gramika-phase1-research/taxonomy-proposal.json). The complete specific-rule inventory is reproduced below so the taxonomy remains recoverable from this answer even if file delivery fails again.

```text
TAXONOMY VERSION: 1.0.0-research-proposal
HIERARCHY: Category → Topic → Specific rule
UNKNOWN IDS: forbidden
STYLE: excluded
PRIMARY CLASSIFICATION: exactly one per underlying mistake
DEPENDENT EDITS: grouped
INDEPENDENT ERRORS: split
OFFSETS: UTF-16 code units, half-open [start,end)

ENGLISH — 44 specific rules

en.grammar.verbs.tense
  Verb tense — Wrong tense choice with the intended verb.

en.grammar.verbs.aspect
  Aspect — Wrong perfect/progressive construction.

en.grammar.verbs.form_after_aux
  Verb form after auxiliary — Non-base form where an auxiliary/modal requires base form.

en.grammar.verbs.participle
  Participle form — Wrong participle morphology in perfect/passive constructions.

en.grammar.verbs.infinitive_gerund
  Infinitive/gerund pattern — Wrong infinitive versus -ing complement.

en.grammar.verbs.auxiliary
  Auxiliary — Missing or unnecessary grammatical auxiliary.

en.grammar.verbs.negation
  Verb negation — Malformed verbal negation.

en.grammar.verbs.other
  Other verb grammar — Verb-system fallback.

en.grammar.agreement.subject_verb
  Subject–verb agreement — Finite verb disagrees with subject in person/number.

en.grammar.agreement.other
  Other agreement — Agreement fallback.

en.grammar.nouns.number
  Noun number — Wrong singular/plural noun form.

en.grammar.nouns.countability
  Countability — Wrong count/mass noun construction.

en.grammar.nouns.possessive
  Noun possessive — Wrong noun possessive morphology.

en.grammar.nouns.other
  Other noun grammar — Noun fallback.

en.grammar.determiners.article_missing
  Missing article — Required a/an/the is absent.

en.grammar.determiners.article_extra
  Extra article — Article present where grammar disallows it.

en.grammar.determiners.article_choice
  Article choice — Wrong a/an/the choice.

en.grammar.determiners.demonstrative
  Demonstrative — Wrong this/that/these/those form.

en.grammar.determiners.quantifier
  Quantifier — Wrong much/many, few/little, each/every, etc.

en.grammar.determiners.other
  Other determiner — Determiner fallback.

en.grammar.pronouns.case
  Pronoun case — Wrong subject/object/possessive pronoun form.

en.grammar.pronouns.reference
  Pronoun reference/form — Wrong reflexive or grammatical pronoun form.

en.grammar.pronouns.missing_extra
  Missing/extra pronoun — Required dummy pronoun missing or illicit redundant pronoun present.

en.grammar.prepositions.grammatical
  Grammatical preposition — Preposition chosen by grammatical construction rather than lexical collocation.

en.grammar.clauses.relative
  Relative clause — Wrong relative marker or structure.

en.grammar.clauses.conjunction
  Conjunction/subordinator — Wrong, missing or extra grammatical linker.

en.grammar.clauses.complementation
  Clause complementation — Wrong finite/non-finite clause pattern not covered by infinitive/gerund.

en.grammar.word_order.required
  Required word order — Order violates standard English syntax.

en.grammar.comparison.form
  Comparative/superlative — Malformed comparison form.

en.grammar.other
  Other grammar — Category fallback for grammar.

en.lexical.choice.wrong_word
  Wrong word — Content word is semantically or functionally wrong.

en.lexical.choice.derivation
  Derivational choice — Wrong member of a word family/part of speech.

en.lexical.collocation.preposition
  Lexically selected preposition — Verb/adjective/noun conventionally selects another preposition.

en.lexical.collocation.verb_noun
  Verb–noun collocation — Unidiomatic conventional verb–noun combination.

en.lexical.other
  Other lexical usage — Category fallback; style excluded.

en.orthography.spelling.word
  Spelling — Nonstandard spelling; do not infer keyboard cause.

en.orthography.boundary.spacing_hyphen
  Spacing/hyphenation — Wrong lexical spacing, joining or hyphenation.

en.orthography.case.capitalisation
  Capitalisation — Wrong upper/lower case by orthographic convention.

en.orthography.apostrophe.contraction
  Contraction apostrophe — Malformed contraction apostrophe.

en.orthography.apostrophe.possessive
  Possessive apostrophe — Malformed possessive apostrophe.

en.orthography.other
  Other orthography — Category fallback for orthography.

en.punctuation.comma
  Comma — Missing, extra or misplaced required comma.

en.punctuation.terminal
  Terminal punctuation — Wrong sentence-final mark.

en.punctuation.other
  Other punctuation — Category fallback for punctuation.


RUSSIAN — 53 specific rules

ru.grammar.case.government_verb
  Глагольное управление — Глагол требует другой падеж/предложную форму зависимого.

ru.grammar.case.government_nominal
  Управление при имени — Существительное/прилагательное требует другую зависимую форму.

ru.grammar.case.preposition_case
  Падеж после предлога — При том же предлоге выбран неверный падеж.

ru.grammar.case.case_form
  Форма падежа — Падежная функция ясна, но окончание/форма ненормативны.

ru.grammar.case.subject_oblique
  Подлежащее в косвенном падеже — Обычное подлежащее ошибочно оформлено косвенным падежом.

ru.grammar.case.other
  Другой падеж/управление — Падежный fallback.

ru.grammar.agreement.gender
  Согласование по роду — Зависимое слово/сказуемое не согласовано по роду.

ru.grammar.agreement.number
  Согласование по числу — Нарушено согласование по числу.

ru.grammar.agreement.case
  Согласование по падежу — Зависимое слово не совпадает с контроллером по падежу.

ru.grammar.agreement.subject_predicate
  Подлежащее–сказуемое — Сказуемое не согласовано с подлежащим.

ru.grammar.agreement.other
  Другое согласование — Agreement fallback.

ru.grammar.nouns.number
  Число существительного — Неверное число существительного.

ru.grammar.nouns.inflection
  Словоизменение существительного — Ненормативная форма существительного вне более точной case/number метки.

ru.grammar.adjectives.short_full
  Краткая/полная форма — Неверный выбор краткой/полной формы.

ru.grammar.adjectives.comparison
  Степень сравнения — Ненормативная сравнительная/превосходная форма.

ru.grammar.pronouns.form
  Форма местоимения — Неверная грамматическая форма местоимения.

ru.grammar.pronouns.reflexive
  Возвратное местоимение — Неверный выбор себя/свой и личного/притяжательного местоимения.

ru.grammar.verbs.tense
  Время глагола — Неверное время при сохранении основного значения.

ru.grammar.verbs.aspect
  Вид глагола — Неверный совершенный/несовершенный вид.

ru.grammar.verbs.infinitive
  Инфинитив — Неверный выбор инфинитива/личной формы.

ru.grammar.verbs.reflexive
  Возвратность глагола — Неверное наличие/отсутствие -ся как грамматическая валентность.

ru.grammar.verbs.mood
  Наклонение — Неверная форма наклонения/условной конструкции.

ru.grammar.verbs.other
  Другая грамматика глагола — Verb fallback.

ru.grammar.motion.directionality
  Глаголы движения: направленность — Неверный идти/ходить, ехать/ездить и т. п.

ru.grammar.motion.prefix
  Приставочный глагол движения — Неверная приставка при прозрачном направлении/траектории.

ru.grammar.motion.other
  Другой глагол движения — Motion fallback.

ru.grammar.numerals.declension
  Склонение числительного — Неверная форма самого числительного.

ru.grammar.numerals.government
  Управление при числительном — Неверная форма существительного в количественной конструкции.

ru.grammar.syntax.conjunction
  Союзная конструкция — Неверный, лишний или пропущенный союз.

ru.grammar.syntax.word_order
  Грамматический порядок слов — Только явно ненормативный, не стилистический порядок.

ru.grammar.syntax.other
  Другой синтаксис — Syntax fallback.

ru.grammar.other
  Другая грамматика — Category fallback for grammar.

ru.lexical.choice.wrong_word
  Неверное слово — Лексема неверна по значению/употреблению.

ru.lexical.choice.derivation
  Словообразовательный выбор — Неверная производная лексема/часть речи.

ru.lexical.collocation.preposition
  Лексически обусловленный предлог — Головная лексема требует другой предложной/беспредложной формы.

ru.lexical.collocation.verb_noun
  Лексическая сочетаемость — Ненормативное устойчивое сочетание.

ru.lexical.other
  Другая лексика — Category fallback; style excluded.

ru.orthography.spelling.word
  Орфография слова — Ненормативное буквенное написание без вывода о причине.

ru.orthography.boundary.join_split
  Слитно/раздельно — Ошибочная граница слова/сочетания.

ru.orthography.boundary.hyphen
  Дефис — Неверное наличие/отсутствие дефиса.

ru.orthography.negation.ne_ni
  НЕ/НИ — Неверный выбор не/ни.

ru.orthography.negation.join_split
  НЕ слитно/раздельно — Неверное написание не с частью речи.

ru.orthography.soft_hard.tsya
  -тся/-ться — Орфографическая ошибка -тся/-ться, когда синтаксическая форма уже определена.

ru.orthography.soft_hard.sign
  Ь/Ъ — Неверный мягкий или твёрдый знак.

ru.orthography.case.capitalisation
  Прописная/строчная — Неверный регистр по норме.

ru.orthography.graph.alphabet_mix
  Смешение алфавитов — Латинская/иная буква внутри русского слова.

ru.orthography.other
  Другая орфография — Category fallback for orthography.

ru.punctuation.complex
  Сложное предложение — Знак между частями сложного предложения.

ru.punctuation.detached
  Обособленные конструкции — Причастные/деепричастные/уточняющие конструкции.

ru.punctuation.homogeneous
  Однородные члены — Пунктуация при однородных членах/союзах.

ru.punctuation.intro_address
  Вводные/обращения — Обособление вводных компонентов и обращений.

ru.punctuation.sentence
  Прочая пунктуация — Тире, двоеточие, кавычки, конечные знаки.

ru.punctuation.other
  Другая пунктуация — Category fallback for punctuation.
```

Several precedence decisions are particularly important for the implementation agent. Russian **government should outrank generic case** when a lexical head determines the dependent form; agreement should outrank generic case when the dependent simply fails to match its controller; and `case_form` should be reserved for malformed realisation of a case whose syntactic role is already clear. This follows the useful RLC distinction between syntactic government and agreement rather than flattening all Russian morphology into case errors. citeturn762064search2turn157324search0

For example, `ждать автобусу → ждать автобуса` is government. `в новом школа → в новой школе` potentially contains both agreement and noun-case realisation. `с дочерьюми → с дочерьми` is a malformed case form rather than a new case selection. Gramota's description of Russian endings likewise identifies agreement and government as distinct grammatical relations realised through word forms. citeturn200030search15

Russian aspect and motion verbs are deliberately separate. A correction such as `прочитал → читал` can be aspectual; `идти → ходить` is better represented through the special Russian motion-verb system when single-direction versus habitual/multidirectional movement is the reason for the correction. When that distinction cannot safely be inferred from the pair, the classifier should widen to the relevant fallback rather than hallucinating a precise analysis.

English has a similarly important precedence chain. `Yesterday I go → went` is tense; `can sings → can sing` is form after an auxiliary; `have went → have gone` is participle morphology; and `she go → she goes` is subject–verb agreement. Cambridge explicitly defines subject–verb agreement in terms of the person and number of the subject determining the finite verb form. citeturn125673search2

The taxonomy also intentionally refuses to infer **“typo” as a psychological cause** from text alone. `definately → definitely` is observable spelling. A valid-word substitution such as `insure → ensure` is safer as lexical choice when context establishes the intended meaning. The model should classify the evidence in the text pair, not guess whether a user slipped on a keyboard.

## Benchmark and validation protocol

The downloadable benchmark contains **120 complete fixtures: 60 English and 60 Russian**. It includes unchanged controls, insertion/deletion cases, grammar, lexical usage, spelling, orthography, punctuation and several deliberately boundary-sensitive examples. The exact text pairs, expected rule IDs, fragments, ranges, provenance and human-review flags are all present in [benchmark-seed.json](sandbox:/mnt/data/gramika-phase1-research/benchmark-seed.json).

I have **not reproduced all 120 full fixtures inline in this response** because doing so would add many thousands of low-value lines on top of the complete taxonomy above. No fixture data are missing from the artefacts: all 120 are present in the JSON and the two human-readable Markdown appendices, and the complete bytes are also embedded inside `rebuild-package.py`. The only shortfall is numerical: this research seed contains **60 rather than the eventual target of roughly 100 per language**. The research report therefore explicitly instructs the implementation/review phase to add at least 40 independently authored cases per language before freezing the benchmark as acceptance gold.

That remaining expansion should focus disproportionately on multi-error grouping, repeated identical fragments, paired punctuation, long inputs, Unicode edge cases, Russian government/agreement/aspect/motion ambiguities and English article/preposition/verb-form ambiguities. The 120 supplied fixtures are **synthetic research seeds and not human gold labels**; flagged cases should receive human linguistic review before being made hard acceptance criteria.

The proposed range convention is UTF-16 code units with half-open `[start,end)` ranges, matching ordinary JavaScript string indexing and the master specification's existing recommendation. fileciteturn0file5 Insertions and deletions may have a zero-width span on one side. Phase Two should never simply trust offsets emitted by the classifier: it should validate rule IDs, bounds and fragment/range correspondence and deterministically resolve repeated fragments.

Benchmark scoring should distinguish extraction from classification. First match predicted mistake groups to expected groups using their original/corrected spans; then score category, topic and specific-rule classification on matched groups. Report exact-span and relaxed-overlap extraction separately, along with grouping accuracy, hallucinated changes, invalid/unknown IDs, structured-output validity, repeated-run consistency, token use, latency and cost. English and Russian should be reported independently. No measured performance or acceptance threshold is claimed here because no live model benchmark was executed.

## Licensing, provenance and handoff

The synthetic benchmark does **not copy learner-corpus sentences**. This matters because useful research sources have different reuse conditions. ERRANT's software repository is MIT-licensed. citeturn813947search0turn813947search26 W&I+LOCNESS is distributed for non-commercial research use under its original conditions, so its raw learner text should not simply be incorporated into a commercial Gramika fixture repository without specific licence review. citeturn813947search5turn813947search22

The Russian Learner Corpus's 2024 work publishes open derived datasets and associated public repositories, but an implementer should confirm the licence of the exact RLC repository/data artefact before ingesting or redistributing it. citeturn813947search8turn813947search15 LORuGEC's public repository carries Apache-2.0. citeturn813947search2 The Russian National Corpus is materially more restrictive: its FAQ says published data are available exclusively for non-commercial research and educational use, and its terms prohibit broader reproduction/distribution without permission. citeturn125673search8turn125673search9 For Gramika, RNC should therefore be a linguistic research reference rather than a source of copied product fixtures.

The implementation agent should treat `taxonomy-proposal.json` as the **canonical research proposal**, not an immutable production contract. Stable IDs should be preserved once production data begin referring to them, and an ID must never later be recycled for a different linguistic meaning. Display labels/localisation can evolve independently. If benchmark testing shows that Gemma cannot consistently distinguish two narrow rules, merging upward is preferable to compensating with an enormous prompt.

The two classifier TXT files deliberately contain a much leaner representation than the full registry. That is the version worth starting with when benchmarking low-cost Gemma: ID, label and short discriminating description rather than long pedagogical explanations. The full JSON should remain the authoritative source for validation and UI metadata.

The main unresolved design risk is **linguistic review, not missing research**. The taxonomy is sufficiently complete to hand to the Phase One implementation agent now, but I would not freeze v1 until a human review specifically checks Russian government versus agreement, aspect and motion verbs, `НЕ/НИ`, optional punctuation, and English dialect-sensitive agreement, countability/articles and grammatical-preposition versus collocation boundaries. No repository files were written, and no TypeScript implementation, database work, scheduler/API/frontend work, OpenRouter call or paid benchmark was performed.
