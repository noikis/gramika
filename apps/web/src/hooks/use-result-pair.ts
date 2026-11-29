import { useState } from 'react'
import { CorrectionMode, type CorrectionLanguage, type CorrectionResult } from '@gramota/contracts'
import type { ResultViewMode } from '../components/results/types'
import type { CorrectionWorkspaceState, SavedResult } from '../lib/workspace-storage'

type ResultHistory = {
  revision: number
  originalText: string
  language: CorrectionLanguage
  results: SavedResult[]
}

export function useResultPair(
  text: string,
  language: CorrectionLanguage,
  draftRevision: number,
  initial?: CorrectionWorkspaceState | null,
) {
  const [mode, setMode] = useState(initial?.mode ?? CorrectionMode.enum.strict)
  const [history, setHistory] = useState<ResultHistory | null>(() => {
    const first = initial?.results[0]?.result
    return initial && first
      ? {
          revision: 0,
          originalText: first.originalText,
          language: first.language,
          results: initial.results,
        }
      : null
  })
  const [activeRequestId, setActiveRequestId] = useState<string | null>(
    initial?.activeRequestId ?? initial?.results.at(-1)?.result.requestId ?? null,
  )
  const visibleHistory =
    history?.revision === draftRevision &&
    (history.originalText === text || history.originalText === text.trim()) &&
    history.language === language
      ? history
      : null
  const allResults = visibleHistory?.results ?? []
  const results = allResults.filter((entry) => entry.result.mode === mode)
  const visibleVariant =
    allResults.find((entry) => entry.result.requestId === activeRequestId)?.result ??
    allResults.at(-1)?.result ??
    null
  const visibleResult =
    results.find((entry) => entry.result.requestId === activeRequestId)?.result ??
    results.at(-1)?.result ??
    null

  function receive(result: CorrectionResult, revision: number) {
    const saved: SavedResult = { result, view: 'changes' }
    setHistory((current) =>
      current?.revision !== revision ||
      current.results[0]?.result.correctionId !== result.correctionId
        ? {
            revision,
            originalText: result.originalText,
            language: result.language,
            results: [saved],
          }
        : current.results.some((entry) => entry.result.requestId === result.requestId)
          ? current
          : { ...current, results: [...current.results, saved] },
    )
    setActiveRequestId(result.requestId)
  }

  function selectMode(value: string) {
    const parsed = CorrectionMode.safeParse(value)
    if (!parsed.success) return
    setMode(parsed.data)
    const latest = allResults.filter((entry) => entry.result.mode === parsed.data).at(-1)
    setActiveRequestId(latest?.result.requestId ?? null)
  }

  function selectResult(requestId: string) {
    if (results.some((entry) => entry.result.requestId === requestId)) setActiveRequestId(requestId)
  }

  function selectVariant(requestId: string) {
    if (allResults.some((entry) => entry.result.requestId === requestId))
      setActiveRequestId(requestId)
  }

  function setResultView(requestId: string, view: ResultViewMode) {
    setHistory((current) => {
      if (!current) return current
      return {
        ...current,
        results: current.results.map((entry) =>
          entry.result.requestId === requestId ? { ...entry, view } : entry,
        ),
      }
    })
  }

  function reset(resetMode = false) {
    if (resetMode) setMode(CorrectionMode.enum.strict)
    setHistory(null)
    setActiveRequestId(null)
  }

  function restore(entry: ResultHistory, mode: CorrectionMode) {
    setHistory(entry)
    setActiveRequestId(entry.results.at(-1)?.result.requestId ?? null)
    setMode(mode)
  }

  const firstResult = results[0]?.result
  return {
    mode,
    activeRequestId,
    results,
    variants: allResults,
    visibleResult,
    visibleVariant,
    history: visibleHistory,
    allResults,
    correctionId: firstResult?.correctionId,
    isModeChanged: allResults.length > 0 && results.length === 0,
    draftChanged: Boolean(history?.results.length) && visibleHistory === null,
    receive,
    selectMode,
    selectResult,
    selectVariant,
    setResultView,
    reset,
    restore,
  }
}
