import type {
  CorrectionLanguage,
  ExplanationAttempt,
  ExplanationMetrics,
  ExplanationRequest,
} from '@gramota/contracts'

export type ExplanationSource = {
  language: CorrectionLanguage
  originalText: string
  correctedText: string
  modelId: string
  mode: string
}

export interface ExplanationRepository {
  getSource(requestId: string, userId?: string): ExplanationSource | null
  get(selection: ExplanationRequest, userId?: string, promptVersion?: string): string | null
  save(
    selection: ExplanationRequest,
    explanation: string,
    userId?: string,
    promptVersion?: string,
  ): string
  recordAttempt(attempt: ExplanationAttempt): void
  metrics(requestId: string, userId?: string): ExplanationMetrics
}
