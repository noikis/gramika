import { ANALYSIS_VERSION } from '../constants'
import type {
  AnalysisBatch,
  AnalysisCall,
  AnalysisConfiguration,
  AnalysisError,
  AnalysisItem,
  AnalysisResult,
  AnalysisTransport,
  AnalysisTransportReply,
} from '../types'
import { prepareAnalysisBatch, readAnalysisConfiguration } from './batch'
import { validateAnalysisResponse } from './validation'

type Dependencies = { transport: AnalysisTransport; clock?: () => number }

function failed(requestId: string, error: AnalysisError): AnalysisResult {
  return { requestId, status: 'failed', error }
}

function skipped(requestId: string): AnalysisResult {
  return { requestId, status: 'skipped', mistakes: [] }
}

function isUnchanged(item: AnalysisItem) {
  return item.originalText === item.correctedText
}

async function request(
  send: (signal: AbortSignal) => Promise<AnalysisTransportReply>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<AnalysisTransportReply> {
  const controller = new AbortController()
  const stop = (code: 'timeout' | 'aborted'): AnalysisTransportReply => ({
    details: {},
    error: { kind: 'retryable', code },
  })
  let abort = () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const interrupted = new Promise<AnalysisTransportReply>((resolve) => {
    const cancel = (code: 'timeout' | 'aborted') => {
      resolve(stop(code))
      controller.abort()
    }
    abort = () => cancel('aborted')
    timer = setTimeout(() => cancel('timeout'), timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
  })
  try {
    return await Promise.race([interrupted, send(controller.signal)])
  } catch {
    return { details: {}, error: { kind: 'retryable', code: 'transport' } }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', abort)
  }
}

export function createAnalysisService({
  transport,
  clock = () => performance.now(),
}: Dependencies) {
  return async function analyze(
    items: readonly AnalysisItem[],
    config: AnalysisConfiguration,
    signal?: AbortSignal,
  ): Promise<AnalysisBatch> {
    const settings = readAnalysisConfiguration(config)
    if (!settings) {
      return {
        results: items.map(({ requestId }) =>
          failed(requestId, { kind: 'permanent', code: 'invalid-config' }),
        ),
        call: null,
      }
    }
    const prepared = prepareAnalysisBatch(items, settings)
    if (prepared.status === 'rejected') {
      return {
        results: items.map((item) =>
          prepared.skipUnchanged && isUnchanged(item)
            ? skipped(item.requestId)
            : failed(item.requestId, prepared.error),
        ),
        call: null,
      }
    }
    if (prepared.status === 'unchanged') {
      return { results: items.map(({ requestId }) => skipped(requestId)), call: null }
    }
    if (signal?.aborted) {
      return {
        results: items.map((item) =>
          isUnchanged(item)
            ? skipped(item.requestId)
            : failed(item.requestId, { kind: 'retryable', code: 'aborted' }),
        ),
        call: null,
      }
    }

    const started = clock()
    const { changed, taxonomyVersion, requestBytes, estimatedInputTokens, body } = prepared
    const response = await request(
      (requestSignal) => transport.send(body, requestSignal),
      settings.timeoutMs,
      signal,
    )
    const durationMs = Math.max(0, Math.round(clock() - started))
    const call: AnalysisCall = {
      analysisVersion: ANALYSIS_VERSION,
      promptVersion: settings.promptVersion,
      taxonomyVersion,
      requestedModel: settings.model,
      durationMs,
      requestBytes,
      estimatedInputTokens,
      itemCount: changed.length,
      httpStatus: response.httpStatus,
      details: response.details,
      validation: 'unavailable',
      unknownResultIds: 0,
      unidentifiableResults: 0,
    }
    if (response.error) {
      const { error } = response
      call.error = error
      if (error.kind === 'invalid-output') call.validation = 'invalid'
      return {
        results: items.map((item) =>
          isUnchanged(item) ? skipped(item.requestId) : failed(item.requestId, error),
        ),
        call,
      }
    }

    const { verdicts, diagnostics, validation, error } = validateAnalysisResponse(
      response.content,
      changed,
      taxonomyVersion,
      settings.limits.maxResponseBytes,
    )
    const changedResults = new Map<string, AnalysisResult>()
    for (const {
      id,
      item: { requestId },
    } of changed) {
      const verdict = verdicts.get(id)!
      changedResults.set(
        requestId,
        verdict.code
          ? failed(requestId, { kind: 'invalid-output', code: verdict.code })
          : { requestId, status: 'succeeded', mistakes: verdict.value },
      )
    }
    return {
      results: items.map(({ requestId }) => changedResults.get(requestId) ?? skipped(requestId)),
      call: {
        ...call,
        ...diagnostics,
        validation,
        ...(error ? { error: { kind: 'invalid-output', code: error } } : {}),
      },
    }
  }
}
