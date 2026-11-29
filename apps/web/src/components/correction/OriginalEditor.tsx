import { SegmentedControl } from '../ui/segmented-control'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ExpressionExplanationInput } from '@gramota/contracts'
import { CorrectionMode, MAX_INPUT_CHARACTERS } from '@gramota/contracts'
import { Button } from '../ui/button'
import { Textarea } from '../ui/textarea'
import { ExpressionExplanationPanel } from '../explanations/ExpressionExplanationPanel'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'
import { SpeechButton } from '../ui/speech-button'
import { DictionaryAction } from '../dictionary/DictionaryAction'
import { TranslationAction } from '../translation/TranslationAction'
import { locateWord } from '../../lib/locate-word'
import { diffText } from '../../lib/text-diff'
import type { MobileSelection } from './MobileResult'
import type { Correction, WorkspaceProps } from './types'
import type { ReactNode } from 'react'

export function ModeControl({
  correction,
  mobile = false,
}: {
  correction: Correction
  mobile?: boolean
}) {
  const { t } = useLocale()
  return (
    <div className="model-control">
      <SegmentedControl
        label={t('correctionMode')}
        value={correction.mode}
        options={CorrectionMode.options}
        disabled={correction.pending}
        onChange={correction.selectMode}
        renderLabel={(mode) => (
          <>
            {mobile && mode === correction.mode && <Icon name="check" />}
            {mode === 'strict' ? t('strictMode') : t('rewriteMode')}
          </>
        )}
      />
      {mobile && (
        <p className="sr-only">
          {correction.mode === 'strict' ? t('modeHintStrict') : t('modeHintRewrite')}
        </p>
      )}
      {correction.configFailed && (
        <Button type="button" variant="secondary" onClick={correction.reloadConfig}>
          {t('retryConnection')}
        </Button>
      )}
    </div>
  )
}

export function OriginalEditor({
  draft,
  correction,
  onNew,
  isBusy,
  mobile = false,
  onWordSelection,
  footerAction,
  collapsed = false,
}: WorkspaceProps & {
  mobile?: boolean
  onWordSelection?: (selection: MobileSelection) => void
  footerAction?: ReactNode
  collapsed?: boolean
}) {
  const { t, locale } = useLocale()
  const { text, edit, paste, pending, inputRef } = draft
  const [manualSelection, setManualSelection] = useState<ExpressionExplanationInput | null>(null)
  const [speechSelection, setSpeechSelection] = useState('')
  const selectionRef = useRef<{ start: number; end: number } | null>(null)
  const shownResult =
    mobile || onWordSelection ? correction.visibleVariant : correction.visibleResult
  const result =
    !correction.draftChanged && shownResult?.language === correction.language ? shownResult : null
  const isCompact = mobile && Boolean(result)

  function selectWord(
    input: HTMLTextAreaElement,
    isClick = false,
    point?: { x: number; y: number },
  ) {
    if (!onWordSelection) return
    let start = input.selectionStart
    let end = input.selectionEnd
    if (start === end && isClick) {
      const word = locateWord(text, start)
      if (!word) return
      start = word.start
      end = word.end
      input.setSelectionRange(start, end)
    }
    const value = text.slice(start, end).trim()
    if (!value) return
    const matches = result
      ? diffText(result.originalText, result.correctedText).groups.filter(
          (group) => group.originalRange.start < end && group.originalRange.end > start,
        )
      : []
    const bounds = input.getBoundingClientRect()
    onWordSelection({
      text: value,
      group: matches.length === 1 ? matches[0] : null,
      x: point?.x ?? bounds.left + bounds.width / 2,
      y: point?.y ?? bounds.top + 32,
      isWord: !/\s/u.test(value),
      source: 'original',
    })
  }

  useEffect(() => {
    // The selection belongs to the current correction mode and request.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setManualSelection(null)
  }, [correction.mode, result?.requestId])

  useEffect(() => {
    selectionRef.current = null
    const input = inputRef.current
    if (input) input.setSelectionRange(input.selectionEnd, input.selectionEnd)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSpeechSelection('')
  }, [correction.language, inputRef])

  function selectOriginal(start: number, end: number) {
    const leadingWhitespace =
      result?.originalText === text ? 0 : text.length - text.trimStart().length
    const range = { start: start - leadingWhitespace, end: end - leadingWhitespace }
    if (!result || start === end || range.start < 0 || range.end > result.originalText.length) {
      setManualSelection(null)
      return
    }
    const value = result.originalText.slice(range.start, range.end)
    if (!value) {
      setManualSelection(null)
      return
    }
    setManualSelection({
      version: 3,
      requestId: result.requestId,
      kind: 'expression',
      mode: result.mode,
      source: 'original',
      originalRange: range,
      value,
    })
  }

  useLayoutEffect(() => {
    const input = inputRef.current
    if (!input || collapsed) return
    const resize = () => {
      if (!isCompact) {
        input.style.height = ''
        return
      }
      input.style.height = 'auto'
      input.style.height = `${input.scrollHeight}px`
    }
    resize()
    window.addEventListener('resize', resize)
    document.fonts.addEventListener('loadingdone', resize)
    return () => {
      window.removeEventListener('resize', resize)
      document.fonts.removeEventListener('loadingdone', resize)
    }
  }, [text, inputRef, isCompact, collapsed])

  useEffect(() => {
    if (isCompact || document.activeElement?.closest('.correction-language-field')) return
    const frame = requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(frame)
  }, [inputRef, isCompact])
  const languageActions = (
    <>
      {correction.language === 'ru' && (
        <SpeechButton
          sourceId="original-editor"
          showLabel={mobile}
          lang="ru-RU"
          getSelection={() => speechSelection || null}
          getText={() => {
            const selection = selectionRef.current
            return selection && selection.start !== selection.end
              ? text.slice(
                  Math.min(selection.start, selection.end),
                  Math.max(selection.start, selection.end),
                )
              : text
          }}
        />
      )}
      {!mobile && correction.language === 'ru' && (
        <DictionaryAction
          getSelection={() => speechSelection || null}
          dictionary={correction.dictionary}
        />
      )}
      <TranslationAction
        scope="original"
        sourceLanguage={correction.language}
        getText={() => text}
        getSelection={() => speechSelection || null}
        translation={correction.translation}
        showLabel={mobile}
      />
    </>
  )

  const editorBody = (
    <>
      <div className="editor-heading">
        <h2 id="original-title" className={mobile ? 'sr-only' : undefined}>
          <label htmlFor="original">{t('original')}</label>
        </h2>
        <Button type="button" variant="ghost" onClick={paste} disabled={pending}>
          <Icon name="paste" />
          {pending ? t('pasting') : t('paste')}
        </Button>
        <Button
          type="button"
          variant="ghost"
          onClick={onNew}
          disabled={isBusy}
          aria-label={mobile ? t('newText') : t('newCorrection')}
        >
          <Icon name="plus" /> {mobile ? t('newText') : t('newCorrection')}
        </Button>
      </div>
      <Textarea
        id="original"
        className="editor-input"
        value={text}
        onChange={(event) => {
          setManualSelection(null)
          setSpeechSelection('')
          selectionRef.current = null
          edit(event.target.value)
        }}
        ref={inputRef}
        placeholder={t('typeOrPaste')}
        aria-describedby="input-feedback"
        aria-invalid={Boolean(correction.validationMessage)}
        lang={correction.language}
        spellCheck={false}
        onClick={(event) =>
          selectWord(event.currentTarget, true, { x: event.clientX, y: event.clientY })
        }
        onMouseUp={(event) =>
          selectWord(event.currentTarget, false, { x: event.clientX, y: event.clientY })
        }
        onKeyUp={(event) => {
          if (event.shiftKey) selectWord(event.currentTarget)
        }}
        onSelect={(event) => {
          const { selectionStart: start, selectionEnd: end } = event.currentTarget
          selectionRef.current = { start, end }
          setSpeechSelection(
            start !== end ? text.slice(Math.min(start, end), Math.max(start, end)) : '',
          )
          selectOriginal(start, end)
        }}
        onKeyDown={(event) => {
          if (
            (event.ctrlKey || event.metaKey) &&
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing
          ) {
            event.preventDefault()
            if (correction.canCorrect && !pending) void correction.correct()
          }
        }}
      />
    </>
  )

  const feedback = (
    <p id="input-feedback" className="clipboard-feedback" role="status">
      {correction.validationMessage}
    </p>
  )
  const characterCount = (
    <span className="draft-character-count">
      {Array.from(text).length} <span>/ {MAX_INPUT_CHARACTERS.toLocaleString(locale)}</span>
    </span>
  )

  if (mobile)
    return (
      <section
        className={`editor original-editor mobile-original-editor${isCompact ? ' is-compact' : ''}`}
        aria-labelledby="original-title"
      >
        {editorBody}
        {feedback}
        {manualSelection && result && (
          <ExpressionExplanationPanel
            key={JSON.stringify(manualSelection)}
            selection={manualSelection}
            language={result.language}
            translation={correction.translation}
            label={t('explainExpression')}
          />
        )}
        <div className="mobile-editor-language-actions">
          <div className="speech-row">{languageActions}</div>
        </div>
        {footerAction}
      </section>
    )

  return (
    <section
      className="editor original-editor desktop-writing-card"
      aria-labelledby="original-title"
    >
      {editorBody}
      <div className="desktop-writing-tools desktop-original-tools">
        <div className="desktop-draft-utilities">
          {characterCount}
          <div className="speech-row">{languageActions}</div>
        </div>
        <div className="desktop-draft-submit">
          <kbd>Ctrl / ⌘ + Enter</kbd>
          <Button
            type="button"
            className="desktop-writing-action"
            disabled={!correction.canCorrect}
            onClick={correction.correct}
            aria-describedby="correction-status"
            aria-keyshortcuts="Control+Enter Meta+Enter"
          >
            {correction.pending && !correction.isOpinionPending ? t('correcting') : t('correct')}
          </Button>
        </div>
      </div>
      {manualSelection && result && (
        <div className="desktop-writing-extra">
          <ExpressionExplanationPanel
            key={JSON.stringify(manualSelection)}
            selection={manualSelection}
            language={result.language}
            label={t('explainExpression')}
            translation={correction.translation}
          />
        </div>
      )}
    </section>
  )
}
