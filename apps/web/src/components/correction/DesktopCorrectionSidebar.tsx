import type { WorkspaceResult } from '../../lib/workspace-storage'
import { useEffect, useRef, useState } from 'react'
import type { ChangeGroup } from '@gramota/text-diff'
import type { Correction } from './types'
import { CorrectionExplanation } from './CorrectionSheet'
import { DictionaryPanel } from '../dictionary/DictionaryPanel'
import { TranslationFields } from '../translation/TranslationFields'
import { Button } from '../ui/button'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'
import { writeClipboardText } from '../../lib/clipboard'
import { notify } from '../../lib/notifications'

export type DesktopCorrectionPanel = 'explain' | null

export function DesktopCorrectionSidebar({
  correction,
  result,
  panel,
  selectedGroup,
  onClose,
  canGoBack,
  onBack,
}: {
  correction: Correction
  result: WorkspaceResult | null
  panel: DesktopCorrectionPanel
  selectedGroup: ChangeGroup | null
  onClose: () => void
  canGoBack: boolean
  onBack: () => void
}) {
  const { t, message } = useLocale()
  const heading = useRef<HTMLHeadingElement>(null)
  const sourceRef = useRef<HTMLTextAreaElement>(null)
  const [copying, setCopying] = useState(false)
  const isOpen = Boolean(panel) || correction.tools.isOpen
  const active = correction.tools.isOpen ? correction.tools.activeTab : (panel ?? 'translation')

  useEffect(() => {
    if (isOpen) heading.current?.focus({ preventScroll: true })
  }, [isOpen, panel, active])

  useEffect(() => {
    if (!isOpen) return
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [isOpen, onClose])

  async function copyTranslation() {
    const text = correction.translation.saved?.translatedText
    if (!text || copying) return
    setCopying(true)
    try {
      const outcome = await writeClipboardText(text)
      notify(message(outcome.messageKey), outcome.success)
    } finally {
      setCopying(false)
    }
  }

  if (!isOpen) return null
  const title = active === 'explain' ? t('explanation') : t(active)

  return (
    <aside
      className={`translation-sidebar desktop-translation-sidebar desktop-correction-sidebar${isOpen ? ' is-open' : ''}`}
      data-language-tools="desktop"
      aria-label={title}
      aria-hidden={!isOpen}
      inert={!isOpen}
    >
      <header className="translation-heading">
        {active === 'explain' && canGoBack && (
          <Button type="button" variant="ghost" aria-label={t('previous')} onClick={onBack}>
            <Icon name="chevronLeft" />
          </Button>
        )}
        <h2 ref={heading} tabIndex={-1}>
          {title}
        </h2>
        <Button type="button" variant="ghost" aria-label={t('close')} onClick={onClose}>
          <Icon name="close" />
        </Button>
      </header>
      {active === 'dictionary' && <DictionaryPanel dictionary={correction.dictionary} />}
      {active === 'translation' && (
        <TranslationFields
          translation={correction.translation}
          sourceRef={sourceRef}
          copying={copying}
          onCopy={() => void copyTranslation()}
        />
      )}
      {active === 'explain' && result && selectedGroup && (
        <>
          <CorrectionExplanation
            key={`${result.requestId}-${selectedGroup.id}`}
            requestId={result.requestId}
            group={selectedGroup}
            originalText={result.originalText}
            language={result.language}
            correctedText={result.correctedText}
          />
          <Button type="button" variant="ghost" onClick={onClose}>
            {t('done')}
          </Button>
        </>
      )}
    </aside>
  )
}
