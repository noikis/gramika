import { useDictionarySelection } from '../../hooks/use-dictionary-selection'
import { useMemo, useRef, useState } from 'react'
import type { ExpressionExplanationInput } from '@gramota/contracts'
import { ExpressionExplanationPanel } from '../explanations/ExpressionExplanationPanel'
import { Textarea } from '../ui/textarea'
import { explanationSelection, diffText } from '../../lib/text-diff'
import { correctionDescription } from '../../lib/whitespace-display'
import { useLocale } from '../../i18n/use-locale'
import { CorrectionComparison } from './CorrectionComparison'
import { ResultChanges } from './ResultChanges'
import { ResultViewToggle } from './ResultViewToggle'
import type { ResultViewProps } from './types'
import { SpeechButton } from '../ui/speech-button'
import { DictionaryAction } from '../dictionary/DictionaryAction'
import { TranslationAction } from '../translation/TranslationAction'

export function ResultView(props: ResultViewProps) {
  return <ResultContent key={props.result.requestId} {...props} />
}

function ResultContent({
  result,
  view,
  onViewChange,
  labelId,
  title = 'Result',
  compact = false,
  actions,
  secondaryActions,
  translation,
  dictionary,
}: ResultViewProps) {
  const { t } = useLocale()
  const isHistory = !compact && Boolean(actions)
  const [selected, setSelected] = useState(0)
  const [manualSelection, setManualSelection] = useState<ExpressionExplanationInput | null>(null)
  const { surfaceRef: changesSurfaceRef, getSelection: getChangesSelection } =
    useDictionarySelection()
  const textSelection = useRef<{ start: number; end: number } | null>(null)
  const panelId = `${labelId}-details`
  const diff = useMemo(
    () => diffText(result.originalText, result.correctedText),
    [result.originalText, result.correctedText],
  )
  const corrections = diff.groups
  const current = corrections[selected]
  const spacingOnly = current?.kind === 'whitespace'
  const comparison = current
    ? {
        original: result.originalText.slice(current.originalRange.start, current.originalRange.end),
        corrected: result.correctedText.slice(
          current.correctedRange.start,
          current.correctedRange.end,
        ),
      }
    : null
  const selection = current ? explanationSelection(result.requestId, current) : null
  const description = comparison
    ? current.kind === 'move'
      ? 'Moved: ' +
        current.originalSpans
          .map((range) => result.originalText.slice(range.start, range.end))
          .join(' · ')
      : correctionDescription(comparison.original, comparison.corrected, spacingOnly)
    : ''

  function select(index: number) {
    if (index >= 0 && index < corrections.length) setSelected(index)
  }

  const viewToggle = <ResultViewToggle title={title} view={view} onViewChange={onViewChange} />
  const speechAction = (
    <SpeechButton
      sourceId={`result-${result.requestId}`}
      lang="ru-RU"
      getSelection={() => {
        if (view === 'changes' && manualSelection?.source === 'edited') return manualSelection.value
        const range = textSelection.current
        return range && range.start !== range.end
          ? result.correctedText.slice(
              Math.min(range.start, range.end),
              Math.max(range.start, range.end),
            )
          : null
      }}
      getText={() => {
        if (view === 'changes' && manualSelection?.source === 'edited') return manualSelection.value
        const range = textSelection.current
        return range && range.start !== range.end
          ? result.correctedText.slice(
              Math.min(range.start, range.end),
              Math.max(range.start, range.end),
            )
          : result.correctedText
      }}
    />
  )

  const languageActions = (
    <>
      {result.language === 'ru' && speechAction}
      {result.language === 'ru' && dictionary && (
        <DictionaryAction
          dictionary={dictionary}
          getSelection={() => {
            if (view === 'changes') return getChangesSelection()
            const range = textSelection.current
            return range && range.start !== range.end
              ? result.correctedText.slice(
                  Math.min(range.start, range.end),
                  Math.max(range.start, range.end),
                )
              : null
          }}
        />
      )}
      {translation && (
        <TranslationAction
          scope="result"
          sourceLanguage={result.language === 'en' ? 'en' : undefined}
          getText={() => result.correctedText}
          getSelection={() => {
            const range = textSelection.current
            return range && range.start !== range.end
              ? result.correctedText.slice(
                  Math.min(range.start, range.end),
                  Math.max(range.start, range.end),
                )
              : null
          }}
          translation={translation}
        />
      )}
      {compact && <span className="result-view-action">{viewToggle}</span>}
    </>
  )

  return (
    <>
      {compact ? (
        <h3 id={labelId} className="sr-only">
          {title}
        </h3>
      ) : actions ? (
        <div className="result-toolbar">
          <div className="editor-heading">
            <h2 id={labelId}>{title}</h2>
            {viewToggle}
          </div>
          <div className="result-toolbar-actions">{actions}</div>
        </div>
      ) : (
        <div className="editor-heading">
          <h2 id={labelId}>{title}</h2>
          {viewToggle}
        </div>
      )}
      <div className={compact ? 'workspace-result-card' : undefined}>
        <div className="result-content">
          {view === 'text' ? (
            <Textarea
              className="editor-input result-text"
              readOnly
              aria-labelledby={labelId}
              value={result.correctedText}
              lang={result.language}
              spellCheck={false}
              onSelect={(event) => {
                const start = event.currentTarget.selectionStart
                const end = event.currentTarget.selectionEnd
                textSelection.current = { start, end }
                if (start === end || start < 0 || end > result.correctedText.length) {
                  setManualSelection(null)
                  return
                }
                const range = start < end ? { start, end } : { start: end, end: start }
                const value = result.correctedText.slice(range.start, range.end)
                setManualSelection(
                  value
                    ? {
                        version: 3,
                        requestId: result.requestId,
                        kind: 'expression',
                        mode: result.mode,
                        source: 'edited',
                        correctedRange: range,
                        value,
                      }
                    : null,
                )
              }}
            />
          ) : (
            <ResultChanges
              result={result}
              diff={diff}
              selected={selected}
              panelId={panelId}
              onSelect={(index) => select(index)}
              onManualSelection={setManualSelection}
              manualSelection={manualSelection}
              selectionSurfaceRef={changesSurfaceRef}
              translation={translation}
              showExplanation={!compact}
            />
          )}
          {!compact && manualSelection && view === 'text' ? (
            <ExpressionExplanationPanel
              key={JSON.stringify(manualSelection)}
              selection={manualSelection}
              language={result.language}
              translation={translation}
              actions={languageActions}
            />
          ) : (
            <div className="speech-row">{languageActions}</div>
          )}
        </div>
        {compact && <div className="result-actions">{actions}</div>}
        {compact && manualSelection && (
          <div className="result-selection-explanation">
            <ExpressionExplanationPanel
              key={JSON.stringify(manualSelection)}
              selection={manualSelection}
              language={result.language}
              translation={translation}
            />
          </div>
        )}
      </div>
      {compact && <p className="result-model-caption">{title}</p>}
      {compact && secondaryActions && (
        <div className="result-secondary-actions">{secondaryActions}</div>
      )}
      {compact && !corrections.length && <p className="clipboard-feedback">{t('noChanges')}</p>}
      {view === 'changes' && current && comparison && (
        <CorrectionComparison
          result={result}
          current={current}
          selection={selection}
          compact={compact}
          title={title}
          isHistory={isHistory}
          selected={selected}
          total={corrections.length}
          description={description}
          dictionary={dictionary}
          panelId={panelId}
          onSelect={select}
          translation={translation}
        />
      )}
    </>
  )
}
