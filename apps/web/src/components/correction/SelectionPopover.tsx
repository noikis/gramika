import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { RussianWord } from '@gramota/contracts'
import type { ChangeGroup } from '@gramota/text-diff'
import type { Correction } from './types'
import type { MobileSelection } from './MobileResult'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'
import '../../styles/selection-popover.css'

export function SelectionPopover({
  selection,
  correction,
  sourceText,
  onDismiss,
  onExplain,
}: {
  selection: MobileSelection
  correction: Correction
  sourceText: string
  onDismiss: () => void
  onExplain: (group: ChangeGroup) => void
}) {
  const { t } = useLocale()
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState({ x: selection.x, y: selection.y + 12 })
  const parsed =
    correction.language === 'ru' && selection.isWord
      ? RussianWord.safeParse(selection.text.trim())
      : null
  const word = parsed?.success ? parsed.data : null

  useLayoutEffect(() => {
    const bounds = ref.current?.getBoundingClientRect()
    if (!bounds) return
    setPosition({
      x: Math.max(
        12,
        Math.min(selection.x - bounds.width / 2, window.innerWidth - bounds.width - 12),
      ),
      y:
        selection.y + bounds.height + 24 <= window.innerHeight
          ? selection.y + 12
          : Math.max(12, selection.y - bounds.height - 12),
    })
  }, [selection])

  useEffect(() => {
    const dismiss = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onDismiss()
    }
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss()
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', close)
    }
  }, [onDismiss])

  return (
    <div
      ref={ref}
      className="mobile-context-popover"
      style={{ left: position.x, top: position.y }}
      role="group"
      aria-label={selection.text}
      onPointerDown={(event) => event.stopPropagation()}
    >
      {word && (
        <button
          type="button"
          onClick={() => {
            onDismiss()
            void correction.dictionary.lookup(word)
          }}
        >
          <Icon name="book" />
          <span>{t('dictionary')}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => {
          onDismiss()
          const scope = selection.source ?? 'result'
          if (correction.language === 'en')
            correction.translation.translate(scope, sourceText, selection.text, 'en')
          else correction.translation.translate(scope, sourceText, selection.text)
        }}
      >
        <Icon name="translate" />
        <span>{t('translate')}</span>
      </button>
      {selection.group && (
        <button
          type="button"
          onClick={() => {
            onDismiss()
            onExplain(selection.group!)
          }}
        >
          <Icon name="star4" />
          <span>{t('explain')}</span>
        </button>
      )}
    </div>
  )
}
