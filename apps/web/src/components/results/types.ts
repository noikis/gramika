import type { ReactNode } from 'react'
import type { CorrectionResult } from '@gramota/contracts'
import type { TranslationActionState } from '../translation/TranslationAction'

export type ResultViewMode = 'text' | 'changes'

export type ResultViewResult = Pick<
  CorrectionResult,
  'originalText' | 'correctedText' | 'requestId' | 'mode' | 'language'
>

export type ResultViewProps = {
  result: ResultViewResult
  view: ResultViewMode
  onViewChange: (view: ResultViewMode) => void
  labelId: string
  title?: string
  compact?: boolean
  actions?: ReactNode
  secondaryActions?: ReactNode
  dictionary?: import('../../hooks/use-dictionary').DictionaryState
  translation?: TranslationActionState
}
