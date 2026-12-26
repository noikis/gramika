import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { RussianWord } from '@gramota/contracts'
import type { ChangeGroup } from '@gramota/text-diff'
import type { Correction } from './types'
import type { MobileSelection } from './MobileResult'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'
import { TRANSLATION_ENABLED } from '../../lib/features'
import '../../styles/selection-popover.css'

const VIEWPORT_GUTTER = 12

export function SelectionPopover({
  selection,
  correction,
  sourceText,
  onDismiss,
  onExplain,
  inlineAnchor,
}: {
  selection: MobileSelection
  correction: Correction
  sourceText: string
  onDismiss: () => void
  onExplain: (group: ChangeGroup) => void
  inlineAnchor?: RefObject<HTMLElement | null>
}) {
  const { t } = useLocale()
  const ref = useRef<HTMLDivElement>(null)
  const inline = Boolean(inlineAnchor)
  const [position, setPosition] = useState({ x: selection.x, y: selection.y + VIEWPORT_GUTTER })
  const parsed =
    correction.language === 'ru' && selection.isWord
      ? RussianWord.safeParse(selection.text.trim())
      : null
  const word = parsed?.success ? parsed.data : null

  useLayoutEffect(() => {
    if (inline) return
    const viewport = window.visualViewport
    function placePopover() {
      const popover = ref.current
      if (!popover) return
      // Zooming or panning on mobile can move the visible area within the layout viewport.
      const left = (viewport?.offsetLeft ?? 0) + VIEWPORT_GUTTER
      const top = (viewport?.offsetTop ?? 0) + VIEWPORT_GUTTER
      const width = Math.max(0, (viewport?.width ?? window.innerWidth) - 2 * VIEWPORT_GUTTER)
      const height = Math.max(0, (viewport?.height ?? window.innerHeight) - 2 * VIEWPORT_GUTTER)
      popover.style.maxWidth = `${width}px`
      popover.style.maxHeight = `${height}px`
      const bounds = popover.getBoundingClientRect()
      const below = selection.y + VIEWPORT_GUTTER
      const preferredY =
        below + bounds.height <= top + height
          ? below
          : selection.y - bounds.height - VIEWPORT_GUTTER
      setPosition({
        x: Math.max(left, Math.min(selection.x - bounds.width / 2, left + width - bounds.width)),
        y: Math.max(top, Math.min(preferredY, top + height - bounds.height)),
      })
    }
    placePopover()
    window.addEventListener('resize', placePopover)
    viewport?.addEventListener('resize', placePopover)
    viewport?.addEventListener('scroll', placePopover)
    return () => {
      window.removeEventListener('resize', placePopover)
      viewport?.removeEventListener('resize', placePopover)
      viewport?.removeEventListener('scroll', placePopover)
    }
  }, [selection, inline])

  useEffect(() => {
    // Give nearby buttons their click before removing a row that changes their position.
    const dismissEvent = inlineAnchor ? 'click' : 'pointerdown'
    const dismiss = (event: Event) => {
      const target = event.target as Node
      if (!ref.current?.contains(target) && !inlineAnchor?.current?.contains(target)) onDismiss()
    }
    const close = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss()
    }
    document.addEventListener(dismissEvent, dismiss)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener(dismissEvent, dismiss)
      document.removeEventListener('keydown', close)
    }
  }, [onDismiss, inlineAnchor])

  return (
    <div
      ref={ref}
      className={`selection-actions ${inline ? 'inline-selection-actions' : 'mobile-context-popover'}`}
      style={inline ? undefined : { left: position.x, top: position.y }}
      role="group"
      aria-label={selection.text}
      onPointerDown={(event) => {
        if (inline) event.preventDefault()
        event.stopPropagation()
      }}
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
      {TRANSLATION_ENABLED && (
        <button
          type="button"
          disabled={correction.translation.pending}
          onClick={() => {
            onDismiss()
            const scope = selection.source ?? 'result'
            correction.translation.translate(scope, sourceText, selection.text, correction.language)
          }}
        >
          <Icon name="translate" />
          <span>{t('translate')}</span>
        </button>
      )}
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
