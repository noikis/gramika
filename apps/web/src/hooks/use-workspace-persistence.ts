import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CorrectionLanguage } from '@gramota/contracts'
import {
  WORKSPACE_VERSION,
  clearWorkspace,
  ensureWorkspaceIdentity,
  loadWorkspace,
  saveWorkspace,
  type LanguageWorkspace,
  type LocalWorkspace,
  type Theme,
} from '../lib/workspace-storage'
import { notify } from '../lib/notifications'
import { useDraft } from './use-draft'
import { useWritingSession } from './use-writing-session'
import { useLocale } from '../i18n/use-locale'
import { useDictionary } from './use-dictionary'
import { useTranslation } from './use-translation'
import { useServiceConfig } from './use-service-config'

function useLanguageWorkspace(
  config: ReturnType<typeof useServiceConfig>,
  language: CorrectionLanguage,
  initial?: LanguageWorkspace,
) {
  const draft = useDraft(initial?.text)
  const correction = useWritingSession(config, language, draft.text, draft.revision, initial)
  return { draft, correction }
}

export function useWorkspacePersistence(userId?: string) {
  const { message, locale } = useLocale()
  const [restored] = useState(() => {
    if (userId) ensureWorkspaceIdentity(userId)
    return loadWorkspace()
  })
  const [activeLanguage, setActiveLanguage] = useState(restored.workspace?.activeLanguage ?? 'ru')
  const config = useServiceConfig()
  const ru = useLanguageWorkspace(config, 'ru', restored.workspace?.workspaces.ru)
  const en = useLanguageWorkspace(config, 'en', restored.workspace?.workspaces.en)
  const workspaces = { ru, en }
  const { draft, correction } = workspaces[activeLanguage]
  const translation = useTranslation(null, locale)
  const dictionary = useDictionary(() => translation.tools.open('dictionary'))
  const [theme, setTheme] = useState<Theme>(restored.workspace?.theme ?? 'system')
  const serialized = JSON.stringify({
    version: WORKSPACE_VERSION,
    activeLanguage,
    theme,
    workspaces: {
      ru: { text: ru.draft.text, ...ru.correction.workspace },
      en: { text: en.draft.text, ...en.correction.workspace },
    },
  } satisfies LocalWorkspace)
  const lastSaved = useRef<string | null>(null)
  const announcedRestore = useRef(false)

  useLayoutEffect(() => {
    if (lastSaved.current === serialized) return
    lastSaved.current = serialized
    if (!saveWorkspace(serialized)) notify(message('workspaceSaveFailed'))
  }, [message, serialized])

  useEffect(() => {
    if (announcedRestore.current) return
    announcedRestore.current = true
    if (restored.messageKey) notify(message(restored.messageKey))
    else if (
      restored.workspace &&
      Object.values(restored.workspace.workspaces).some(
        (workspace) => workspace.text || workspace.results.length || workspace.isRequestPending,
      )
    )
      notify(message('workspaceRestored'), true)
  }, [message, restored])

  function clearLanguageTools(nextLanguage: CorrectionLanguage) {
    translation.clear(nextLanguage === 'ru' && activeLanguage === 'en' ? 'ru' : undefined)
    dictionary.clear()
    translation.tools.close()
  }

  function clearStoredWorkspace() {
    const sessions = Object.values(workspaces)
    if (sessions.some(({ correction }) => !correction.canReset())) return false
    if (!clearWorkspace()) {
      notify(message('workspaceClearFailed'))
      return false
    }
    for (const { draft, correction } of sessions) {
      correction.reset(true)
      draft.edit('')
    }
    clearLanguageTools('ru')
    setActiveLanguage('ru')
    return true
  }

  function selectLanguage(value: string) {
    const next = CorrectionLanguage.safeParse(value)
    if (!next.success || next.data === activeLanguage || correction.isSending()) return null
    clearLanguageTools(next.data)
    setActiveLanguage(next.data)
    return next.data
  }

  function restoreHistory(detail: Parameters<typeof correction.restoreHistory>[0]) {
    const target = workspaces[detail.language]
    if (!target.correction.restoreHistory(detail, target.draft.revision + 1)) return false
    clearLanguageTools(detail.language)
    target.draft.edit(detail.originalText)
    setActiveLanguage(detail.language)
    return true
  }

  function forgetHistoryEntry(id: string) {
    ru.correction.forgetHistoryEntry(id)
    en.correction.forgetHistoryEntry(id)
  }

  return {
    restoreHistory,
    draft,
    correction: {
      ...correction,
      selectLanguage,
      forgetHistoryEntry,
      hasCompletedCorrection:
        ru.correction.hasCompletedCorrection || en.correction.hasCompletedCorrection,
      translation,
      dictionary,
      tools: translation.tools,
    },
    theme,
    setTheme,
    clearStoredWorkspace,
  }
}
