import { createExplanationService } from './explanation'
import { explanationRoutes } from './routes/explanations'
import type { FastifyPluginAsync, FastifyServerOptions } from 'fastify'
import { createAppResources, type AppResourcesOptions } from './app-resources'
import { createCorrectionService } from './correction'
import rootRoutes, { type RootOptions } from './routes/root'
import { correctionRoutes } from './routes/corrections'
import { historyRoutes } from './routes/history'
import { insightsRoutes } from './routes/insights'
import { modelSettingsRoutes } from './routes/model-settings'
import { healthRoutes } from './routes/health'
import { LogOperation, loggingOptions } from './logging'
import { HTTP_STATUS } from './http-status'
import { ErrorCode } from '@gramota/contracts'
import { createTranslationService } from './translation'
import { translationRoutes } from './routes/translations'
import {
  createDictionaryService,
  createDictionaryDetailsService,
  type DictionaryServiceOptions,
} from './dictionary'
import { dictionaryRoutes } from './routes/dictionary'
import { assertAuthConfigured, createAuth, registerAuthRoutes } from './auth'
import { readEnvironment } from './config'
import { AI_RATE_LIMITS, createRateLimiter } from './rate-limit'

export interface AppOptions extends FastifyServerOptions, RootOptions {
  correction?: AppResourcesOptions
  dictionary?: Pick<DictionaryServiceOptions, 'timeoutMs'>
}

const options: AppOptions = loggingOptions

const app: FastifyPluginAsync<AppOptions> = async (fastify, opts): Promise<void> => {
  const { config, database, sqliteDatabase, transport, analysisProcessing, clock } =
    createAppResources(fastify, opts.correction)

  const environment = readEnvironment()
  assertAuthConfigured(environment)
  if (
    sqliteDatabase &&
    environment.BETTER_AUTH_SECRET &&
    process.env.NODE_ENV !== 'test' &&
    !process.env.NODE_TEST_CONTEXT
  )
    registerAuthRoutes(
      fastify,
      createAuth(sqliteDatabase, environment),
      environment.BETTER_AUTH_URL!,
      environment.CLIENT_IP_HEADER?.trim().toLowerCase(),
    )

  fastify.setErrorHandler((_error, request, reply) => {
    const statusCode =
      _error instanceof Error && 'statusCode' in _error ? _error.statusCode : undefined
    if (typeof statusCode === 'number' && statusCode < HTTP_STATUS.INTERNAL_SERVER_ERROR)
      return reply.code(statusCode).send({ error: 'Invalid request' })

    request.log.error(
      { req: request, err: _error, code: 'INTERNAL_ERROR', operation: LogOperation.enum.handler },
      'Unexpected server error',
    )
    return reply.code(HTTP_STATUS.INTERNAL_SERVER_ERROR).send({ error: 'Internal server error' })
  })

  const correct = createCorrectionService({
    repository: database?.corrections ?? null,
    transport,
    isAvailable: config.available,
    timeoutMs: opts.correction?.timeoutMs,
    onReasoningViolation: (requestId, modelId) =>
      fastify.log.warn(
        {
          operation: LogOperation.enum['correction-api'],
          code: ErrorCode.enum.REASONING_NOT_DISABLED,
          attemptId: requestId,
          modelId,
        },
        'Model returned reasoning despite the disabled setting',
      ),
  })

  fastify.register(rootRoutes, { frontendRoot: opts.frontendRoot })
  await healthRoutes(fastify, database, config.available)
  const takeAiRequest = createRateLimiter(AI_RATE_LIMITS)
  await correctionRoutes(fastify, correct, takeAiRequest)
  await dictionaryRoutes(
    fastify,
    createDictionaryService({
      url: config.dictionaryBaseUrl,
      timeoutMs: opts.dictionary?.timeoutMs,
    }),
    createDictionaryDetailsService({
      url: config.dictionaryBaseUrl,
      timeoutMs: opts.dictionary?.timeoutMs,
    }),
  )
  await translationRoutes(
    fastify,
    createTranslationService({
      url: config.libreTranslateUrl,
      timeoutMs: opts.correction?.timeoutMs,
    }),
  )
  await explanationRoutes(
    fastify,
    createExplanationService({
      repository: database?.explanations ?? null,
      transport,
      isAvailable: config.available,
      timeoutMs: opts.correction?.timeoutMs,
    }),
    takeAiRequest,
  )
  await historyRoutes(fastify, database?.history ?? null)
  await insightsRoutes(fastify, sqliteDatabase, analysisProcessing, clock)
  await modelSettingsRoutes(fastify, database?.modelPreferences ?? null, config.available)
}

export default app
export { app, options }
