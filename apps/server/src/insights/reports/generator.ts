import type { InsightsCoverage, InsightsReportSnapshot } from '@gramota/contracts'
import { iso } from '../analytics/service'
import { rate, rounded, type Observation } from '../analytics/statistics'

const MIN_TEXTS = 3
const MIN_WORDS = 100
// One mistake per 200 words is 0.5 mistakes per 100 words.
const WORDS_PER_MEANINGFUL_CHANGE = 200n

export type ReportPeriod = InsightsReportSnapshot['period']
type ReportSample = Pick<InsightsReportSnapshot, 'coverage' | 'metrics'>

export function activeRanges(
  period: ReportPeriod,
  activations: { startedAt: number; endedAt: number | null }[],
): ReportPeriod[] {
  const from = Date.parse(period.from)
  const to = Date.parse(period.to)
  const ranges: ReportPeriod[] = []
  for (const { startedAt, endedAt } of activations) {
    const start = Math.max(from, startedAt)
    const end = Math.min(to, endedAt ?? to)
    if (start >= end) continue
    const previous = ranges.at(-1)
    if (previous?.to === iso(start)) previous.to = iso(end)
    else ranges.push({ from: iso(start), to: iso(end) })
  }
  return ranges
}

export function sampleCoverage(rows: InsightsCoverage[]): InsightsCoverage {
  return rows.reduce(
    (sample, row) => ({
      total: sample.total + row.total,
      completed: sample.completed + row.completed,
      pending: sample.pending + row.pending,
      processing: sample.processing + row.processing,
      failed: sample.failed + row.failed,
      retryPending: sample.retryPending + row.retryPending,
      remaining: sample.remaining + row.remaining,
    }),
    { total: 0, completed: 0, pending: 0, processing: 0, failed: 0, retryPending: 0, remaining: 0 },
  )
}

export function compareWeekly(
  current: ReportSample,
  previous: ReportSample & { period: ReportPeriod },
  fullyActive: boolean,
): InsightsReportSnapshot['comparison'] {
  const base = { previous, direction: null, changePer100Words: null, relativeChangePercent: null }
  if (!fullyActive) return { ...base, state: 'partial-activation' }
  if (current.coverage.remaining || previous.coverage.remaining)
    return { ...base, state: 'incomplete-coverage' }
  const enough = ({ metrics }: ReportSample) =>
    metrics.texts >= MIN_TEXTS && metrics.words >= MIN_WORDS
  if (!enough(current) || !enough(previous)) return { ...base, state: 'insufficient-sample' }

  const currentRate = rate(current.metrics.mistakes, current.metrics.words)!
  const previousRate = rate(previous.metrics.mistakes, previous.metrics.words)!
  const change = currentRate - previousRate
  const currentWords = BigInt(current.metrics.words)
  const previousWords = BigInt(previous.metrics.words)
  const denominator = currentWords * previousWords
  const difference =
    BigInt(current.metrics.mistakes) * previousWords -
    BigInt(previous.metrics.mistakes) * currentWords
  const scaled = WORDS_PER_MEANINGFUL_CHANGE * difference
  return {
    previous,
    state: 'comparable',
    direction: scaled >= denominator ? 'increase' : scaled <= -denominator ? 'decrease' : 'stable',
    changePer100Words: rounded(change),
    relativeChangePercent: previousRate === 0 ? null : rounded((100 * change) / previousRate),
  }
}

export function inActiveRanges(
  { submittedAt }: Pick<Observation, 'submittedAt'>,
  ranges: ReportPeriod[],
) {
  return ranges.some(({ from, to }) => submittedAt >= from && submittedAt < to)
}
