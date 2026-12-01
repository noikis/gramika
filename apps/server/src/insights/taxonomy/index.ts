import englishV1 from './en.v1.json'
import russianV1 from './ru.v1.json'
import { MistakeTaxonomySchema, type MistakeTaxonomy, type TaxonomyPath } from './types'

export type {
  MistakeTaxonomy,
  TaxonomyCategory,
  TaxonomyPath,
  TaxonomyRule,
  TaxonomyTopic,
} from './types'

const taxonomies = new Map<string, readonly MistakeTaxonomy[]>([
  ['en', [MistakeTaxonomySchema.parse(englishV1)]],
  ['ru', [MistakeTaxonomySchema.parse(russianV1)]],
])

export const supportedTaxonomyLanguages = Object.freeze([...taxonomies.keys()])

export function getTaxonomyVersions(language: string): readonly number[] {
  return versionsFor(language).map(({ version }) => version)
}

export function getTaxonomy(language: string, version?: number): MistakeTaxonomy {
  const versions = versionsFor(language)
  const taxonomy =
    version === undefined
      ? versions.at(-1)
      : versions.find((candidate) => candidate.version === version)

  if (!taxonomy) {
    throw new RangeError(`Unsupported taxonomy version for ${language}: ${version}`)
  }
  return taxonomy
}

const paths = new WeakMap<MistakeTaxonomy, ReadonlyMap<string, TaxonomyPath>>()

export function getTaxonomyPaths(
  language: string,
  version: number,
): ReadonlyMap<string, TaxonomyPath> {
  const taxonomy = getTaxonomy(language, version)
  let index = paths.get(taxonomy)
  if (!index) {
    const entries = new Map<string, TaxonomyPath>()
    for (const category of taxonomy.categories) {
      entries.set(category.fallback.id, { category, topic: null, rule: category.fallback })
      for (const topic of category.topics)
        for (const rule of [topic.fallback, ...topic.rules])
          entries.set(rule.id, { category, topic, rule })
    }
    index = entries
    paths.set(taxonomy, index)
  }
  return index
}

export function resolveTaxonomyId(language: string, version: number, id: string): TaxonomyPath {
  const path = getTaxonomyPaths(language, version).get(id)
  if (path) return path
  throw new RangeError(`Unknown taxonomy rule for ${language} v${version}: ${id}`)
}

export function formatClassifierTaxonomy(language: string, version: number): string {
  const taxonomy = getTaxonomy(language, version)
  const lines = [
    linesForLanguage(taxonomy),
    ...taxonomy.categories.flatMap((category) => [
      `${category.fallback.id} | ${category.label}`,
      ...category.topics.flatMap((topic) => [
        `${topic.fallback.id} | ${topic.label}`,
        ...topic.rules.map((rule) => `${rule.id} | ${rule.description}`),
      ]),
    ]),
  ]
  return lines.join('\n')
}

function linesForLanguage(taxonomy: MistakeTaxonomy): string {
  return (
    `${taxonomy.language} v${taxonomy.version}\n` +
    (taxonomy.language === 'ru'
      ? 'Выбирай наиболее точный обоснованный ID. Если ясно только название темы или категории, используй её ID с .other.'
      : 'Choose the most specific supported ID. If only a topic or category is clear, use its .other ID.')
  )
}

function versionsFor(language: string): readonly MistakeTaxonomy[] {
  const versions = taxonomies.get(language)
  if (!versions) {
    throw new RangeError(`Unsupported taxonomy language: ${language}`)
  }
  return versions
}
