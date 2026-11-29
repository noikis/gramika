import { useMemo, useState } from 'react'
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
import { LanguageToolsSidebar } from '../components/translation/LanguageToolsSidebar'

export function MobileCorrectionPage({ draft, correction, onNew, isBusy }: WorkspaceProps) {
  const { t, message } = useLocale()
  const [sheet, setSheet] = useState<CorrectionSheetPage>(null)
  const [selectedGroup, setSelectedGroup] = useState<ChangeGroup | null>(null)
  const [fromCorrections, setFromCorrections] = useState(false)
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

  return (
    <div className="mobile-correction-workspace">
      <div className="mobile-page-heading">
        <h1>
          <span className="mobile-status-dot" aria-hidden="true" />
          {result ? t('checkCompleted') : t('checkText')}
        </h1>
        {result && <p>{message('correctionsNumber', { count: groups.length })}</p>}
      </div>
      <OriginalEditor draft={draft} correction={correction} onNew={onNew} isBusy={isBusy} mobile />
      <section className="mobile-result-section" aria-label={t('result')}>
        <div className="mobile-result-card">
          <div className="mobile-result-toolbar">
            <h2>{t('result')}</h2>
            <CorrectionLanguageSelect
              language={correction.language}
              pending={correction.pending}
              onChange={(value) => {
                closeSheet()
                correction.selectLanguage(value)
              }}
            />
          </div>
          {result && activeEntry && (
            <>
              <div className={`mobile-variant-header${variants.length > 1 ? ' has-variants' : ''}`}>
                {variants.length > 1 && (
                  <button
                    type="button"
                    disabled={activeIndex <= 0}
                    onClick={() =>
                      correction.selectVariant(variants[activeIndex - 1].result.requestId)
                    }
                    aria-label={t('previous')}
                  >
                    <Icon name="chevronLeft" />
                  </button>
                )}
                <span className="mobile-variant-divider" aria-hidden="true" />
                <p>
                  {message(variants.length > 1 ? 'variantCounter' : 'resultCounter', {
                    current: activeIndex + 1,
                    total: variants.length,
                  })}{' '}
                  · {modeName} · {modelName(result.modelId)}
                </p>
                <span className="mobile-variant-divider" aria-hidden="true" />
                {variants.length > 1 && (
                  <button
                    type="button"
                    disabled={activeIndex >= variants.length - 1}
                    onClick={() =>
                      correction.selectVariant(variants[activeIndex + 1].result.requestId)
                    }
                    aria-label={t('next')}
                  >
                    <Icon name="chevronRight" />
                  </button>
                )}
              </div>
              <MobileResult
                key={result.requestId}
                result={result}
                view={activeEntry.view}
                onViewChange={(view) => correction.setResultView(result.requestId, view)}
                correction={correction}
                onExplain={(group) => openExplain(group)}
              />
            </>
          )}
        </div>
        {!result && (
          <div className="mobile-mode-actions">
            <ModeControl correction={correction} mobile />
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
        )}
        {result && activeEntry && (
          <>
            {groups.length > 0 ? (
              <button
                type="button"
                className="mobile-corrections-trigger"
                onClick={() => setSheet('corrections')}
              >
                <span>
                  {t('correctionsList')} ({groups.length})
                </span>
                <Icon name="chevronDown" />
              </button>
            ) : (
              <p className="mobile-no-changes">{t('noChanges')}</p>
            )}
            <div className="mobile-result-actions">
              <button
                type="button"
                className="mobile-copy-button"
                onClick={correction.copy}
                disabled={correction.copying}
              >
                <Icon name="copy" />
                {correction.copying ? t('copying') : t('copy')}
              </button>
              <button
                type="button"
                className="mobile-more-variant-button"
                disabled={correction.pending}
                onClick={() => setSheet('variant')}
              >
                <Icon name="plus" />
                {t('moreVariant')}
              </button>
            </div>
            {correction.pending && (
              <p className="mobile-variant-pending" role="status">
                {t('correcting')}
              </p>
            )}
          </>
        )}
      </section>
      {result && correction.variantError && (
        <div className="mobile-correction-error" role="alert">
          <Icon name="error" /> {correction.variantError}
        </div>
      )}
      <LanguageToolsSidebar
        translation={correction.translation}
        dictionary={correction.dictionary}
        dictionaryAvailable={correction.language === 'ru'}
        tools={correction.tools}
        onTranslationOpen={() =>
          correction.translation.open(
            'original',
            draft.text,
            correction.language === 'en' ? 'en' : undefined,
          )
        }
      />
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
