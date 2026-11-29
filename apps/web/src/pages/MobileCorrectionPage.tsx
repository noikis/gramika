import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeGroup } from '@gramota/text-diff'
import { diffText } from '../lib/text-diff'
import { modelName } from '../lib/history-format'
import { useLocale } from '../i18n/use-locale'
import type { WorkspaceProps } from '../components/correction/types'
import { CorrectionLanguageSelect } from '../components/correction/CorrectionLanguageSelect'
import { Button } from '../components/ui/button'
import { ModeControl, OriginalEditor } from '../components/correction/OriginalEditor'
import { VariantModelActions } from '../components/correction/VariantModelActions'
import { MobileResult } from '../components/correction/MobileResult'
import { CorrectionSheet, type CorrectionSheetPage } from '../components/correction/CorrectionSheet'
import { Icon } from '../components/ui/icon'
import { MobileDictionarySheet } from '../components/dictionary/MobileDictionarySheet'

export function MobileCorrectionPage({ draft, correction, onNew, isBusy }: WorkspaceProps) {
  const { t, message } = useLocale()
  const [sheet, setSheet] = useState<CorrectionSheetPage>(null)
  const [selectedGroup, setSelectedGroup] = useState<ChangeGroup | null>(null)
  const [fromCorrections, setFromCorrections] = useState(false)
  const [expandedRevision, setExpandedRevision] = useState<number | null>(null)
  const resultHeading = useRef<HTMLHeadingElement>(null)
  const result =
    !correction.draftChanged && correction.visibleVariant?.language === correction.language
      ? correction.visibleVariant
      : null
  const variants = correction.variants
  const activeIndex = variants.findIndex((entry) => entry.result.requestId === result?.requestId)
  const activeEntry = variants[activeIndex]
  const diff = useMemo(
    () => (result ? diffText(result.originalText, result.correctedText) : null),
    [result],
  )
  const groups = diff?.groups ?? []
  const modeName = result?.mode === 'strict' ? t('strictMode') : t('rewriteMode')
  const isReviewing = Boolean(result)
  const wasReviewing = useRef(isReviewing)
  const originalExpanded = expandedRevision === draft.revision

  useEffect(() => {
    if (isReviewing && !wasReviewing.current) {
      resultHeading.current?.focus({ preventScroll: true })
      resultHeading.current?.scrollIntoView?.({ block: 'nearest' })
    }
    wasReviewing.current = isReviewing
  }, [isReviewing])

  function openExplain(group: ChangeGroup, isFromCorrections = false) {
    setSelectedGroup(group)
    setFromCorrections(isFromCorrections)
    setSheet('explain')
  }

  function closeSheet() {
    setSheet(null)
    setSelectedGroup(null)
    setFromCorrections(false)
  }

  function requestVariant(mode: 'strict' | 'gentle-rewrite') {
    closeSheet()
    void correction.requestVariant(mode)
  }

  const languageControl = (
    <CorrectionLanguageSelect
      language={correction.language}
      pending={correction.pending}
      onChange={(value) => {
        closeSheet()
        correction.selectLanguage(value)
      }}
    />
  )

  return (
    <div className="mobile-correction-workspace">
      <h1 className="sr-only">{t('checkText')}</h1>
      <div className="mobile-original-controls">
        {isReviewing ? (
          <Button
            type="button"
            variant="secondary"
            className="mobile-original-trigger"
            aria-expanded={originalExpanded}
            aria-controls="mobile-original-panel"
            onClick={() => setExpandedRevision(originalExpanded ? null : draft.revision)}
          >
            <Icon name="correction" />
            {t('original')}
            <span className="mobile-review-count" aria-hidden="true">
              {Array.from(draft.text).length}
            </span>
            <Icon name="chevronDown" />
          </Button>
        ) : (
          <>
            {languageControl}
            <ModeControl correction={correction} mobile />
          </>
        )}
      </div>
      <div id="mobile-original-panel" hidden={isReviewing && !originalExpanded}>
        <OriginalEditor
          draft={draft}
          correction={correction}
          onNew={onNew}
          isBusy={isBusy}
          mobile
          collapsed={isReviewing && !originalExpanded}
          footerAction={
            !isReviewing && (
              <div className="mobile-mode-actions">
                {correction.error && (
                  <p role="alert" className="mobile-error-banner">
                    <Icon name="error" /> {correction.error}
                  </p>
                )}
                <Button
                  type="button"
                  className="mobile-check-button"
                  disabled={!correction.canCorrect}
                  onClick={correction.correct}
                  aria-describedby="correction-status"
                >
                  {correction.pending ? (
                    <span className="mobile-button-spinner" aria-hidden="true" />
                  ) : (
                    <Icon name={correction.error ? 'reset' : 'check'} />
                  )}
                  {correction.pending
                    ? t('checkingText')
                    : correction.error
                      ? t('retry')
                      : t('correct')}
                </Button>
                <p id="correction-status" className="clipboard-feedback" role="status">
                  {correction.availability}
                </p>
              </div>
            )
          }
        />
      </div>
      {result && activeEntry && (
        <section className="mobile-result-section" aria-labelledby="mobile-result-title">
          <div className={`mobile-variant-header${variants.length > 1 ? ' has-variants' : ''}`}>
            {variants.length > 1 && (
              <button
                type="button"
                disabled={activeIndex <= 0}
                onClick={() => correction.selectVariant(variants[activeIndex - 1].result.requestId)}
                aria-label={t('previous')}
              >
                <Icon name="chevronLeft" />
              </button>
            )}
            <p>
              {variants.length > 1 &&
                `${message('variantCounter', {
                  current: activeIndex + 1,
                  total: variants.length,
                })} · `}
              {modeName} · {modelName(result.modelId)}
            </p>
            {variants.length > 1 && (
              <button
                type="button"
                disabled={activeIndex >= variants.length - 1}
                onClick={() => correction.selectVariant(variants[activeIndex + 1].result.requestId)}
                aria-label={t('next')}
              >
                <Icon name="chevronRight" />
              </button>
            )}
            {languageControl}
          </div>
          <div className="mobile-result-card">
            <MobileResult
              key={result.requestId}
              result={result}
              view={activeEntry.view}
              onViewChange={(view) => correction.setResultView(result.requestId, view)}
              correction={correction}
              onExplain={(group) => openExplain(group)}
              heading={
                <h2 id="mobile-result-title" tabIndex={-1} ref={resultHeading}>
                  <Icon name="check" /> {t('result')}
                </h2>
              }
              primaryAction={
                <Button
                  type="button"
                  className="mobile-copy-button"
                  onClick={correction.copy}
                  disabled={correction.copying}
                >
                  <Icon name="copy" />
                  {correction.copying ? t('copying') : t('copy')}
                </Button>
              }
            />
          </div>
          <div className="mobile-result-actions">
            {groups.length > 0 ? (
              <Button type="button" variant="secondary" onClick={() => setSheet('corrections')}>
                <Icon name="check" />
                {t('correctionsList')} ({groups.length})
                <Icon name="chevronDown" />
              </Button>
            ) : (
              <p className="mobile-no-changes">{t('noChanges')}</p>
            )}
            <Button
              type="button"
              variant="secondary"
              className="mobile-more-variant-button"
              disabled={correction.pending}
              onClick={() => setSheet('variant')}
            >
              <Icon name="plus" /> {t('moreVariant')} <Icon name="chevronDown" />
            </Button>
          </div>
          {correction.pending && (
            <p className="mobile-variant-pending" role="status">
              {t('correcting')}
            </p>
          )}
        </section>
      )}
      {result && correction.variantError && (
        <div className="mobile-correction-error" role="alert">
          <Icon name="error" /> {correction.variantError}
        </div>
      )}
      {correction.language === 'ru' && (
        <MobileDictionarySheet dictionary={correction.dictionary} tools={correction.tools} />
      )}
      <CorrectionSheet
        page={sheet}
        onClose={closeSheet}
        onBack={() => setSheet('corrections')}
        canGoBack={fromCorrections}
        onRequestVariant={requestVariant}
        modelActions={<VariantModelActions correction={correction} onRequest={closeSheet} />}
        isPending={correction.pending}
        groups={groups}
        requestId={result?.requestId ?? null}
        originalText={result?.originalText ?? ''}
        language={result?.language ?? correction.language}
        correctedText={result?.correctedText ?? ''}
        mode={result?.mode ?? 'strict'}
        variantIndex={activeIndex + 1}
        variantTotal={variants.length}
        selectedGroup={selectedGroup}
        onExplain={(group) => openExplain(group, true)}
      />
    </div>
  )
}
