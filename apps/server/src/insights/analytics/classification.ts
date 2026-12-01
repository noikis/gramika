import type { CorrectionLanguage, InsightsClassification } from '@gramota/contracts'
import {
  getTaxonomy,
  getTaxonomyPaths,
  getTaxonomyVersions,
  type TaxonomyCategory,
  type TaxonomyRule,
} from '../taxonomy'

export type ClassificationFilters = { category?: string; topic?: string; rule?: string }
type Label = InsightsClassification['category']
export const publicLabel = ({ id, label, labelKey }: Label) => ({ id, label, labelKey })
const publicRule = (rule: TaxonomyRule) => ({ ...publicLabel(rule), kind: rule.kind })

function indexVersion(language: CorrectionLanguage, version: number) {
  const paths = new Map<string, InsightsClassification>()
  for (const [id, { category, topic, rule }] of getTaxonomyPaths(language, version)) {
    paths.set(id, {
      version,
      category: publicLabel(category),
      topic: topic && publicLabel(topic),
      rule: publicRule(rule),
    })
  }
  return paths
}

const paths = new Map<string, ReturnType<typeof indexVersion>>()
function classifications(language: CorrectionLanguage, version: number) {
  const key = `${language}:${version}`
  let known = paths.get(key)
  if (!known) {
    known = indexVersion(language, version)
    paths.set(key, known)
  }
  return known
}

export function classification(language: CorrectionLanguage, version: number | null, rule: string) {
  const path = version === null ? undefined : classifications(language, version).get(rule)
  if (!path) throw new Error('Stored mistake has no registered classification')
  return path
}

export function matchesClassification(
  path: InsightsClassification,
  filters: ClassificationFilters,
) {
  return (
    (!filters.category || path.category.id === filters.category) &&
    (!filters.topic || path.topic?.id === filters.topic) &&
    (!filters.rule || path.rule.id === filters.rule)
  )
}

export const isPunctuation = (path: InsightsClassification) => path.category.id === 'punctuation'

export function filterRules(
  language: CorrectionLanguage,
  filters: ClassificationFilters,
  includePunctuation = true,
) {
  return getTaxonomyVersions(language).map((version) => ({
    version,
    rules: [...classifications(language, version).values()]
      .filter(
        (path) =>
          (includePunctuation || !isPunctuation(path)) && matchesClassification(path, filters),
      )
      .map(({ rule }) => rule.id),
  }))
}

function publicCategory(category: TaxonomyCategory) {
  return {
    ...publicLabel(category),
    fallback: publicRule(category.fallback),
    topics: category.topics.map((topic) => ({
      ...publicLabel(topic),
      fallback: publicRule(topic.fallback),
      rules: topic.rules.map(publicRule),
    })),
  }
}

export function publicTaxonomy(language: CorrectionLanguage, version?: number) {
  const versions = [...getTaxonomyVersions(language)]
  if (version !== undefined && !versions.includes(version)) return null
  const taxonomy = getTaxonomy(language, version)
  return {
    language,
    version: taxonomy.version,
    versions,
    categories: taxonomy.categories.map(publicCategory),
  }
}
