import type { AnalysisMistake, AnalysisSpan, Anchor } from '../insights/types'
import type { AnalysisFixture } from './analysis-fixtures'
import { orderedAnalysisSpans } from './analysis-fixtures'

export function exactSpanKey(spans: AnalysisSpan[]) {
  return JSON.stringify(
    orderedAnalysisSpans(spans).map(({ original, corrected }) => [
      original.start,
      original.end,
      original.text,
      corrected.start,
      corrected.end,
      corrected.text,
    ]),
  )
}

export function normalizedMistakeKey(mistakes: AnalysisMistake[]) {
  const keys = mistakes.map(({ ruleId, spans }) => JSON.stringify([ruleId, exactSpanKey(spans)]))
  return JSON.stringify(keys.sort())
}

type Interval = [number, number]
const sides = ['original', 'corrected'] as const

function union(ranges: Anchor[]): Interval[] {
  const intervals = ranges.toSorted((a, b) => a.start - b.start || a.end - b.end)
  const joined: Interval[] = []
  for (const { start, end } of intervals) {
    const last = joined.at(-1)
    if (last && start <= last[1]) last[1] = Math.max(last[1], end)
    else joined.push([start, end])
  }
  return joined
}

function contained(spans: AnalysisSpan[], container: AnalysisSpan[]) {
  return sides.every((side) => {
    const intervals = union(container.map((span) => span[side]))
    return spans.every(({ [side]: { start, end } }) =>
      intervals.some(([left, right]) => start >= left && end <= right),
    )
  })
}

function isPartition(whole: AnalysisSpan[], parts: AnalysisSpan[][]) {
  if (parts.length < 2) return false
  return sides.every(
    (side) =>
      JSON.stringify(union(whole.map((span) => span[side]))) ===
      JSON.stringify(union(parts.flat().map((span) => span[side]))),
  )
}

// Exact, label-blind one-to-one matching. Matching keys are equivalence
// classes, so stable original indexes suffice even if a key repeats.
export function scoreAnalysisItem(
  gold: AnalysisFixture['expectedMistakes'],
  predicted: AnalysisMistake[],
) {
  const goldByKey = new Map<string, number[]>()
  gold.forEach(({ spans }, index) => {
    const key = exactSpanKey(spans)
    const candidates = goldByKey.get(key) ?? []
    candidates.push(index)
    goldByKey.set(key, candidates)
  })
  const matches: { gold: number; predicted: number }[] = []
  const falsePositives: number[] = []
  predicted.forEach(({ spans }, index) => {
    const match = goldByKey.get(exactSpanKey(spans))?.shift()
    if (match === undefined) falsePositives.push(index)
    else matches.push({ gold: match, predicted: index })
  })
  const matchedGold = new Set(matches.map((match) => match.gold))
  const falseNegatives = gold.flatMap((_, index) => (matchedGold.has(index) ? [] : [index]))

  const splits = falseNegatives.flatMap((index) => {
    const whole = gold[index].spans
    const parts = falsePositives.filter((candidate) => contained(predicted[candidate].spans, whole))
    return isPartition(
      whole,
      parts.map((part) => predicted[part].spans),
    )
      ? [{ gold: index, predicted: parts }]
      : []
  })
  const merges = falsePositives.flatMap((index) => {
    const whole = predicted[index].spans
    const parts = falseNegatives.filter((candidate) => contained(gold[candidate].spans, whole))
    return isPartition(
      whole,
      parts.map((part) => gold[part].spans),
    )
      ? [{ predicted: index, gold: parts }]
      : []
  })
  return { matches, falsePositives, falseNegatives, splits, merges }
}
