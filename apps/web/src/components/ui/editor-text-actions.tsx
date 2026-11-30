import { useLocale } from '../../i18n/use-locale'
import { Button } from './button'
import { Icon } from './icon'
import './editor-text-actions.css'

export function EditorTextActions({
  onPaste,
  pasting,
  onNew,
  newDisabled,
  newLabel = 'newText',
}: {
  onPaste: () => void
  pasting: boolean
  onNew: () => void
  newDisabled: boolean
  newLabel?: 'newText' | 'newCorrection'
}) {
  const { t } = useLocale()
  return (
    <>
      <Button
        className="editor-text-action"
        type="button"
        variant="ghost"
        onClick={onPaste}
        disabled={pasting}
      >
        <Icon name="paste" />
        {pasting ? t('pasting') : t('paste')}
      </Button>
      <Button
        className="editor-text-action"
        type="button"
        variant="ghost"
        onClick={onNew}
        disabled={newDisabled}
      >
        <Icon name="plus" /> {t(newLabel)}
      </Button>
    </>
  )
}
