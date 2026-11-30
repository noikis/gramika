import type { Correction } from './types'
import { Button } from '../ui/button'
import { useLocale } from '../../i18n/use-locale'

export function VariantModelActions({
  correction,
  onRequest,
  variant = 'secondary',
}: {
  correction: Correction
  onRequest?: () => void
  variant?: 'secondary' | 'ghost'
}) {
  const { t } = useLocale()
  return (
    <div className="variant-model-actions">
      <Button
        type="button"
        variant={variant}
        disabled={!correction.canRequestOpinion}
        onClick={() => {
          onRequest?.()
          void correction.requestOpinion()
        }}
      >
        {t('secondOpinion')}
      </Button>
      <Button
        type="button"
        variant={variant}
        disabled={!correction.canRegenerate}
        onClick={() => {
          onRequest?.()
          void correction.regenerate()
        }}
      >
        {t('generateAgain')}
      </Button>
    </div>
  )
}
