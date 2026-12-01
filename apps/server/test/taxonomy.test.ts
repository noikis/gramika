import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  formatClassifierTaxonomy,
  getTaxonomy,
  getTaxonomyVersions,
  resolveTaxonomyId,
  supportedTaxonomyLanguages,
} from '../src/insights/taxonomy'
import englishV1 from '../src/insights/taxonomy/en.v1.json'
import russianV1 from '../src/insights/taxonomy/ru.v1.json'
import { MistakeTaxonomySchema } from '../src/insights/taxonomy/types'

test('registry loads standalone taxonomy JSON and rejects malformed definitions', () => {
  for (const definition of [englishV1, russianV1]) {
    assert.deepEqual(getTaxonomy(definition.language, definition.version), definition)
  }

  const [category] = englishV1.categories
  for (const definition of [
    { ...englishV1, language: 'fr' },
    { ...englishV1, version: 0 },
    { ...englishV1, categories: [{ ...category, label: ' ' }] },
    {
      ...englishV1,
      categories: [{ ...category, fallback: { ...category.fallback, kind: 'topic-fallback' } }],
    },
  ]) {
    assert.equal(MistakeTaxonomySchema.safeParse(definition).success, false)
  }
})

test('registry resolves exact versions and rejects unsupported languages, versions and rule IDs', () => {
  assert.deepEqual(supportedTaxonomyLanguages, ['en', 'ru'])
  for (const language of supportedTaxonomyLanguages) {
    assert.deepEqual(getTaxonomyVersions(language), [1])
    assert.equal(getTaxonomy(language), getTaxonomy(language, 1))
    for (const version of [0, -1, 1.5, 2, NaN]) {
      assert.throws(() => getTaxonomy(language, version), /Unsupported taxonomy version/)
    }
    for (const id of ['grammar', 'grammar.verbs', 'grammar.verbs.missing', 'Grammar.other']) {
      assert.throws(() => resolveTaxonomyId(language, 1, id), /Unknown taxonomy rule/)
    }
  }
  for (const language of ['fr', 'EN', '', '__proto__']) {
    assert.throws(() => getTaxonomyVersions(language), /Unsupported taxonomy language/)
    assert.throws(() => getTaxonomy(language, 1), /Unsupported taxonomy language/)
  }
  assert.throws(
    () => resolveTaxonomyId('en', 1, 'grammar.motion.directionality'),
    /Unknown taxonomy rule/,
  )
  assert.throws(
    () => resolveTaxonomyId('ru', 1, 'grammar.determiners.article'),
    /Unknown taxonomy rule/,
  )
  assert.throws(() => formatClassifierTaxonomy('en', 2), /Unsupported taxonomy version/)
})

for (const language of supportedTaxonomyLanguages) {
  test(`${language} taxonomy paths, labels, fallbacks and classifier export agree`, () => {
    const taxonomy = getTaxonomy(language, 1)
    const ids = new Set<string>()
    const classifierIds: string[] = []

    function checkLabel(node: { id: string; label: string; labelKey: string }) {
      assert.match(node.id, /^[a-z][a-z_]*(\.[a-z][a-z_]*)*$/)
      assert.ok(!ids.has(node.id), `${node.id} is duplicated`)
      ids.add(node.id)
      assert.ok(node.label.trim())
      assert.equal(node.labelKey, `insights.taxonomy.${language}.${node.id}`)
    }

    assert.deepEqual(
      taxonomy.categories.map(({ id }) => id),
      ['grammar', 'lexical', 'orthography', 'punctuation'],
    )
    for (const category of taxonomy.categories) {
      checkLabel(category)
      assert.ok(category.topics.length > 0)
      const fallback = category.fallback
      checkLabel(fallback)
      classifierIds.push(fallback.id)
      assert.equal(fallback.id, `${category.id}.other`)
      assert.equal(fallback.kind, 'category-fallback')
      assert.ok(fallback.description.trim())
      assert.deepEqual(resolveTaxonomyId(language, 1, fallback.id), {
        category,
        topic: null,
        rule: fallback,
      })

      for (const topic of category.topics) {
        checkLabel(topic)
        assert.equal(topic.id.split('.').slice(0, -1).join('.'), category.id)
        assert.ok(topic.rules.length > 0)
        assert.equal(topic.fallback.id, `${topic.id}.other`)
        assert.equal(topic.fallback.kind, 'topic-fallback')
        assert.ok(topic.rules.every(({ kind }) => kind === 'specific'))

        for (const rule of [topic.fallback, ...topic.rules]) {
          checkLabel(rule)
          classifierIds.push(rule.id)
          assert.equal(rule.id.split('.').slice(0, -1).join('.'), topic.id)
          assert.ok(rule.description.trim())
          assert.deepEqual(resolveTaxonomyId(language, 1, rule.id), { category, topic, rule })
        }
      }
    }

    const classifier = formatClassifierTaxonomy(language, 1)
    const [heading, instructions, ...lines] = classifier.split('\n')
    assert.equal(heading, `${language} v1`)
    assert.match(instructions, /\.other/)
    assert.deepEqual(
      lines.map((line) => line.split(' | ')[0]),
      classifierIds,
    )
    assert.ok(lines.every((line) => /^[\w.]+ \| \S/.test(line)))
    assert.equal(formatClassifierTaxonomy(language, 1), classifier)
  })
}
