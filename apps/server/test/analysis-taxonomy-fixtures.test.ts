import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  getTaxonomy,
  resolveTaxonomyId,
  supportedTaxonomyLanguages,
} from '../src/insights/taxonomy'

interface Anchor {
  start: number
  end: number
  text: string
}

interface SpanPair {
  original: Anchor
  corrected: Anchor
}

interface Fixture {
  id: string
  language: string
  originalText: string
  correctedText: string
  expectedMistakes: { ruleId: string; spans: SpanPair[]; note?: string }[]
  reviewNote?: string
}

interface Dataset {
  fixtureVersion: number
  language: string
  taxonomyVersion: number
  provenance: string
  fixtures: Fixture[]
  batches: string[][]
}

function assertAnchor(text: string, anchor: Anchor) {
  assert.ok(Number.isInteger(anchor.start) && Number.isInteger(anchor.end), 'Noninteger offset')
  assert.ok(0 <= anchor.start && anchor.start <= anchor.end && anchor.end <= text.length)
  for (const offset of [anchor.start, anchor.end]) {
    assert.doesNotMatch(text.charAt(offset), /[\uDC00-\uDFFF]/, 'Offset splits a surrogate pair')
  }
  assert.equal(text.slice(anchor.start, anchor.end), anchor.text)
}

function assertCompleteAlignment(fixture: Fixture, spans: SpanPair[]) {
  const { originalText, correctedText } = fixture
  let originalCursor = 0
  let correctedCursor = 0
  const orderedSpans = spans.toSorted(
    (a, b) => a.original.start - b.original.start || a.corrected.start - b.corrected.start,
  )

  for (const { original, corrected } of orderedSpans) {
    assert.ok(originalCursor <= original.start, 'Overlapping original ranges')
    assert.ok(correctedCursor <= corrected.start, 'Overlapping corrected ranges')
    assert.equal(
      originalText.slice(originalCursor, original.start),
      correctedText.slice(correctedCursor, corrected.start),
      'Unannotated change between spans',
    )
    originalCursor = original.end
    correctedCursor = corrected.end
  }
  assert.equal(originalText.slice(originalCursor), correctedText.slice(correctedCursor))
}

for (const language of supportedTaxonomyLanguages) {
  test(`${language} fixtures have valid IDs, exact UTF-16 anchors and complete coverage of text changes`, async (t) => {
    const file = join(__dirname, '../benchmark-fixtures/analysis', `${language}.json`)
    const dataset = JSON.parse(readFileSync(file, 'utf8')) as Dataset
    assert.equal(dataset.language, language)
    assert.equal(dataset.fixtureVersion, language === 'ru' ? 2 : 1)
    assert.equal(dataset.taxonomyVersion, 1)
    assert.equal(dataset.provenance, 'synthetic-agent-authored')
    assert.ok(Array.isArray(dataset.fixtures))
    assert.equal(dataset.fixtures.length, 100)

    const ids = new Set<string>()
    const originalTexts = new Set<string>()
    const coveredCategories = new Set<string>()
    const coveredTopics = new Set<string>()
    const coveredSpecificRules = new Set<string>()
    const coveredKinds = new Set<string>()
    let unchanged = 0
    let independent = 0
    let grouped = 0
    let insertions = 0
    let deletions = 0
    let repeated = 0
    let long = 0
    let afterSurrogate = 0
    let needsReview = 0

    for (const fixture of dataset.fixtures) {
      try {
        assert.match(fixture.id, new RegExp(`^${language}-[0-9]{3}$`))
        assert.ok(!ids.has(fixture.id), 'Duplicate fixture ID')
        ids.add(fixture.id)
        assert.equal(fixture.language, language)

        assert.ok(fixture.originalText.trim())
        assert.ok(fixture.correctedText.trim())
        assert.doesNotMatch(
          fixture.originalText,
          /[\uD800-\uDFFF]/u,
          'Unpaired surrogate in original',
        )
        assert.doesNotMatch(
          fixture.correctedText,
          /[\uD800-\uDFFF]/u,
          'Unpaired surrogate in correction',
        )
        assert.ok(!originalTexts.has(fixture.originalText), 'Duplicate original text')
        originalTexts.add(fixture.originalText)

        if (fixture.reviewNote !== undefined) {
          assert.ok(fixture.reviewNote.trim())
          needsReview++
        }
        assert.ok(Array.isArray(fixture.expectedMistakes))
        const { expectedMistakes } = fixture
        if (fixture.originalText === fixture.correctedText) unchanged++
        assert.equal(expectedMistakes.length === 0, fixture.originalText === fixture.correctedText)
        if (expectedMistakes.length > 1) independent++
        if (fixture.originalText.length > 500 && expectedMistakes.length > 1) long++

        const seenEdits = new Set<string>()
        for (const { ruleId, spans, note } of expectedMistakes) {
          const { category, topic, rule } = resolveTaxonomyId(
            language,
            dataset.taxonomyVersion,
            ruleId,
          )
          coveredCategories.add(category.id)
          if (topic) coveredTopics.add(topic.id)
          if (rule.kind === 'specific') coveredSpecificRules.add(rule.id)
          coveredKinds.add(rule.kind)
          assert.ok(Array.isArray(spans) && spans.length > 0)
          if (note !== undefined) assert.ok(note.trim())
          if (spans.length > 1) {
            grouped++
            assert.ok(note?.trim(), 'Grouped edits need an annotation note')
            for (let index = 1; index < spans.length; index++) {
              assert.ok(spans[index - 1].original.end <= spans[index].original.start)
              assert.ok(spans[index - 1].corrected.end <= spans[index].corrected.start)
            }
          }

          for (const { original, corrected } of spans) {
            assertAnchor(fixture.originalText, original)
            assertAnchor(fixture.correctedText, corrected)
            assert.notEqual(original.text, corrected.text, 'Anchor pair does not describe a change')
            if (!original.text) insertions++
            if (!corrected.text) deletions++
            if (/[\u{10000}-\u{10ffff}]/u.test(fixture.originalText.slice(0, original.start))) {
              afterSurrogate++
            }
          }
          if (spans.length === 1 && spans[0].original.text && spans[0].corrected.text) {
            const signature = JSON.stringify([
              ruleId,
              spans[0].original.text,
              spans[0].corrected.text,
            ])
            if (seenEdits.has(signature)) repeated++
            seenEdits.add(signature)
          }
        }
        assertCompleteAlignment(
          fixture,
          expectedMistakes.flatMap(({ spans }) => spans),
        )
      } catch (error) {
        throw new Error(`Invalid fixture ${fixture.id}`, { cause: error })
      }
    }

    const { categories } = getTaxonomy(language, dataset.taxonomyVersion)
    assert.deepEqual(coveredCategories, new Set(categories.map(({ id }) => id)))
    assert.deepEqual(
      coveredTopics,
      new Set(categories.flatMap(({ topics }) => topics.map(({ id }) => id))),
    )
    assert.deepEqual(coveredKinds, new Set(['specific', 'category-fallback', 'topic-fallback']))
    assert.deepEqual(
      coveredSpecificRules,
      new Set(
        categories.flatMap(({ topics }) =>
          topics.flatMap(({ rules }) => rules.map(({ id }) => id)),
        ),
      ),
    )
    assert.ok(unchanged >= 10)
    assert.ok(independent > 0 && grouped > 0 && repeated > 0)
    assert.ok(insertions > 0 && deletions > 0)
    assert.ok(long > 0 && afterSurrogate > 0 && needsReview > 0)

    await t.test(
      'batches preserve item identity across changed, unchanged and identical corrected texts',
      () => {
        assert.ok(Array.isArray(dataset.batches) && dataset.batches.length > 1)
        const byId = new Map(dataset.fixtures.map((fixture) => [fixture.id, fixture]))
        const batchedIds = new Set<string>()
        for (const batch of dataset.batches) {
          assert.ok(Array.isArray(batch) && batch.length > 1)
          for (const id of batch) {
            assert.ok(byId.has(id), `Unknown fixture in batch: ${id}`)
            assert.ok(!batchedIds.has(id), `Repeated fixture across batch scenarios: ${id}`)
            batchedIds.add(id)
          }
        }
        assert.ok(
          dataset.batches.some((batch) => {
            const mistakeCounts = batch.map((id) => byId.get(id)?.expectedMistakes.length)
            return mistakeCounts.includes(0) && mistakeCounts.some((count) => (count ?? 0) > 0)
          }),
        )
        assert.ok(
          dataset.batches.some((batch) => {
            const correctedTexts = batch.map((id) => byId.get(id)?.correctedText)
            return new Set(correctedTexts).size < correctedTexts.length
          }),
        )
      },
    )
  })
}
