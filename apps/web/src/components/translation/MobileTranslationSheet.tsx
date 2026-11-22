import type { ReactNode } from 'react'
import { MobileSheet } from '../ui/mobile-sheet'
import { useLocale } from '../../i18n/use-locale'
import type { LanguageToolsState } from '../../hooks/use-language-tools'

export function MobileTranslationSheet({
  tools,
  heading,
  children,
}: {
  tools: LanguageToolsState
  heading: ReactNode
  children: ReactNode
}) {
  const { t } = useLocale()
  return (
    <MobileSheet
      variant="translation"
      isOpen={tools.isOpen}
      onClose={tools.close}
      title={t(tools.activeTab)}
      heading={heading}
    >
      {children}
    </MobileSheet>
  )
}
