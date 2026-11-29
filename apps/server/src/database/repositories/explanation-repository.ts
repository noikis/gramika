import { and, eq, isNull } from 'drizzle-orm'
import {
  ExplanationMetrics,
  expressionExplanationSelectionKey,
  explanationSelectionKey,
  type ExplanationRequest,
} from '@gramota/contracts'
import type { ExplanationRepository } from '../../explanation'
import type { DatabaseClient } from '../sqlite-database'
import { corrections, explanations, explanationAttempts, modelRequests } from '../schema'

// These versions were saved before the cache key included the prompt version.
const unversionedPrompts = new Set(['explain-v1', 'explain-rewrite-v1', 'expression-explain-v1'])

function columns(selection: ExplanationRequest, promptVersion?: string) {
  const originalRange =
    'originalRange' in selection ? selection.originalRange : { start: 0, end: 0 }
  const correctedRange =
    'correctedRange' in selection ? selection.correctedRange : { start: 0, end: 0 }
  const key =
    'kind' in selection && selection.kind === 'expression'
      ? expressionExplanationSelectionKey(selection)
      : explanationSelectionKey(selection)
  return {
    requestId: selection.requestId,
    originalStart: originalRange.start,
    originalEnd: originalRange.end,
    correctedStart: correctedRange.start,
    correctedEnd: correctedRange.end,
    selectionKey:
      promptVersion && !unversionedPrompts.has(promptVersion)
        ? JSON.stringify([promptVersion, key])
        : key,
    selection,
  }
}

function matches(selection: ExplanationRequest, promptVersion?: string) {
  const value = columns(selection, promptVersion)
  return and(
    eq(explanations.requestId, value.requestId),
    eq(explanations.originalStart, value.originalStart),
    eq(explanations.originalEnd, value.originalEnd),
    eq(explanations.correctedStart, value.correctedStart),
    eq(explanations.correctedEnd, value.correctedEnd),
    eq(explanations.selectionKey, value.selectionKey),
    isNull(explanations.deletedAt),
  )
}

export function createExplanationRepository(db: DatabaseClient): ExplanationRepository {
  return {
    recordAttempt(attempt) {
      db.insert(explanationAttempts)
        .values({ id: attempt.id, requestId: attempt.selection.requestId, record: attempt })
        .onConflictDoUpdate({ target: explanationAttempts.id, set: { record: attempt } })
        .run()
    },
    metrics(requestId, userId) {
      const ownedRequest = db
        .select({ id: modelRequests.id })
        .from(modelRequests)
        .innerJoin(corrections, eq(corrections.id, modelRequests.correctionId))
        .where(and(eq(modelRequests.id, requestId), userId ? eq(corrections.userId, userId) : undefined))
        .get()
      if (!ownedRequest) return ExplanationMetrics.parse({ attempts: [], legacySelections: [] })
      const attempts = db
        .select()
        .from(explanationAttempts)
        .where(eq(explanationAttempts.requestId, requestId))
        .all()
        .map((row) => row.record)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt))
      const legacySelections = db
        .select()
        .from(explanations)
        .where(eq(explanations.requestId, requestId))
        .all()
        .filter((row) => row.selectionKey === 'legacy')
        .map((row) => ({
          requestId,
          originalRange: { start: row.originalStart, end: row.originalEnd },
          correctedRange: { start: row.correctedStart, end: row.correctedEnd },
        }))
        .filter(
          (selection) =>
            !attempts.some(
              (attempt) =>
                attempt.status === 'succeeded' &&
                !('version' in attempt.selection) &&
                attempt.selection.originalRange.start === selection.originalRange.start &&
                attempt.selection.originalRange.end === selection.originalRange.end &&
                attempt.selection.correctedRange.start === selection.correctedRange.start &&
                attempt.selection.correctedRange.end === selection.correctedRange.end,
            ),
        )
      return ExplanationMetrics.parse({ attempts, legacySelections })
    },
    getSource(requestId, userId) {
      const row = db
        .select({
          originalText: corrections.originalText,
          language: corrections.language,
          correctedText: modelRequests.correctedText,
          modelId: modelRequests.requestedModel,
          mode: modelRequests.mode,
        })
        .from(modelRequests)
        .innerJoin(corrections, eq(corrections.id, modelRequests.correctionId))
        .where(
          and(
            eq(modelRequests.id, requestId),
            eq(modelRequests.status, 'succeeded'),
            isNull(corrections.deletedAt),
            userId ? eq(corrections.userId, userId) : undefined,
          ),
        )
        .get()
      return row?.correctedText ? { ...row, correctedText: row.correctedText } : null
    },
    get(selection, userId, promptVersion) {
      return (
        db
          .select({ explanation: explanations.explanation })
          .from(explanations)
          .innerJoin(modelRequests, eq(modelRequests.id, explanations.requestId))
          .innerJoin(corrections, eq(corrections.id, modelRequests.correctionId))
          .where(
            and(
              matches(selection, promptVersion),
              userId ? eq(corrections.userId, userId) : undefined,
            ),
          )
          .get()?.explanation ?? null
      )
    },
    save(selection, explanation, userId, promptVersion) {
      db.insert(explanations)
        .values({ ...columns(selection, promptVersion), explanation })
        .onConflictDoNothing()
        .run()
      return db
        .select({ explanation: explanations.explanation })
        .from(explanations)
        .innerJoin(modelRequests, eq(modelRequests.id, explanations.requestId))
        .innerJoin(corrections, eq(corrections.id, modelRequests.correctionId))
        .where(
          and(
            matches(selection, promptVersion),
            userId ? eq(corrections.userId, userId) : undefined,
          ),
        )
        .get()!.explanation
    },
  }
}

export function recoverInterruptedExplanations(db: DatabaseClient, now: string) {
  db.transaction((tx) => {
    for (const row of tx.select().from(explanationAttempts).all()) {
      if (row.record.status !== 'pending') continue
      tx.update(explanationAttempts)
        .set({ record: { ...row.record, status: 'interrupted', endedAt: now } })
        .where(eq(explanationAttempts.id, row.id))
        .run()
    }
  })
}
