import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test, type TestContext } from 'node:test'
import { loadAnalysisDataset, parseAnalysisDataset } from '../src/benchmark/analysis-fixtures'
import { summarizeAnalysisRun } from '../src/benchmark/analysis-report'
import {
  createAnalysisReplayTransport,
  prepareAnalysisBenchmark,
  runAnalysisBenchmark,
} from '../src/benchmark/analysis-run'
import { normalizedMistakeKey, scoreAnalysisItem } from '../src/benchmark/analysis-scoring'
import type { AnalysisMistake, AnalysisSpan } from '../src/insights'

const article = 'grammar.determiners.article'
const fallback = 'grammar.determiners.other'
const configuration = { model: 'mock/test' }
const span = (start: number, before: string, target: number, after: string): AnalysisSpan => ({
  original: { start, end: start + before.length, text: before },
  corrected: { start: target, end: target + after.length, text: after },
})
const mistake = (spans: AnalysisSpan[], ruleId = article): AnalysisMistake => ({ spans, ruleId })
const two = [span(2, 'x', 2, 'y'), span(5, '', 5, ',')]
const file = (language: 'en' | 'ru') =>
  resolve(__dirname, '../benchmark-fixtures/analysis', `${language}.json`)
function output(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'gramika-analysis-'))
  t.after(() => {
    for (const entry of readdirSync(root)) {
      const directory = join(root, entry)
      for (const name of readdirSync(directory)) unlinkSync(join(directory, name))
      rmdirSync(directory)
    }
    rmdirSync(root)
  })
  return root
}

function smallFixture() {
  return parseAnalysisDataset(
    {
      language: 'en',
      fixtureVersion: 1,
      taxonomyVersion: 1,
      provenance: 'synthetic',
      fixtures: [
        {
          id: '</script><img src=x>',
          language: 'en',
          originalText: 'I saw bird.',
          correctedText: 'I saw a bird.',
          expectedMistakes: [mistake([span(6, '', 6, 'a ')])],
        },
        {
          id: 'timeout',
          language: 'en',
          originalText: 'I saw cat.',
          correctedText: 'I saw a cat.',
          expectedMistakes: [mistake([span(6, '', 6, 'a ')], fallback)],
        },
        {
          id: 'skip',
          language: 'en',
          originalText: 'No changes.',
          correctedText: 'No changes.',
          expectedMistakes: [],
        },
      ],
    },
    'en',
  )
}

test('fixture loader validates taxonomy, pair alignment, IDs and scenario order', () => {
  for (const language of ['en', 'ru'] as const) {
    const data = loadAnalysisDataset(file(language), language)
    assert.equal(data.fixtures.length, 100)
    const plan = prepareAnalysisBenchmark(data, configuration, 4, 2)
    assert.deepEqual(plan.order.slice(0, data.batches.flat().length), data.batches.flat())
    assert.equal(new Set(plan.order).size, 100)
    assert.equal(plan.maxRequests % 2, 0)
    assert.equal(plan.fixtureSha256.length, 64)
    assert.throws(() =>
      prepareAnalysisBenchmark(data, { ...configuration, taxonomyVersion: 99 }, 4, 1),
    )
    assert.throws(() => prepareAnalysisBenchmark(data, configuration, 9, 1))
  }
  assert.throws(() => loadAnalysisDataset(file('en'), 'ru'), /schema or language/)
  const data = smallFixture()
  const first = data.fixtures[0]
  for (const changed of [
    { ...first, expectedMistakes: [mistake([span(7, '', 6, 'a ')])] },
    { ...first, expectedMistakes: [mistake([span(6, '', 6, 'a ')], 'fake.rule')] },
    { ...first, expectedMistakes: [] },
  ]) {
    assert.throws(
      () => parseAnalysisDataset({ ...data, fixtures: [changed] }, 'en'),
      /exact anchors/,
    )
  }
  assert.throws(
    () => parseAnalysisDataset({ ...data, fixtures: [first, first] }, 'en'),
    /fixture IDs/,
  )
  assert.throws(
    () => parseAnalysisDataset({ ...data, batches: [[first.id, 'missing']] }, 'en'),
    /scenario batches/,
  )
})

test('strict scoring is one-to-one, label blind and compares complete groups including empty anchors', () => {
  const gold = [mistake(two), mistake([span(8, '!', 9, '')], 'punctuation.other')]
  const predicted = [
    mistake(two.toReversed(), fallback),
    mistake(two),
    mistake([span(8, '!', 9, '')]),
  ]
  assert.deepEqual(scoreAnalysisItem(gold, predicted), {
    matches: [
      { gold: 0, predicted: 0 },
      { gold: 1, predicted: 2 },
    ],
    falsePositives: [1],
    falseNegatives: [],
    splits: [],
    merges: [],
  })
  assert.deepEqual(
    scoreAnalysisItem([mistake(two)], [mistake([two[0]]), mistake([two[1]])]).splits,
    [{ gold: 0, predicted: [0, 1] }],
  )
  assert.deepEqual(
    scoreAnalysisItem([mistake([two[0]]), mistake([two[1]])], [mistake(two)]).merges,
    [{ predicted: 0, gold: [0, 1] }],
  )
  assert.deepEqual(
    scoreAnalysisItem([mistake(two)], [mistake([span(2, 'x__', 2, 'y__')]), mistake([two[1]])])
      .splits,
    [],
  )
  assert.notEqual(normalizedMistakeKey(gold), normalizedMistakeKey(predicted))
  assert.equal(
    normalizedMistakeKey(gold),
    normalizedMistakeKey([gold[1], { ...gold[0], spans: two.toReversed() }]),
  )
})

for (const language of ['en', 'ru'] as const) {
  test(`${language} full gold replay verifies mock output, real engine, report and unchanged controls`, async (t) => {
    const data = loadAnalysisDataset(file(language), language)
    const plan = prepareAnalysisBenchmark(data, configuration, 4, 2)
    const root = output(t)
    const { run, folder, summary } = await runAnalysisBenchmark({
      plan,
      mode: 'mock',
      transport: createAnalysisReplayTransport(plan),
      outputRoot: root,
    })
    assert.equal(run.status, 'completed')
    assert.deepEqual(
      summary.validity.errors,
      Object.create(null),
      JSON.stringify(
        run.attempts.flatMap(({ results }) => results.filter(({ status }) => status === 'failed')),
      ),
    )
    assert.equal(summary.validity.unchangedSkipped, 28)
    assert.equal(summary.validity.changedSucceeded, 172)
    const goldCount = language === 'en' ? 188 : 182
    assert.deepEqual(summary.strictExtraction, {
      tp: goldCount,
      fp: 0,
      fn: 0,
      precision: 1,
      recall: 1,
      f1: 1,
    })
    assert.equal(summary.classification.rule.accuracy, 1)
    assert.equal(summary.consistency.equivalent, 86)
    assert.equal(summary.performance.calls, plan.maxRequests)
    assert.equal(summary.performance.costUsd.sumKnown, null)
    assert.equal(summary.performance.costUsd.missingCalls, plan.maxRequests)
    assert.equal(
      readFileSync(join(folder, 'attempts.ndjson'), 'utf8').trim().split('\n').length,
      run.attempts.length,
    )
    const manifest = JSON.parse(readFileSync(join(folder, 'run.json'), 'utf8'))
    assert.equal(manifest.fixtureSha256, plan.fixtureSha256)
    assert.match(readFileSync(join(folder, 'report.html'), 'utf8'), /Mock gold replay/u)
  })
}

test('retains failed-call usage, separately scores classification and extraction, and escapes report data', async (t) => {
  const data = smallFixture()
  const plan = prepareAnalysisBenchmark(data, configuration, 2, 2)
  let attempts = 0
  let closed = false
  const { summary, folder } = await runAnalysisBenchmark({
    plan,
    outputRoot: output(t),
    mode: 'mock',
    transport: {
      async send() {
        attempts++
        return {
          details: attempts === 1 ? { inputTokens: 10, costUsd: 0.002 } : { costUsd: 0 },
          content: JSON.stringify({
            results: [
              {
                id: 1,
                edits: [{ before: '', after: 'a ', ruleId: attempts === 1 ? fallback : article }],
              },
              {
                id: 2,
                edits:
                  attempts === 1 ? [] : [{ before: '', after: 'a ', ruleId: 'punctuation.other' }],
              },
            ],
          }),
        }
      },
      async close() {
        closed = true
      },
    },
  })
  assert.equal(attempts, 2)
  assert.equal(closed, true)
  assert.deepEqual(summary.strictExtraction, {
    tp: 3,
    fn: 1,
    fp: 0,
    precision: 1,
    recall: 0.75,
    f1: 6 / 7,
  })
  assert.deepEqual(summary.classification.category, { correct: 2, matched: 3, accuracy: 2 / 3 })
  assert.deepEqual(summary.classification.rule, { correct: 1, matched: 3, accuracy: 1 / 3 })
  assert.equal(summary.classification.fallback.exactGoldFallback.accuracy, 0)
  assert.equal(summary.validity.emptyChangedResults, 1)
  assert.equal(summary.validity.batches.partial, 1)
  assert.equal(summary.performance.inputTokens.missingCalls, 1)
  assert.equal(summary.performance.costUsd.meanPerKnownSubmittedItem, 0.0005)
  assert.equal(summary.performance.costUsd.knownSubmittedItems, 4)
  assert.deepEqual(summary.consistency, {
    enabled: true,
    compared: 1,
    equivalent: 0,
    inconsistent: 1,
    incomplete: 1,
    rate: 0,
  })
  assert.doesNotMatch(readFileSync(join(folder, 'report.html'), 'utf8'), /<img src=x>/u)
})

test('accounts for provider-rejected, unattempted and misconfigured batches without retries', async (t) => {
  const data = smallFixture()
  const plan = prepareAnalysisBenchmark(data, configuration, 1, 2)
  let sent = 0
  const { run, summary } = await runAnalysisBenchmark({
    plan,
    mode: 'mock',
    outputRoot: output(t),
    transport: {
      async send() {
        sent++
        return {
          details: { costUsd: 0.01 },
          httpStatus: 401,
          error: { kind: 'permanent', code: 'provider-rejected' },
        }
      },
      async close() {},
    },
  })
  assert.equal(sent, 1)
  assert.equal(run.status, 'provider-rejected')
  assert.equal(summary.sample.notRunChanged, 3)
  assert.equal(summary.strictExtraction.fn, 1)
  assert.equal(summary.performance.costUsd.sumKnown, 0.01)
  const invalidConfig = prepareAnalysisBenchmark(
    data,
    { ...configuration, limits: { maxRequestBytes: 2 } },
    2,
    1,
  )
  assert.equal(invalidConfig.maxRequests, 0)
  const local = await runAnalysisBenchmark({
    plan: invalidConfig,
    mode: 'mock',
    transport: createAnalysisReplayTransport(invalidConfig),
    outputRoot: output(t),
  })
  assert.equal(local.summary.validity.errors['invalid-config'], 2)
  assert.equal(local.summary.validity.unchangedSkipped, 1)
  assert.equal(local.summary.performance.calls, 0)
  assert.deepEqual(summarizeAnalysisRun(local.run), local.summary)
})
