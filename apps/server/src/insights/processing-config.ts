import { createHash } from 'node:crypto'
import { CorrectionLanguage } from '@gramota/contracts'
import { z } from 'zod'
import type { Environment } from '../config'
import { readAnalysisConfiguration, supportsAnalysisRequest } from './analysis/batch'
import type { AnalysisConfiguration } from './types'
import type { AnalysisProcessingConfiguration } from './processing-types'

const money = z
  .string()
  .regex(/^\d+(?:\.\d{1,6})?$/u)
  .transform((usd) => {
    const [whole, fraction = ''] = usd.split('.')
    return Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'))
  })
  .pipe(z.int().positive().max(1_000_000_000_000))

const envSchema = z.object({
  INSIGHTS_DAILY_UTC: z
    .string()
    .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)
    .default('02:00'),
  INSIGHTS_DAILY_BUDGET_USD: money,
  INSIGHTS_MAX_CALL_USD: money,
  INSIGHTS_MAX_ATTEMPTS: z.coerce.number().int().min(1).max(10).default(3),
  INSIGHTS_MANUAL_RETRIES: z.coerce.number().int().min(0).max(3).default(1),
  INSIGHTS_RETRY_BASE_SECONDS: z.coerce.number().int().min(1).max(3600).default(300),
  INSIGHTS_CONFIGURATION_REVISION: z.string().max(100).default(''),
})

export function readAnalysisProcessingConfiguration(
  env: Environment,
): AnalysisProcessingConfiguration | null {
  if (env.INSIGHTS_PROCESSING_ENABLED !== 'true' || !env.INSIGHTS_ANALYSIS_CONFIGURATION)
    return null
  const parsed = envSchema.safeParse(env)
  if (!parsed.success) return null
  const values = parsed.data
  if (values.INSIGHTS_MAX_CALL_USD > values.INSIGHTS_DAILY_BUDGET_USD) return null
  let engine: AnalysisConfiguration
  try {
    engine = JSON.parse(env.INSIGHTS_ANALYSIS_CONFIGURATION) as AnalysisConfiguration
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
  const settings = readAnalysisConfiguration(engine)
  if (
    !settings ||
    !CorrectionLanguage.options.every((language) => supportsAnalysisRequest(language, settings))
  )
    return null
  const [hours, minutes] = values.INSIGHTS_DAILY_UTC.split(':').map(Number)
  const configurationKey = createHash('sha256')
    .update(JSON.stringify([settings, values.INSIGHTS_CONFIGURATION_REVISION]))
    .digest('hex')
  // Use the canonical validated values in both worker preflight and the Phase 2 service.
  return {
    engine: settings,
    configurationKey,
    dailyUtcMinute: hours * 60 + minutes,
    dailyBudgetMicros: values.INSIGHTS_DAILY_BUDGET_USD,
    reservedMicrosPerCall: values.INSIGHTS_MAX_CALL_USD,
    maxAttempts: values.INSIGHTS_MAX_ATTEMPTS,
    manualRetries: values.INSIGHTS_MANUAL_RETRIES,
    retryBaseMs: values.INSIGHTS_RETRY_BASE_SECONDS * 1000,
  }
}
