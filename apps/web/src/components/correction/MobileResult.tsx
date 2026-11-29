import type { WorkspaceResult } from '../../lib/workspace-storage'
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { MouseEvent, PointerEvent } from 'react'
import type { ExpressionExplanationInput } from '@gramota/contracts'
import type { ChangeGroup } from '@gramota/text-diff'
import { diffText } from '../../lib/text-diff'
import { useLocale } from '../../i18n/use-locale'
import type { Correction } from './types'
import { Textarea } from '../ui/textarea'
import { ResultChanges } from '../results/ResultChanges'
import { ResultViewToggle } from '../results/ResultViewToggle'
import { SpeechButton } from '../ui/speech-button'
import type { ResultViewMode } from '../results/types'
import { locateWord } from '../../lib/locate-word'
import { SelectionPopover } from './SelectionPopover'
import { ExpressionExplanationPanel } from '../explanations/ExpressionExplanationPanel'
import { TranslationAction } from '../translation/TranslationAction'
import type { ReactNode } from 'react'

export type MobileSelection = {
  text: string
  group: ChangeGroup | null
  x: number
  y: number
  isWord: boolean
  source?: 'original' | 'result'
}

function correctionForRange(groups: ChangeGroup[], start: number, end: number) {
  const matches = groups.filter(
    (group) => group.correctedRange.start < end && group.correctedRange.end > start,
  )
  return matches.length === 1 ? matches[0] : null
}

export function MobileResult({
  result,
  view,
  onViewChange,
  correction,
  onExplain,
  desktop = false,
  onToolAction,
  heading,
  primaryAction,
}: {
  result: WorkspaceResult
  view: ResultViewMode
  onViewChange: (view: ResultViewMode) => void
  correction: Correction
  onExplain: (group: ChangeGroup) => void
  desktop?: boolean
  onToolAction?: () => void
  heading: ReactNode
  primaryAction: ReactNode
}) {
  const { t } = useLocale()
  const diff = useMemo(
    () => diffText(result.originalText, result.correctedText),
    [result.originalText, result.correctedText],
  )
  const [selected, setSelected] = useState(0)
  const [manualSelection, setManualSelection] = useState<ExpressionExplanationInput | null>(null)
  const [popover, setPopover] = useState<MobileSelection | null>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLTextAreaElement>(null)
  const panelId = `mobile-result-${result.requestId}-details`

  useLayoutEffect(() => {
    if (desktop || view !== 'text' || !textRef.current) return
    textRef.current.style.height = 'auto'
    textRef.current.style.height = `${textRef.current.scrollHeight}px`
  }, [view, result.correctedText, desktop])

  function showSelection(text: string, start: number, end: number, x: number, y: number) {
    const value = text.trim()
    if (!value) return
    selectExpression(start, end)
    publishSelection({
      text: value,
      group: correctionForRange(diff.groups, start, end),
      x,
      y,
      isWord: !/\s/u.test(value),
    })
  }

  function selectExpression(start: number, end: number) {
    const value = result.correctedText.slice(start, end)
    setManualSelection(
      value.trim()
        ? {
            version: 3,
            requestId: result.requestId,
            kind: 'expression',
            mode: result.mode,
            source: 'edited',
            correctedRange: { start, end },
            value,
          }
        : null,
    )
  }

  function publishSelection(selection: MobileSelection) {
    setPopover(selection)
  }

  function fromDomSelection() {
    const container = contentRef.current
    const selection = window.getSelection()
    if (!container || !selection || selection.isCollapsed || !selection.rangeCount) return false
    const range = selection.getRangeAt(0)
    if (!container.contains(range.startContainer) || !container.contains(range.endContainer))
      return false
    const text = selection.toString().trim()
    if (!text) return false
    const matching = Array.from(container.querySelectorAll<HTMLElement>('[data-change]'))
      .filter((element) => range.intersectsNode(element))
      .map((element) => element.dataset.change)
    const groupIds = new Set(matching)
    const group =
      groupIds.size === 1
        ? (diff.groups.find((item) => item.id === [...groupIds][0]) ?? null)
        : null
    const rect = range.getBoundingClientRect()
    publishSelection({
      text,
      group,
      x: rect.left + rect.width / 2,
      y: rect.bottom,
      isWord: !/\s/u.test(text),
    })
    return true
  }

  function onChangesClick(event: MouseEvent<HTMLDivElement>) {
    if (fromDomSelection()) return
    const point = document.caretRangeFromPoint?.(event.clientX, event.clientY)
    if (!point || !contentRef.current?.contains(point.startContainer)) return
    const node = point.startContainer
    if (node.nodeType !== Node.TEXT_NODE || !node.textContent) return
    const word = locateWord(node.textContent, point.startOffset)
    if (!word) return
    const range = document.createRange()
    range.setStart(node, word.start)
    range.setEnd(node, word.end)
    const part = node.parentElement?.closest<HTMLElement>('[data-range-start]')
    if (part && !node.parentElement?.closest('[aria-hidden="true"]')) {
      const offset = Number(part.dataset.rangeStart)
      selectExpression(offset + word.start, offset + word.end)
    }
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    const groupId = node.parentElement?.closest<HTMLElement>('[data-change]')?.dataset.change
    const group = groupId ? (diff.groups.find((item) => item.id === groupId) ?? null) : null
    publishSelection({
      text: word.text,
      group,
      x: event.clientX,
      y: event.clientY,
      isWord: true,
    })
  }

  function onCleanPointerUp(event: PointerEvent<HTMLTextAreaElement>) {
    const target = event.currentTarget
    if (target.selectionStart === target.selectionEnd) return
    showSelection(
      result.correctedText.slice(target.selectionStart, target.selectionEnd),
      target.selectionStart,
      target.selectionEnd,
      event.clientX,
      event.clientY,
    )
  }

  function onCleanClick(event: MouseEvent<HTMLTextAreaElement>) {
    const target = event.currentTarget
    if (target.selectionStart !== target.selectionEnd) return
    const word = locateWord(result.correctedText, target.selectionStart)
    if (!word) return
    target.setSelectionRange(word.start, word.end)
    showSelection(word.text, word.start, word.end, event.clientX, event.clientY)
  }

  function updateDomSelection() {
    if (!fromDomSelection() && !desktop) setPopover(null)
  }

  const viewToggle = (
    <ResultViewToggle
      title={t('result')}
      view={view}
      onViewChange={(next) => {
        setPopover(null)
        setManualSelection(null)
        onViewChange(next)
      }}
    />
  )
  const selectionActions = popover && (
    <SelectionPopover
      selection={popover}
      sourceText={result.correctedText}
      correction={correction}
      inlineAnchor={desktop ? undefined : contentRef}
      onDismiss={() => {
        setPopover(null)
        if (desktop) onToolAction?.()
      }}
      onExplain={onExplain}
    />
  )

  return (
    <div className={desktop ? 'desktop-flow-result' : 'mobile-result-content'}>
      <div className={desktop ? 'desktop-result-toolbar' : 'mobile-result-toolbar'}>
        {heading}
        {viewToggle}
        {desktop && primaryAction}
      </div>
      <div ref={contentRef} className="mobile-result-reading">
        <span id={panelId} className="sr-only">
          {t('changes')}
        </span>
        {view === 'text' ? (
          <Textarea
            ref={textRef}
            readOnly
            className="editor-input result-text mobile-result-text"
            value={result.correctedText}
            lang={result.language}
            spellCheck={false}
            aria-label={t('result')}
            onSelect={(event) => {
              const { selectionStart, selectionEnd } = event.currentTarget
              selectExpression(selectionStart, selectionEnd)
              if (!desktop && selectionStart === selectionEnd) setPopover(null)
            }}
            onPointerUp={onCleanPointerUp}
            onClick={onCleanClick}
            onKeyUp={(event) => {
              if (!desktop) return
              const input = event.currentTarget
              const bounds = input.getBoundingClientRect()
              showSelection(
                result.correctedText.slice(input.selectionStart, input.selectionEnd),
                input.selectionStart,
                input.selectionEnd,
                bounds.left + bounds.width / 2,
                bounds.bottom,
              )
            }}
          />
        ) : (
          <div
            onClick={onChangesClick}
            onMouseUp={updateDomSelection}
            onKeyUp={() => {
              if (desktop) fromDomSelection()
            }}
            onTouchEnd={() => requestAnimationFrame(updateDomSelection)}
          >
            <ResultChanges
              result={result}
              diff={diff}
              selected={selected}
              panelId={panelId}
              onSelect={(index, element) => {
                setSelected(index)
                if (desktop && diff.groups[index]) {
                  const group = diff.groups[index]
                  const text =
                    result.correctedText.slice(
                      group.correctedRange.start,
                      group.correctedRange.end,
                    ) ||
                    result.originalText.slice(group.originalRange.start, group.originalRange.end)
                  const bounds =
                    element?.getBoundingClientRect() ?? contentRef.current?.getBoundingClientRect()
                  publishSelection({
                    text,
                    group,
                    x: bounds ? bounds.left + bounds.width / 2 : 12,
                    y: bounds?.bottom ?? 12,
                    isWord: !/\s/u.test(text),
                  })
                }
              }}
              onManualSelection={setManualSelection}
              manualSelection={manualSelection}
              showExplanation={false}
            />
          </div>
        )}
      </div>
      {!desktop && selectionActions}
      {!desktop && primaryAction}
      <div
        className={desktop ? 'desktop-writing-tools desktop-result-footer' : 'mobile-result-footer'}
      >
        {result.language === 'ru' && (
          <SpeechButton
            showLabel
            sourceId={`mobile-result-${result.requestId}`}
            getText={() => result.correctedText}
            getSelection={() => popover?.text ?? null}
            lang="ru-RU"
          />
        )}
        <TranslationAction
          scope="result"
          getText={() => result.correctedText}
          getSelection={() => popover?.text ?? null}
          translation={correction.translation}
          sourceLanguage={result.language}
          showLabel
        />
      </div>
      {manualSelection && (
        <div className={desktop ? 'desktop-writing-extra' : undefined}>
          <ExpressionExplanationPanel
            key={JSON.stringify(manualSelection)}
            selection={manualSelection}
            language={result.language}
            translation={correction.translation}
            label={t('explainExpression')}
          />
        </div>
      )}
      {desktop && selectionActions}
    </div>
  )
}
