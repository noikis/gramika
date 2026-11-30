import { useId } from 'react'
import type { WorkspaceResult } from '../../lib/workspace-storage'
import { CorrectionMode } from '@gramota/contracts'
import type { ChangeGroup } from '@gramota/text-diff'
import type { Correction } from './types'
import { visibleFragment } from '../../lib/whitespace-display'
import { Button } from '../ui/button'
import { VariantModelActions } from './VariantModelActions'
import { Icon } from '../ui/icon'
import { useLocale } from '../../i18n/use-locale'

export function DesktopVersionChoices({ correction }: { correction: Correction }) {
  const { t } = useLocale()
  const hintId = useId()
  return (
    <details className="desktop-version-section correction-disclosure">
      <summary>
        <Icon name="plus" />
        {t('moreVariant')}
        <Icon name="chevronDown" />
      </summary>
      <div className="desktop-version-actions">
        <div className="desktop-variant-choices">
          {CorrectionMode.options.map((mode) => {
            const description = t(mode === 'strict' ? 'strictDescription' : 'rewriteDescription')
            return (
              <div key={mode}>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={correction.pending}
                  aria-describedby={`${hintId}-${mode}`}
                  title={description}
                  onClick={() => void correction.requestVariant(mode)}
                >
                  {t(mode === 'strict' ? 'strictMode' : 'rewriteMode')}
                </Button>
                <span className="sr-only" id={`${hintId}-${mode}`}>
                  {description}
                </span>
              </div>
            )
          })}
        </div>
        <VariantModelActions correction={correction} variant="ghost" />
      </div>
      <p className="metric-caption">{t('keepVariants')}</p>
    </details>
  )
}

export function DesktopCorrections({
  result,
  groups,
  onExplain,
}: {
  result: WorkspaceResult
  groups: ChangeGroup[]
  onExplain: (group: ChangeGroup) => void
}) {
  const { t } = useLocale()
  return (
    <details className="desktop-corrections-section correction-disclosure">
      <summary>
        <Icon name="check" />
        {t('correctionsList')} ({groups.length})
        <Icon name="chevronDown" />
      </summary>
      {groups.length ? (
        <ol className="desktop-corrections-list">
          {groups.map((group, index) => (
            <li key={group.id}>
              <p lang={result.language}>
                {index + 1}.{' '}
                {visibleFragment(
                  result.originalText.slice(group.originalRange.start, group.originalRange.end),
                  t('noOriginalText'),
                )}{' '}
                →{' '}
                {visibleFragment(
                  result.correctedText.slice(group.correctedRange.start, group.correctedRange.end),
                  t('removedText'),
                )}
              </p>
              <Button type="button" variant="secondary" onClick={() => onExplain(group)}>
                <Icon name="star4" />
                {t('explain')}
              </Button>
            </li>
          ))}
        </ol>
      ) : (
        <p className="metric-caption">{t('noChanges')}</p>
      )}
    </details>
  )
}
