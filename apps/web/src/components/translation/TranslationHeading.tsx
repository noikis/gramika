import type { LanguageToolsState, LanguageTool } from '../../hooks/use-language-tools'
import { useLocale } from '../../i18n/use-locale'
import { IconButton } from '../ui/icon-button'

const TABS: LanguageTool[] = ['translation', 'dictionary']

export function TranslationHeading({
  tools,
  prefix,
  onTabChange = tools.setActiveTab,
  dictionaryAvailable = true,
}: {
  tools: LanguageToolsState
  prefix: string
  dictionaryAvailable?: boolean
  onTabChange?: (tab: LanguageTool) => void
}) {
  const { t } = useLocale()
  const tabs = dictionaryAvailable ? TABS : TABS.slice(0, 1)
  return (
    <div className="translation-heading">
      <div role="tablist" aria-label={t('language')} className="language-tools-tabs">
        {tabs.map((tab, index) => (
          <button
            type="button"
            role="tab"
            key={tab}
            id={`${prefix}-${tab}-tab`}
            aria-controls={`${prefix}-${tab}-panel`}
            aria-selected={tools.activeTab === tab}
            tabIndex={tools.activeTab === tab ? 0 : -1}
            onClick={() => onTabChange(tab)}
            onKeyDown={(event) => {
              let next: LanguageTool | undefined
              if (event.key === 'ArrowRight' || event.key === 'ArrowLeft')
                next = tabs[(index + 1) % tabs.length]
              if (event.key === 'Home') next = tabs[0]
              if (event.key === 'End') next = tabs[tabs.length - 1]
              if (next) {
                event.preventDefault()
                onTabChange(next)
                document.getElementById(`${prefix}-${next}-tab`)?.focus()
              }
            }}
          >
            {t(tab)}
          </button>
        ))}
      </div>
      <IconButton icon="close" label={t('close')} onClick={tools.close} />
    </div>
  )
}
