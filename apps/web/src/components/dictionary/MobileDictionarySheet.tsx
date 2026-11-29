import { useEffect, useRef } from 'react'
import { useLocale } from '../../i18n/use-locale'
import type { DictionaryState } from '../../hooks/use-dictionary'
import type { LanguageToolsState } from '../../hooks/use-language-tools'
import { IconButton } from '../ui/icon-button'
import { MobileSheet } from '../ui/mobile-sheet'
import { DictionaryPanel } from './DictionaryPanel'

export function MobileDictionarySheet({
  dictionary,
  tools,
}: {
  dictionary: DictionaryState
  tools: LanguageToolsState
}) {
  const { t } = useLocale()
  const heading = useRef<HTMLHeadingElement>(null)
  const close = useRef(tools.close)
  useEffect(() => {
    close.current = tools.close
  })
  useEffect(() => {
    const sheet = () => heading.current?.closest('[data-language-tools]')
    if (!tools.isOpen) {
      document
        .querySelectorAll<HTMLAudioElement>('[data-language-tools="mobile"] audio')
        .forEach((audio) => {
          if (!audio.paused) audio.pause()
        })
      return
    }
    const frame = requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }))
    function keyboard(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        close.current()
      }
      if (event.key !== 'Tab') return
      const focusable = Array.from(
        sheet()?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), summary, audio[controls], [tabindex="0"]',
        ) ?? [],
      ).filter((element) => element.getClientRects().length > 0)
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (
        event.shiftKey &&
        (document.activeElement === first || document.activeElement === heading.current)
      ) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', keyboard)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener('keydown', keyboard)
    }
  }, [tools.isOpen])

  return (
    <MobileSheet
      variant="translation"
      isOpen={tools.isOpen}
      onClose={tools.close}
      title={t('dictionary')}
      heading={
        <div className="translation-heading">
          <h2 ref={heading} tabIndex={-1}>
            {t('dictionary')}
          </h2>
          <IconButton icon="close" label={t('close')} onClick={tools.close} />
        </div>
      }
    >
      <DictionaryPanel dictionary={dictionary} />
    </MobileSheet>
  )
}
