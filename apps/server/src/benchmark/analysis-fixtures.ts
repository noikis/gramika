import { readFileSync } from 'node:fs'
import { CorrectionLanguage, OriginalText } from '@gramota/contracts'
import { z } from 'zod'
import { analysisCorrectedText } from '../insights/analysis/batch'
import { MAX_ANALYSIS_EDITS } from '../insights/constants'
import { getTaxonomy, resolveTaxonomyId } from '../insights/taxonomy'
import { BenchmarkInputError } from './run'

const anchor = z.strictObject({
  start: z.int().nonnegative(),
  end: z.int().nonnegative(),
  text: z.string(),
})
const span = z.strictObject({ original: anchor, corrected: anchor })
const fixture = z.strictObject({
  id: z.string().min(1).max(256).regex(/\S/u),
  language: CorrectionLanguage,
  originalText: OriginalText,
  correctedText: analysisCorrectedText,
  reviewNote: z.string().optional(),
  expectedMistakes: z
    .array(
      z.strictObject({
        ruleId: z.string().min(1),
        spans: z.array(span).min(1).max(MAX_ANALYSIS_EDITS),
        note: z.string().optional(),
      }),
    )
    .max(MAX_ANALYSIS_EDITS),
})
const dataset = z.strictObject({
  fixtureVersion: z.int().positive(),
  taxonomyVersion: z.int().positive(),
  provenance: z.string().min(1),
  language: CorrectionLanguage,
  fixtures: z.array(fixture).min(1).max(1000),
  batches: z.array(z.array(z.string()).min(2)).default([]),
})

export type AnalysisFixture = z.infer<typeof fixture>
export type AnalysisDataset = z.infer<typeof dataset>

export function orderedAnalysisSpans<T extends z.infer<typeof span>>(spans: T[]) {
  return spans.toSorted(
    (a, b) =>
      a.original.start - b.original.start ||
      a.corrected.start - b.corrected.start ||
      a.original.end - b.original.end ||
      a.corrected.end - b.corrected.end,
  )
}

export function parseAnalysisDataset(
  input: unknown,
  language: CorrectionLanguage,
): AnalysisDataset {
  const parsed = dataset.safeParse(input)
  if (!parsed.success || parsed.data.language !== language) {
    throw new BenchmarkInputError('Invalid analysis fixture schema or language.')
  }
  const data = parsed.data
  const ids = new Set<string>()
  try {
    getTaxonomy(language, data.taxonomyVersion)
    for (const item of data.fixtures) {
      if (item.language !== language || ids.has(item.id)) throw new RangeError()
      ids.add(item.id)
      const { originalText, correctedText, expectedMistakes } = item
      if ((originalText === correctedText) !== (expectedMistakes.length === 0))
        throw new RangeError()
      for (const { ruleId } of expectedMistakes)
        resolveTaxonomyId(language, data.taxonomyVersion, ruleId)
      const spans = orderedAnalysisSpans(expectedMistakes.flatMap((mistake) => mistake.spans))
      if (spans.length > MAX_ANALYSIS_EDITS) throw new RangeError()
      let before = 0
      let after = 0
      for (const { original, corrected } of spans) {
        if (
          original.start < before ||
          corrected.start < after ||
          original.end < original.start ||
          corrected.end < corrected.start ||
          original.end > originalText.length ||
          corrected.end > correctedText.length ||
          !original.text.isWellFormed() ||
          !corrected.text.isWellFormed() ||
          original.text !== originalText.slice(original.start, original.end) ||
          corrected.text !== correctedText.slice(corrected.start, corrected.end) ||
          original.text === corrected.text ||
          originalText.slice(before, original.start) !== correctedText.slice(after, corrected.start)
        ) {
          throw new RangeError()
        }
        before = original.end
        after = corrected.end
      }
      if (originalText.slice(before) !== correctedText.slice(after)) throw new RangeError()
    }
    const scenarioIds = data.batches.flat()
    if (
      new Set(scenarioIds).size !== scenarioIds.length ||
      scenarioIds.some((id) => !ids.has(id))
    ) {
      throw new RangeError()
    }
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    throw new BenchmarkInputError(
      'Invalid fixture IDs, taxonomy paths, scenario batches or exact anchors.',
    )
  }
  return data
}

export function loadAnalysisDataset(file: string, language: CorrectionLanguage) {
  let content: unknown
  try {
    content = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    throw new BenchmarkInputError('Could not read the analysis fixture JSON file.')
  }
  return parseAnalysisDataset(content, language)
}
