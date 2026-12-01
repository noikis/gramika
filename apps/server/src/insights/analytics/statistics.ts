import type {
  InsightsClassification,
  InsightsDistribution,
  InsightsMetrics,
} from '@gramota/contracts'
import type { AnalyticalObservation } from '../../database/repositories/insights-repository'

// Keep numbers as tokens and join letters/digits through internal apostrophes or hyphens.
const WORD = /[\p{L}\p{N}][\p{L}\p{N}\p{M}]*(?:['’\-\u2010\u2011][\p{L}\p{N}][\p{L}\p{N}\p{M}]*)*/gu
export function countOriginalWords(text: string) {
  return text.match(WORD)?.length ?? 0
}

export const compareId = (left: string, right: string) => (left < right ? -1 : Number(left > right))

export const rate = (mistakes: number, words: number) => (words ? (100 * mistakes) / words : null)
export const rounded = (value: number | null) => (value === null ? null : Number(value.toFixed(4)))

export type Observation = Omit<AnalyticalObservation, 'rules' | 'taxonomyVersion'> & {
  mistakes: InsightsClassification[]
}

type DistributionRow = InsightsDistribution['rules'][number]
type Group = Pick<DistributionRow, 'id' | 'label' | 'labelKey' | 'categoryId' | 'topicId' | 'kind'>

export function statistics(observations: Observation[]) {
  const groups = {
    categories: new Map<string, DistributionRow>(),
    topics: new Map<string, DistributionRow>(),
    rules: new Map<string, DistributionRow>(),
  }
  let words = 0
  let mistakes = 0
  let errorFreeTexts = 0
  for (const observation of observations) {
    words += observation.words
    mistakes += observation.mistakes.length
    if (!observation.mistakes.length) errorFreeTexts++
    const seen = new Set<string>()
    const add = (level: keyof typeof groups, group: Group) => {
      const current = groups[level].get(group.id) ?? { ...group, occurrences: 0, affectedTexts: 0 }
      current.occurrences++
      const key = `${level}:${group.id}`
      if (!seen.has(key)) {
        current.affectedTexts++
        seen.add(key)
      }
      groups[level].set(group.id, current)
    }
    for (const { category, topic, rule } of observation.mistakes) {
      add('categories', { ...category, categoryId: category.id, topicId: null })
      if (topic) add('topics', { ...topic, categoryId: category.id, topicId: topic.id })
      add('rules', { ...rule, categoryId: category.id, topicId: topic?.id ?? null })
    }
  }
  const sorted = (rows: Map<string, DistributionRow>) =>
    [...rows.values()].sort((a, b) => b.occurrences - a.occurrences || compareId(a.id, b.id))
  const texts = observations.length
  const metrics: InsightsMetrics = {
    texts,
    words,
    mistakes,
    errorFreeTexts,
    mistakesPer100Words: rounded(rate(mistakes, words)),
    errorFreePercent: texts ? rounded((100 * errorFreeTexts) / texts) : null,
  }
  const distribution: InsightsDistribution = {
    categories: sorted(groups.categories),
    topics: sorted(groups.topics),
    rules: sorted(groups.rules),
  }
  return { metrics, distribution }
}
