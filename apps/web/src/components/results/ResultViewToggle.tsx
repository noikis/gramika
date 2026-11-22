import { SegmentedControl } from '../ui/segmented-control'
import { useLocale } from '../../i18n/use-locale'
import type { ResultViewMode } from './types'

export function ResultViewToggle({
  title,
  view,
  onViewChange,
}: {
  title: string
  view: ResultViewMode
  onViewChange: (view: ResultViewMode) => void
}) {
  const { t } = useLocale()
  return (
    <SegmentedControl
      className="result-toggle"
      label={title}
      value={view}
      options={['text', 'changes'] as const}
      onChange={onViewChange}
      renderLabel={(mode) => (mode === 'text' ? t('text') : t('changes'))}
    />
  )
}
