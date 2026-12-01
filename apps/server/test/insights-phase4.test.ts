import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test, type TestContext } from 'node:test'
import {
  HistoryDetail,
  HistorySearchQuery,
  InsightsAffected,
  InsightsFailure,
  InsightsMistakeQuery,
  InsightsMistakes,
  InsightsOverview,
  InsightsProcessingStatus,
  InsightsReport,
  InsightsReports,
  InsightsSettingsResponse,
  InsightsTaxonomy,
  InsightsTriggerResponse,
  InsightsWeaknesses,
  type CorrectionLanguage,
} from '@gramota/contracts'
import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import fastify from 'fastify'
import application from '../src/app'
import { createAuth, registerAuthRoutes } from '../src/auth'
import { SqliteDatabase } from '../src/database'
import { createInsightsRepository } from '../src/database/repositories/insights-repository'
import * as schema from '../src/database/schema'
import {
  analysisAttempts,
  analysisRuntime,
  correctionAnalyses,
  mistakes,
} from '../src/database/schema'
import { createAnalyticsService } from '../src/insights/analytics/service'
import { countOriginalWords } from '../src/insights/analytics/statistics'
import { listMistakes } from '../src/insights/analytics/mistakes'
import { createWeeklyReports } from '../src/insights/reports/service'
import { readAnalysisProcessingConfiguration } from '../src/insights/processing-config'

const userId = 'owner'
const now = Date.parse('2026-11-30T12:00:00.000Z')
const article = 'grammar.determiners.article'
const comma = 'punctuation.structure.clause_comma'
const spelling = 'orthography.other'
const config = readAnalysisProcessingConfiguration({
  INSIGHTS_PROCESSING_ENABLED: 'true',
  INSIGHTS_ANALYSIS_CONFIGURATION: '{"model":"fixture/analysis"}',
  INSIGHTS_DAILY_BUDGET_USD: '0.001',
  INSIGHTS_MAX_CALL_USD: '0.001',
})!

function open(t: TestContext) {
  const db = new SqliteDatabase(':memory:')
  t.after(() => {
    if (db.db.open) db.close()
  })
  for (const id of [userId, 'other'])
    db.db
      .prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)')
      .run(id, id, `${id}@example.test`)
  db.analysisSettings.update(userId, { enabled: true }, Date.parse('2026-11-01T00:00:00.000Z'))
  return db
}

type Submission = {
  tag: string
  words?: number
  rules?: string[]
  date?: string
  language?: CorrectionLanguage
  owner?: string
  original?: string
  mode?: 'strict' | 'gentle-rewrite'
  status?: 'pending' | 'failed'
  undiscovered?: boolean
  parent?: string
}

function submit(
  db: SqliteDatabase,
  {
    tag,
    words = 10,
    rules = [],
    date = '2026-11-25T10:00:00.000Z',
    language = 'en',
    owner = userId,
    original = [tag, ...Array<string>(words - 1).fill('word')].join(' '),
    mode = 'strict',
    status,
    undiscovered,
    parent,
  }: Submission,
) {
  const correctionId = parent ?? randomUUID()
  const requestId = randomUUID()
  const changed = Boolean(rules.length || status)
  db.corrections.beginAttempt({
    userId: owner,
    ids: { correctionId, requestId },
    isRepeat: !!parent,
    language,
    mode,
    originalText: original,
    modelId: 'fixture/correction',
    promptVersion: 'v1',
    parameters: {},
    startedAt: date,
  })
  db.corrections.finishAttempt(requestId, {
    status: 'succeeded',
    correctedText: changed ? `${original}!` : original,
    endedAt: date,
    durationMs: 1,
    errorCode: null,
    errorMessage: null,
  })
  if (!undiscovered) db.insights.reconcile(correctionId, now, true)
  const analysis = db.drizzle
    .select()
    .from(correctionAnalyses)
    .where(eq(correctionAnalyses.sourceRequestId, requestId))
    .get()
  if (analysis && changed && !status) {
    db.drizzle
      .update(correctionAnalyses)
      .set({ status: 'completed', taxonomyVersion: 1 })
      .where(eq(correctionAnalyses.id, analysis.id))
      .run()
    for (const ruleId of rules)
      db.drizzle
        .insert(mistakes)
        .values({
          analysisId: analysis.id,
          ruleId,
          spans: [
            {
              original: { start: original.length, end: original.length, text: '' },
              corrected: { start: original.length, end: original.length + 1, text: '!' },
            },
          ],
        })
        .run()
  } else if (analysis && status) {
    db.drizzle
      .update(correctionAnalyses)
      .set({ status })
      .where(eq(correctionAnalyses.id, analysis.id))
      .run()
  }
  return { correctionId, requestId, original }
}

test('aggregates unique completed writing and independent coverage over exact half-open UTC ranges', (t) => {
  const db = open(t)
  const a = submit(db, {
    tag: 'A',
    words: 50,
    rules: [article, article, comma],
    date: '2026-11-23T12:00:00.000Z',
  })
  submit(db, { tag: 'Alternative', original: a.original, parent: a.correctionId })
  submit(db, { tag: 'B', words: 30, rules: [article] })
  submit(db, { tag: 'C', words: 20 })
  submit(db, { tag: 'Duplicate', original: ` ${a.original}\r\n ` })
  submit(db, { tag: 'Rewrite', mode: 'gentle-rewrite' })
  submit(db, { tag: 'Failed', status: 'failed' })
  submit(db, { tag: 'Pending', status: 'pending', undiscovered: true })
  const dismissed = submit(db, { tag: 'Dismissed' })
  db.insights.setApproval(userId, dismissed.requestId, false, now)
  const deleted = submit(db, { tag: 'Deleted' })
  db.history.softDelete(deleted.correctionId, userId)
  submit(db, { tag: 'Outside', date: '2026-11-30T12:00:00.000Z' })
  submit(db, { tag: 'Before', date: '2026-11-23T11:59:59.999Z' })
  submit(db, { tag: 'Русский', language: 'ru' })
  submit(db, { tag: 'Other', owner: 'other', undiscovered: true })

  const service = createAnalyticsService(db)
  const query = { language: 'en', period: '7d' } as const
  const overview = InsightsOverview.parse(service.overview(userId, query, now))
  assert.deepEqual(overview.coverage, {
    total: 5,
    completed: 3,
    pending: 1,
    processing: 0,
    failed: 1,
    retryPending: 0,
    remaining: 2,
  })
  assert.deepEqual(overview.metrics, {
    texts: 3,
    words: 100,
    mistakes: 4,
    mistakesPer100Words: 4,
    errorFreeTexts: 1,
    errorFreePercent: 33.3333,
  })
  assert.equal(
    overview.trends.reduce((sum, bucket) => sum + bucket.coverage.total, 0),
    5,
  )
  assert.deepEqual(
    overview.distribution.rules.map(({ id, occurrences, affectedTexts }) => [
      id,
      occurrences,
      affectedTexts,
    ]),
    [
      [article, 3, 2],
      [comma, 1, 1],
    ],
  )
  assert.deepEqual(service.weaknesses(userId, query, now).items, [])
  assert.equal(service.overview(userId, { ...query, category: 'grammar' }, now).metrics.mistakes, 3)
  assert.equal(service.overview(userId, { ...query, language: 'ru' }, now).metrics.texts, 1)

  db.analysisSettings.update(userId, { includePunctuation: false, enabled: false }, now)
  assert.deepEqual(service.overview(userId, query, now).metrics, {
    ...overview.metrics,
    mistakes: 3,
    mistakesPer100Words: 3,
  })
  submit(db, { tag: 'D', rules: [article] })
  const [recurring] = InsightsWeaknesses.parse(service.weaknesses(userId, query, now)).items
  assert.deepEqual(recurring.period, { occurrences: 4, affectedTexts: 3 })
  assert.equal(recurring.recurringSince, '2026-11-25T10:00:00.000Z')
})

test('tokenizes original Unicode words consistently and distinguishes empty rates from observed zeros', (t) => {
  const db = open(t)
  assert.equal(
    countOriginalWords("  Can't non‑breaking Жёлто-синий е\u0308 1,000 3.14 — 🤖 _  "),
    8,
  )
  const service = createAnalyticsService(db)
  assert.equal(
    service.overview(userId, { language: 'en', period: 'all' }, now).metrics.errorFreePercent,
    null,
  )
  submit(db, { tag: 'punctuation only', original: '— …', words: 1 })
  const { metrics } = service.overview(userId, { language: 'en', period: 'all' }, now)
  assert.equal(metrics.words, 0)
  assert.equal(metrics.mistakesPer100Words, null)
  assert.equal(metrics.errorFreePercent, 100)
})

test('historical broad and precise rules retain their paths and rank by selected recency preference', (t) => {
  const db = open(t)
  for (const tag of ['a', 'b', 'c', 'd'])
    submit(db, {
      tag,
      rules: [article],
      date: '2026-10-12T10:00:00.000Z',
    })
  for (const tag of ['e', 'f', 'g']) submit(db, { tag, rules: [spelling] })
  const service = createAnalyticsService(db)
  const query = { language: 'en', period: '7d' } as const
  const recent = service.weaknesses(userId, query, now).items
  assert.deepEqual(
    recent.map((item) => item.classification.rule.id),
    [spelling, article],
  )
  assert.equal(recent[0].classification.rule.kind, 'category-fallback')
  assert.equal(recent[0].classification.topic, null)
  assert.deepEqual(recent[1].period, { affectedTexts: 0, occurrences: 0 })
  db.analysisSettings.update(userId, { prioritizeRecent: false }, now)
  assert.deepEqual(
    service.weaknesses(userId, query, now).items.map((item) => item.classification.rule.id),
    [article, spelling],
  )
})

test('analytics coverage and exploration use indexed SQLite query paths on a larger history', (t) => {
  const db = open(t)
  db.drizzle.transaction(() => {
    for (let index = 0; index < 320; index++) {
      submit(db, {
        tag: `Older-${index}`,
        date: '2026-10-19T10:00:00.000Z',
        undiscovered: index % 2 === 0,
      })
    }
    for (let index = 0; index < 64; index++)
      submit(db, { tag: `Recent-${index}`, rules: [article] })
  })
  const statements: { query: string; params: unknown[] }[] = []
  const client = drizzle(db.db, {
    schema,
    logger: { logQuery: (query, params) => statements.push({ query, params }) },
  })
  const insights = createInsightsRepository(client)
  const scope = { userId, language: 'en' } as const
  const range = { from: '2026-11-23T12:00:00.000Z', to: new Date(now).toISOString() }
  const [coverage] = insights.coverageRows(scope, range, true)
  assert.equal(coverage.count, 64)
  assert.equal(insights.analyticalObservations(scope, range).length, 64)
  assert.equal(insights.mistakePage(scope, range, { dismissed: 'active', limit: 20 }).length, 21)
  const plans = statements.map(({ query, params }) =>
    db.db
      .prepare(`EXPLAIN QUERY PLAN ${query}`)
      .all(...params)
      .map((row) => (row as { detail: string }).detail)
      .join('\n'),
  )
  assert.match(plans[0], /corrections_analysis_original/)
  assert.match(plans[1], /analysis_submission_scope/)
  assert.match(plans[3], /mistakes_analysis_rule/)
})

test('lists selected source spans using a stable cursor and keeps feedback independent of dismissal', (t) => {
  const db = open(t)
  const source = submit(db, { tag: 'A', rules: [article, comma] })
  const alternative = submit(db, {
    tag: 'Alternative',
    original: source.original,
    rules: [article],
    parent: source.correctionId,
  })
  submit(db, { tag: 'Second', rules: [article], date: '2026-11-24T10:00:00.000Z' })
  db.analysisSettings.update(userId, { includePunctuation: false }, now)
  const page = (params = {}) =>
    InsightsMistakes.parse(
      listMistakes(
        db,
        userId,
        InsightsMistakeQuery.parse({ language: 'en', limit: '1', ...params }),
        now,
      ),
    )
  const first = page()
  const [punctuation] = first.items
  assert.equal(punctuation.classification.rule.id, comma)
  assert.equal(punctuation.included, false)
  assert.ok(first.nextBefore)
  const [grammar] = page({ before: first.nextBefore }).items
  assert.equal(grammar.classification.rule.id, article)
  assert.equal(grammar.requestId, source.requestId)
  assert.equal(grammar.correctionId, source.correctionId)
  assert.equal(grammar.spans[0].original.text, '')
  assert.ok(grammar.context[0].corrected.text.endsWith('!'))
  assert.equal(page({ category: 'grammar' }).items[0].id, grammar.id)
  assert.equal(
    page({ to: '2026-11-25T10:00:00.000Z', rule: article }).items[0].correctionId ===
      source.correctionId,
    false,
  )
  assert.equal(db.insights.reportMistake('other', grammar.id, 'Foreign', now), false)
  assert.equal(db.insights.reportMistake(userId, grammar.id, 'Incorrect', now), true)
  assert.equal(db.insights.reportMistake(userId, grammar.id, 'Duplicate', now), true)
  assert.deepEqual(db.db.prepare('SELECT reason FROM mistake_feedback').all(), [
    { reason: 'Incorrect' },
  ])
  const liveMistakes = () =>
    createAnalyticsService(db).overview(userId, { language: 'en', period: 'all' }, now).metrics
      .mistakes
  assert.equal(liveMistakes(), 2)
  assert.equal(page({ category: 'grammar' }).items[0].reported, true)
  assert.equal(db.insights.setMistakeDismissed(userId, grammar.id, true), true)
  assert.equal(db.insights.setMistakeDismissed(userId, grammar.id, true), true)
  assert.equal(liveMistakes(), 1)
  assert.equal(page({ dismissed: 'dismissed' }).items[0].included, false)
  assert.equal(db.insights.setMistakeDismissed(userId, grammar.id, false), true)
  assert.equal(liveMistakes(), 2)

  assert.equal(db.insights.setApproval(userId, source.requestId, false, now), true)
  for (const approval of ['approved', 'dismissed']) {
    const list = db.history.list(HistorySearchQuery.parse({ approval }), userId)
    assert.deepEqual(list.items.find(({ id }) => id === source.correctionId)?.approval, {
      approved: 1,
      dismissed: 1,
    })
  }
  const detail = db.history.get(source.correctionId, userId)!
  assert.equal(detail.requests.find(({ id }) => id === source.requestId)?.analysisApproved, false)
  assert.equal(
    detail.requests.find(({ id }) => id === alternative.requestId)?.analysisApproved,
    true,
  )
  assert.equal(db.history.get(source.correctionId, 'other'), null)
  assert.equal(page({ category: 'grammar' }).items[0].requestId, alternative.requestId)
  assert.equal(db.history.softDelete(source.correctionId, userId), true)
  assert.equal(db.insights.reportMistake(userId, grammar.id, undefined, now), false)
  assert.equal(db.insights.setMistakeDismissed(userId, grammar.id, true), false)
  assert.equal(page({ category: 'grammar' }).items[0].requestId === alternative.requestId, false)
})

test('weekly reports use submission chronology, adequate samples and immutable localized snapshots', (t) => {
  const db = open(t)
  const monday = Date.parse('2026-11-30T00:00:00.000Z')
  const generate = createWeeklyReports(db, 120, true)
  for (const tag of ['previous-a', 'previous-b', 'previous-c'])
    submit(db, {
      tag,
      words: 40,
      date: '2026-11-20T10:00:00.000Z',
    })
  const current = ['current-a', 'current-b', 'current-c'].map((tag) =>
    submit(db, {
      tag,
      words: 40,
      rules: tag === 'current-c' ? [article, spelling] : [article],
    }),
  )
  assert.equal(generate.tick(now), 0)
  db.analysisSettings.update(userId, { weeklyReportsEnabled: true }, monday - 1)
  assert.equal(generate.tick(monday + 119 * 60_000), 0)
  assert.equal(generate.tick(monday + 120 * 60_000), 1)
  const en = { language: 'en', limit: 1 } as const
  const [first] = InsightsReports.parse(db.reports.list(userId, en)).items
  const frozen = db.reports.get(userId, first.id)!
  assert.equal(frozen.snapshot.templateKey, 'insights.reports.weekly.v1')
  assert.deepEqual(frozen.snapshot.period, {
    from: '2026-11-23T00:00:00.000Z',
    to: '2026-11-30T00:00:00.000Z',
  })
  assert.equal(frozen.snapshot.metrics.words, 120)
  assert.equal(frozen.snapshot.comparison.state, 'comparable')
  assert.equal(frozen.snapshot.comparison.direction, 'increase')
  assert.equal(frozen.snapshot.comparison.changePer100Words, 3.3333)
  assert.equal(frozen.snapshot.comparison.relativeChangePercent, null)
  assert.deepEqual(
    frozen.snapshot.newRecurring.items.map(({ classification }) => classification.rule.id),
    [article],
  )
  assert.equal(db.reports.get('other', first.id), null)
  assert.deepEqual(db.reports.list(userId, { language: 'ru', limit: 1 }).items, [])
  db.insights.setApproval(userId, current[0].requestId, false, now)
  db.history.softDelete(current[1].correctionId, userId)
  db.analysisSettings.update(
    userId,
    { includePunctuation: false, weeklyReportsEnabled: false },
    now,
  )
  for (const tag of ['old-a', 'old-b', 'old-c'])
    submit(db, {
      tag,
      rules: [spelling],
      date: '2026-11-04T10:00:00.000Z',
    })
  assert.equal(createWeeklyReports(db, 120, true).tick(now), 0)
  assert.deepEqual(db.reports.get(userId, first.id), frozen)
  const feedback = db.db.prepare('SELECT id FROM mistakes ORDER BY id DESC LIMIT 1').get() as {
    id: number
  }
  assert.equal(db.insights.reportMistake(userId, feedback.id, undefined, now), true)
  db.db.prepare('DELETE FROM user WHERE id = ?').run(userId)
  assert.equal(db.reports.get(userId, first.id), null)
  assert.deepEqual(db.db.prepare('SELECT * FROM mistake_feedback').all(), [])
  assert.deepEqual(db.db.pragma('foreign_key_check'), [])
})

test('weekly catch-up preserves incomplete or partial coverage and distinguishes an empty analyzed sample', (t) => {
  const db = open(t)
  const monday = Date.parse('2026-11-30T00:00:00.000Z')
  const run = createWeeklyReports(db, 120, true)
  db.analysisSettings.update(userId, { enabled: false }, Date.parse('2026-11-22T00:00:00.000Z'))
  db.analysisSettings.update(
    userId,
    { enabled: true, weeklyReportsEnabled: true },
    Date.parse('2026-11-25T00:00:00.000Z'),
  )
  submit(db, { tag: 'Before activation', date: '2026-11-24T10:00:00.000Z' })
  const late = submit(db, { tag: 'Late', undiscovered: true })
  assert.equal(run.tick(monday + 480 * 60_000), 0)
  db.insights.reconcile(late.correctionId, now, true)
  submit(db, { tag: 'Pending', status: 'pending' })
  assert.equal(run.tick(monday + 479 * 60_000), 0)
  assert.equal(run.tick(monday + 480 * 60_000), 1)
  const [first] = db.reports.list(userId, { language: 'en', limit: 2 }).items
  const { snapshot } = db.reports.get(userId, first.id)!
  assert.deepEqual(snapshot.activeRanges, [
    { from: '2026-11-25T00:00:00.000Z', to: '2026-11-30T00:00:00.000Z' },
  ])
  assert.equal(snapshot.metrics.texts, 1)
  assert.equal(snapshot.metrics.mistakesPer100Words, 0)
  assert.equal(snapshot.coverage.total, 2)
  assert.equal(snapshot.coverage.remaining, 1)
  assert.equal(snapshot.comparison.state, 'partial-activation')
  assert.equal(snapshot.comparison.direction, null)
  assert.deepEqual(snapshot.newRecurring, { state: 'incomplete-history', items: [] })
  assert.equal(run.tick(now), 0)
})

test('backfilled old writing stays historical even when completed for the first time in report week', (t) => {
  const db = open(t)
  db.analysisSettings.update(userId, { weeklyReportsEnabled: true }, now)
  for (const tag of ['old-a', 'old-b', 'old-c'])
    submit(db, {
      tag,
      rules: [article],
      date: '2026-11-04T10:00:00.000Z',
    })
  submit(db, { tag: 'This week', rules: [article] })
  assert.equal(createWeeklyReports(db, 120, false).tick(now), 1)
  const [first] = db.reports.list(userId, { language: 'en', limit: 2 }).items
  const { snapshot } = db.reports.get(userId, first.id)!
  assert.equal(snapshot.recurring[0].recurringSince, '2026-11-04T10:00:00.000Z')
  assert.deepEqual(snapshot.newRecurring, { state: 'known', items: [] })
  assert.equal(snapshot.comparison.state, 'insufficient-sample')
})

test('retry requests reserve only bounded eligible failed work and remain idempotent while queued', (t) => {
  const db = open(t)
  const scope = { userId, language: 'en' } as const
  for (let index = 0; index < 35; index++) {
    const { requestId } = submit(db, { tag: `Failed-${index}`, status: 'failed' })
    db.drizzle
      .update(correctionAnalyses)
      .set({ failureCode: 'timeout', failureRetryable: true, attemptCount: config.maxAttempts })
      .where(eq(correctionAnalyses.sourceRequestId, requestId))
      .run()
  }
  submit(db, { tag: 'Regular pending', status: 'pending' })
  db.drizzle
    .insert(analysisRuntime)
    .values({
      id: 1,
      lastDailySlot: Date.parse('2026-11-30T02:00:00.000Z'),
      dailyActive: false,
    })
    .run()
  assert.equal(db.analysisQueue.scheduling(scope, config.manualRetries).eligibleRetries, 35)
  assert.equal(db.analysisQueue.requestRetry(scope, now, config), true)
  assert.equal(db.analysisQueue.requestRetry(scope, now, config), true)
  assert.equal(db.analysisQueue.scheduling(scope, config.manualRetries).eligibleRetries, 3)
  const planned = db.analysisQueue.plan(now, config, 8)
  assert.equal(planned.status, 'planned')
  if (planned.status !== 'planned') assert.fail()
  assert.ok(planned.candidates.every(({ status }) => status === 'failed'))
  const claim = db.analysisQueue.claim(planned.candidates, now, now + 30_000, config)
  assert.ok(claim)
  assert.equal(db.analysisQueue.dispatch(claim, now, config).length, 8)
  assert.equal(db.analysisQueue.requestRetry(scope, now, config), true)
  assert.equal(db.analysisQueue.scheduling(scope, config.manualRetries).eligibleRetries, 3)
  assert.equal(db.analysisQueue.requestRetry({ ...scope, userId: 'other' }, now, config), false)
})

test('Fastify Insights uses Better Auth sessions, scopes sources and exposes safe polling and mutation contracts', async (t) => {
  const api = fastify()
  t.after(() => api.close())
  const db = open(t)
  const baseURL = 'http://localhost:9321'
  const auth = createAuth(db, {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_SECRET: 'fictional-insights-route-test-secret',
    GOOGLE_CLIENT_ID: 'synthetic-id',
    GOOGLE_CLIENT_SECRET: 'synthetic-secret',
  })
  registerAuthRoutes(api, auth, baseURL)
  async function session(tag: string) {
    const response = await auth.handler(
      new Request(`${baseURL}/api/auth/sign-up/email`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: baseURL },
        body: JSON.stringify({
          email: `${tag}@example.test`,
          name: tag,
          password: 'A Local Test Password 1',
        }),
      }),
    )
    assert.equal(response.status, 200, await response.clone().text())
    const { user } = (await response.json()) as { user: { id: string } }
    return {
      owner: user.id,
      cookie: response.headers
        .getSetCookie()
        .map((entry) => entry.split(';')[0])
        .join('; '),
    }
  }
  const ownerSession = await session('route-owner')
  const otherSession = await session('route-other')
  const owner = ownerSession.owner
  db.analysisSettings.update(
    owner,
    { enabled: true, weeklyReportsEnabled: true },
    Date.parse('2026-11-01T00:00:00.000Z'),
  )
  const source = submit(db, { owner, tag: 'Private fixture', rules: [article] })
  const failed = submit(db, { owner, tag: 'retry-fixture', status: 'failed' })
  db.drizzle
    .update(correctionAnalyses)
    .set({
      failureCode: 'private-provider-diagnostic',
      failureRetryable: true,
      attemptCount: config.maxAttempts,
    })
    .where(eq(correctionAnalyses.sourceRequestId, failed.requestId))
    .run()
  db.drizzle
    .insert(analysisAttempts)
    .values({
      id: 'mock-spend',
      requestedModel: 'fixture/analysis',
      reservedMicros: 1000,
      claimedAt: now - 60,
      startedAt: now - 50,
      finishedAt: now - 40,
      leaseUntil: now,
    })
    .run()
  assert.equal(createWeeklyReports(db, 120, true).tick(now), 1)

  let providerCalls = 0
  const noCall = {
    async send(): Promise<never> {
      providerCalls++
      throw new Error('Tests must stay offline')
    },
    async close() {},
  }
  await application(api, {
    correction: {
      database: db,
      environment: { NODE_ENV: 'test' },
      transport: noCall,
      analysis: { configuration: config, transport: noCall, clock: () => now },
    },
  })
  const base = '/api/insights'
  const get = (path: string, cookie = ownerSession.cookie) =>
    api.inject({ url: base + path, headers: { cookie } })
  const mutate = (
    method: 'POST' | 'PATCH',
    path: string,
    payload: object,
    cookie = ownerSession.cookie,
  ) => api.inject({ method, url: base + path, payload, headers: { cookie } })
  const unauth = await get('/overview?language=en', '')
  assert.equal(unauth.statusCode, 401)
  assert.equal(unauth.json().error.code, 'UNAUTHORIZED')
  assert.equal(unauth.headers['cache-control'], 'private, no-store')
  const settings = InsightsSettingsResponse.parse(
    (await get('/settings', otherSession.cookie)).json(),
  )
  assert.equal(settings.processing.en.state, 'disabled')
  const overview = InsightsOverview.parse((await get('/overview?language=en&period=all')).json())
  assert.equal(overview.metrics.mistakes, 1)
  assert.equal(overview.coverage.failed, 1)
  const empty = InsightsOverview.parse(
    (await get('/overview?language=en', otherSession.cookie)).json(),
  )
  assert.equal(empty.metrics.mistakesPer100Words, null)
  assert.equal(
    InsightsTaxonomy.parse((await get('/taxonomy?language=en&version=1')).json()).version,
    1,
  )
  assert.equal((await get('/taxonomy?language=en&version=99')).statusCode, 404)
  for (const suffix of [
    '/overview?language=fr',
    '/overview?language=en&userId=owner',
    '/mistakes?language=en&limit=51',
    '/mistakes?language=en&before=invalid',
    '/mistakes?language=en&from=2026-11-23&to=2026-11-24',
    '/weaknesses?language=en&category=punctuation&rule=grammar.determiners.article',
  ])
    assert.equal((await get(suffix)).statusCode, 400, suffix)

  const [record] = InsightsMistakes.parse((await get('/mistakes?language=en')).json()).items
  const affected = InsightsAffected.parse(
    (
      await get('/weaknesses/submissions?language=en&rule=grammar.determiners.article&limit=1')
    ).json(),
  )
  assert.deepEqual(affected.items, [
    {
      submittedAt: record.submittedAt,
      correctionId: record.correctionId,
      requestId: record.requestId,
      mistakes: 1,
      words: 11,
    },
  ])
  assert.equal(affected.nextBefore, null)
  const [report] = InsightsReports.parse((await get('/reports?language=en')).json()).items
  assert.equal((await get(`/reports/${report.id}?language=en`)).statusCode, 200)
  assert.equal((await get(`/reports/${report.id}?language=ru`)).statusCode, 404)
  assert.equal(
    (await get(`/reports/${report.id}?language=en`, otherSession.cookie)).statusCode,
    404,
  )
  assert.equal(
    (
      await mutate(
        'PATCH',
        `/results/${source.requestId}/approval`,
        { approved: false },
        otherSession.cookie,
      )
    ).statusCode,
    404,
  )
  assert.equal(
    (await mutate('PATCH', `/mistakes/${record.id}`, { dismissed: true }, otherSession.cookie))
      .statusCode,
    404,
  )
  assert.equal(
    (await mutate('POST', `/mistakes/${record.id}/report`, {}, otherSession.cookie)).statusCode,
    404,
  )
  assert.equal(
    (await mutate('POST', `/mistakes/${record.id}/report`, { reason: 'x'.repeat(501) })).statusCode,
    400,
  )
  assert.equal((await mutate('POST', `/mistakes/${record.id}/report`, {})).statusCode, 200)
  assert.equal(
    (await mutate('PATCH', `/mistakes/${record.id}`, { dismissed: true })).statusCode,
    200,
  )
  const sourceDetail = await api.inject({
    url: `/api/history/${record.correctionId}`,
    headers: { cookie: ownerSession.cookie },
  })
  assert.equal(sourceDetail.json().requests[0].id, record.requestId)
  assert.equal(
    (
      await api.inject({
        url: `/api/history/${record.correctionId}`,
        headers: { cookie: otherSession.cookie },
      })
    ).statusCode,
    404,
  )
  assert.equal(
    (await mutate('PATCH', `/results/${source.requestId}/approval`, { approved: false }))
      .statusCode,
    200,
  )
  assert.equal(
    (await mutate('PATCH', `/mistakes/${record.id}`, { dismissed: false })).statusCode,
    404,
  )

  const status = InsightsProcessingStatus.parse((await get('/analysis/status?language=en')).json())
  assert.equal(status.state, 'paused-budget')
  assert.equal(status.issues[0].failureCode, 'processing-error')
  assert.equal(status.issues[0].canRetry, true)
  const rejected = await mutate('POST', '/analysis', { language: 'en' }, otherSession.cookie)
  assert.equal(rejected.statusCode, 200)
  assert.equal(rejected.json().accepted, false)
  for (const path of ['/analysis/retry', '/analysis/retry', '/analysis', '/analysis']) {
    const accepted = await mutate('POST', path, { language: 'en' })
    assert.equal(accepted.statusCode, 202)
    assert.deepEqual(accepted.json(), {
      language: 'en',
      worker: 'paused-budget',
      accepted: true,
      scheduled: true,
    })
  }
  assert.equal(providerCalls, 0)
})

test('an inconsistent foreign pair cannot publish source text, metrics or feedback', (t) => {
  const db = open(t)
  const owner = submit(db, { tag: 'Owned', rules: [article] })
  const [record] = listMistakes(
    db,
    userId,
    InsightsMistakeQuery.parse({ language: 'en' }),
    now,
  ).items
  const foreign = submit(db, {
    tag: 'Foreign',
    original: owner.original,
    rules: [article],
    owner: 'other',
    undiscovered: true,
  })
  db.drizzle
    .update(correctionAnalyses)
    .set({ sourceRequestId: foreign.requestId })
    .where(eq(correctionAnalyses.sourceRequestId, owner.requestId))
    .run()
  assert.equal(db.insights.setMistakeDismissed(userId, record.id, true), false)
  assert.equal(db.insights.reportMistake(userId, record.id, undefined, now), false)
  assert.deepEqual(
    listMistakes(db, userId, InsightsMistakeQuery.parse({ language: 'en' }), now).items,
    [],
  )
  const overview = createAnalyticsService(db).overview(
    userId,
    { language: 'en', period: 'all' },
    now,
  )
  assert.equal(overview.coverage.total, 1)
  assert.equal(overview.coverage.remaining, 1)
  assert.equal(overview.metrics.texts, 0)
})

test('Phase 4 migration preserves populated Phase 3 history, approval and selected analysis', () => {
  const directory = mkdtempSync(join(tmpdir(), 'gramika-phase4-'))
  const path = join(directory, 'store.sqlite')
  const migrations = readMigrationFiles({ migrationsFolder: join(__dirname, '../drizzle') })
  const raw = new DatabaseSync(path)
  const correctionId = randomUUID()
  const requestId = randomUUID()
  let db: SqliteDatabase | undefined
  try {
    try {
      raw.exec('PRAGMA foreign_keys = OFF')
      raw.exec(
        'CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)',
      )
      const mark = raw.prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
      for (const migration of migrations.slice(0, 12)) {
        for (const statement of migration.sql) raw.exec(statement)
        mark.run(migration.hash, migration.folderMillis)
      }
      const date = '2026-11-25T10:00:00.000Z'
      raw
        .prepare(
          'INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)',
        )
        .run(userId, 'Migration', 'migration@example.test')
      raw.prepare('INSERT INTO analysis_settings (user_id, enabled) VALUES (?, 1)').run(userId)
      raw
        .prepare(
          `INSERT INTO corrections
        (id, created_at, last_used_at, original_text, language, user_id)
        VALUES (?, ?, ?, 'Owned text.', 'en', ?)`,
        )
        .run(correctionId, date, date, userId)
      raw
        .prepare(
          `INSERT INTO model_requests
        (id, correction_id, requested_model, mode, prompt_version, parameters_json, started_at,
         ended_at, status, corrected_text, duration_ms)
        VALUES (?, ?, 'fixture', 'strict', 'v1', '{}', ?, ?, 'succeeded', 'Owned text.', 1)`,
        )
        .run(requestId, correctionId, date, date)
      raw
        .prepare(
          `INSERT INTO analysis_submissions
        (id, user_id, language, submitted_at, representative_request_id)
        VALUES (?, ?, 'en', ?, ?)`,
        )
        .run(correctionId, userId, date, requestId)
      raw
        .prepare(
          `INSERT INTO correction_analyses
        (id, submission_id, source_request_id, status, created_at)
        VALUES (1, ?, ?, 'completed', 0)`,
        )
        .run(correctionId, requestId)
      raw.prepare('UPDATE analysis_submissions SET analysis_id = 1 WHERE id = ?').run(correctionId)
      raw.exec('PRAGMA foreign_keys = ON')
      assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), [])
    } finally {
      raw.close()
    }
    db = new SqliteDatabase(path)
    assert.equal(db.history.get(correctionId, userId)?.requests[0].analysisApproved, true)
    assert.equal(
      createAnalyticsService(db).overview(userId, { language: 'en', period: 'all' }, now).metrics
        .words,
      2,
    )
    assert.deepEqual(db.db.pragma('foreign_key_check'), [])
    assert.equal(
      db.db.prepare('SELECT count(*) AS total FROM weekly_analysis_reports').pluck().get(),
      0,
    )
    assert.equal(db.db.prepare('SELECT count(*) AS total FROM mistake_feedback').pluck().get(), 0)
  } finally {
    db?.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('Phase 5 mock responses conform to the public schemas', () => {
  const mock = JSON.parse(
    readFileSync(
      join(__dirname, '../../../docs/personal-mistake-analysis/phase-4-mock-responses.json'),
      'utf8',
    ),
  ) as Record<string, unknown>
  InsightsSettingsResponse.parse(mock.settingsDisabled)
  for (const [key, value] of Object.entries(mock))
    if (key.startsWith('status')) InsightsProcessingStatus.parse(value)
  InsightsOverview.parse(mock.overviewEmpty)
  InsightsOverview.parse(mock.overviewNormal)
  InsightsWeaknesses.parse(mock.weaknesses)
  InsightsAffected.parse(mock.affected)
  InsightsTaxonomy.parse(mock.taxonomySample)
  InsightsMistakes.parse(mock.mistakes)
  InsightsReports.parse(mock.reports)
  InsightsReport.parse(mock.report)
  HistoryDetail.parse(mock.historyDetail)
  InsightsTriggerResponse.parse(mock.accepted)
  InsightsFailure.parse(mock.unauthorized)
  InsightsFailure.parse(mock.invalid)
  InsightsFailure.parse(mock.unavailable)
})
