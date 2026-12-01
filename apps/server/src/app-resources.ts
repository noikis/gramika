import type { FastifyInstance } from 'fastify'
import { parseConfig, readEnvironment, type Environment } from './config'
import { SqliteDatabase, databaseDiagnostic, type Database } from './database'
import { createAnalysisTransport, createTransport } from './openrouter'
import { type CorrectionTransport } from './correction'
import { LogOperation } from './logging'
import { createAnalysisService } from './insights'
import { readAnalysisProcessingConfiguration } from './insights/processing-config'
import { createAnalysisScheduler } from './insights/scheduler'
import type { AnalysisProcessingConfiguration } from './insights/processing-types'
import type { AnalysisTransport } from './insights/types'
import { createWeeklyReports } from './insights/reports/service'
import { createInsightsProcessing } from './insights/processing-service'

export type AppResourcesOptions = {
  environment?: Environment
  databasePath?: string
  transport?: CorrectionTransport
  database?: Database | null
  timeoutMs?: number
  analysis?: {
    configuration: AnalysisProcessingConfiguration
    transport: AnalysisTransport
    clock?: () => number
  }
}

export function createAppResources(app: FastifyInstance, options: AppResourcesOptions = {}) {
  const environment = options.environment ?? readEnvironment()
  const config = parseConfig(environment)

  if (!config.available)
    app.log.warn({ code: 'NOT_CONFIGURED' }, 'Correction configuration is unavailable')

  let database: Database | null = null

  try {
    database =
      options.database !== undefined
        ? options.database
        : new SqliteDatabase(options.databasePath ?? config.databasePath)
  } catch (error) {
    app.log.error(
      {
        ...databaseDiagnostic(error, 'initialize'),
        err: error,
        operation: LogOperation.enum['database-initialize'],
      },
      'Correction database is unavailable',
    )
  }

  const transport = options.transport ?? (config.available ? createTransport(config) : null)
  const sqliteDatabase = database instanceof SqliteDatabase ? database : null
  const isTest =
    environment.NODE_ENV === 'test' ||
    process.env.NODE_ENV === 'test' ||
    Boolean(process.env.NODE_TEST_CONTEXT)
  const analysisConfiguration =
    options.analysis?.configuration ??
    (sqliteDatabase && config.available && !isTest
      ? readAnalysisProcessingConfiguration(environment)
      : null)
  const analysisTransport =
    options.analysis?.transport ?? (analysisConfiguration ? createAnalysisTransport(config) : null)
  const clock = options.analysis?.clock ?? Date.now
  const scheduler =
    sqliteDatabase && analysisConfiguration && analysisTransport
      ? createAnalysisScheduler({
          queue: sqliteDatabase.analysisQueue,
          analyze: createAnalysisService({ transport: analysisTransport }),
          configuration: analysisConfiguration,
          clock,
          onWorkerError: () =>
            app.log.warn({ code: 'ANALYSIS_PROCESSING_ERROR' }, 'Analysis processing step failed'),
        })
      : null
  const analysisProcessing = sqliteDatabase
    ? createInsightsProcessing(sqliteDatabase, analysisConfiguration, clock, () =>
        scheduler?.wake(),
      )
    : null
  if (sqliteDatabase && !isTest) {
    const reports = createWeeklyReports(
      sqliteDatabase,
      analysisConfiguration?.dailyUtcMinute ?? 120,
      scheduler !== null,
    )
    let timer: ReturnType<typeof setInterval> | undefined
    const tick = () => {
      try {
        reports.tick(clock())
      } catch {
        app.log.warn(
          { code: 'INSIGHTS_REPORT_GENERATION_ERROR' },
          'Weekly report generation failed',
        )
      }
    }
    app.addHook('onReady', async () => {
      tick()
      timer = setInterval(tick, 60_000)
      timer.unref()
    })
    app.addHook('preClose', async () => clearInterval(timer))
  }
  if (scheduler) {
    app.addHook('onReady', async () => scheduler.start())
    app.addHook('preClose', async () => scheduler.stop())
  } else if (environment.INSIGHTS_PROCESSING_ENABLED === 'true' && !isTest) {
    app.log.warn({ code: 'ANALYSIS_NOT_CONFIGURED' }, 'Analysis processing is unavailable')
  }
  app.addHook('onClose', async () => {
    try {
      await scheduler?.stop()
      await analysisTransport?.close()
    } finally {
      try {
        await transport?.close()
      } finally {
        database?.close()
      }
    }
    app.log.info('Application resources closed')
  })

  return { config, database, sqliteDatabase, transport, analysisProcessing, clock }
}
