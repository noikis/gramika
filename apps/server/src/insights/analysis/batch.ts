import { CorrectionLanguage, OriginalText } from '@gramota/contracts'
import { z } from 'zod'
import { formatClassifierTaxonomy, getTaxonomy } from '../taxonomy'
import {
  ANALYSIS_PROMPT_VERSION,
  ANALYSIS_TIMEOUT_MS,
  MAX_PAIR_TEXT_CODE_UNITS,
  defaultAnalysisLimits,
} from '../constants'
import type { AnalysisConfiguration, AnalysisError, AnalysisItem } from '../types'
import { analysisPrompt, structuredAnalysisFormat } from './prompt'

const nonblank = (max: number) => z.string().min(1).max(max).regex(/\S/u)

export const analysisCorrectedText = z
  .string()
  .regex(/\S/u)
  .refine((text) => text.isWellFormed())

const itemSchema = z.strictObject({
  requestId: nonblank(256),
  language: CorrectionLanguage,
  originalText: OriginalText,
  correctedText: analysisCorrectedText,
  userId: nonblank(256).optional(),
})

const configuration = z.strictObject({
  model: z
    .string()
    .max(160)
    .regex(/^[\w.-]+\/[\w./:-]+$/u),
  promptVersion: z.literal(ANALYSIS_PROMPT_VERSION).default(ANALYSIS_PROMPT_VERSION),
  taxonomyVersion: z.int().positive().optional(),
  timeoutMs: z.int().min(1).max(300_000).default(ANALYSIS_TIMEOUT_MS),
  responseFormat: z.enum(['json', 'json_schema']).default('json'),
  providers: z.array(nonblank(100)).min(1).max(8).optional(),
  limits: z
    .strictObject({
      maxItems: z.int().min(1).max(32).optional(),
      maxRequestBytes: z.int().min(1).max(131_072).optional(),
      maxTaxonomyBytes: z.int().min(1).max(65_536).optional(),
      maxTotalTokens: z.int().min(2).max(131_072).optional(),
      maxOutputTokens: z.int().min(1).max(16_384).optional(),
      maxResponseBytes: z.int().min(1).max(524_288).optional(),
    })
    .optional(),
})

export function readAnalysisConfiguration(input: AnalysisConfiguration) {
  const parsed = configuration.safeParse(input)
  if (!parsed.success) return null
  if (parsed.data.responseFormat === 'json_schema' && !parsed.data.providers) return null
  const limits = { ...defaultAnalysisLimits }
  for (const key of Object.keys(limits) as Array<keyof typeof limits>) {
    limits[key] = parsed.data.limits?.[key] ?? limits[key]
  }
  if (limits.maxOutputTokens >= limits.maxTotalTokens) return null
  const { model, promptVersion, taxonomyVersion, timeoutMs, responseFormat, providers } =
    parsed.data
  return { model, promptVersion, taxonomyVersion, timeoutMs, responseFormat, providers, limits }
}

type Settings = NonNullable<ReturnType<typeof readAnalysisConfiguration>>
type ReadyItem = { id: number; item: AnalysisItem }
type Preparation =
  | { status: 'rejected'; error: AnalysisError; skipUnchanged: boolean }
  | { status: 'unchanged' }
  | {
      status: 'ready'
      body: object
      changed: ReadyItem[]
      taxonomyVersion: number
      requestBytes: number
      estimatedInputTokens: number
    }

export function prepareAnalysisBatch(
  items: readonly AnalysisItem[],
  settings: Settings,
): Preparation {
  if (items.length > settings.limits.maxItems) {
    return {
      status: 'rejected',
      error: { kind: 'permanent', code: 'oversize' },
      skipUnchanged: false,
    }
  }
  const first = items[0]
  const ids = new Set<string>()
  for (const item of items) {
    if (
      !itemSchema.safeParse(item).success ||
      ids.has(item.requestId) ||
      item.language !== first.language ||
      item.userId !== first.userId
    ) {
      return {
        status: 'rejected',
        error: { kind: 'permanent', code: 'invalid-input' },
        skipUnchanged: false,
      }
    }
    ids.add(item.requestId)
  }
  if (!first) return { status: 'unchanged' }

  let taxonomyVersion: number
  try {
    taxonomyVersion = getTaxonomy(first.language, settings.taxonomyVersion).version
  } catch (error) {
    if (!(error instanceof RangeError)) throw error
    return {
      status: 'rejected',
      error: { kind: 'permanent', code: 'invalid-config' },
      skipUnchanged: false,
    }
  }

  const changed = items
    .filter(({ originalText, correctedText }) => originalText !== correctedText)
    .map((item, index) => ({ id: index + 1, item }))
  if (!changed.length) return { status: 'unchanged' }
  if (changed.some(({ item }) => item.correctedText.length > MAX_PAIR_TEXT_CODE_UNITS)) {
    return {
      status: 'rejected',
      error: { kind: 'permanent', code: 'oversize' },
      skipUnchanged: true,
    }
  }

  const taxonomy = formatClassifierTaxonomy(first.language, taxonomyVersion)
  const body = {
    model: settings.model,
    stream: false,
    reasoning: { enabled: false },
    max_tokens: settings.limits.maxOutputTokens,
    provider: {
      require_parameters: true,
      allow_fallbacks: false,
      ...(settings.providers ? { only: settings.providers } : {}),
    },
    ...(settings.responseFormat === 'json_schema'
      ? { response_format: structuredAnalysisFormat }
      : {}),
    messages: [
      { role: 'system', content: analysisPrompt(first.language, settings.promptVersion, taxonomy) },
      {
        role: 'user',
        content: JSON.stringify(
          changed.map(({ id, item }) => ({
            id,
            original: item.originalText,
            corrected: item.correctedText,
          })),
        ),
      },
    ],
  }
  const requestBytes = Buffer.byteLength(JSON.stringify(body))
  // Budget one token per serialized UTF-8 byte plus room for provider framing.
  const estimatedInputTokens = requestBytes + 256
  if (
    Buffer.byteLength(taxonomy) > settings.limits.maxTaxonomyBytes ||
    requestBytes > settings.limits.maxRequestBytes ||
    estimatedInputTokens + settings.limits.maxOutputTokens > settings.limits.maxTotalTokens
  ) {
    return {
      status: 'rejected',
      error: { kind: 'permanent', code: 'oversize' },
      skipUnchanged: true,
    }
  }
  return { status: 'ready', body, changed, taxonomyVersion, requestBytes, estimatedInputTokens }
}
