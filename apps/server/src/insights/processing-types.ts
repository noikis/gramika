import type { AnalysisConfiguration } from './types'

export const defaultAnalysisSettings = Object.freeze({
  enabled: false,
  includePunctuation: true,
  prioritizeRecent: true,
  weeklyReportsEnabled: false,
})

export type AnalysisJobStatus = 'pending' | 'processing' | 'retry-pending' | 'completed' | 'failed'

export type AnalysisProcessingConfiguration = {
  engine: AnalysisConfiguration
  configurationKey: string
  dailyUtcMinute: number
  dailyBudgetMicros: number
  reservedMicrosPerCall: number
  maxAttempts: number
  manualRetries: number
  retryBaseMs: number
}

export type AnalysisProcessingState =
  'disabled' | 'ready' | 'paused-budget' | 'paused-configuration'
