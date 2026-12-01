import { z } from 'zod'
import { MAX_ANCHOR_CONTEXT, MAX_ANALYSIS_EDITS, MAX_PAIR_TEXT_CODE_UNITS } from '../constants'
import { resolveTaxonomyId } from '../taxonomy'
import type {
  AnalysisCall,
  AnalysisError,
  AnalysisItem,
  AnalysisMistake,
  AnalysisSpan,
} from '../types'

const fragment = z.string().max(MAX_PAIR_TEXT_CODE_UNITS)
const context = z.string().max(MAX_ANCHOR_CONTEXT).nullish()
const editSchema = z.strictObject({
  ruleId: z.string().min(1).max(128).nullable(),
  before: fragment,
  after: fragment,
  group: z.int().positive().max(MAX_ANALYSIS_EDITS).nullish(),
  left: context,
  right: context,
})
const responseSchema = z.strictObject({ results: z.array(z.unknown()) })
const resultSchema = z.strictObject({
  id: z.int().positive(),
  edits: z.array(editSchema).max(MAX_ANALYSIS_EDITS),
})

export type RawAnalysisEdit = z.infer<typeof editSchema>
type OutputCode = Extract<AnalysisError, { kind: 'invalid-output' }>['code']
type Validation<T> = { value: T; code?: never } | { value?: never; code: OutputCode }

const MAX_ANCHOR_STEPS = 100_000

function isBoundary(text: string, offset: number) {
  const code = text.charCodeAt(offset)
  // Input text has already been checked for unpaired surrogates.
  return !(code >= 0xdc00 && code <= 0xdfff)
}

function matches(text: string, start: number, fragment: string, edit: RawAnalysisEdit) {
  const end = start + fragment.length
  if (!isBoundary(text, start) || !isBoundary(text, end) || !text.startsWith(fragment, start)) {
    return false
  }
  const { left, right } = edit
  return (
    (left == null ||
      (left === ''
        ? start === 0
        : start >= left.length && text.startsWith(left, start - left.length))) &&
    (right == null || (right === '' ? end === text.length : text.startsWith(right, end)))
  )
}

function hasFragment(text: string, fragment: string, edit: RawAnalysisEdit) {
  for (let start = text.indexOf(fragment); start >= 0; start = text.indexOf(fragment, start + 1)) {
    if (matches(text, start, fragment, edit)) return true
    // indexOf('', length + 1) clamps to length.
    if (start === text.length) return false
  }
  return false
}

type Path = { start: number; next: Path | null }
type Alignment = { count: number; path: Path | null }

function alignEdits(item: AnalysisItem, edits: RawAnalysisEdit[]): Validation<AnalysisSpan[]> {
  const { originalText: before, correctedText: after } = item
  for (const edit of edits) {
    if (
      edit.before === edit.after ||
      !hasFragment(before, edit.before, edit) ||
      !hasFragment(after, edit.after, edit)
    ) {
      return { code: 'unsupported-change' }
    }
  }

  // Every path through a layer has the same source-target length delta. A
  // candidate can move forward only through an exactly equal gap.
  const shifts = [0]
  for (const edit of edits) shifts.push(shifts.at(-1)! + edit.after.length - edit.before.length)
  const memo = edits.map(() => new Map<number, Alignment>())
  let steps = 0
  function search(index: number, cursor: number): Alignment {
    const shift = shifts[index]
    if (index === edits.length) {
      return { count: Number(before.slice(cursor) === after.slice(cursor + shift)), path: null }
    }
    const remembered = memo[index].get(cursor)
    if (remembered) return remembered
    const edit = edits[index]
    const result: Alignment = { count: 0, path: null }
    for (let start = cursor; start <= before.length; start++) {
      if (++steps > MAX_ANCHOR_STEPS) break
      const target = start + shift
      if (matches(before, start, edit.before, edit) && matches(after, target, edit.after, edit)) {
        const next = search(index + 1, start + edit.before.length)
        if (next.count && !result.path) result.path = { start, next: next.path }
        result.count = Math.min(2, result.count + next.count)
        if (result.count === 2) break
      }
      if (before[start] !== after[target] || start === before.length || target === after.length) {
        break
      }
    }
    memo[index].set(cursor, result)
    return result
  }

  const alignment = search(0, 0)
  if (steps > MAX_ANCHOR_STEPS) return { code: 'anchor-limit' }
  if (!alignment.count) return { code: 'incomplete-coverage' }
  if (alignment.count > 1) return { code: 'ambiguous-anchor' }
  let path = alignment.path
  return {
    value: edits.map((edit, index) => {
      const start = path!.start
      path = path!.next
      const target = start + shifts[index]
      return {
        original: { start, end: start + edit.before.length, text: edit.before },
        corrected: { start: target, end: target + edit.after.length, text: edit.after },
      }
    }),
  }
}

function hasCancelingEdits({ originalText, correctedText }: AnalysisItem, spans: AnalysisSpan[]) {
  // A delete and reinsert can reconstruct the text while fabricating a mistake.
  for (const [index, first] of spans.entries()) {
    const originalStart = first.original.start
    const correctedStart = first.corrected.start
    for (let end = index + 1; end < spans.length; end++) {
      const last = spans[end]
      if (
        last.original.end - originalStart === last.corrected.end - correctedStart &&
        originalText.slice(originalStart, last.original.end) ===
          correctedText.slice(correctedStart, last.corrected.end)
      ) {
        return true
      }
    }
  }
  return false
}

function validateItem(
  raw: unknown,
  item: AnalysisItem,
  version: number,
): Validation<AnalysisMistake[]> {
  const parsed = resultSchema.safeParse(raw)
  if (!parsed.success) return { code: 'malformed-item' }
  const { edits } = parsed.data
  if (!edits.length) return { code: 'empty-changed-result' }

  const groups = new Map<number, AnalysisMistake>()
  const mistakes: AnalysisMistake[] = []
  const owners: Array<AnalysisMistake | null> = []
  const ruleIds = new Set<string>()
  for (const edit of edits) {
    const { ruleId, group } = edit
    if (ruleId === null) {
      if (group != null) return { code: 'invalid-group' }
      owners.push(null)
      continue
    }
    if (!ruleIds.has(ruleId)) {
      try {
        resolveTaxonomyId(item.language, version, ruleId)
      } catch (error) {
        if (!(error instanceof RangeError)) throw error
        return { code: 'invalid-taxonomy' }
      }
      ruleIds.add(ruleId)
    }
    const existing = group == null ? undefined : groups.get(group)
    if (existing && existing.ruleId !== ruleId) return { code: 'invalid-group' }
    const mistake = existing ?? { ruleId, spans: [] }
    if (!existing) mistakes.push(mistake)
    if (group != null) groups.set(group, mistake)
    owners.push(mistake)
  }

  const aligned = alignEdits(item, edits)
  if (aligned.code) return { code: aligned.code }
  if (hasCancelingEdits(item, aligned.value)) return { code: 'unsupported-change' }
  if (!mistakes.length) return { code: 'empty-changed-result' }
  aligned.value.forEach((span, index) => owners[index]?.spans.push(span))
  return { value: mistakes }
}

export function validateAnalysisResponse(
  content: string,
  expected: readonly { id: number; item: AnalysisItem }[],
  taxonomyVersion: number,
  maxBytes: number,
) {
  const verdicts = new Map<number, Validation<AnalysisMistake[]>>()
  const diagnostics = { unknownResultIds: 0, unidentifiableResults: 0 }
  function invalid(code: OutputCode) {
    for (const { id } of expected) verdicts.set(id, { code })
    return { verdicts, diagnostics, validation: 'invalid' as const, error: code }
  }

  if (Buffer.byteLength(content) > maxBytes) return invalid('response-too-large')
  let decoded: unknown
  try {
    decoded = JSON.parse(content)
  } catch {
    return invalid('malformed-response')
  }
  const parsed = responseSchema.safeParse(decoded)
  if (!parsed.success) return invalid('malformed-response')

  const byId = new Map(expected.map(({ id, item }) => [id, item]))
  const rows = new Map<number, unknown>()
  // The byte limit bounds this loop. Each extra row is diagnosed independently.
  for (const row of parsed.data.results) {
    const id = row && typeof row === 'object' && 'id' in row ? row.id : undefined
    if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1) {
      diagnostics.unidentifiableResults++
      continue
    }
    if (!byId.has(id)) {
      diagnostics.unknownResultIds++
      continue
    }
    if (rows.has(id)) verdicts.set(id, { code: 'duplicate-result' })
    else rows.set(id, row)
  }
  let validItems = 0
  for (const { id, item } of expected) {
    if (verdicts.has(id)) continue
    const verdict: Validation<AnalysisMistake[]> = rows.has(id)
      ? validateItem(rows.get(id), item, taxonomyVersion)
      : { code: 'missing-result' }
    verdicts.set(id, verdict)
    if (!verdict.code) validItems++
  }
  const validation: AnalysisCall['validation'] =
    validItems === expected.length &&
    !diagnostics.unknownResultIds &&
    !diagnostics.unidentifiableResults
      ? 'valid'
      : validItems > 0
        ? 'partial'
        : 'invalid'
  return { verdicts, diagnostics, validation, error: undefined }
}
