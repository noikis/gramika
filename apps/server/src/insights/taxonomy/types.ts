import { CorrectionLanguage } from '@gramota/contracts'
import { z } from 'zod'

const NonblankText = z.string().regex(/\S/)
const Label = z.strictObject({
  id: z.string().regex(/^[a-z][a-z_]*(\.[a-z][a-z_]*)*$/),
  label: NonblankText,
  labelKey: NonblankText,
})
const Rule = Label.extend({ description: NonblankText })

const Topic = Label.extend({
  rules: z
    .array(Rule.extend({ kind: z.literal('specific') }).readonly())
    .min(1)
    .readonly(),
  fallback: Rule.extend({ kind: z.literal('topic-fallback') }).readonly(),
}).readonly()

const Category = Label.extend({
  topics: z.array(Topic).min(1).readonly(),
  fallback: Rule.extend({ kind: z.literal('category-fallback') }).readonly(),
}).readonly()

export const MistakeTaxonomySchema = z
  .strictObject({
    language: CorrectionLanguage,
    version: z.int().positive(),
    categories: z.array(Category).min(1).readonly(),
  })
  .readonly()

export type TaxonomyLabel = Readonly<z.infer<typeof Label>>
export type TaxonomyTopic = z.infer<typeof Topic>
export type TaxonomyCategory = z.infer<typeof Category>
export type TaxonomyRule =
  TaxonomyCategory['fallback'] | TaxonomyTopic['fallback'] | TaxonomyTopic['rules'][number]
export type MistakeTaxonomy = z.infer<typeof MistakeTaxonomySchema>

export interface TaxonomyPath {
  readonly category: TaxonomyCategory
  readonly topic: TaxonomyTopic | null
  readonly rule: TaxonomyRule
}
