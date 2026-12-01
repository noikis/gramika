import type { createAnalysisQueueRepository } from '../database/repositories/analysis-queue-repository'
import type { AnalysisCandidate, DueAnalysis } from '../database/repositories/insights-repository'
import { prepareAnalysisBatch, readAnalysisConfiguration } from './analysis/batch'
import type { createAnalysisService } from './analysis/service'
import type { AnalysisProcessingConfiguration } from './processing-types'

const POLL_MS = 15_000
const YIELD_MS = 25
const SHUTDOWN_GRACE_MS = 1000
const LEASE_MARGIN_MS = 15_000

type Dependencies = {
  queue: ReturnType<typeof createAnalysisQueueRepository>
  analyze: ReturnType<typeof createAnalysisService>
  configuration: AnalysisProcessingConfiguration
  clock?: () => number
  onWorkerError?: () => void
}

function analysisItem({
  requestId,
  originalText,
  correctedText,
  userId,
  language,
}: AnalysisCandidate) {
  return { requestId, originalText, correctedText, userId, language }
}

export function createAnalysisScheduler({
  queue,
  analyze,
  configuration,
  clock = Date.now,
  onWorkerError,
}: Dependencies) {
  const settings = readAnalysisConfiguration(configuration.engine)
  if (!settings) throw new RangeError('Invalid analysis scheduler configuration')
  const engineSettings = settings
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let inFlight: Promise<boolean> | undefined
  let started = false

  function chooseBatch(candidates: DueAnalysis[]) {
    const prepared = prepareAnalysisBatch(candidates.map(analysisItem), engineSettings)
    if (prepared.status === 'ready') return candidates
    const selected: DueAnalysis[] = []
    for (const candidate of candidates) {
      const single = prepareAnalysisBatch([analysisItem(candidate)], engineSettings)
      if (single.status === 'rejected') {
        if (single.error.code === 'invalid-config') {
          queue.pauseConfiguration(configuration)
          return []
        }
        queue.rejectCandidate(candidate, single.error)
        continue
      }
      if (single.status !== 'ready') continue
      const combined = prepareAnalysisBatch(
        [...selected, candidate].map(analysisItem),
        engineSettings,
      )
      if (combined.status !== 'ready') break
      selected.push(candidate)
    }
    return selected
  }

  async function step() {
    if (controller.signal.aborted) return false
    const plan = queue.plan(clock(), configuration, engineSettings.limits.maxItems)
    if (plan.status !== 'planned') return plan.status === 'worked'
    const selected = chooseBatch(plan.candidates)
    if (!selected.length) return true

    const now = clock()
    const claim = queue.claim(
      selected,
      now,
      now + engineSettings.timeoutMs + LEASE_MARGIN_MS,
      configuration,
    )
    if (!claim) return false
    const items = queue.dispatch(claim, clock(), configuration)
    if (!items.length) return true

    let graceTimer: ReturnType<typeof setTimeout> | undefined
    let stopWaiting = () => {}
    let result: Awaited<ReturnType<typeof analyze>> | null = null
    const aborted = new Promise<null>((resolve) => {
      stopWaiting = () => {
        graceTimer = setTimeout(() => resolve(null), SHUTDOWN_GRACE_MS)
      }
      controller.signal.addEventListener('abort', stopWaiting, { once: true })
    })
    try {
      result = await Promise.race([
        analyze(items.map(analysisItem), configuration.engine, controller.signal),
        aborted,
      ])
    } catch {
      onWorkerError?.()
    } finally {
      clearTimeout(graceTimer)
      controller.signal.removeEventListener('abort', stopWaiting)
    }
    queue.finish(
      claim,
      result,
      clock(),
      configuration,
      controller.signal.aborted ? 'aborted' : 'processing-error',
    )
    return true
  }

  function runOnce() {
    inFlight ??= Promise.resolve()
      .then(step)
      .finally(() => {
        inFlight = undefined
      })
    return inFlight
  }

  function schedule(delay: number) {
    if (controller.signal.aborted) return
    timer = setTimeout(() => {
      void runOnce().then(
        (worked) => schedule(worked ? YIELD_MS : POLL_MS),
        () => {
          onWorkerError?.()
          schedule(POLL_MS)
        },
      )
    }, delay)
    timer.unref()
  }

  return {
    runOnce,
    start() {
      if (started || controller.signal.aborted) return
      started = true
      schedule(0)
    },
    wake() {
      if (!started || inFlight || controller.signal.aborted) return
      clearTimeout(timer)
      schedule(0)
    },
    async stop() {
      clearTimeout(timer)
      controller.abort()
      try {
        await inFlight
      } catch {
        onWorkerError?.()
      }
    },
  }
}
