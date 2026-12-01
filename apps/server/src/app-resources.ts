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
import type { AnalysisScope } from './database/repositories/insights-repository'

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
    ? {
        progress: (scope: AnalysisScope) =>
          sqliteDatabase.analysisQueue.progress(scope, clock(), analysisConfiguration),
        requestManual(scope: AnalysisScope) {
          const requested = sqliteDatabase.analysisQueue.requestManual(scope)
          if (requested) scheduler?.wake()
          return requested
        },
      }
    : null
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

  return { config, database, sqliteDatabase, transport, analysisProcessing }
}
