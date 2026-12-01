import { MAX_INPUT_CHARACTERS, TIMEOUT_MS } from '@gramota/contracts'
import type { AnalysisLimits } from './types'

export const ANALYSIS_VERSION = 'analysis-v1'
export const ANALYSIS_PROMPT_VERSION = 'v1'
export const ANALYSIS_TIMEOUT_MS = TIMEOUT_MS

export const defaultAnalysisLimits: Readonly<AnalysisLimits> = Object.freeze({
  maxItems: 8,
  maxRequestBytes: 24_576,
  maxTaxonomyBytes: 12_000,
  maxTotalTokens: 32_768,
  maxOutputTokens: 4096,
  maxResponseBytes: 48_000,
})

export const MAX_ANALYSIS_EDITS = 96
export const MAX_ANCHOR_CONTEXT = 80
export const MAX_PAIR_TEXT_CODE_UNITS = MAX_INPUT_CHARACTERS * 2
