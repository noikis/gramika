import type { CorrectionLanguage } from '@gramota/contracts'
import type { OpenRouterMetadata } from '../openrouter/response'

export type AnalysisItem = {
  requestId: string
  originalText: string
  correctedText: string
  language: CorrectionLanguage
  userId?: string
}

export type AnalysisLimits = {
  maxItems: number
  maxRequestBytes: number
  maxTaxonomyBytes: number
  maxTotalTokens: number
  maxOutputTokens: number
  maxResponseBytes: number
}

export type AnalysisConfiguration = {
  model: string
  promptVersion?: string
  taxonomyVersion?: number
  timeoutMs?: number
  responseFormat?: 'json' | 'json_schema'
  providers?: string[]
  limits?: Partial<AnalysisLimits>
}

export type Anchor = { start: number; end: number; text: string }
export type AnalysisSpan = { original: Anchor; corrected: Anchor }
export type AnalysisMistake = { ruleId: string; spans: AnalysisSpan[] }

export const invalidOutputCodes = [
  'malformed-response',
  'response-too-large',
  'truncated-response',
  'missing-result',
  'duplicate-result',
  'malformed-item',
  'invalid-taxonomy',
  'unsupported-change',
  'ambiguous-anchor',
  'anchor-limit',
  'incomplete-coverage',
  'empty-changed-result',
  'invalid-group',
] as const

export type AnalysisError =
  | {
      kind: 'permanent'
      code: 'invalid-input' | 'invalid-config' | 'oversize' | 'provider-rejected'
    }
  | { kind: 'retryable'; code: 'timeout' | 'aborted' | 'transport' | 'provider-capacity' }
  | { kind: 'invalid-output'; code: (typeof invalidOutputCodes)[number] }

export type AnalysisResult = { requestId: string } & (
  | { status: 'succeeded' | 'skipped'; mistakes: AnalysisMistake[] }
  | { status: 'failed'; error: AnalysisError }
)

export type AnalysisTransportReply = {
  details: OpenRouterMetadata
  httpStatus?: number
} & ({ content: string; error?: never } | { content?: never; error: AnalysisError })

export interface AnalysisTransport {
  send(body: object, signal: AbortSignal): Promise<AnalysisTransportReply>
  close(): Promise<void>
}

export type AnalysisCall = {
  analysisVersion: string
  promptVersion: string
  taxonomyVersion: number
  requestedModel: string
  durationMs: number
  requestBytes: number
  estimatedInputTokens: number
  itemCount: number
  httpStatus?: number
  details: OpenRouterMetadata
  validation: 'valid' | 'partial' | 'invalid' | 'unavailable'
  unknownResultIds: number
  unidentifiableResults: number
  error?: AnalysisError
}

export type AnalysisBatch = { results: AnalysisResult[]; call: AnalysisCall | null }
