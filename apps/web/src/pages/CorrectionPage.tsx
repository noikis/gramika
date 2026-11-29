import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeGroup } from '@gramota/text-diff'
import { Button } from '../components/ui/button'
import { Icon } from '../components/ui/icon'
import { CorrectionLanguageSelect } from '../components/correction/CorrectionLanguageSelect'
import { ModeControl, OriginalEditor } from '../components/correction/OriginalEditor'
import { MobileResult, type MobileSelection } from '../components/correction/MobileResult'
import {
  DesktopCorrectionSidebar,
  type DesktopCorrectionPanel,
} from '../components/correction/DesktopCorrectionSidebar'
import type { WorkspaceProps } from '../components/correction/types'
import { useLocale } from '../i18n/use-locale'
import { MobileCorrectionPage } from './MobileCorrectionPage'
import { diffText } from '../lib/text-diff'
import { modelName } from '../lib/history-format'
import { SelectionPopover } from '../components/correction/SelectionPopover'
import {
  DesktopVersionChoices,
  DesktopCorrections,
} from '../components/correction/DesktopResultActions'
import '../styles/correction-desktop.css'

export function CorrectionPage(props: WorkspaceProps) {
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia?.('(max-width: 720px)').matches ?? false,
  )

  useEffect(() => {
    const query = window.matchMedia?.('(max-width: 720px)')
    if (!query) return
    const update = () => setIsMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  return isMobile ? <MobileCorrectionPage {...props} /> : <DesktopCorrectionPage {...props} />
}

function DesktopCorrectionPage({ draft, correction, onNew, isBusy }: WorkspaceProps) {
  const { t, message } = useLocale()
  const [panel, setPanel] = useState<DesktopCorrectionPanel>(null)
  const [selection, setSelection] = useState<MobileSelection | null>(null)
  const [selectedGroup, setSelectedGroup] = useState<ChangeGroup | null>(null)
  const [fromCorrections, setFromCorrections] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const [panelText, setPanelText] = useState(draft.text)
  const currentPanel = panelText === draft.text ? panel : null
  const currentSelection = panelText === draft.text ? selection : null
  const result =
    !correction.draftChanged && correction.visibleVariant?.language === correction.language
      ? correction.visibleVariant
      : null
  const activeIndex = correction.variants.findIndex(
    (entry) => entry.result.requestId === result?.requestId,
  )
  const activeEntry = correction.variants[activeIndex]
  const diff = useMemo(
    () => (result ? diffText(result.originalText, result.correctedText) : null),
    [result],
  )
  const groups = diff?.groups ?? []

  function openPanel(next: DesktopCorrectionPanel) {
    setPanelText(draft.text)
    correction.tools.close()
    if (
      document.activeElement instanceof HTMLElement &&
      !document.activeElement.closest('[data-language-tools]')
    )
      trigger.current = document.activeElement
    setPanel(next)
  }
  function closePanel() {
    setPanel(null)
    correction.tools.close()
    if (trigger.current?.isConnected) trigger.current.focus({ preventScroll: true })
  }
  function openExplain(group: ChangeGroup, fromList = false) {
    setSelectedGroup(group)
    setFromCorrections(fromList)
    openPanel('explain')
  }
  function openSelection(value: MobileSelection) {
    setPanelText(draft.text)
    setSelection(value)
    setSelectedGroup(null)
  }
  function selectVariant(requestId: string) {
    closePanel()
    setSelection(null)
    setSelectedGroup(null)
    correction.selectVariant(requestId)
  }
  function newText() {
    closePanel()
    setSelection(null)
    setSelectedGroup(null)
    onNew()
  }

  function selectLanguage(value: string) {
    setPanel(null)
    setSelection(null)
    setSelectedGroup(null)
    setFromCorrections(false)
    trigger.current = null
    correction.selectLanguage(value)
  }

  return (
    <>
      <div className={`workspace-intro desktop-flow-intro${result ? ' is-reviewing' : ''}`}>
        <h1>{t('checkText')}</h1>
        <div className="desktop-draft-settings">
          <CorrectionLanguageSelect
            language={correction.language}
            pending={correction.pending}
            onChange={selectLanguage}
          />
          <ModeControl correction={correction} />
        </div>
      </div>
      <div className="translation-stage desktop-flow-stage">
        <DesktopCorrectionSidebar
          correction={correction}
          result={result}
          panel={currentPanel}
          selectedGroup={panelText === draft.text ? selectedGroup : null}
          canGoBack={fromCorrections}
          onBack={closePanel}
          onClose={closePanel}
        />
        <div
          className={`editors correction-workspace desktop-flow-workspace${result ? '' : ' is-drafting'}`}
        >
          <div className="desktop-original-column">
            <OriginalEditor
              draft={draft}
              correction={correction}
              onNew={newText}
              isBusy={isBusy}
              onWordSelection={openSelection}
            />
            <div className="desktop-original-details">
              <p id="input-feedback" className="clipboard-feedback" role="status">
                {correction.validationMessage}
              </p>
              {result && (
                <DesktopCorrections
                  result={result}
                  groups={groups}
                  onExplain={(group) => openExplain(group, true)}
                />
              )}
              <p id="correction-status" className="clipboard-feedback" role="status">
                {correction.pending ? t('correcting') : correction.availability}
              </p>
              {(correction.variantError || correction.error) && (
                <p className="clipboard-feedback" role="alert">
                  {correction.variantError || correction.error}
                </p>
              )}
            </div>
          </div>
          {result && activeEntry && (
            <section className="editor result-editor" aria-label={t('result')}>
              <div className="desktop-writing-card desktop-result-card">
                <div className="workspace-result" key={result.requestId}>
                  <MobileResult
                    desktop
                    result={result}
                    view={activeEntry.view}
                    onViewChange={(view) => correction.setResultView(result.requestId, view)}
                    correction={correction}
                    onToolAction={closePanel}
                    onExplain={(group) => openExplain(group)}
                    heading={
                      <div className="result-heading desktop-variant-heading">
                        {correction.variants.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={activeIndex <= 0}
                            aria-label={t('previous')}
                            onClick={() =>
                              selectVariant(correction.variants[activeIndex - 1].result.requestId)
                            }
                          >
                            <Icon name="chevronLeft" />
                          </Button>
                        )}
                        <h2 id="result-title" aria-live="polite">
                          {correction.variants.length > 1
                            ? message('variantCounter', {
                                current: activeIndex + 1,
                                total: correction.variants.length,
                              })
                            : t('result')}
                          <span className="desktop-result-model">
                            {t(result.mode === 'strict' ? 'strictMode' : 'rewriteMode')} ·{' '}
                            {modelName(result.modelId)}
                          </span>
                        </h2>
                        {correction.variants.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            disabled={activeIndex >= correction.variants.length - 1}
                            aria-label={t('next')}
                            onClick={() =>
                              selectVariant(correction.variants[activeIndex + 1].result.requestId)
                            }
                          >
                            <Icon name="chevronRight" />
                          </Button>
                        )}
                      </div>
                    }
                    primaryAction={
                      <Button
                        type="button"
                        className="workspace-copy-action"
                        disabled={correction.copying}
                        onClick={correction.copy}
                      >
                        <Icon name="copy" />
                        {correction.copying ? t('copying') : t('copy')}
                      </Button>
                    }
                  />
                </div>
              </div>
              <div className="desktop-result-details">
                <DesktopVersionChoices correction={correction} />
              </div>
            </section>
          )}
        </div>
      </div>
      {currentSelection && (
        <SelectionPopover
          selection={currentSelection}
          correction={correction}
          sourceText={draft.text}
          onDismiss={() => {
            setSelection(null)
            closePanel()
          }}
          onExplain={(group) => openExplain(group)}
        />
      )}
    </>
  )
}
