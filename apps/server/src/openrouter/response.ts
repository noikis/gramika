import { ErrorCode } from '@gramota/contracts'
import { z } from 'zod'
import { CorrectionError, MessageRole, type Outcome, type CorrectionReply } from '../correction'
import { HTTP_STATUS } from '../http-status'
import type { AnalysisError, AnalysisTransportReply } from '../insights/types'

const TokenCount = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

const OptionalString = z.string().nullish().catch(null)
const OptionalCount = TokenCount.nullish().catch(null)
const OptionalAmount = z.number().finite().nonnegative().nullish().catch(null)
const OptionalBoolean = z.boolean().nullish().catch(null)

const Usage = z.object({
  prompt_tokens: OptionalCount,
  completion_tokens: OptionalCount,
  total_tokens: OptionalCount,
  cost: OptionalAmount,
  is_byok: OptionalBoolean,
  cost_details: z
    .object({
      upstream_inference_cost: OptionalAmount,
      upstream_inference_prompt_cost: OptionalAmount,
      upstream_inference_completions_cost: OptionalAmount,
    })
    .nullish()
    .catch(null),
  prompt_tokens_details: z
    .object({ cached_tokens: OptionalCount, cache_write_tokens: OptionalCount })
    .nullish()
    .catch(null),
  completion_tokens_details: z.object({ reasoning_tokens: OptionalCount }).nullish().catch(null),
})

const Metadata = z.object({
  id: OptionalString,
  model: OptionalString,
  provider: OptionalString,
  usage: Usage.nullish().catch(null),
  openrouter_metadata: z
    .object({
      generation_time: OptionalAmount,
      strategy: OptionalString,
      region: OptionalString,
      attempt: OptionalCount,
      is_byok: OptionalBoolean,
      endpoints: z
        .object({
          available: z
            .array(z.object({ provider: z.string(), selected: z.boolean() }).nullable().catch(null))
            .nullish()
            .catch(null),
        })
        .nullish()
        .catch(null),
    })
    .nullish()
    .catch(null),
  choices: z
    .array(z.object({ finish_reason: OptionalString }))
    .optional()
    .catch(undefined),
})

const Success = z.object({
  error: z.null().optional(),
  choices: z.tuple([
    z.object({
      finish_reason: z.literal('stop'),
      message: z.object({
        role: z.literal(MessageRole.enum.assistant),
        content: z.string().refine((text) => text.trim().length > 0),
        refusal: z.null().optional(),
        reasoning: z.string().nullish(),
        reasoning_content: z.string().nullish(),
        reasoning_details: z.array(z.unknown()).nullish(),
      }),
    }),
  ]),
})

export type OpenRouterMetadata = Omit<
  Outcome,
  'status' | 'correctedText' | 'endedAt' | 'durationMs' | 'errorCode' | 'errorMessage'
>

function readResponseMetadata(data: unknown): OpenRouterMetadata {
  const parsed = Metadata.safeParse(data)
  if (!parsed.success) return {}

  const { usage, openrouter_metadata: routing, ...value } = parsed.data
  const selected = routing?.endpoints?.available?.filter((endpoint) => endpoint?.selected) ?? []

  return {
    returnedModel: value.model,
    provider: selected.length === 1 ? selected[0]!.provider : value.provider,
    openrouterGenerationId: value.id,
    inputTokens: usage?.prompt_tokens,
    outputTokens: usage?.completion_tokens,
    reasoningTokens: usage?.completion_tokens_details?.reasoning_tokens,
    cachedInputTokens: usage?.prompt_tokens_details?.cached_tokens,
    costUsd: usage?.cost,
    finishReason: value.choices?.[0]?.finish_reason,
    totalTokens: usage?.total_tokens,
    cacheWriteTokens: usage?.prompt_tokens_details?.cache_write_tokens,
    generationTimeMs: routing?.generation_time,
    routingStrategy: routing?.strategy,
    routingRegion: routing?.region,
    routingAttempt: routing?.attempt,
    isByok: usage?.is_byok ?? routing?.is_byok,
    upstreamInferenceCostUsd: usage?.cost_details?.upstream_inference_cost,
    upstreamPromptCostUsd: usage?.cost_details?.upstream_inference_prompt_cost,
    upstreamCompletionCostUsd: usage?.cost_details?.upstream_inference_completions_cost,
  }
}

function readCorrectionMessage(data: unknown) {
  const parsed = Success.safeParse(data)
  if (!parsed.success) throw new CorrectionError(ErrorCode.enum.INVALID_RESPONSE)

  return parsed.data.choices[0].message
}

export type OpenRouterReply = { status: number; data: unknown }
export type OpenRouterHttpReply = OpenRouterReply & { bodyError?: 'oversize' | 'malformed' }

export function parseOpenRouterReply(
  reply: OpenRouterReply,
  isRejectReasoning = true,
): CorrectionReply {
  const details = readResponseMetadata(reply.data)

  try {
    if (reply.status !== HTTP_STATUS.OK) throw new CorrectionError(ErrorCode.enum.UPSTREAM_ERROR)

    const message = readCorrectionMessage(reply.data)
    if (
      isRejectReasoning &&
      (message.reasoning ||
        message.reasoning_content ||
        message.reasoning_details?.length ||
        (details.reasoningTokens ?? 0) > 0)
    ) {
      return {
        correctedText: message.content,
        details,
        errorCode: ErrorCode.enum.REASONING_NOT_DISABLED,
      }
    }

    return {
      correctedText: message.content,
      details,
      errorCode: null,
    }
  } catch (error) {
    if (!(error instanceof CorrectionError)) throw error

    return { correctedText: null, details, errorCode: error.code }
  }
}

const ProviderError = z.object({ error: z.object({ code: z.int().min(400).max(599) }) })

export function parseOpenRouterAnalysisReply(reply: OpenRouterHttpReply): AnalysisTransportReply {
  const details = readResponseMetadata(reply.data)
  const httpStatus = reply.status
  const fail = (error: AnalysisError): AnalysisTransportReply => ({ details, httpStatus, error })
  const embedded = ProviderError.safeParse(reply.data)
  const status =
    httpStatus === HTTP_STATUS.OK && embedded.success ? embedded.data.error.code : httpStatus
  if (status !== HTTP_STATUS.OK) {
    if (status === 413) return fail({ kind: 'permanent', code: 'oversize' })
    if (status === 408 || status === 425 || status === 429 || status >= 500) {
      return fail({ kind: 'retryable', code: 'provider-capacity' })
    }
    return fail({ kind: 'permanent', code: 'provider-rejected' })
  }
  if (reply.bodyError === 'oversize')
    return fail({ kind: 'invalid-output', code: 'response-too-large' })
  if (details.finishReason === 'length')
    return fail({ kind: 'invalid-output', code: 'truncated-response' })
  const parsed = Success.safeParse(reply.data)
  if (!parsed.success) return fail({ kind: 'invalid-output', code: 'malformed-response' })
  return { details, httpStatus, content: parsed.data.choices[0].message.content }
}
