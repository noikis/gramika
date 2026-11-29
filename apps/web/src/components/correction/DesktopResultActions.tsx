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
  return (
    <details className="desktop-version-section correction-disclosure">
      <summary>
        <Icon name="plus" />
        {t('moreVariant')}
        <Icon name="chevronDown" />
      </summary>
      <div className="desktop-variant-choices">
        {CorrectionMode.options.map((mode) => (
          <Button
            key={mode}
            type="button"
            variant="secondary"
            disabled={correction.pending}
            onClick={() => void correction.requestVariant(mode)}
          >
            <span>
              <strong>{t(mode === 'strict' ? 'strictMode' : 'rewriteMode')}</strong>
              <small>{t(mode === 'strict' ? 'strictDescription' : 'rewriteDescription')}</small>
            </span>
            <Icon name="plus" />
          </Button>
        ))}
      </div>
      <VariantModelActions correction={correction} />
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
