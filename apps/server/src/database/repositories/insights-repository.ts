import type { CorrectionLanguage } from '@gramota/contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { AnalysisItem, AnalysisSpan } from '../../insights/types'
import { ANALYSIS_VERSION } from '../../insights/constants'
import type { AnalysisJobStatus } from '../../insights/processing-types'
import {
  analysisDirtyCorrections,
  analysisScopes,
  analysisSubmissions,
  correctionAnalyses,
  mistakes,
  modelRequests,
} from '../schema'
import type { DatabaseClient } from '../sqlite-database'

export type AnalysisScope = { userId: string; language: CorrectionLanguage }
export type AnalysisCandidate = AnalysisItem & AnalysisScope & { analysisId: number }
export type DueAnalysis = AnalysisCandidate & { status: AnalysisJobStatus; attemptCount: number }
export type AnalysisObservation = AnalysisCandidate & {
  correctionId: string
  submissionId: string
  submittedAt: string
  taxonomyVersion: number | null
  mistakes: { id: number; ruleId: string; spans: AnalysisSpan[] }[]
}

const DISCOVERY_PAGE_SIZE = 64

// Keep the source eligibility identical for discovery, representative selection and reads.
const eligibleResult = sql`c.deleted_at IS NULL AND r.status = 'succeeded' AND r.mode = 'strict'
  AND r.analysis_approved = 1 AND r.corrected_text IS NOT NULL`

export const selectedAnalysis = sql`
  FROM analysis_submissions s
  JOIN model_requests r ON r.id = s.representative_request_id
  JOIN corrections c ON c.id = r.correction_id AND c.user_id = s.user_id AND c.language = s.language
  JOIN correction_analyses a ON a.id = s.analysis_id AND a.submission_id = s.id
  JOIN analysis_settings p ON p.user_id = s.user_id
`

export const selectedEligibility = sql`${eligibleResult} AND p.enabled = 1`
export function dueStatus(now: number, retryOnly: boolean, manualRetries: number) {
  return sql`((a.status = 'retry-pending' AND a.retry_at <= ${now})
    ${retryOnly ? sql`` : sql`OR a.status = 'pending'`}
    ${
      manualRetries === 0
        ? sql``
        : sql`OR (a.status = 'failed' AND a.failure_retryable = 1
      AND a.manual_retries < ${manualRetries} AND EXISTS (
        SELECT 1 FROM analysis_scopes w WHERE w.user_id = s.user_id AND w.language = s.language
          AND w.manual_requested = 1
      ))`
    })`
}
const scopeFilter = ({ userId, language }: AnalysisScope) =>
  sql`s.user_id = ${userId} AND s.language = ${language}`
const scopeKey = ({ userId, language }: AnalysisScope) =>
  and(eq(analysisScopes.userId, userId), eq(analysisScopes.language, language))

const candidateColumns = sql`
  a.id AS analysisId, r.id AS requestId, s.user_id AS userId, s.language AS language,
  c.original_text AS originalText, r.corrected_text AS correctedText
`

export function createInsightsRepository(db: DatabaseClient) {
  function reconcile(correctionId: string, now: number, createIfMissing: boolean) {
    const source = db.get<AnalysisScope & { normalized: string }>(sql`
      SELECT user_id AS userId, language, analysis_original AS normalized
      FROM corrections WHERE id = ${correctionId} AND user_id IS NOT NULL
    `)
    if (!source) return
    const match = sql`c.user_id = ${source.userId} AND c.language = ${source.language}
      AND c.analysis_original = ${source.normalized}`
    const existing = db.get<{ id: string; sticky: number }>(sql`
      SELECT s.id, EXISTS (
        SELECT 1 FROM model_requests r JOIN corrections c ON c.id = r.correction_id
        WHERE r.id = s.representative_request_id AND c.user_id = s.user_id AND c.language = s.language
          AND ${eligibleResult}
      ) AS sticky
      FROM corrections c JOIN analysis_submissions s ON s.id = c.id WHERE ${match}
    `)
    if (existing?.sticky) return
    if (!existing && !createIfMissing) return

    // The pair is matched on both exact strings. The write transaction serializes pair creation.
    const representative = db.get<{
      requestId: string
      analysisId: number | null
      originalText: string
      correctedText: string
    }>(sql`
      SELECT r.id AS requestId, c.original_text AS originalText, r.corrected_text AS correctedText,
        (SELECT a.id FROM correction_analyses a
         JOIN model_requests pr ON pr.id = a.source_request_id
         JOIN corrections pc ON pc.id = pr.correction_id
         WHERE a.submission_id = ${existing?.id ?? null}
           AND pc.original_text = c.original_text AND pr.corrected_text = r.corrected_text) AS analysisId
      FROM corrections c JOIN model_requests r ON r.correction_id = c.id
      WHERE ${match} AND ${eligibleResult}
      ORDER BY coalesce((analysisId IN (SELECT id FROM correction_analyses WHERE status = 'completed')), 0) DESC,
        c.created_at, c.id, r.started_at, r.id
      LIMIT 1
    `)
    if (!representative) {
      if (existing) {
        db.update(analysisSubmissions)
          .set({ representativeRequestId: null, analysisId: null })
          .where(eq(analysisSubmissions.id, existing.id))
          .run()
      }
      return
    }

    let submissionId = existing?.id
    if (!submissionId) {
      const anchor = db.get<{ id: string; submittedAt: string }>(sql`
        SELECT c.id, c.created_at AS submittedAt FROM corrections c
        WHERE ${match} ORDER BY c.created_at, c.id LIMIT 1
      `)!
      submissionId = anchor.id
      db.insert(analysisSubmissions)
        .values({
          ...anchor,
          userId: source.userId,
          language: source.language,
        })
        .run()
    }
    let analysisId = representative.analysisId
    if (analysisId === null) {
      const unchanged = representative.originalText === representative.correctedText
      analysisId = db
        .insert(correctionAnalyses)
        .values({
          submissionId,
          sourceRequestId: representative.requestId,
          createdAt: now,
          ...(unchanged
            ? { status: 'completed', completedAt: now, analysisVersion: ANALYSIS_VERSION }
            : {}),
        })
        .returning({ id: correctionAnalyses.id })
        .get().id
    }
    db.update(analysisSubmissions)
      .set({ representativeRequestId: representative.requestId, analysisId })
      .where(eq(analysisSubmissions.id, submissionId))
      .run()
  }

  function discover(scope: typeof analysisScopes.$inferSelect, now: number) {
    const { userId, language, scanDate, scanId } = scope
    const dirty = db.all<{ id: string }>(sql`
      SELECT d.correction_id AS id FROM analysis_dirty_corrections d
      WHERE d.user_id = ${userId} AND d.language = ${language}
      ORDER BY d.created_at DESC, d.correction_id DESC LIMIT ${DISCOVERY_PAGE_SIZE}
    `)
    for (const { id } of dirty) {
      reconcile(id, now, true)
      db.delete(analysisDirtyCorrections).where(eq(analysisDirtyCorrections.correctionId, id)).run()
    }
    if (scope.scanComplete) return dirty.length === DISCOVERY_PAGE_SIZE

    const page = db.all<{ id: string; createdAt: string; isAnchor: number }>(sql`
      SELECT k.id, k.created_at AS createdAt, k.id = (
        SELECT c.id FROM corrections c WHERE c.user_id = k.user_id AND c.language = k.language
          AND c.analysis_original = k.analysis_original ORDER BY c.created_at, c.id LIMIT 1
      ) AS isAnchor FROM corrections k
      WHERE k.user_id = ${userId} AND k.language = ${language}
        ${scanDate === null ? sql`` : sql`AND (k.created_at, k.id) < (${scanDate}, ${scanId})`}
      ORDER BY k.created_at DESC, k.id DESC LIMIT ${DISCOVERY_PAGE_SIZE}
    `)
    for (const { id, isAnchor } of page) {
      if (isAnchor) reconcile(id, now, true)
    }
    const last = page.at(-1)
    const more = page.length === DISCOVERY_PAGE_SIZE
    db.update(analysisScopes)
      .set({
        scanComplete: !more,
        scanDate: last?.createdAt ?? scanDate,
        scanId: last?.id ?? scanId,
      })
      .where(scopeKey(scope))
      .run()
    return more || dirty.length === DISCOVERY_PAGE_SIZE
  }

  function due(
    scope: AnalysisScope,
    now: number,
    limit: number,
    retryOnly: boolean,
    manualRetries: number,
  ) {
    return db.all<DueAnalysis>(sql`
      SELECT ${candidateColumns}, a.status, a.attempt_count AS attemptCount ${selectedAnalysis}
      WHERE ${scopeFilter(scope)} AND ${selectedEligibility}
        AND EXISTS (
          SELECT 1 FROM analysis_scopes w WHERE w.user_id = s.user_id AND w.language = s.language
          AND (w.scan_complete = 1 OR (s.submitted_at, s.id) >= (w.scan_date, w.scan_id) OR a.status = 'retry-pending')
        )
        AND ${dueStatus(now, retryOnly, manualRetries)}
      ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${limit}
    `)
  }

  function getApproval(userId: string, requestId: string) {
    const result = db.get<{ approved: number; correctionId: string }>(sql`
      SELECT r.analysis_approved AS approved, c.id AS correctionId
      FROM model_requests r JOIN corrections c ON c.id = r.correction_id
      WHERE c.user_id = ${userId} AND r.id = ${requestId}
        AND c.deleted_at IS NULL AND r.status = 'succeeded' AND r.mode = 'strict'
    `)
    return result ? { ...result, approved: Boolean(result.approved) } : null
  }

  return {
    reconcile,
    discover,
    due,
    canClaim(candidate: DueAnalysis, now: number, manualRetries: number) {
      return Boolean(
        db.get(sql`
        SELECT 1 ${selectedAnalysis}
        WHERE a.id = ${candidate.analysisId} AND r.id = ${candidate.requestId}
          AND a.claim_id IS NULL AND a.status = ${candidate.status}
          AND a.attempt_count = ${candidate.attemptCount}
          AND ${selectedEligibility} AND ${dueStatus(now, false, manualRetries)}
      `),
      )
    },
    eligibleClaim(attemptId: string, now: number, manualRetries: number) {
      return db.all<AnalysisCandidate>(sql`
        SELECT ${candidateColumns} ${selectedAnalysis}
        JOIN analysis_attempt_items ai ON ai.analysis_id = a.id AND ai.request_id = r.id
        WHERE ai.attempt_id = ${attemptId} AND a.claim_id = ${attemptId} AND ${selectedEligibility}
          AND ${dueStatus(now, false, manualRetries)}
        ORDER BY s.submitted_at DESC, s.id DESC
      `)
    },
    getApproval,
    setApproval(userId: string, requestId: string, approved: boolean, now: number) {
      return db.transaction(
        () => {
          const result = getApproval(userId, requestId)
          if (!result) return false
          if (Boolean(result.approved) !== approved) {
            db.update(modelRequests)
              .set({ analysisApproved: approved })
              .where(eq(modelRequests.id, requestId))
              .run()
            const enabled = db.get(
              sql`SELECT 1 FROM analysis_settings WHERE user_id = ${userId} AND enabled = 1`,
            )
            reconcile(result.correctionId, now, Boolean(enabled))
            // Reapproval while disabled must still be discoverable after a completed scan.
            if (approved && !enabled) {
              db.run(sql`
              INSERT OR IGNORE INTO analysis_dirty_corrections (correction_id, user_id, language, created_at)
              SELECT c.id, c.user_id, c.language, c.created_at FROM corrections c
              JOIN analysis_scopes s ON s.user_id = c.user_id AND s.language = c.language
              WHERE c.id = ${result.correctionId}
            `)
            }
          }
          return true
        },
        { behavior: 'immediate' },
      )
    },
    setMistakeDismissed(userId: string, mistakeId: number, dismissed: boolean) {
      return (
        db
          .update(mistakes)
          .set({ dismissed })
          .where(
            sql`
        ${mistakes.id} = ${mistakeId} AND EXISTS (
          SELECT 1 FROM correction_analyses a JOIN analysis_submissions s ON s.id = a.submission_id
          WHERE a.id = ${mistakes.analysisId} AND s.user_id = ${userId}
        )
      `,
          )
          .run().changes === 1
      )
    },
    progress(scope: AnalysisScope) {
      const { userId, language } = scope
      const { total, completed, processing, failed, retryPending } = db.get<{
        total: number
        completed: number
        processing: number
        failed: number
        retryPending: number
      }>(sql`
        SELECT (
          SELECT count(DISTINCT c.analysis_original) FROM corrections c
          WHERE c.user_id = ${userId} AND c.language = ${language}
            AND EXISTS (SELECT 1 FROM model_requests r WHERE r.correction_id = c.id AND ${eligibleResult})
        ) AS total, count(*) FILTER (WHERE a.status = 'completed') AS completed,
          count(*) FILTER (WHERE a.status = 'processing') AS processing,
          count(*) FILTER (WHERE a.status = 'failed') AS failed,
          count(*) FILTER (WHERE a.status = 'retry-pending') AS retryPending
        ${selectedAnalysis} WHERE ${scopeFilter(scope)} AND ${eligibleResult}
      `)!
      return {
        total,
        completed,
        processing,
        failed,
        pending: total - completed - processing - failed,
        retryPending,
      }
    },
    processingIssues(scope: AnalysisScope, limit = 50) {
      return db.all<{
        requestId: string
        correctionId: string
        status: 'failed' | 'retry-pending'
        failureCode: string
        retryAt: number | null
      }>(sql`
        SELECT r.id AS requestId, c.id AS correctionId, a.status,
          a.failure_code AS failureCode, a.retry_at AS retryAt
        ${selectedAnalysis}
        WHERE ${scopeFilter(scope)} AND ${eligibleResult}
          AND a.status IN ('failed', 'retry-pending') AND a.failure_code IS NOT NULL
        ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${Math.min(100, Math.max(0, Math.trunc(limit) || 0))}
      `)
    },
    completedObservations(
      scope: AnalysisScope,
      range: { from?: string; to?: string } = {},
    ): AnalysisObservation[] {
      const filter = sql`WHERE ${scopeFilter(scope)} AND ${selectedEligibility} AND a.status = 'completed'
        ${range.from === undefined ? sql`` : sql`AND s.submitted_at >= ${range.from}`}
        ${range.to === undefined ? sql`` : sql`AND s.submitted_at < ${range.to}`}`
      return db.transaction(() => {
        const observations = db.all<Omit<AnalysisObservation, 'mistakes'>>(sql`
          SELECT ${candidateColumns}, c.id AS correctionId, s.id AS submissionId,
            s.submitted_at AS submittedAt, a.taxonomy_version AS taxonomyVersion
          ${selectedAnalysis} ${filter} ORDER BY s.submitted_at, s.id
        `)
        const rows = db.all<{ analysisId: number; id: number; ruleId: string; spans: string }>(sql`
          SELECT a.id AS analysisId, m.id, m.rule_id AS ruleId, m.spans_json AS spans
          ${selectedAnalysis} JOIN mistakes m ON m.analysis_id = a.id AND m.dismissed = 0
          ${filter} ORDER BY m.id
        `)
        const byAnalysis = new Map<number, AnalysisObservation['mistakes']>()
        for (const { analysisId, id, ruleId, spans } of rows) {
          const grouped = byAnalysis.get(analysisId) ?? []
          grouped.push({ id, ruleId, spans: JSON.parse(spans) as AnalysisSpan[] })
          byAnalysis.set(analysisId, grouped)
        }
        return observations.map((row) => ({
          ...row,
          mistakes: byAnalysis.get(row.analysisId) ?? [],
        }))
      })
    },
  }
}
