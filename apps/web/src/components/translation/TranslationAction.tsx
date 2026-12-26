import { useRef } from 'react'
import type { TranslationScope, TranslationSource } from '@gramota/contracts'
import { Button } from '../ui/button'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'
import { TRANSLATION_ENABLED } from '../../lib/features'

export type TranslationActionState = {
  pending: boolean
  translate: (
    scope: TranslationScope,
    text: string,
    selected?: string,
    sourceLanguage?: TranslationSource,
  ) => void
}

export function TranslationAction({
  scope,
  getText,
  getSelection,
  translation,
  showLabel = false,
  sourceLanguage,
}: {
  scope: TranslationScope
  getText: () => string
  getSelection?: () => string | null
  translation: TranslationActionState
  showLabel?: boolean
  sourceLanguage?: TranslationSource
}) {
  const { t } = useLocale()
  const captured = useRef<string | null>(null)
  if (!TRANSLATION_ENABLED) return null
  const text = getText()
  return (
    <Button
      type="button"
      variant="ghost"
      disabled={!text.trim() || translation.pending}
      aria-label={t('translate')}
      title={t('translate')}
      onPointerDown={() => {
        captured.current = getSelection?.() ?? null
      }}
      onClick={() => {
        const selection = captured.current ?? getSelection?.() ?? undefined
        captured.current = null
        if (sourceLanguage) translation.translate(scope, text, selection, sourceLanguage)
        else translation.translate(scope, text, selection)
      }}
    >
      <Icon name="translate" />
      {showLabel && <span>{t('translate')}</span>}
    </Button>
  )
}
