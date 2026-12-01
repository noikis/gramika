import { randomUUID } from 'node:crypto'
import { and, eq, isNull, sql } from 'drizzle-orm'
import type {
  AnalysisProcessingConfiguration,
  AnalysisProcessingState,
} from '../../insights/processing-types'
import type {
  AnalysisBatch,
  AnalysisCall,
  AnalysisError,
  AnalysisResult,
} from '../../insights/types'
import {
  analysisAttemptItems,
  analysisAttempts,
  analysisRuntime,
  analysisScopes,
  correctionAnalyses,
  mistakes,
} from '../schema'
import type { DatabaseClient } from '../sqlite-database'
import {
  type AnalysisScope,
  type DueAnalysis,
  type createInsightsRepository,
  automaticRetryCapReached,
  automaticRetryDue,
  dueStatus,
  isConfigurationRejection,
  retryableFailure,
  selectedAnalysis,
  selectedEligibility,
} from './insights-repository'

const DAY_MS = 86_400_000
const MANUAL_BURST = 3
const RETRY_REQUEST_LIMIT = 32
const firstRuntimeRow = eq(analysisRuntime.id, 1)

type Plan = { status: 'idle' | 'worked' } | { status: 'planned'; candidates: DueAnalysis[] }
type Job = typeof correctionAnalyses.$inferSelect
type Attempt = typeof analysisAttempts.$inferSelect

function failureFields(
  job: Job,
  error: { code: string; retryable: boolean },
  now: number,
  config: AnalysisProcessingConfiguration,
) {
  const retry = error.retryable && job.attemptCount < config.maxAttempts
  const delay = Math.min(DAY_MS, config.retryBaseMs * 2 ** Math.max(0, job.attemptCount - 1))
  return {
    status: retry ? ('retry-pending' as const) : ('failed' as const),
    failureCode: error.code,
    failureRetryable: error.retryable,
    retryAt: retry ? now + delay : null,
    claimId: null,
  }
}

function callFields(call: AnalysisCall) {
  return {
    returnedModel: call.details.returnedModel,
    durationMs: call.durationMs,
    inputTokens: call.details.inputTokens,
    outputTokens: call.details.outputTokens,
    totalTokens: call.details.totalTokens,
    actualCostUsd: call.details.costUsd,
    estimatedInputTokens: call.estimatedInputTokens,
    itemCount: call.itemCount,
  }
}

export function createAnalysisQueueRepository(
  db: DatabaseClient,
  insights: ReturnType<typeof createInsightsRepository>,
) {
  const active = () =>
    db.select().from(analysisAttempts).where(isNull(analysisAttempts.finishedAt)).get()
  const runtime = () => db.select().from(analysisRuntime).where(firstRuntimeRow).get()
  const claims = (id: string) =>
    db.select().from(correctionAnalyses).where(eq(correctionAnalyses.claimId, id)).all()
  function recover(attempt: Attempt, now: number, config: AnalysisProcessingConfiguration) {
    const dispatched = attempt.startedAt !== null
    for (const job of claims(attempt.id)) {
      db.update(correctionAnalyses)
        .set(
          dispatched
            ? failureFields(job, { code: 'interrupted', retryable: true }, now, config)
            : { claimId: null },
        )
        .where(eq(correctionAnalyses.id, job.id))
        .run()
    }
    db.update(analysisAttempts)
      .set({
        finishedAt: now,
        outcome: dispatched ? 'interrupted' : 'cancelled',
        failureCode: dispatched ? 'interrupted' : null,
      })
      .where(eq(analysisAttempts.id, attempt.id))
      .run()
  }

  function spending(now: number) {
    const start = Math.floor(now / DAY_MS) * DAY_MS
    return db.get<{ chargedMicros: number; unknownCosts: number; calls: number }>(sql`
      SELECT coalesce(sum(coalesce(ceil(actual_cost_usd * 1000000), reserved_micros)), 0) AS chargedMicros,
        count(*) FILTER (WHERE actual_cost_usd IS NULL) AS unknownCosts, count(*) AS calls
      FROM analysis_attempts WHERE started_at >= ${start} AND started_at < ${start + DAY_MS}
    `)!
  }

  function affordable(now: number, config: AnalysisProcessingConfiguration) {
    return spending(now).chargedMicros + config.reservedMicrosPerCall <= config.dailyBudgetMicros
  }

  function workerState(
    scope: AnalysisScope,
    now: number,
    config: AnalysisProcessingConfiguration | null,
  ): AnalysisProcessingState {
    if (
      !db.get(sql`SELECT 1 FROM analysis_settings WHERE user_id = ${scope.userId} AND enabled = 1`)
    )
      return 'disabled'
    if (!config || runtime()?.blockedConfiguration === config.configurationKey)
      return 'paused-configuration'
    return affordable(now, config) ? 'ready' : 'paused-budget'
  }

  const scoped = ({ userId, language }: AnalysisScope) =>
    sql`s.user_id = ${userId} AND s.language = ${language}`
  function retryStatus(scope: AnalysisScope, manualRetries: number) {
    const queuedRetry = sql`(${retryableFailure(manualRetries)} AND (a.retry_at IS NOT NULL OR a.claim_id IS NOT NULL))
      OR (a.status = 'processing' AND a.manual_retries > 0)`
    return db.get<{ pending: number; eligible: number; retryDeadline: number | null }>(sql`
      SELECT count(*) FILTER (WHERE ${queuedRetry}) AS pending,
        count(*) FILTER (WHERE ${retryableFailure(manualRetries)} AND a.retry_at IS NULL AND a.claim_id IS NULL) AS eligible,
        min(a.retry_at) FILTER (WHERE a.status = 'retry-pending') AS retryDeadline
      ${selectedAnalysis} WHERE ${scoped(scope)} AND ${selectedEligibility}
    `)!
  }

  return {
    spending,
    workerState,
    progress(scope: AnalysisScope, now: number, config: AnalysisProcessingConfiguration | null) {
      return db.transaction(() => ({
        ...insights.progress(scope),
        state: workerState(scope, now, config),
      }))
    },
    requestManual({ userId, language }: AnalysisScope) {
      return (
        db.run(sql`
        UPDATE analysis_scopes SET manual_requested = 1
        WHERE user_id = ${userId} AND language = ${language}
          AND EXISTS (SELECT 1 FROM analysis_settings WHERE user_id = ${userId} AND enabled = 1)
      `).changes === 1
      )
    },
    scheduling(scope: AnalysisScope, manualRetries: number) {
      const retries = retryStatus(scope, manualRetries)
      const scopeRow = db
        .select({ manual: analysisScopes.manualRequested })
        .from(analysisScopes)
        .where(
          and(eq(analysisScopes.userId, scope.userId), eq(analysisScopes.language, scope.language)),
        )
        .get()
      return {
        manual: scopeRow?.manual ?? false,
        retryQueued: retries.pending > 0,
        eligibleRetries: retries.eligible,
        retryDeadline: retries.retryDeadline,
        daily: runtime()?.dailyActive ?? false,
      }
    },
    requestRetry(scope: AnalysisScope, now: number, config: AnalysisProcessingConfiguration) {
      return db.transaction(
        () => {
          if (runtime()?.blockedConfiguration === config.configurationKey) return false
          if (retryStatus(scope, config.manualRetries).pending) return true
          return (
            db.run(sql`
          UPDATE correction_analyses SET retry_at = ${now} WHERE id IN (
            SELECT a.id ${selectedAnalysis} WHERE ${scoped(scope)} AND ${selectedEligibility}
              AND ${retryableFailure(config.manualRetries)} AND a.retry_at IS NULL AND a.claim_id IS NULL
            ORDER BY s.submitted_at DESC, s.id DESC LIMIT ${RETRY_REQUEST_LIMIT}
          )
        `).changes > 0
          )
        },
        { behavior: 'immediate' },
      )
    },
    plan(now: number, config: AnalysisProcessingConfiguration, limit: number): Plan {
      return db.transaction(
        () => {
          const open = active()
          if (open && open.leaseUntil > now) return { status: 'idle' }
          if (open) recover(open, now, config)

          db.run(sql`
            UPDATE correction_analyses AS a SET status = 'failed', retry_at = NULL
            WHERE a.status = 'retry-pending' AND a.claim_id IS NULL
              AND ${automaticRetryCapReached(config.maxAttempts)}
          `)

          db.insert(analysisRuntime).values({ id: 1 }).onConflictDoNothing().run()
          let current = runtime()!
          const offset = config.dailyUtcMinute * 60_000
          const slot = Math.floor((now - offset) / DAY_MS) * DAY_MS + offset
          if (current.lastDailySlot === null || slot > current.lastDailySlot) {
            current = db
              .update(analysisRuntime)
              .set({ lastDailySlot: slot, dailyActive: true })
              .where(firstRuntimeRow)
              .returning()
              .get()
          }

          const canSpend =
            current.blockedConfiguration !== config.configurationKey && affordable(now, config)
          const retryDue =
            canSpend &&
            db.get(sql`
          SELECT 1 FROM correction_analyses a WHERE ${automaticRetryDue(now, config.maxAttempts)}
            OR (${retryableFailure(config.manualRetries)} AND a.retry_at <= ${now}) LIMIT 1
        `)
          const needsDiscovery = sql`w.scan_complete = 0 OR EXISTS (
          SELECT 1 FROM analysis_dirty_corrections d WHERE d.user_id = w.user_id AND d.language = w.language
        )`
          const hasDue = (retryOnly: boolean) => sql`EXISTS (
          SELECT 1 ${selectedAnalysis} WHERE s.user_id = w.user_id AND s.language = w.language
            AND ${selectedEligibility} AND ${dueStatus(now, retryOnly, config)}
        )`
          const daily = Number(current.dailyActive)
          const next = db.get<AnalysisScope>(sql`
          SELECT w.user_id AS userId, w.language FROM analysis_scopes w
          JOIN analysis_settings p ON p.user_id = w.user_id AND p.enabled = 1
          WHERE ((${daily} = 1 OR w.manual_requested = 1) AND (
            ${needsDiscovery}
            ${canSpend ? sql`OR w.manual_requested = 1 OR ${hasDue(false)}` : sql``}
          )) ${retryDue ? sql`OR ${hasDue(true)}` : sql``}
          ORDER BY (w.manual_requested = ${current.manualStreak < MANUAL_BURST ? 1 : 0}) DESC,
            w.last_served, w.user_id, w.language LIMIT 1
        `)
          if (!next) {
            if (current.dailyActive && canSpend) {
              db.update(analysisRuntime).set({ dailyActive: false }).where(firstRuntimeRow).run()
            }
            return { status: 'idle' }
          }

          const scopeKey = and(
            eq(analysisScopes.userId, next.userId),
            eq(analysisScopes.language, next.language),
          )
          const scope = db.select().from(analysisScopes).where(scopeKey).get()!
          const ordinary = current.dailyActive || scope.manualRequested
          const more = ordinary && insights.discover(scope, now)
          const candidates = canSpend ? insights.due(next, now, limit, !ordinary, config) : []
          const sequence = current.sequence + 1
          db.update(analysisScopes)
            .set({
              lastServed: sequence,
              manualRequested:
                scope.manualRequested && (!canSpend || more || candidates.length > 0),
            })
            .where(scopeKey)
            .run()
          db.update(analysisRuntime)
            .set({
              sequence,
              manualStreak: scope.manualRequested
                ? Math.min(MANUAL_BURST, current.manualStreak + 1)
                : 0,
            })
            .where(firstRuntimeRow)
            .run()
          return candidates.length ? { status: 'planned', candidates } : { status: 'worked' }
        },
        { behavior: 'immediate' },
      )
    },
    rejectCandidate(candidate: DueAnalysis, error: AnalysisError) {
      db.update(correctionAnalyses)
        .set({ status: 'failed', retryAt: null, failureCode: error.code, failureRetryable: false })
        .where(
          and(
            eq(correctionAnalyses.id, candidate.analysisId),
            eq(correctionAnalyses.status, candidate.status),
            eq(correctionAnalyses.attemptCount, candidate.attemptCount),
            isNull(correctionAnalyses.claimId),
          ),
        )
        .run()
    },
    pauseConfiguration(config: AnalysisProcessingConfiguration) {
      db.update(analysisRuntime)
        .set({ blockedConfiguration: config.configurationKey })
        .where(firstRuntimeRow)
        .run()
    },
    claim(
      candidates: DueAnalysis[],
      now: number,
      leaseUntil: number,
      config: AnalysisProcessingConfiguration,
    ) {
      return db.transaction(
        () => {
          if (
            active() ||
            runtime()?.blockedConfiguration === config.configurationKey ||
            !affordable(now, config)
          )
            return null
          const eligible = candidates.filter((candidate) =>
            insights.canClaim(candidate, now, config),
          )
          if (!eligible.length) return null
          const id = randomUUID()
          db.insert(analysisAttempts)
            .values({
              id,
              leaseUntil,
              claimedAt: now,
              requestedModel: config.engine.model,
              reservedMicros: config.reservedMicrosPerCall,
            })
            .run()
          for (const candidate of eligible) {
            db.update(correctionAnalyses)
              .set({ claimId: id })
              .where(eq(correctionAnalyses.id, candidate.analysisId))
              .run()
            db.insert(analysisAttemptItems)
              .values({
                attemptId: id,
                analysisId: candidate.analysisId,
                requestId: candidate.requestId,
              })
              .run()
          }
          return id
        },
        { behavior: 'immediate' },
      )
    },
    dispatch(id: string, now: number, config: AnalysisProcessingConfiguration) {
      return db.transaction(
        () => {
          const attempt = active()
          if (!attempt || attempt.id !== id || attempt.startedAt !== null) return []
          if (
            attempt.leaseUntil <= now ||
            runtime()?.blockedConfiguration === config.configurationKey ||
            !affordable(now, config)
          ) {
            recover(attempt, now, config)
            return []
          }
          const eligible = insights.eligibleClaim(id, now, config)
          if (!eligible.length) {
            recover(attempt, now, config)
            return []
          }
          const selected = new Set(eligible.map(({ analysisId }) => analysisId))
          for (const job of claims(id)) {
            if (selected.has(job.id)) {
              db.update(correctionAnalyses)
                .set({
                  status: 'processing',
                  attemptCount: job.attemptCount + 1,
                  manualRetries:
                    job.manualRetries +
                    Number(job.status === 'failed' && !isConfigurationRejection(job.failureCode)),
                })
                .where(eq(correctionAnalyses.id, job.id))
                .run()
            } else {
              db.update(correctionAnalyses)
                .set({ claimId: null })
                .where(eq(correctionAnalyses.id, job.id))
                .run()
              db.delete(analysisAttemptItems)
                .where(
                  and(
                    eq(analysisAttemptItems.attemptId, id),
                    eq(analysisAttemptItems.analysisId, job.id),
                  ),
                )
                .run()
            }
          }
          db.update(analysisAttempts)
            .set({
              startedAt: now,
              leaseUntil: now + (attempt.leaseUntil - attempt.claimedAt),
              itemCount: eligible.length,
            })
            .where(eq(analysisAttempts.id, id))
            .run()
          return eligible
        },
        { behavior: 'immediate' },
      )
    },
    finish(
      id: string,
      batch: AnalysisBatch | null,
      now: number,
      config: AnalysisProcessingConfiguration,
      problem = 'processing-error',
    ) {
      return db.transaction(
        () => {
          const attempt = db
            .select()
            .from(analysisAttempts)
            .where(eq(analysisAttempts.id, id))
            .get()
          if (!attempt || attempt.startedAt === null) return false
          const call = batch?.call
          if (attempt.finishedAt !== null) {
            if (attempt.outcome === 'interrupted' && call) {
              db.update(analysisAttempts)
                .set({ ...callFields(call), outcome: 'interrupted-late' })
                .where(eq(analysisAttempts.id, id))
                .run()
            }
            return false
          }
          const callRejected =
            call?.error && isConfigurationRejection(call.error.code) ? call.error.code : null
          const configurationRejected =
            callRejected !== null ||
            batch?.results.some(
              (result) => result.status === 'failed' && isConfigurationRejection(result.error.code),
            )
          if (configurationRejected) {
            db.update(analysisRuntime)
              .set({ blockedConfiguration: config.configurationKey })
              .where(firstRuntimeRow)
              .run()
          }

          const byRequest = new Map<string, AnalysisResult | null>()
          for (const row of batch?.results ?? []) {
            byRequest.set(row.requestId, byRequest.has(row.requestId) ? null : row)
          }
          const associations = db
            .select()
            .from(analysisAttemptItems)
            .where(eq(analysisAttemptItems.attemptId, id))
            .all()
          const requestByAnalysis = new Map(
            associations.map((row) => [row.analysisId, row.requestId]),
          )
          for (const job of claims(id)) {
            const result = byRequest.get(requestByAnalysis.get(job.id) ?? '')
            if (call && result?.status === 'succeeded' && result.mistakes.length > 0) {
              // A valid exact pair stays reusable after dismissal or opt-out. Only the current
              // eligible representative in the shared read query can publish these facts.
              db.insert(mistakes)
                .values(result.mistakes.map((mistake) => ({ ...mistake, analysisId: job.id })))
                .run()
              db.update(correctionAnalyses)
                .set({
                  status: 'completed',
                  claimId: null,
                  retryAt: null,
                  failureCode: null,
                  failureRetryable: false,
                  completedAt: now,
                  analysisVersion: call.analysisVersion,
                  taxonomyVersion: call.taxonomyVersion,
                  promptVersion: call.promptVersion,
                  requestedModel: call.requestedModel,
                  returnedModel: call.details.returnedModel,
                })
                .where(eq(correctionAnalyses.id, job.id))
                .run()
            } else {
              const configurationError =
                callRejected ??
                (result?.status === 'failed' && isConfigurationRejection(result.error.code)
                  ? result.error.code
                  : null)
              const error =
                result?.status === 'failed'
                  ? {
                      code: result.error.code,
                      retryable: result.error.kind !== 'permanent',
                    }
                  : { code: batch ? 'missing-result' : problem, retryable: true }
              db.update(correctionAnalyses)
                .set(
                  configurationError === null
                    ? failureFields(job, error, now, config)
                    : {
                        // A rejected configuration blocks dispatch until it changes. Recovery remains
                        // available even if this call used the pair's last attempt.
                        status: 'retry-pending',
                        failureCode: configurationError,
                        failureRetryable: true,
                        retryAt: now,
                        claimId: null,
                      },
                )
                .where(eq(correctionAnalyses.id, job.id))
                .run()
            }
          }
          db.update(analysisAttempts)
            .set({
              ...(call ? callFields(call) : {}),
              // A normal Phase 2 result with no call is proof the transport was never invoked.
              ...(batch && !call ? { startedAt: null } : {}),
              finishedAt: now,
              outcome: configurationRejected
                ? 'configuration-rejected'
                : (call?.validation ?? (batch ? 'no-call' : 'unavailable')),
              failureCode: call?.error?.code ?? (batch ? null : problem),
            })
            .where(eq(analysisAttempts.id, id))
            .run()
          return true
        },
        { behavior: 'immediate' },
      )
    },
  }
}
