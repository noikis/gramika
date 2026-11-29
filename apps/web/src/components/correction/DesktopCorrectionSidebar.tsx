import type { WorkspaceResult } from '../../lib/workspace-storage'
import { useEffect, useRef } from 'react'
import type { ChangeGroup } from '@gramota/text-diff'
import type { Correction } from './types'
import { CorrectionExplanation } from './CorrectionSheet'
import { DictionaryPanel } from '../dictionary/DictionaryPanel'
import { Button } from '../ui/button'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'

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
  const { t } = useLocale()
  const heading = useRef<HTMLHeadingElement>(null)
  const isOpen = Boolean(panel) || correction.tools.isOpen
  const active = correction.tools.isOpen ? 'dictionary' : panel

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

  if (!active) return null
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
