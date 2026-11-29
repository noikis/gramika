import { describe, expect, it, vi } from 'vitest'
import {
  WORKSPACE_STORAGE_KEY,
  clearWorkspace,
  loadWorkspace,
  saveWorkspace,
} from '../../src/lib/workspace-storage'
import { correctionResult } from './fixtures'

describe('workspace storage', () => {
  it('restores a saved draft, theme, result and pending marker', () => {
    const result = correctionResult()
    const { language: _language, ...legacyResult } = result
    expect(_language).toBe('ru')
    saveWorkspace(
      JSON.stringify({
        version: 2,
        text: result.originalText,
        theme: 'dark',
        mode: 'strict',
        activeRequestId: result.requestId,
        results: [{ result: legacyResult, view: 'changes' }],
        isRequestPending: true,
        translation: null,
      }),
    )

    expect(loadWorkspace()).toEqual({
      workspace: {
        version: 5,
        activeLanguage: 'ru',
        theme: 'dark',
        workspaces: {
          ru: {
            language: 'ru',
            text: result.originalText,
            mode: 'strict',
            activeRequestId: result.requestId,
            results: [{ result, view: 'changes' }],
            isRequestPending: true,
          },
          en: {
            language: 'en',
            text: '',
            mode: 'strict',
            activeRequestId: null,
            results: [],
            isRequestPending: false,
          },
        },
      },
      messageKey: null,
    })
  })

  it('clears corrupted workspace data and reports recovery', () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, '{"version":1}')

    expect(loadWorkspace()).toEqual({ workspace: null, messageKey: 'workspaceRestoreFailed' })
    expect(localStorage.getItem(WORKSPACE_STORAGE_KEY)).toBeNull()
  })

  it('reports unavailable storage without throwing', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage unavailable')
    })

    expect(loadWorkspace()).toEqual({ workspace: null, messageKey: 'storageUnavailable' })
    expect(clearWorkspace()).toBe(true)
  })
})

it.each(['fr', 'ru'])(
  'rejects an unknown or mismatched saved workspace language (%s)',
  (language) => {
    const result = correctionResult({ language: 'en', originalText: 'Hello.' })
    saveWorkspace(
      JSON.stringify({
        version: 4,
        language,
        text: result.originalText,
        theme: 'system',
        mode: 'strict',
        activeRequestId: result.requestId,
        isRequestPending: false,
        results: [{ result, view: 'changes' }],
      }),
    )
    expect(loadWorkspace()).toEqual({ workspace: null, messageKey: 'workspaceRestoreFailed' })
  },
)

it('migrates a version-4 English workspace into its own slot', () => {
  const result = correctionResult({
    language: 'en',
    originalText: 'Hello.',
    mode: 'gentle-rewrite',
  })
  const english = {
    language: 'en',
    text: result.originalText,
    mode: result.mode,
    activeRequestId: result.requestId,
    results: [{ result, view: 'text' }],
    isRequestPending: false,
  }
  saveWorkspace(JSON.stringify({ version: 4, theme: 'system', ...english }))
  const { workspace } = loadWorkspace()
  expect(workspace).toMatchObject({
    version: 5,
    activeLanguage: 'en',
    workspaces: { en: english, ru: { text: '', mode: 'strict', results: [] } },
  })
})
