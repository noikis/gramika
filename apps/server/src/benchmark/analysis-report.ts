import { getTaxonomy, resolveTaxonomyId } from '../insights/taxonomy'
import type { AnalysisCall } from '../insights'
import type { AnalysisBenchmarkRun } from './analysis-run'
import { normalizedMistakeKey, scoreAnalysisItem } from './analysis-scoring'
import { reportJson } from './report'

const ratio = (value: number, total: number) => (total ? value / total : null)
const classificationCounts = () => ({ matched: 0, correct: 0 })
const extractionCounts = () => ({ tp: 0, fp: 0, fn: 0 })
const classificationSummary = ({ correct, matched }: ReturnType<typeof classificationCounts>) => ({
  correct,
  matched,
  accuracy: ratio(correct, matched),
})

function recordClassification(counts: ReturnType<typeof classificationCounts>, correct: boolean) {
  counts.matched++
  if (correct) counts.correct++
}

function extractionSummary({ tp, fp, fn }: ReturnType<typeof extractionCounts>) {
  return {
    tp,
    fp,
    fn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
  }
}

type UsageField = 'inputTokens' | 'outputTokens' | 'totalTokens' | 'costUsd'
function measured(calls: AnalysisCall[], field: UsageField) {
  let sum = 0
  let knownCalls = 0
  let knownSubmittedItems = 0
  for (const { details, itemCount } of calls) {
    const value = details[field]
    if (value == null) continue
    sum += value
    knownCalls++
    knownSubmittedItems += itemCount
  }
  return {
    knownCalls,
    missingCalls: calls.length - knownCalls,
    knownSubmittedItems,
    missingSubmittedItems:
      calls.reduce((total, { itemCount }) => total + itemCount, 0) - knownSubmittedItems,
    sumKnown: knownCalls ? sum : null,
    meanPerKnownCall: ratio(sum, knownCalls),
    meanPerKnownSubmittedItem: ratio(sum, knownSubmittedItems),
  }
}

function increment(counts: Record<string, number>, key: string) {
  counts[key] = (counts[key] ?? 0) + 1
}

export function summarizeAnalysisRun(run: AnalysisBenchmarkRun) {
  const { dataset } = run
  const { language, taxonomyVersion } = dataset
  const taxonomy = getTaxonomy(language, taxonomyVersion)
  const categories = new Map(
    taxonomy.categories.map(({ id }) => [
      id,
      {
        extraction: extractionCounts(),
        category: classificationCounts(),
        topic: classificationCounts(),
        rule: classificationCounts(),
      },
    ]),
  )
  const fixtures = new Map(dataset.fixtures.map((item) => [item.id, item]))
  const calls: AnalysisCall[] = []
  const outcomes = {
    changedSucceeded: 0,
    changedFailed: 0,
    unchangedSkipped: 0,
    unchangedUnexpected: 0,
  }
  const errors: Record<string, number> = Object.create(null)
  const errorKinds = { permanent: 0, retryable: 0, 'invalid-output': 0 }
  const category = classificationCounts()
  const topic = classificationCounts()
  const rule = classificationCounts()
  const specificRule = classificationCounts()
  const fallback = {
    exactGoldFallback: classificationCounts(),
    predicted: { specific: 0, 'topic-fallback': 0, 'category-fallback': 0 },
    gold: { specific: 0, 'topic-fallback': 0, 'category-fallback': 0 },
    unmatchedPredicted: { specific: 0, 'topic-fallback': 0, 'category-fallback': 0 },
    unmatchedGold: { specific: 0, 'topic-fallback': 0, 'category-fallback': 0 },
  }
  const extraction = extractionCounts()
  const grouping = { exact: 0, splits: 0, merges: 0 }
  const repeats = new Map<string, string[]>()
  const byBatch = new Map<string, ReturnType<typeof scoreAnalysisItem>>()
  for (const attempt of run.attempts) {
    if (attempt.call) calls.push(attempt.call)
    for (const result of attempt.results) {
      const fixture = fixtures.get(result.requestId)!
      const gold = fixture.expectedMistakes
      if (result.status === 'failed') {
        increment(errors, result.error.code)
        errorKinds[result.error.kind]++
      }
      if (fixture.originalText === fixture.correctedText) {
        if (result.status === 'skipped') outcomes.unchangedSkipped++
        else outcomes.unchangedUnexpected++
        continue
      }
      const predicted = result.status === 'succeeded' ? result.mistakes : []
      if (result.status === 'succeeded') {
        outcomes.changedSucceeded++
        const keys = repeats.get(result.requestId) ?? []
        keys.push(normalizedMistakeKey(predicted))
        repeats.set(result.requestId, keys)
      } else {
        outcomes.changedFailed++
      }
      const score = scoreAnalysisItem(gold, predicted)
      byBatch.set(JSON.stringify([attempt.repeat, result.requestId]), score)
      const goldPaths = gold.map(({ ruleId }) =>
        resolveTaxonomyId(language, taxonomyVersion, ruleId),
      )
      const predictedPaths = predicted.map(({ ruleId }) =>
        resolveTaxonomyId(language, taxonomyVersion, ruleId),
      )
      goldPaths.forEach((path) => fallback.gold[path.rule.kind]++)
      predictedPaths.forEach((path) => fallback.predicted[path.rule.kind]++)
      extraction.tp += score.matches.length
      extraction.fp += score.falsePositives.length
      extraction.fn += score.falseNegatives.length
      grouping.exact += score.matches.length
      grouping.splits += score.splits.length
      grouping.merges += score.merges.length
      for (const match of score.matches) {
        const expected = goldPaths[match.gold]
        const actual = predictedPaths[match.predicted]
        const perCategory = categories.get(expected.category.id)!
        perCategory.extraction.tp++
        for (const counts of [category, perCategory.category]) {
          recordClassification(counts, expected.category.id === actual.category.id)
        }
        if (expected.topic) {
          for (const counts of [topic, perCategory.topic]) {
            recordClassification(counts, expected.topic.id === actual.topic?.id)
          }
        }
        const exact = expected.rule.id === actual.rule.id
        for (const counts of [rule, perCategory.rule]) recordClassification(counts, exact)
        recordClassification(
          expected.rule.kind === 'specific' ? specificRule : fallback.exactGoldFallback,
          exact,
        )
      }
      for (const index of score.falsePositives) {
        const path = predictedPaths[index]
        categories.get(path.category.id)!.extraction.fp++
        fallback.unmatchedPredicted[path.rule.kind]++
      }
      for (const index of score.falseNegatives) {
        const path = goldPaths[index]
        categories.get(path.category.id)!.extraction.fn++
        fallback.unmatchedGold[path.rule.kind]++
      }
    }
  }

  const changed = dataset.fixtures.filter((item) => item.originalText !== item.correctedText).length
  const compared =
    run.repeats > 1 ? [...repeats.values()].filter((keys) => keys.length === run.repeats) : []
  const equivalent = compared.filter((keys) => new Set(keys).size === 1).length
  const batches = { valid: 0, partial: 0, invalid: 0, unavailable: 0 }
  const callErrors: Record<string, number> = Object.create(null)
  const observedBatchSizes: Record<string, number> = Object.create(null)
  const returnedModels: Record<string, number> = Object.create(null)
  const providers: Record<string, number> = Object.create(null)
  let unknownResultIds = 0
  let unidentifiableResults = 0
  for (const call of calls) {
    batches[call.validation]++
    if (call.error) increment(callErrors, call.error.code)
    increment(observedBatchSizes, String(call.itemCount))
    increment(returnedModels, call.details.returnedModel ?? '(unavailable)')
    increment(providers, call.details.provider ?? '(unavailable)')
    unknownResultIds += call.unknownResultIds
    unidentifiableResults += call.unidentifiableResults
  }
  const latencies = calls.map(({ durationMs }) => durationMs).sort((a, b) => a - b)
  const percentile = (fraction: number) =>
    latencies[Math.ceil(latencies.length * fraction) - 1] ?? null
  return {
    sample: {
      cases: dataset.fixtures.length,
      changed,
      unchanged: dataset.fixtures.length - changed,
      plannedChanged: changed * run.repeats,
      plannedUnchanged: (dataset.fixtures.length - changed) * run.repeats,
      notRunChanged: changed * run.repeats - outcomes.changedSucceeded - outcomes.changedFailed,
      notRunUnchanged:
        (dataset.fixtures.length - changed) * run.repeats -
        outcomes.unchangedSkipped -
        outcomes.unchangedUnexpected,
    },
    strictExtraction: extractionSummary(extraction),
    classification: {
      category: classificationSummary(category),
      topic: classificationSummary(topic),
      rule: classificationSummary(rule),
      exactGoldSpecific: classificationSummary(specificRule),
      fallback: {
        ...fallback,
        exactGoldFallback: classificationSummary(fallback.exactGoldFallback),
      },
    },
    byCategory: Object.fromEntries(
      [...categories].map(([id, counts]) => [
        id,
        {
          extraction: extractionSummary(counts.extraction),
          category: classificationSummary(counts.category),
          topic: classificationSummary(counts.topic),
          rule: classificationSummary(counts.rule),
        },
      ]),
    ),
    grouping,
    consistency: {
      enabled: run.repeats > 1,
      compared: compared.length,
      equivalent,
      inconsistent: compared.length - equivalent,
      incomplete: run.repeats > 1 ? changed - compared.length : 0,
      rate: ratio(equivalent, compared.length),
    },
    validity: {
      ...outcomes,
      batches,
      callErrors,
      errors,
      errorKinds,
      unknownResultIds,
      unidentifiableResults,
      batchValidRate: ratio(batches.valid, calls.length),
      changedItemSuccessRate: ratio(
        outcomes.changedSucceeded,
        outcomes.changedSucceeded + outcomes.changedFailed,
      ),
      missingItems: errors['missing-result'] ?? 0,
      emptyChangedResults: errors['empty-changed-result'] ?? 0,
    },
    grounding: {
      unsupportedChangeResults: errors['unsupported-change'] ?? 0,
      ambiguousAnchorResults: errors['ambiguous-anchor'] ?? 0,
      incompleteCoverageResults: errors['incomplete-coverage'] ?? 0,
      anchorLimitResults: errors['anchor-limit'] ?? 0,
    },
    performance: {
      calls: calls.length,
      observedBatchSizes,
      returnedModels,
      providers,
      latencyMs: { p50: percentile(0.5), p95: percentile(0.95) },
      inputTokens: measured(calls, 'inputTokens'),
      outputTokens: measured(calls, 'outputTokens'),
      totalTokens: measured(calls, 'totalTokens'),
      costUsd: measured(calls, 'costUsd'),
    },
    itemScores: Object.fromEntries(byBatch),
  }
}

export function renderAnalysisReport(
  run: AnalysisBenchmarkRun,
  summary: ReturnType<typeof summarizeAnalysisRun>,
) {
  const data = reportJson({ run, summary })
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>Gramika analysis benchmark</title>
<style>
body { max-width: 70rem; margin: auto; padding: 1.5rem; font: 1rem/1.5 system-ui,sans-serif; }
pre { overflow-wrap: anywhere; white-space: pre-wrap; padding: 1rem; border: 1px solid; border-radius: .4rem; }
select { max-width: 100%; font: inherit; margin: .5rem; } summary { cursor: pointer; } :root { color-scheme: light dark; }
</style></head><body>
<h1>Analysis benchmark</h1><p id="description"></p><main id="dashboard"></main>
<script id="benchmark-data" type="application/json">${data}</script>
<script>
const {run, summary} = JSON.parse(document.getElementById('benchmark-data').textContent);
const dashboard = document.getElementById('dashboard');
function element(tag, value) { const el = document.createElement(tag); if (value != null) el.textContent = value; return el; }
function json(value) { return element('pre', JSON.stringify(value, null, 2)); }
document.getElementById('description').textContent = [
  run.mode === 'mock' ? 'Mock gold replay. No provider measurements.' : 'Live',
  run.status, run.dataset.language, run.configuration.model, 'batch ' + run.batchSize,
  run.repeats + ' repeat(s)', 'fixture v' + run.dataset.fixtureVersion, 'taxonomy v' + run.dataset.taxonomyVersion,
  run.analysisVersion, 'prompt ' + run.configuration.promptVersion
].join(' · ');
for (const [label, value] of [
  ['Sample and strict extraction', {sample: summary.sample, extraction: summary.strictExtraction}],
  ['Classification by category, topic and rule', summary.classification], ['Category breakdown', summary.byCategory],
  ['Grouping and consistency', {grouping: summary.grouping, consistency: summary.consistency}],
  ['Validation and grounding', {validity: summary.validity, grounding: summary.grounding}],
  ['Latency, observed usage and cost', summary.performance]
]) {
  const section = element('details'); section.open = label !== 'Category breakdown';
  section.append(element('summary', label), json(value)); dashboard.append(section);
}
const fixtures = new Map(run.dataset.fixtures.map(item => [item.id, item]));
const observations = run.attempts.flatMap(batch => batch.results.map(result => ({batch, result})));
dashboard.append(element('h2', 'Case inspection'));
const filter = element('select'); filter.id = 'filter';
for (const [value, text] of [['all', 'All recorded cases'], ['issues', 'Failures and scoring differences']]) {
  const option = element('option', text); option.value = value; filter.append(option);
}
const filterLabel = element('label', 'Show '); filterLabel.htmlFor = filter.id;
const select = element('select'); select.id = 'case';
const selectLabel = element('label', 'Case '); selectLabel.htmlFor = select.id;
const panel = element('section'); dashboard.append(filterLabel, filter, selectLabel, select, panel);
function score({batch, result}) { return summary.itemScores[JSON.stringify([batch.repeat, result.requestId])]; }
function issues(observation) {
  const itemScore = score(observation);
  if (observation.result.status === 'failed') return true;
  if (!itemScore) return observation.result.status !== 'skipped';
  const gold = fixtures.get(observation.result.requestId).expectedMistakes;
  return itemScore.falsePositives.length || itemScore.falseNegatives.length ||
    itemScore.matches.some(match => gold[match.gold].ruleId !== observation.result.mistakes[match.predicted].ruleId);
}
function render() {
  panel.replaceChildren();
  if (!select.value) { panel.append(element('p', 'No recorded cases in this view.')); return; }
  const observation = observations[Number(select.value)];
  const {result, batch} = observation;
  const fixture = fixtures.get(result.requestId);
  panel.append(
    element('h3', 'Original'), element('pre', fixture.originalText),
    element('h3', 'Corrected'), element('pre', fixture.correctedText),
    element('h3', 'Gold and normalized result'),
    json({reviewNote: fixture.reviewNote, gold: fixture.expectedMistakes, result, score: score(observation)}),
    element('h3', 'Batch call'),
    json(batch.call)
  );
}
function selectCases() {
  select.replaceChildren();
  observations.forEach((observation, index) => {
    if (filter.value === 'issues' && !issues(observation)) return;
    const option = element('option', observation.result.requestId + ' · repeat ' + observation.batch.repeat + ' · ' + observation.result.status);
    option.value = index; select.append(option);
  });
  render();
}
filter.addEventListener('change', selectCases);
select.addEventListener('change', render);
selectCases();
</script></body></html>`
}
