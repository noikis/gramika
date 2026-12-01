import type { InsightsFrequency, InsightsWeakness } from '@gramota/contracts'
import type { ObservationRange } from '../../database/repositories/insights-repository'
import { compareId, type Observation } from './statistics'

export const RECURRING_TEXTS = 3
const frequency = () => ({ occurrences: 0, affectedTexts: 0 })
export const within = (value: string, { from, to }: ObservationRange) =>
  (from === undefined || value >= from) && (to === undefined || value < to)

export function weaknessStatistics(
  observations: Observation[],
  period: ObservationRange,
  recentFrom: string,
  prioritizeRecent: boolean,
) {
  const rules = new Map<string, InsightsWeakness>()
  for (const { submittedAt, mistakes } of observations) {
    const seen = new Set<string>()
    for (const classification of mistakes) {
      const id = classification.rule.id
      const rule = rules.get(id) ?? {
        classification,
        period: frequency(),
        recent: frequency(),
        allTime: frequency(),
        recurringSince: null,
      }
      if (classification.version > rule.classification.version) rule.classification = classification
      const firstInText = !seen.has(id)
      const add = (scope: InsightsFrequency) => {
        scope.occurrences++
        if (firstInText) scope.affectedTexts++
      }
      add(rule.allTime)
      if (firstInText && rule.allTime.affectedTexts === RECURRING_TEXTS)
        rule.recurringSince = submittedAt
      if (within(submittedAt, period)) add(rule.period)
      if (submittedAt >= recentFrom) add(rule.recent)
      rules.set(id, rule)
      seen.add(id)
    }
  }
  return [...rules.values()].sort(
    (a, b) =>
      (prioritizeRecent ? byFrequency(a.recent, b.recent) : 0) ||
      byFrequency(a.allTime, b.allTime) ||
      compareId(a.classification.rule.id, b.classification.rule.id),
  )
}

function byFrequency(left: InsightsFrequency, right: InsightsFrequency) {
  return right.affectedTexts - left.affectedTexts || right.occurrences - left.occurrences
}
