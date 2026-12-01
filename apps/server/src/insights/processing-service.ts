import {
  CorrectionLanguage,
  InsightsProcessingStatus,
  type InsightsTriggerResponse,
} from '@gramota/contracts'
import type { AnalysisScope } from '../database/repositories/insights-repository'
import type { SqliteDatabase } from '../database/sqlite-database'
import { iso } from './analytics/service'
import type { AnalysisProcessingConfiguration } from './processing-types'
import { invalidOutputCodes } from './types'

const publicFailureCodes = new Set([
  ...invalidOutputCodes,
  'invalid-input',
  'invalid-config',
  'oversize',
  'provider-rejected',
  'timeout',
  'aborted',
  'transport',
  'provider-capacity',
  'interrupted',
  'processing-error',
])

export function createInsightsProcessing(
  db: Pick<SqliteDatabase, 'analysisQueue' | 'analysisSettings' | 'insights' | 'drizzle'>,
  configuration: AnalysisProcessingConfiguration | null,
  clock: () => number,
  wake: () => void,
) {
  const manualRetries = configuration?.manualRetries ?? 0

  function summary(scope: AnalysisScope, now: number) {
    const { state: worker, ...counts } = db.analysisQueue.progress(scope, now, configuration)
    const { manual, retryQueued, eligibleRetries, retryDeadline, daily } =
      db.analysisQueue.scheduling(scope, manualRetries)
    const remaining = counts.total - counts.completed
    const retryDue = retryDeadline !== null && retryDeadline <= now
    const scheduled =
      worker !== 'disabled' &&
      (manual ||
        retryQueued ||
        (worker === 'ready' && (retryDue || (daily && counts.pending > counts.retryPending))))
    let state: typeof InsightsProcessingStatus.shape.state._output
    if (worker === 'disabled') state = 'disabled'
    else if (!counts.total) state = 'idle'
    else if (!remaining) state = 'complete'
    else if (counts.processing) state = 'processing'
    else if (worker !== 'ready') state = worker
    else if (!counts.pending && !scheduled && counts.failed) state = 'failed'
    else state = 'incomplete'
    return {
      worker,
      state,
      scheduled,
      eligibleRetries,
      nextRetryAt: retryDeadline === null ? null : iso(retryDeadline),
      coverage: { ...counts, remaining },
    }
  }

  function settings(userId: string, now: number) {
    return {
      ...db.analysisSettings.get(userId),
      processing: {
        en: summary({ userId, language: CorrectionLanguage.enum.en }, now),
        ru: summary({ userId, language: CorrectionLanguage.enum.ru }, now),
      },
    }
  }

  return {
    progress: (scope: AnalysisScope) => db.analysisQueue.progress(scope, clock(), configuration),
    getSettings(userId: string) {
      return db.drizzle.transaction(() => settings(userId, clock()))
    },
    updateSettings(userId: string, patch: Parameters<typeof db.analysisSettings.update>[1]) {
      const now = clock()
      return db.drizzle.transaction(
        () => {
          db.analysisSettings.update(userId, patch, now)
          return settings(userId, now)
        },
        { behavior: 'immediate' },
      )
    },
    status(scope: AnalysisScope) {
      return db.drizzle.transaction(() => {
        const status = summary(scope, clock())
        return {
          language: scope.language,
          ...status,
          issues: db.insights.processingIssues(scope, 50, manualRetries).map((row) => ({
            ...row,
            failureCode: publicFailureCodes.has(row.failureCode)
              ? row.failureCode
              : 'processing-error',
            retryAt: row.retryAt === null ? null : iso(row.retryAt),
            canRetry:
              status.worker !== 'disabled' &&
              status.worker !== 'paused-configuration' &&
              Boolean(row.canRetry),
          })),
        }
      })
    },
    trigger(scope: AnalysisScope, retry: boolean): InsightsTriggerResponse {
      const now = clock()
      const result = db.drizzle.transaction(
        () => {
          const worker = db.analysisQueue.workerState(scope, now, configuration)
          const available = !!configuration && (worker === 'ready' || worker === 'paused-budget')
          const accepted =
            available &&
            (retry
              ? db.analysisQueue.requestRetry(scope, now, configuration)
              : db.analysisQueue.requestManual(scope))
          const { manual, retryQueued } = db.analysisQueue.scheduling(scope, manualRetries)
          const scheduled = worker !== 'disabled' && (manual || retryQueued)
          return { language: scope.language, worker, accepted, scheduled }
        },
        { behavior: 'immediate' },
      )
      if (result.accepted) wake()
      return result
    },
  }
}
