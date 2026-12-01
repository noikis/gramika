import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { prepareAnalysisBatch, readAnalysisConfiguration } from '../insights/analysis/batch'
import type { RawAnalysisEdit } from '../insights/analysis/validation'
import { ANALYSIS_VERSION, createAnalysisService } from '../insights'
import { MAX_ANCHOR_CONTEXT } from '../insights/constants'
import type {
  AnalysisBatch,
  AnalysisConfiguration,
  AnalysisItem,
  AnalysisTransport,
} from '../insights'
import {
  orderedAnalysisSpans,
  type AnalysisDataset,
  type AnalysisFixture,
} from './analysis-fixtures'
import { renderAnalysisReport, summarizeAnalysisRun } from './analysis-report'
import { BenchmarkInputError } from './run'

export type AnalysisBenchmarkPlan = ReturnType<typeof prepareAnalysisBenchmark>
export type AnalysisBenchmarkAttempt = AnalysisBatch & {
  repeat: number
  batchNumber: number
}
export type AnalysisBenchmarkRun = {
  schemaVersion: 1
  analysisVersion: string
  mode: 'mock' | 'live'
  configuration: AnalysisBenchmarkPlan['configuration']
  dataset: AnalysisDataset
  fixtureSha256: string
  order: string[]
  batchSize: number
  repeats: number
  maxRequests: number
  startedAt: string
  endedAt: string | null
  status: 'running' | 'completed' | 'interrupted' | 'provider-rejected'
  attempts: AnalysisBenchmarkAttempt[]
}

function analysisItems(fixtures: AnalysisFixture[]): AnalysisItem[] {
  return fixtures.map(({ id, originalText, correctedText, language }) => ({
    requestId: id,
    originalText,
    correctedText,
    language,
  }))
}

export function prepareAnalysisBenchmark(
  dataset: AnalysisDataset,
  config: AnalysisConfiguration,
  batchSize: number,
  repeats: number,
) {
  const configuration = readAnalysisConfiguration({
    ...config,
    taxonomyVersion: config.taxonomyVersion ?? dataset.taxonomyVersion,
  })
  if (!configuration || configuration.taxonomyVersion !== dataset.taxonomyVersion) {
    throw new BenchmarkInputError(
      'Invalid analysis settings or taxonomy version differs from the fixture.',
    )
  }
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > configuration.limits.maxItems) {
    throw new BenchmarkInputError('Batch size must be an integer within the analysis item limit.')
  }
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 10) {
    throw new BenchmarkInputError('Repeat count must be an integer from 1 to 10.')
  }
  const byId = new Map(dataset.fixtures.map((fixture) => [fixture.id, fixture]))
  const scenarioIds = dataset.batches.flat()
  const scenario = new Set(scenarioIds)
  const order = [
    ...scenarioIds,
    ...dataset.fixtures.map(({ id }) => id).filter((id) => !scenario.has(id)),
  ]
  const batches = []
  for (let index = 0; index < order.length; index += batchSize) {
    const fixtures = order.slice(index, index + batchSize).map((id) => byId.get(id)!)
    const items = analysisItems(fixtures)
    const preparation = prepareAnalysisBatch(items, configuration)
    batches.push({ fixtures, items, willCall: preparation.status === 'ready' })
  }
  const maxRequests = batches.filter(({ willCall }) => willCall).length * repeats
  const fixtureSha256 = createHash('sha256').update(JSON.stringify(dataset)).digest('hex')
  return { dataset, configuration, batchSize, repeats, order, batches, maxRequests, fixtureSha256 }
}

type Options = {
  plan: AnalysisBenchmarkPlan
  mode: AnalysisBenchmarkRun['mode']
  transport: AnalysisTransport
  outputRoot: string
  shouldStop?: () => boolean
  onCreated?: (path: string) => void
  onProgress?: (completed: number, planned: number) => void
}

export async function runAnalysisBenchmark(options: Options) {
  const { plan, transport } = options
  try {
    const { dataset, configuration, batchSize, repeats, fixtureSha256, order, maxRequests } = plan
    mkdirSync(options.outputRoot, { recursive: true })
    const startedAt = new Date().toISOString()
    const folder = mkdtempSync(join(options.outputRoot, startedAt.replace(/[:.]/g, '-') + '-'))
    const manifest = join(folder, 'run.json')
    const checkpoint = join(folder, 'attempts.ndjson')
    const run: AnalysisBenchmarkRun = {
      schemaVersion: 1,
      analysisVersion: ANALYSIS_VERSION,
      mode: options.mode,
      dataset,
      configuration,
      batchSize,
      repeats,
      order,
      maxRequests,
      fixtureSha256,
      startedAt,
      endedAt: null,
      status: 'running',
      attempts: [],
    }
    writeFileSync(manifest, JSON.stringify(run, null, 2) + '\n', 'utf8')
    writeFileSync(checkpoint, '', 'utf8')
    options.onCreated?.(folder)
    const analyze = createAnalysisService({ transport })
    const planned = plan.batches.length * repeats
    for (let repeat = 1; repeat <= repeats && run.status === 'running'; repeat++) {
      for (const [index, batch] of plan.batches.entries()) {
        if (options.shouldStop?.()) {
          run.status = 'interrupted'
          break
        }
        const attempted = await analyze(batch.items, configuration)
        const result = { ...attempted, repeat, batchNumber: index + 1 }
        run.attempts.push(result)
        appendFileSync(checkpoint, JSON.stringify(result) + '\n', 'utf8')
        options.onProgress?.(run.attempts.length, planned)
        if (attempted.call?.error?.code === 'provider-rejected') {
          run.status = 'provider-rejected'
          break
        }
      }
    }
    if (run.status === 'running') run.status = 'completed'
    run.endedAt = new Date().toISOString()
    const summary = summarizeAnalysisRun(run)
    writeFileSync(manifest, JSON.stringify({ ...run, summary }, null, 2) + '\n', 'utf8')
    writeFileSync(join(folder, 'report.html'), renderAnalysisReport(run, summary), 'utf8')
    return { folder, run, summary }
  } finally {
    await transport.close()
  }
}

function replayEdits(fixture: AnalysisFixture): RawAnalysisEdit[] {
  const { originalText, correctedText, expectedMistakes } = fixture
  const spans = orderedAnalysisSpans(
    expectedMistakes.flatMap(({ ruleId, spans }, group) =>
      spans.map((span) => ({ ...span, ruleId, group: spans.length > 1 ? group + 1 : undefined })),
    ),
  )
  return spans.map(({ original, corrected, ruleId, group }, index) => {
    const previous = spans[index - 1]
    const next = spans[index + 1]
    const left = originalText.slice(
      Math.max(previous?.original.end ?? 0, original.start - MAX_ANCHOR_CONTEXT),
      original.start,
    )
    const right = originalText.slice(
      original.end,
      Math.min(next?.original.start ?? originalText.length, original.end + MAX_ANCHOR_CONTEXT),
    )
    return {
      ruleId,
      group,
      before: original.text,
      after: corrected.text,
      left:
        original.start === 0 && corrected.start === 0
          ? ''
          : left && left.isWellFormed()
            ? left
            : undefined,
      right:
        original.end === originalText.length && corrected.end === correctedText.length
          ? ''
          : right && right.isWellFormed()
            ? right
            : undefined,
    }
  })
}

// Gold replay exercises the actual prompt and parser. It has no provider or usage.
export function createAnalysisReplayTransport(plan: AnalysisBenchmarkPlan): AnalysisTransport {
  const sent = plan.batches.filter(({ willCall }) => willCall)
  let index = 0
  return {
    async send(body) {
      const batch = sent[index++ % sent.length]
      const request = body as { messages: { content: string }[] }
      const entries: { id: number; original: string; corrected: string }[] = JSON.parse(
        request.messages[1].content,
      )
      const fixtures = batch.fixtures.filter(
        (fixture) => fixture.originalText !== fixture.correctedText,
      )
      if (entries.length !== fixtures.length) throw new Error('Unexpected mock batch size.')
      const rows = entries.map(({ id, original, corrected }, position) => {
        const fixture = fixtures[position]
        if (original !== fixture.originalText || corrected !== fixture.correctedText) {
          throw new Error('Unexpected mock input order.')
        }
        return { id, edits: replayEdits(fixture) }
      })
      return { details: {}, content: JSON.stringify({ results: rows.reverse() }) }
    },
    async close() {},
  }
}
