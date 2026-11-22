import type { ReactNode } from 'react'
import { Sheet } from 'react-modal-sheet'

type Props = {
  variant: 'translation' | 'correction'
  isOpen: boolean
  onClose: () => void
  title: string
  heading: ReactNode
  children: ReactNode
}

export function MobileSheet({ variant, isOpen, onClose, title, heading, children }: Props) {
  const translation = variant === 'translation'
  const prefix = variant + '-sheet'
  return (
    <Sheet
      unstyled
      isOpen={isOpen}
      onClose={onClose}
      detent="content"
      snapPoints={[0, 1]}
      initialSnap={1}
      dragCloseThreshold={translation ? 0.45 : 0.4}
      dragVelocityThreshold={500}
      className={prefix + '-root'}
      style={{ zIndex: translation ? 31 : 45 }}
    >
      <Sheet.Container
        className={prefix + '-container'}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        inert={!isOpen}
        aria-hidden={!isOpen}
        data-language-tools={translation ? 'mobile' : undefined}
        style={
          translation
            ? {
                bottom: 'calc(65px + env(safe-area-inset-bottom))',
                maxHeight: 'calc(88dvh - 65px)',
              }
            : undefined
        }
      >
        <Sheet.Header className={prefix + '-header'}>
          <Sheet.DragIndicator
            className={translation ? 'translation-drag-indicator' : 'correction-sheet-grab'}
          />
          {heading}
        </Sheet.Header>
        <Sheet.Content className={prefix + '-content'} disableDrag>
          {children}
        </Sheet.Content>
      </Sheet.Container>
      <Sheet.Backdrop className={prefix + '-backdrop'} onClick={onClose} />
    </Sheet>
  )
}
