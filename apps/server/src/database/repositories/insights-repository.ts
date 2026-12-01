import type { CorrectionLanguage } from '@gramota/contracts'
import { and, eq, sql, type SQL } from 'drizzle-orm'
import type { AnalysisItem, AnalysisSpan } from '../../insights/types'
import { ANALYSIS_VERSION } from '../../insights/constants'
import type {
  AnalysisJobStatus,
  AnalysisProcessingConfiguration,
} from '../../insights/processing-types'
import {
  analysisDirtyCorrections,
  analysisScopes,
  analysisSubmissions,
  correctionAnalyses,
  mistakeFeedback,
  mistakes,
  modelRequests,
} from '../schema'
import type { DatabaseClient } from '../sqlite-database'

export type AnalysisScope = { userId: string; language: CorrectionLanguage }
export type ObservationRange = { from?: string; to?: string }
type CoverageRow = { date: string; status: AnalysisJobStatus | null; count: number }
export type AnalyticalObservation = {
  id: string
  submittedAt: string
  words: number
  taxonomyVersion: number | null
  rules: string[]
}
type MistakeRow = {
  id: number
  originalText: string
  correctedText: string
  submittedAt: string
  taxonomyVersion: number
  ruleId: string
  spans: string
  dismissed: number
  reported: number
  correctionId: string
  requestId: string
}
type RuleFilter = { version: number; rules: string[] }[]
type MistakePage = {
  dismissed: 'all' | 'active' | 'dismissed'
  limit: number
  before?: { submittedAt: string; id: number }
  classifications?: RuleFilter
}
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
  JOIN model_requests pr ON pr.id = a.source_request_id AND pr.corrected_text = r.corrected_text
  JOIN corrections pc ON pc.id = pr.correction_id AND pc.user_id = s.user_id AND pc.language = s.language
    AND pc.original_text = c.original_text
  JOIN analysis_settings p ON p.user_id = s.user_id
`

export const selectedEligibility = sql`${eligibleResult} AND p.enabled = 1`
const configurationRejectionCodes = ['provider-rejected', 'invalid-config']
export function isConfigurationRejection(code: string | null | undefined) {
  return code != null && configurationRejectionCodes.includes(code)
}

const configurationRecovery = sql`a.failure_retryable = 1 AND coalesce(a.failure_code, '') IN (
  ${sql.join(
    configurationRejectionCodes.map((code) => sql`${code}`),
    sql`, `,
  )}
)`
export const automaticRetryCapReached = (maxAttempts: number) => sql`
  a.attempt_count >= ${maxAttempts} AND NOT (${configurationRecovery})
`
export const automaticRetryDue = (now: number, maxAttempts: number) => sql`
  ((a.status = 'retry-pending' AND a.retry_at <= ${now} AND NOT (${automaticRetryCapReached(maxAttempts)}))
    OR (a.status = 'failed' AND ${configurationRecovery}))
`
export const retryableFailure = (manualRetries: number) => sql`
  a.status = 'failed' AND a.failure_retryable = 1 AND a.manual_retries < ${manualRetries}
    AND NOT (${configurationRecovery})
`
type RetryPolicy = Pick<AnalysisProcessingConfiguration, 'maxAttempts' | 'manualRetries'>
export function dueStatus(
  now: number,
  retryOnly: boolean,
  { maxAttempts, manualRetries }: RetryPolicy,
) {
  return sql`(${automaticRetryDue(now, maxAttempts)}
    ${retryOnly ? sql`` : sql`OR a.status = 'pending'`}
    ${
      manualRetries === 0
        ? sql``
        : sql`OR (${retryableFailure(manualRetries)} AND (a.retry_at <= ${now} OR EXISTS (
        SELECT 1 FROM analysis_scopes w WHERE w.user_id = s.user_id AND w.language = s.language
          AND w.manual_requested = 1
      )))`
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
const inRange = (date: SQL, { from, to }: ObservationRange) => sql`
  ${from === undefined ? sql`` : sql`AND ${date} >= ${from}`}
  ${to === undefined ? sql`` : sql`AND ${date} < ${to}`}`
export const selectedCompleted = sql`${eligibleResult} AND a.status = 'completed'`
const completedFilter = (scope: AnalysisScope, range: ObservationRange) =>
  sql`WHERE ${scopeFilter(scope)} AND ${selectedCompleted} ${inRange(sql`s.submitted_at`, range)}`

function ruleFilter(classifications: RuleFilter | undefined) {
  if (!classifications) return sql``
  const versions = classifications
    .filter(({ rules }) => rules.length)
    .map(
      ({ version, rules }) =>
        sql`(a.taxonomy_version = ${version} AND m.rule_id IN (
      ${sql.join(
        rules.map((rule) => sql`${rule}`),
        sql`, `,
      )}))`,
    )
  return versions.length ? sql`AND (${sql.join(versions, sql` OR `)})` : sql`AND 0`
}

export function summarizeCoverage(rows: CoverageRow[]) {
  const counts = { total: 0, completed: 0, processing: 0, failed: 0, pending: 0, retryPending: 0 }
  for (const { status, count } of rows) {
    counts.total += count
    if (status === 'retry-pending') counts.retryPending += count
    else if (status && status !== 'pending') counts[status] += count
  }
  counts.pending = counts.total - counts.completed - counts.processing - counts.failed
  return { ...counts, remaining: counts.total - counts.completed }
}

export function createInsightsRepository(db: DatabaseClient) {
  function coverageRows(scope: AnalysisScope, range: ObservationRange = {}, byDate = false) {
    const { userId, language } = scope
    // Undiscovered identities use the same earliest anchor as reconcile, including deleted duplicates.
    // Keep an existing anchor's date even if older history was imported after discovery.
    const anchorDate = sql`coalesce(s.submitted_at, k.created_at)`
    return db.all<CoverageRow>(sql`
      WITH eligible_originals AS (
        SELECT DISTINCT c.analysis_original FROM corrections c
        WHERE c.user_id = ${userId} AND c.language = ${language}
          AND EXISTS (SELECT 1 FROM model_requests r WHERE r.correction_id = c.id AND ${eligibleResult})
      ), selected AS (
        SELECT s.id, a.status ${selectedAnalysis} WHERE ${scopeFilter(scope)} AND ${eligibleResult}
          ${inRange(sql`s.submitted_at`, range)}
      )
      SELECT ${byDate ? sql`substr(${anchorDate}, 1, 10)` : sql`''`} AS date, live.status, count(*) AS count
      FROM eligible_originals e
      JOIN corrections k ON k.id = (
        SELECT c.id FROM corrections c
        WHERE c.user_id = ${userId} AND c.language = ${language} AND c.analysis_original = e.analysis_original
        ORDER BY c.created_at, c.id LIMIT 1
      )
      LEFT JOIN analysis_submissions s ON s.id = (
        SELECT materialized.id FROM corrections anchor
        JOIN analysis_submissions materialized ON materialized.id = anchor.id
          AND materialized.user_id = anchor.user_id AND materialized.language = anchor.language
        WHERE anchor.user_id = ${userId} AND anchor.language = ${language}
          AND anchor.analysis_original = e.analysis_original ORDER BY anchor.created_at, anchor.id LIMIT 1
      )
      LEFT JOIN selected live ON live.id = s.id
      WHERE 1 = 1 ${inRange(anchorDate, range)}
      GROUP BY date, live.status ORDER BY date
    `)
  }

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
    policy: RetryPolicy,
  ) {
    return db.all<DueAnalysis>(sql`
      SELECT ${candidateColumns}, a.status, a.attempt_count AS attemptCount ${selectedAnalysis}
      WHERE ${scopeFilter(scope)} AND ${selectedEligibility}
        AND EXISTS (
          SELECT 1 FROM analysis_scopes w WHERE w.user_id = s.user_id AND w.language = s.language
          AND (w.scan_complete = 1 OR (s.submitted_at, s.id) >= (w.scan_date, w.scan_id)
            OR a.status = 'retry-pending'
            OR (a.status = 'failed' AND (a.retry_at IS NOT NULL OR (${configurationRecovery}))))
        )
        AND ${dueStatus(now, retryOnly, policy)}
      ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${limit}
    `)
  }

  function getApproval(userId: string, requestId: string) {
    const result = db.get<{ approved: number; correctionId: string }>(sql`
      SELECT r.analysis_approved AS approved, c.id AS correctionId
      FROM model_requests r JOIN corrections c ON c.id = r.correction_id
      WHERE c.user_id = ${userId} AND r.id = ${requestId}
        AND c.deleted_at IS NULL AND r.status = 'succeeded' AND r.mode = 'strict'
        AND r.corrected_text IS NOT NULL
    `)
    return result ? { ...result, approved: Boolean(result.approved) } : null
  }

  const ownedMistake = (userId: string, mistakeId: number) => sql`
    SELECT m.id ${selectedAnalysis} JOIN mistakes m ON m.analysis_id = a.id
    WHERE m.id = ${mistakeId} AND s.user_id = ${userId} AND ${selectedCompleted}
  `

  return {
    reconcile,
    discover,
    due,
    canClaim(candidate: DueAnalysis, now: number, policy: RetryPolicy) {
      return Boolean(
        db.get(sql`
        SELECT 1 ${selectedAnalysis}
        WHERE a.id = ${candidate.analysisId} AND r.id = ${candidate.requestId}
          AND a.claim_id IS NULL AND a.status = ${candidate.status}
          AND a.attempt_count = ${candidate.attemptCount}
          AND ${selectedEligibility} AND ${dueStatus(now, false, policy)}
      `),
      )
    },
    eligibleClaim(attemptId: string, now: number, policy: RetryPolicy) {
      return db.all<AnalysisCandidate>(sql`
        SELECT ${candidateColumns} ${selectedAnalysis}
        JOIN analysis_attempt_items ai ON ai.analysis_id = a.id AND ai.request_id = r.id
        WHERE ai.attempt_id = ${attemptId} AND a.claim_id = ${attemptId} AND ${selectedEligibility}
          AND ${dueStatus(now, false, policy)}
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
          .where(sql`${mistakes.id} IN (${ownedMistake(userId, mistakeId)})`)
          .run().changes === 1
      )
    },
    reportMistake(userId: string, mistakeId: number, reason: string | undefined, now: number) {
      return db.transaction(
        () => {
          if (!db.get(ownedMistake(userId, mistakeId))) return false
          db.insert(mistakeFeedback)
            .values({ mistakeId, reason, createdAt: now })
            .onConflictDoNothing()
            .run()
          return true
        },
        { behavior: 'immediate' },
      )
    },
    mistakePage(scope: AnalysisScope, range: ObservationRange, page: MistakePage) {
      const { before, classifications, dismissed, limit } = page
      return db.all<MistakeRow>(sql`
        SELECT m.id, m.rule_id AS ruleId, m.spans_json AS spans, m.dismissed,
          (f.mistake_id IS NOT NULL) AS reported,
          c.original_text AS originalText, r.corrected_text AS correctedText,
          c.id AS correctionId, r.id AS requestId, s.submitted_at AS submittedAt,
          a.taxonomy_version AS taxonomyVersion
        ${selectedAnalysis}
        JOIN mistakes m ON m.analysis_id = a.id
        LEFT JOIN mistake_feedback f ON f.mistake_id = m.id
        ${completedFilter(scope, range)}
          ${dismissed === 'all' ? sql`` : sql`AND m.dismissed = ${Number(dismissed === 'dismissed')}`}
          ${before ? sql`AND (s.submitted_at, m.id) < (${before.submittedAt}, ${before.id})` : sql``}
          ${ruleFilter(classifications)}
        ORDER BY s.submitted_at DESC, m.id DESC LIMIT ${limit + 1}
      `)
    },
    affectedPage(
      scope: AnalysisScope,
      range: ObservationRange,
      page: {
        before?: { submittedAt: string; correctionId: string }
        classifications: RuleFilter | undefined
        limit: number
      },
    ) {
      const { before, classifications, limit } = page
      return db.all<{
        submittedAt: string
        correctionId: string
        requestId: string
        words: number
        mistakes: number
      }>(sql`
        SELECT s.submitted_at AS submittedAt, c.id AS correctionId, r.id AS requestId,
          insights_words(c.original_text) AS words, count(*) AS mistakes
        ${selectedAnalysis}
        JOIN mistakes m ON m.analysis_id = a.id AND m.dismissed = 0
        ${completedFilter(scope, range)} ${ruleFilter(classifications)}
          ${before ? sql`AND (s.submitted_at, c.id) < (${before.submittedAt}, ${before.correctionId})` : sql``}
        GROUP BY s.id ORDER BY s.submitted_at DESC, c.id DESC LIMIT ${limit + 1}
      `)
    },
    coverageRows,
    progress(scope: AnalysisScope) {
      const { remaining, ...progress } = summarizeCoverage(coverageRows(scope))
      void remaining // Phase 3 worker progress keeps its original shape.
      return progress
    },
    analyticalObservations(scope: AnalysisScope, range: ObservationRange): AnalyticalObservation[] {
      const filter = completedFilter(scope, range)
      const observations = db.all<Omit<AnalyticalObservation, 'rules'>>(sql`
        SELECT s.id, s.submitted_at AS submittedAt, insights_words(c.original_text) AS words,
          a.taxonomy_version AS taxonomyVersion
        ${selectedAnalysis} ${filter} ORDER BY s.submitted_at, s.id
      `)
      const byId = new Map<string, string[]>()
      for (const { id, rule } of db.all<{ id: string; rule: string }>(sql`
        SELECT s.id, m.rule_id AS rule ${selectedAnalysis}
        JOIN mistakes m ON m.analysis_id = a.id AND m.dismissed = 0 ${filter}
      `)) {
        const rules = byId.get(id)
        if (rules) rules.push(rule)
        else byId.set(id, [rule])
      }
      return observations.map((row) => ({ ...row, rules: byId.get(row.id) ?? [] }))
    },
    processingIssues(scope: AnalysisScope, limit = 50, manualRetries = 0) {
      return db.all<{
        requestId: string
        correctionId: string
        status: 'failed' | 'retry-pending'
        failureCode: string
        retryAt: number | null
        canRetry: number
      }>(sql`
        SELECT r.id AS requestId, c.id AS correctionId, a.status,
          a.failure_code AS failureCode, a.retry_at AS retryAt,
          (${retryableFailure(manualRetries)} AND a.retry_at IS NULL AND a.claim_id IS NULL) AS canRetry
        ${selectedAnalysis}
        WHERE ${scopeFilter(scope)} AND ${eligibleResult}
          AND a.status IN ('failed', 'retry-pending') AND a.failure_code IS NOT NULL
        ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${Math.min(100, Math.max(0, Math.trunc(limit) || 0))}
      `)
    },
    completedObservations(
      scope: AnalysisScope,
      range: ObservationRange = {},
    ): AnalysisObservation[] {
      const filter = completedFilter(scope, range)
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
