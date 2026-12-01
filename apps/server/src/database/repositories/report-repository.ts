import {
  InsightsReportSnapshot,
  type CorrectionLanguage,
  type InsightsReportQuery,
} from '@gramota/contracts'
import { and, desc, eq, lt, sql } from 'drizzle-orm'
import { weeklyAnalysisReports } from '../schema'
import type { DatabaseClient } from '../sqlite-database'
import { selectedAnalysis, selectedCompleted, type AnalysisScope } from './insights-repository'

export function createReportRepository(db: DatabaseClient) {
  const { id, userId, language, weekStart, snapshot } = weeklyAnalysisReports
  const scopeFilter = (scope: AnalysisScope) =>
    and(eq(userId, scope.userId), eq(language, scope.language))
  return {
    has(scope: AnalysisScope, from: string) {
      return Boolean(
        db
          .select({ id })
          .from(weeklyAnalysisReports)
          .where(and(scopeFilter(scope), eq(weekStart, from)))
          .get(),
      )
    },
    candidates(range: { from: string; to: string }, after?: AnalysisScope) {
      return db.all<AnalysisScope>(sql`
        SELECT w.user_id AS userId, w.language FROM analysis_scopes w
        JOIN analysis_settings p ON p.user_id = w.user_id AND p.enabled = 1 AND p.weekly_reports_enabled = 1
        WHERE NOT EXISTS (
          SELECT 1 FROM weekly_analysis_reports q
          WHERE q.user_id = w.user_id AND q.language = w.language AND q.week_start = ${range.from}
        ) AND EXISTS (
          SELECT 1 FROM analysis_activations v
          WHERE v.user_id = w.user_id AND v.started_at < ${Date.parse(range.to)}
            AND (v.ended_at IS NULL OR v.ended_at > ${Date.parse(range.from)})
        ) AND EXISTS (
          SELECT 1 ${selectedAnalysis}
          WHERE s.user_id = w.user_id AND s.language = w.language AND ${selectedCompleted}
            AND s.submitted_at >= ${range.from} AND s.submitted_at < ${range.to}
        )
        ${after ? sql`AND (w.user_id, w.language) > (${after.userId}, ${after.language})` : sql``}
        ORDER BY w.user_id, w.language LIMIT 32
      `)
    },
    insert(owner: string, value: InsightsReportSnapshot) {
      return (
        db
          .insert(weeklyAnalysisReports)
          .values({
            userId: owner,
            language: value.language,
            weekStart: value.period.from,
            snapshot: value,
          })
          .onConflictDoNothing()
          .run().changes === 1
      )
    },
    list(owner: string, query: InsightsReportQuery) {
      const { before, limit } = query
      const rows = db
        .select({
          id,
          weekStart,
          period: sql<unknown>`json_extract(${snapshot}, '$.period')`,
          generatedAt: sql<string>`json_extract(${snapshot}, '$.generatedAt')`,
          coverage: sql<unknown>`json_extract(${snapshot}, '$.coverage')`,
          metrics: sql<unknown>`json_extract(${snapshot}, '$.metrics')`,
        })
        .from(weeklyAnalysisReports)
        .where(
          and(
            scopeFilter({ userId: owner, language: query.language }),
            before ? lt(weekStart, before) : undefined,
          ),
        )
        .orderBy(desc(weekStart))
        .limit(limit + 1)
        .all()
      return {
        items: rows.slice(0, limit).map((row) => ({
          id: row.id,
          language: query.language,
          generatedAt: row.generatedAt,
          period: JSON.parse(String(row.period)) as InsightsReportSnapshot['period'],
          coverage: JSON.parse(String(row.coverage)) as InsightsReportSnapshot['coverage'],
          metrics: JSON.parse(String(row.metrics)) as InsightsReportSnapshot['metrics'],
        })),
        nextBefore: rows.length > limit ? rows[limit - 1].weekStart : null,
      }
    },
    get(owner: string, reportId: number, correctionLanguage?: CorrectionLanguage) {
      const row = db
        .select({ id, snapshot })
        .from(weeklyAnalysisReports)
        .where(
          and(
            eq(userId, owner),
            eq(id, reportId),
            correctionLanguage ? eq(language, correctionLanguage) : undefined,
          ),
        )
        .get()
      return row ? { id: row.id, snapshot: InsightsReportSnapshot.parse(row.snapshot) } : null
    },
  }
}
