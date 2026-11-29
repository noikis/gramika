import type { CorrectionLanguage } from '@gramota/contracts'
import type { useDraft } from '../../hooks/use-draft'
import type { useWritingSession } from '../../hooks/use-writing-session'
import type { TranslationActionState } from '../translation/TranslationAction'

import type { DictionaryState } from '../../hooks/use-dictionary'
import type { LanguageToolsState } from '../../hooks/use-language-tools'

export type Draft = ReturnType<typeof useDraft>
export type Correction = ReturnType<typeof useWritingSession> & {
  selectLanguage: (value: string) => CorrectionLanguage | null
  dictionary: DictionaryState
  tools: LanguageToolsState
  translation: TranslationActionState
}
export type WorkspaceProps = {
  draft: Draft
  correction: Correction
  onNew: () => void
  isBusy: boolean
}
