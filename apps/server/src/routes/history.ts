import { HTTP_STATUS } from '../http-status'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import {
  HistoryErrorCode,
  HistoryFailure,
  HistorySearchQuery,
  type HistoryList,
} from '@gramota/contracts'
import type { HistoryRepository } from '../database'
import { LogOperation } from '../logging'
import '../fastify-types'
import { includeAnalysisApproval } from './analysis-approval-response'

function withoutApprovalCounts(list: ReturnType<typeof HistoryList.parse>) {
  return { ...list, items: list.items.map((item) => ({ ...item, approval: undefined })) }
}

export async function historyRoutes(
  app: FastifyInstance,
  historyRepository: HistoryRepository | null,
) {
  const unavailable = () =>
    HistoryFailure.parse({
      error: {
        code: HistoryErrorCode.enum.HISTORY_UNAVAILABLE,
        message: 'Could not load history. Please try again later.',
      },
    })

  app.register(async (history) => {
    const invalidQuery = () =>
      HistoryFailure.parse({
        error: {
          code: HistoryErrorCode.enum.INVALID_HISTORY_QUERY,
          message: 'The history search criteria are invalid.',
        },
      })

    history.setErrorHandler((_error, request, reply) => {
      if (
        typeof _error === 'object' &&
        _error !== null &&
        'statusCode' in _error &&
        (_error.statusCode === HTTP_STATUS.BAD_REQUEST ||
          _error.statusCode === HTTP_STATUS.PAYLOAD_TOO_LARGE ||
          _error.statusCode === HTTP_STATUS.UNSUPPORTED_MEDIA_TYPE)
      ) {
        return reply.code(_error.statusCode).send(invalidQuery())
      }

      request.log.error(
        {
          req: request,
          err: _error,
          operation:
            request.method === 'DELETE'
              ? LogOperation.enum['history-delete']
              : LogOperation.enum['history-read'],
          code: HistoryErrorCode.enum.HISTORY_UNAVAILABLE,
        },
        'History operation failed',
      )
      reply.code(HTTP_STATUS.SERVICE_UNAVAILABLE).send(unavailable())
    })

    history.get('/api/history', async (request, reply) => {
      if (!historyRepository) return reply.code(HTTP_STATUS.SERVICE_UNAVAILABLE).send(unavailable())
      const list = historyRepository.list(undefined, request.authUserId)
      return includeAnalysisApproval(request, reply) ? list : withoutApprovalCounts(list)
    })

    history.post('/api/history/search', async (request, reply) => {
      const parsed = HistorySearchQuery.safeParse(request.body)
      if (!parsed.success) return reply.code(HTTP_STATUS.BAD_REQUEST).send(invalidQuery())
      if (!historyRepository) return reply.code(HTTP_STATUS.SERVICE_UNAVAILABLE).send(unavailable())
      const list = historyRepository.list(parsed.data, request.authUserId)
      return includeAnalysisApproval(request, reply) ? list : withoutApprovalCounts(list)
    })

    history.delete<{ Params: { correctionId: string } }>(
      '/api/history/:correctionId',
      async (request, reply) => {
        const parsed = z.uuid().safeParse(request.params.correctionId)
        if (!parsed.success)
          return reply.code(HTTP_STATUS.BAD_REQUEST).send(
            HistoryFailure.parse({
              error: {
                code: HistoryErrorCode.enum.INVALID_HISTORY_ID,
                message: 'The history identifier is invalid.',
              },
            }),
          )
        if (!historyRepository)
          return reply.code(HTTP_STATUS.SERVICE_UNAVAILABLE).send(unavailable())
        if (!historyRepository.softDelete(parsed.data, request.authUserId))
          return reply.code(HTTP_STATUS.NOT_FOUND).send(
            HistoryFailure.parse({
              error: {
                code: HistoryErrorCode.enum.HISTORY_NOT_FOUND,
                message: 'This correction was not found.',
              },
            }),
          )
        return reply.code(HTTP_STATUS.NO_CONTENT).send()
      },
    )

    history.get<{ Params: { correctionId: string } }>(
      '/api/history/:correctionId',
      async (request, reply) => {
        const parsed = z.uuid().safeParse(request.params.correctionId)

        if (!parsed.success)
          return reply.code(HTTP_STATUS.BAD_REQUEST).send(
            HistoryFailure.parse({
              error: {
                code: HistoryErrorCode.enum.INVALID_HISTORY_ID,
                message: 'The history identifier is invalid.',
              },
            }),
          )

        if (!historyRepository)
          return reply.code(HTTP_STATUS.SERVICE_UNAVAILABLE).send(unavailable())
        const detail = historyRepository.get(parsed.data, request.authUserId)
        if (!detail)
          return reply.code(HTTP_STATUS.NOT_FOUND).send(
            HistoryFailure.parse({
              error: {
                code: HistoryErrorCode.enum.HISTORY_NOT_FOUND,
                message: 'This correction was not found.',
              },
            }),
          )
        return includeAnalysisApproval(request, reply)
          ? detail
          : {
              ...detail,
              requests: detail.requests.map((result) => ({
                ...result,
                analysisApproved: undefined,
              })),
            }
      },
    )
  })
}
