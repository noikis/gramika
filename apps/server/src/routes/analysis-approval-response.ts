import { ANALYSIS_APPROVAL_RESPONSE_HEADER } from '@gramota/contracts'
import type { FastifyReply, FastifyRequest } from 'fastify'

export function includeAnalysisApproval(request: FastifyRequest, reply: FastifyReply) {
  reply.header('Vary', ANALYSIS_APPROVAL_RESPONSE_HEADER)
  return request.headers[ANALYSIS_APPROVAL_RESPONSE_HEADER] === '1'
}
