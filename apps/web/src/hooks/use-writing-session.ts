import {
  type CorrectionLanguage,
  DEFAULT_MODEL_ID,
  MODELS,
  OriginalText,
  type CorrectionMode,
  ModelId,
  type HistoryDetail,
} from '@gramota/contracts'
import { modelName } from '../lib/history-format'
import type { CorrectionWorkspaceState, SavedResult } from '../lib/workspace-storage'
import type { useServiceConfig } from './use-service-config'
import { useSubmission } from './use-submission'
import { useResultPair } from './use-result-pair'
import { useClipboardCopy } from './use-clipboard-copy'

const SECOND_OPINION_MODEL_ID = MODELS[1].id

export function useWritingSession(
  config: ReturnType<typeof useServiceConfig>,
  language: CorrectionLanguage,
  text: string,
  draftRevision: number,
  initial?: CorrectionWorkspaceState | null,
) {
  const result = useResultPair(text, language, draftRevision, initial)
  const request = useSubmission(draftRevision, initial, result.receive)
  const clipboard = useClipboardCopy(result.visibleVariant, (value) =>
    result.setResultView(value.requestId, 'text'),
  )
  const originalText = result.history?.originalText ?? text.trim()
  const validation = OriginalText.safeParse(originalText)
  const pending = request.pendingModel !== null
  const canCorrect = config.config !== null && validation.success && !pending
  const activeResult = result.visibleVariant
  const activeModel = ModelId.safeParse(activeResult?.modelId)
  const activeModeResults = result.variants.filter(
    ({ result: variant }) => variant.mode === activeResult?.mode,
  )
  const canRequestOpinion =
    canCorrect &&
    activeResult !== null &&
    !activeModeResults.some(({ result: variant }) => variant.modelId === SECOND_OPINION_MODEL_ID)
  const canRegenerate =
    canCorrect &&
    config.config?.available === true &&
    activeModel.success &&
    activeModeResults.filter(({ result: variant }) => variant.modelId === activeModel.data).length <
      2
  const visibleError =
    request.error?.revision === draftRevision && request.error.mode === result.mode
      ? request.error
      : null

  function submit(
    modelId: ModelId,
    mode = result.mode,
    forceRefresh = false,
    correctionId = result.correctionId,
  ) {
    if (!canCorrect) return
    return request.submit({
      text: originalText,
      language,
      modelId,
      mode,
      forceRefresh,
      correctionId,
    })
  }

  function requestVariant(mode: CorrectionMode) {
    if (activeResult) return submit(DEFAULT_MODEL_ID, mode, true, activeResult.correctionId)
  }

  function requestOpinion() {
    if (canRequestOpinion && activeResult)
      return submit(SECOND_OPINION_MODEL_ID, activeResult.mode, false, activeResult.correctionId)
  }

  function regenerate() {
    if (canRegenerate && activeResult && activeModel.success)
      return submit(activeModel.data, activeResult.mode, true, activeResult.correctionId)
  }

  function selectMode(value: string) {
    if (!request.isSending()) result.selectMode(value)
  }

  function restoreHistory(detail: HistoryDetail, revision: number) {
    if (detail.language !== language || !reset()) return false
    const results: SavedResult[] = detail.requests.flatMap((saved) => {
      if (saved.status !== 'succeeded' || !saved.correctedText) return []
      return [
        {
          view: 'changes',
          result: {
            correctionId: detail.id,
            requestId: saved.id,
            originalText: detail.originalText,
            correctedText: saved.correctedText,
            language: detail.language,
            modelId: saved.requestedModel,
            mode: saved.mode,
            isCached: false,
          },
        },
      ]
    })
    result.restore(
      { revision, originalText: detail.originalText, language: detail.language, results },
      results.at(-1)?.result.mode ?? result.mode,
    )
    request.associate(revision, detail.id, detail.language)
    return true
  }

  function forgetHistoryEntry(id: string) {
    if (request.isAssociated(id) || result.correctionId === id) {
      request.invalidate()
      result.reset()
    }
  }

  function canReset() {
    return !clipboard.isWriting() && !request.isSending()
  }

  function reset(resetMode = false) {
    if (clipboard.isWriting() || !request.reset()) return false
    result.reset(resetMode)
    return true
  }

  return {
    hasCompletedCorrection: request.hasCompletedCorrection,
    reset,
    canReset,
    isSending: request.isSending,
    interrupted: request.interrupted,
    dismissInterrupted: request.dismissInterrupted,
    workspace: {
      language,
      mode: result.mode,
      activeRequestId: result.history ? result.activeRequestId : null,
      results: result.history?.results ?? [],
      isRequestPending: pending || request.interrupted,
    } satisfies CorrectionWorkspaceState,
    forgetHistoryEntry,
    restoreHistory,
    language,
    mode: result.mode,
    selectMode,
    configFailed: config.configFailed,
    reloadConfig: config.reloadConfig,
    pending,
    pendingModel: request.pendingModel,
    isOpinionPending: request.pendingModel === SECOND_OPINION_MODEL_ID,
    visibleResult: result.visibleResult,
    visibleVariant: result.visibleVariant,
    results: result.results,
    variants: result.variants,
    activeRequestId: result.activeRequestId,
    selectResult: result.selectResult,
    selectVariant: result.selectVariant,
    setResultView: result.setResultView,
    isModeChanged: result.isModeChanged,
    canCorrect,
    canRequestOpinion,
    correct: () => submit(DEFAULT_MODEL_ID),
    requestOpinion,
    requestVariant,
    regenerate,
    canRegenerate,
    opinionModelName: modelName(SECOND_OPINION_MODEL_ID),
    copy: clipboard.copy,
    copying: clipboard.copying,
    availability: config.availability,
    validationMessage:
      text && !validation.success ? (validation.error.issues[0]?.message ?? '') : '',
    error: visibleError?.modelId === DEFAULT_MODEL_ID ? visibleError.message : '',
    opinionError: visibleError?.modelId === SECOND_OPINION_MODEL_ID ? visibleError.message : '',
    variantError:
      request.error?.revision === draftRevision && !pending ? request.error.message : '',
    draftChanged: result.draftChanged,
  }
}
