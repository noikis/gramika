import {
  CorrectionLanguage,
  CorrectionMode,
  CorrectionSuccess,
  TranslationScope,
  TranslationSource,
  TranslationTarget,
  HistoryRequest,
} from '@gramota/contracts'
import type { ResultViewMode } from '../components/results/types'
import type { MessageCatalog } from '../i18n/messages/types'

export const WORKSPACE_STORAGE_KEY = 'gramota.workspace'
const WORKSPACE_IDENTITY_KEY = 'gramota.workspace.identity'
export const WORKSPACE_VERSION = 5
export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]
const WorkspaceResult = CorrectionSuccess.extend({ modelId: HistoryRequest.shape.requestedModel })
export type WorkspaceResult = ReturnType<typeof WorkspaceResult.parse>
export type SavedResult = { result: WorkspaceResult; view: ResultViewMode }
export type SavedTranslation = {
  scope: TranslationScope
  sourceText: string
  source: TranslationSource
  target: TranslationTarget
  translatedText: string
}

export type CorrectionWorkspaceState = {
  language: CorrectionLanguage
  mode: CorrectionMode
  activeRequestId: string | null
  results: SavedResult[]
  isRequestPending: boolean
}

export type LanguageWorkspace = CorrectionWorkspaceState & { text: string }

export type LocalWorkspace = {
  version: typeof WORKSPACE_VERSION
  activeLanguage: CorrectionLanguage
  theme: Theme
  workspaces: Record<CorrectionLanguage, LanguageWorkspace>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function readResult(value: unknown, isLegacy: boolean): SavedResult {
  if (!isRecord(value) || (value.view !== 'text' && value.view !== 'changes'))
    throw Error('Invalid saved result')
  const saved = value.result
  const result = WorkspaceResult.parse(
    isLegacy && isRecord(saved) && !('language' in saved) ? { ...saved, language: 'ru' } : saved,
  )
  return { result, view: value.view }
}

function emptyWorkspace(language: CorrectionLanguage): LanguageWorkspace {
  return {
    language,
    text: '',
    mode: 'strict',
    activeRequestId: null,
    results: [],
    isRequestPending: false,
  }
}

function readLanguageWorkspace(
  value: unknown,
  language: CorrectionLanguage,
  isLegacy = false,
): LanguageWorkspace {
  if (
    !isRecord(value) ||
    (value.language !== language && !(isLegacy && !('language' in value))) ||
    typeof value.text !== 'string' ||
    typeof value.isRequestPending !== 'boolean' ||
    !Array.isArray(value.results) ||
    (value.activeRequestId !== null && typeof value.activeRequestId !== 'string')
  )
    throw Error('Invalid language workspace')
  const mode = CorrectionMode.parse(value.mode)
  const results = value.results.map((result) => readResult(result, isLegacy))
  const first = results[0]?.result
  if (
    (first && first.originalText !== value.text && first.originalText !== value.text.trim()) ||
    results.some(
      ({ result }) =>
        result.language !== language ||
        result.correctionId !== first?.correctionId ||
        result.originalText !== first?.originalText,
    ) ||
    (value.activeRequestId !== null &&
      !results.some(({ result }) => result.requestId === value.activeRequestId))
  )
    throw Error('Mismatched workspace results')
  return {
    language,
    mode,
    results,
    text: value.text,
    activeRequestId: value.activeRequestId,
    isRequestPending: value.isRequestPending,
  }
}

export function loadWorkspace(): {
  workspace: LocalWorkspace | null
  messageKey: keyof MessageCatalog | null
} {
  let raw: string | null
  try {
    raw = localStorage.getItem(WORKSPACE_STORAGE_KEY)
  } catch {
    return {
      workspace: null,
      messageKey: 'storageUnavailable',
    }
  }
  if (raw === null) return { workspace: null, messageKey: null }
  try {
    const value: unknown = JSON.parse(raw)
    if (!isRecord(value) || !THEMES.some((theme) => theme === value.theme))
      throw Error('Invalid workspace')
    const theme = value.theme as Theme
    if (value.version === WORKSPACE_VERSION) {
      const activeLanguage = CorrectionLanguage.parse(value.activeLanguage)
      if (!isRecord(value.workspaces)) throw Error('Missing language workspaces')
      const workspaces = {
        ru: readLanguageWorkspace(value.workspaces.ru, 'ru'),
        en: readLanguageWorkspace(value.workspaces.en, 'en'),
      }
      return {
        workspace: { version: WORKSPACE_VERSION, activeLanguage, theme, workspaces },
        messageKey: null,
      }
    }
    if (value.version !== 2 && value.version !== 3 && value.version !== 4)
      throw Error('Unsupported workspace version')
    const isLegacy = value.version !== 4
    const activeLanguage = CorrectionLanguage.parse(
      isLegacy && !('language' in value) ? 'ru' : value.language,
    )
    const workspaces = { ru: emptyWorkspace('ru'), en: emptyWorkspace('en') }
    workspaces[activeLanguage] = readLanguageWorkspace(value, activeLanguage, isLegacy)
    return {
      workspace: { version: WORKSPACE_VERSION, activeLanguage, theme, workspaces },
      messageKey: null,
    }
  } catch {
    try {
      localStorage.removeItem(WORKSPACE_STORAGE_KEY)
    } catch {
      // Keep the same user-facing recovery message when storage is unavailable.
    }
    return {
      workspace: null,
      messageKey: 'workspaceRestoreFailed',
    }
  }
}

export function saveWorkspace(serialized: string): boolean {
  try {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, serialized)
    return true
  } catch {
    return false
  }
}

export function clearWorkspace(): boolean {
  try {
    localStorage.removeItem(WORKSPACE_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

export function ensureWorkspaceIdentity(userId: string): void {
  try {
    if (localStorage.getItem(WORKSPACE_IDENTITY_KEY) !== userId) {
      localStorage.removeItem(WORKSPACE_STORAGE_KEY)
      localStorage.setItem(WORKSPACE_IDENTITY_KEY, userId)
    }
  } catch {
    // Workspace loading already fails safely when browser storage is unavailable.
  }
}
