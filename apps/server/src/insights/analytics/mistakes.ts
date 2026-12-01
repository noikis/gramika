import type { InsightsMistakeQuery, InsightsMistakes } from '@gramota/contracts'
import type { SqliteDatabase } from '../../database/sqlite-database'
import type { AnalysisSpan } from '../types'
import { classification, filterRules, isPunctuation } from './classification'
import { periodRange } from './service'

const CONTEXT_RADIUS = 40

function contextAround(text: string, span: { start: number; end: number }) {
  let start = Math.max(0, span.start - CONTEXT_RADIUS)
  let end = Math.min(text.length, span.end + CONTEXT_RADIUS)
  const insideSurrogate = (position: number) => /[\uDC00-\uDFFF]/.test(text.charAt(position))
  if (insideSurrogate(start)) start--
  if (insideSurrogate(end)) end++
  return { start, text: text.slice(start, end) }
}

export function listMistakes(
  db: Pick<SqliteDatabase, 'insights' | 'analysisSettings' | 'drizzle'>,
  userId: string,
  query: InsightsMistakeQuery,
  now: number,
): InsightsMistakes {
  return db.drizzle.transaction(() => {
    const { language, period, category, topic, rule, dismissed, limit } = query
    const range = periodRange(period, now)
    if (query.from && (!range.from || query.from > range.from)) range.from = query.from
    if (query.to && query.to < range.to) range.to = query.to
    const { includePunctuation } = db.analysisSettings.get(userId)
    const cursor = query.before?.split('/')
    const rows = db.insights.mistakePage({ userId, language }, range, {
      dismissed,
      limit,
      before: cursor ? { submittedAt: cursor[0], id: Number(cursor[1]) } : undefined,
      classifications:
        category || topic || rule ? filterRules(language, { category, topic, rule }) : undefined,
    })
    const items = rows.slice(0, limit).map((row) => {
      const path = classification(language, row.taxonomyVersion, row.ruleId)
      const spans = JSON.parse(row.spans) as AnalysisSpan[]
      return {
        id: row.id,
        language,
        submittedAt: row.submittedAt,
        classification: path,
        spans,
        context: spans.map((span) => ({
          original: contextAround(row.originalText, span.original),
          corrected: contextAround(row.correctedText, span.corrected),
        })),
        dismissed: Boolean(row.dismissed),
        included: !row.dismissed && (includePunctuation || !isPunctuation(path)),
        reported: Boolean(row.reported),
        correctionId: row.correctionId,
        requestId: row.requestId,
      }
    })
    const last = items.at(-1)
    return {
      items,
      nextBefore: rows.length > limit && last ? `${last.submittedAt}/${last.id}` : null,
    }
  })
}
