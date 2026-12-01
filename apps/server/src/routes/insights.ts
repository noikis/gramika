import {
  AnalysisSettingsPatch,
  INSIGHTS_ERROR_MESSAGES,
  InsightsAffected,
  InsightsAffectedQuery,
  InsightsApproval,
  InsightsFailure,
  InsightsLanguageQuery,
  InsightsMistakePatch,
  InsightsMistakeQuery,
  InsightsMistakeReport,
  InsightsMistakeReported,
  InsightsMistakes,
  InsightsOverview,
  InsightsOverviewQuery,
  InsightsPositiveParam,
  InsightsProcessingStatus,
  InsightsReport,
  InsightsReportQuery,
  InsightsReports,
  InsightsSettingsResponse,
  InsightsTaxonomy,
  InsightsTaxonomyQuery,
  InsightsTriggerResponse,
  InsightsWeaknessQuery,
  InsightsWeaknesses,
  type InsightsErrorCode,
} from '@gramota/contracts'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import type { SqliteDatabase } from '../database'
import { HTTP_STATUS } from '../http-status'
import {
  filterRules,
  publicTaxonomy,
  type ClassificationFilters,
} from '../insights/analytics/classification'
import { listMistakes } from '../insights/analytics/mistakes'
import { createAnalyticsService } from '../insights/analytics/service'
import type { createInsightsProcessing } from '../insights/processing-service'

const BODY_OPTIONS = { bodyLimit: 4096 }
const NumericId = z.strictObject({ id: InsightsPositiveParam })
const ResultId = z.strictObject({ id: z.uuid() })
class InvalidInsightsInput extends Error {}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new InvalidInsightsInput()
  return parsed.data
}

function failure(reply: FastifyReply, status: number, code: InsightsErrorCode) {
  return reply
    .code(status)
    .send(InsightsFailure.parse({ error: { code, message: INSIGHTS_ERROR_MESSAGES[code] } }))
}

function validateClassification(query: InsightsLanguageQuery & ClassificationFilters) {
  const { language, category, topic, rule } = query
  if (
    (category || topic || rule) &&
    !filterRules(language, { category, topic, rule }).some(({ rules }) => rules.length)
  )
    throw new InvalidInsightsInput()
}

export async function insightsRoutes(
  app: FastifyInstance,
  db: SqliteDatabase | null,
  processing: ReturnType<typeof createInsightsProcessing> | null,
  clock: () => number,
) {
  app.register(async (api) => {
    api.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'private, no-store')
      if (!request.authUserId) return failure(reply, HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED')
    })
    api.setErrorHandler((error, request, reply) => {
      if (error instanceof InvalidInsightsInput)
        return failure(reply, HTTP_STATUS.BAD_REQUEST, 'INVALID_INPUT')
      const status = error instanceof Error && 'statusCode' in error ? error.statusCode : undefined
      if (
        status === HTTP_STATUS.BAD_REQUEST ||
        status === HTTP_STATUS.PAYLOAD_TOO_LARGE ||
        status === HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE
      )
        return failure(reply, status, 'INVALID_INPUT')
      request.log.error({ code: 'INSIGHTS_UNAVAILABLE' }, 'Insights operation failed')
      return failure(reply, HTTP_STATUS.SERVICE_UNAVAILABLE, 'INSIGHTS_UNAVAILABLE')
    })

    const analytics = db ? createAnalyticsService(db) : null
    type Handler = (
      userId: string,
      request: FastifyRequest,
      reply: FastifyReply,
      database: SqliteDatabase,
      analysis: ReturnType<typeof createInsightsProcessing>,
    ) => unknown
    const authenticated =
      (handle: Handler) => async (request: FastifyRequest, reply: FastifyReply) => {
        if (!request.authUserId) return failure(reply, HTTP_STATUS.UNAUTHORIZED, 'UNAUTHORIZED')
        if (!db || !processing)
          return failure(reply, HTTP_STATUS.SERVICE_UNAVAILABLE, 'INSIGHTS_UNAVAILABLE')
        return handle(request.authUserId, request, reply, db, processing)
      }

    api.get(
      '/api/insights/settings',
      authenticated((userId, _request, _reply, _db, analysis) =>
        InsightsSettingsResponse.parse(analysis.getSettings(userId)),
      ),
    )
    api.patch(
      '/api/insights/settings',
      BODY_OPTIONS,
      authenticated((userId, request, _reply, _db, analysis) =>
        InsightsSettingsResponse.parse(
          analysis.updateSettings(userId, parse(AnalysisSettingsPatch, request.body)),
        ),
      ),
    )
    const trigger = (retry: boolean) =>
      authenticated((userId, request, reply, _db, analysis) => {
        const { language } = parse(InsightsLanguageQuery, request.body)
        const result = InsightsTriggerResponse.parse(analysis.trigger({ userId, language }, retry))
        return reply.code(result.accepted ? HTTP_STATUS.ACCEPTED : HTTP_STATUS.OK).send(result)
      })
    api.post('/api/insights/analysis', BODY_OPTIONS, trigger(false))
    api.post('/api/insights/analysis/retry', BODY_OPTIONS, trigger(true))
    api.get(
      '/api/insights/analysis/status',
      authenticated((userId, request, _reply, _db, analysis) =>
        InsightsProcessingStatus.parse(
          analysis.status({ userId, ...parse(InsightsLanguageQuery, request.query) }),
        ),
      ),
    )
    api.get(
      '/api/insights/overview',
      authenticated((userId, request) => {
        const query = parse(InsightsOverviewQuery, request.query)
        validateClassification(query)
        return InsightsOverview.parse(analytics!.overview(userId, query, clock()))
      }),
    )
    api.get(
      '/api/insights/weaknesses',
      authenticated((userId, request) => {
        const query = parse(InsightsWeaknessQuery, request.query)
        validateClassification(query)
        return InsightsWeaknesses.parse(analytics!.weaknesses(userId, query, clock()))
      }),
    )
    api.get(
      '/api/insights/weaknesses/submissions',
      authenticated((userId, request) => {
        const query = parse(InsightsAffectedQuery, request.query)
        validateClassification(query)
        return InsightsAffected.parse(analytics!.affected(userId, query, clock()))
      }),
    )
    api.get(
      '/api/insights/taxonomy',
      authenticated((_userId, request, reply) => {
        const { language, version } = parse(InsightsTaxonomyQuery, request.query)
        const taxonomy = publicTaxonomy(language, version)
        return taxonomy
          ? InsightsTaxonomy.parse(taxonomy)
          : failure(reply, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND')
      }),
    )
    api.get(
      '/api/insights/mistakes',
      authenticated((userId, request, _reply, database) => {
        const query = parse(InsightsMistakeQuery, request.query)
        validateClassification(query)
        return InsightsMistakes.parse(listMistakes(database, userId, query, clock()))
      }),
    )
    api.patch(
      '/api/insights/mistakes/:id',
      BODY_OPTIONS,
      authenticated((userId, request, reply, database) => {
        const { id } = parse(NumericId, request.params)
        const desired = parse(InsightsMistakePatch, request.body)
        return database.insights.setMistakeDismissed(userId, id, desired.dismissed)
          ? InsightsMistakePatch.parse(desired)
          : failure(reply, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND')
      }),
    )
    api.post(
      '/api/insights/mistakes/:id/report',
      BODY_OPTIONS,
      authenticated((userId, request, reply, database) => {
        const { id } = parse(NumericId, request.params)
        const { reason } = parse(
          InsightsMistakeReport,
          request.body === undefined ? {} : request.body,
        )
        return database.insights.reportMistake(userId, id, reason, clock())
          ? InsightsMistakeReported.parse({ reported: true })
          : failure(reply, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND')
      }),
    )
    api.get(
      '/api/insights/reports',
      authenticated((userId, request, _reply, database) =>
        InsightsReports.parse(
          database.reports.list(userId, parse(InsightsReportQuery, request.query)),
        ),
      ),
    )
    api.get(
      '/api/insights/reports/:id',
      authenticated((userId, request, reply, database) => {
        const { id } = parse(NumericId, request.params)
        const { language } = parse(InsightsLanguageQuery, request.query)
        const report = database.reports.get(userId, id, language)
        return report
          ? InsightsReport.parse(report)
          : failure(reply, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND')
      }),
    )
    api.patch(
      '/api/insights/results/:id/approval',
      BODY_OPTIONS,
      authenticated((userId, request, reply, database) => {
        const { id } = parse(ResultId, request.params)
        const desired = parse(InsightsApproval, request.body)
        return database.insights.setApproval(userId, id, desired.approved, clock())
          ? InsightsApproval.parse(desired)
          : failure(reply, HTTP_STATUS.NOT_FOUND, 'NOT_FOUND')
      }),
    )
  })
}
