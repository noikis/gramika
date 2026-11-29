import { useLayoutEffect, useRef, useState } from 'react'
import {
  DEFAULT_MODEL_ID,
  ERROR_MESSAGES,
  type CorrectionLanguage,
  type CorrectionMode,
  type CorrectionResult,
  type ModelId,
} from '@gramota/contracts'
import { requestCorrection } from '../api/corrections'
import { modelName } from '../lib/history-format'
import { notify } from '../lib/notifications'
import type { CorrectionWorkspaceState } from '../lib/workspace-storage'
import { useLocale } from '../i18n/use-locale'

type Feedback = { revision: number; mode: CorrectionMode; modelId: ModelId; message: string }

export function useSubmission(
  draftRevision: number,
  initial: CorrectionWorkspaceState | null | undefined,
  onSuccess: (result: CorrectionResult, revision: number) => void,
) {
  const { message } = useLocale()
  const [pendingModel, setPendingModel] = useState<ModelId | null>(null)
  const [interrupted, setInterrupted] = useState(initial?.isRequestPending ?? false)
  const [error, setError] = useState<Feedback | null>(null)
  const [hasCompletedCorrection, setHasCompletedCorrection] = useState(false)
  const sending = useRef(false)
  const latestRevision = useRef(draftRevision)
  const generation = useRef(0)
  const association = useRef<{
    revision: number
    correctionId: string
    language: CorrectionLanguage
  } | null>(
    initial?.results[0]
      ? {
          revision: 0,
          correctionId: initial.results[0].result.correctionId,
          language: initial.language,
        }
      : null,
  )

  useLayoutEffect(() => {
    latestRevision.current = draftRevision
  }, [draftRevision])

  async function submit(input: Parameters<typeof requestCorrection>[0]) {
    if (sending.current) return
    const revision = draftRevision
    const submittedGeneration = generation.current
    const correctionId =
      input.correctionId ??
      (association.current?.revision === revision && association.current.language === input.language
        ? association.current.correctionId
        : undefined)
    const isCurrent = () =>
      latestRevision.current === revision && generation.current === submittedGeneration
    const feedback = { revision, mode: input.mode, modelId: input.modelId }
    sending.current = true
    setInterrupted(false)
    setPendingModel(input.modelId)
    setError(null)
    try {
      const response = await requestCorrection({ ...input, correctionId })
      if (!isCurrent()) return
      if (response.success === false) {
        const { failure } = response
        if (failure.error.code === 'INVALID_INPUT') association.current = null
        else if (failure.correctionId)
          association.current = {
            revision,
            correctionId: failure.correctionId,
            language: input.language,
          }
        setError({ ...feedback, message: ERROR_MESSAGES[failure.error.code] })
        return
      }
      const result = response.result
      association.current = {
        revision,
        correctionId: result.correctionId,
        language: result.language,
      }
      onSuccess(result, revision)
      setHasCompletedCorrection(true)
      notify(
        result.isCached
          ? message('correctionSaved')
          : `${modelName(result.modelId)}: ${result.originalText === result.correctedText ? message('correctionNoChanges') : message('correctionReady')}`,
        true,
      )
    } catch {
      if (isCurrent())
        setError({
          ...feedback,
          message:
            input.modelId !== DEFAULT_MODEL_ID
              ? message('opinionFailed')
              : message('correctionFailed'),
        })
    } finally {
      sending.current = false
      setPendingModel(null)
    }
  }

  function invalidate() {
    generation.current += 1
    association.current = null
  }

  function associate(revision: number, correctionId: string, language: CorrectionLanguage) {
    association.current = { revision, correctionId, language }
  }

  function reset() {
    if (sending.current) return false
    invalidate()
    setError(null)
    setInterrupted(false)
    return true
  }

  return {
    submit,
    associate,
    reset,
    invalidate,
    pendingModel,
    interrupted,
    error,
    hasCompletedCorrection,
    dismissInterrupted: () => setInterrupted(false),
    isSending: () => sending.current,
    isAssociated: (id: string) => association.current?.correctionId === id,
  }
}
