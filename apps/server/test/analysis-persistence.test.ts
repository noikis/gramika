import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { and, eq } from 'drizzle-orm'
import fastify from 'fastify'
import { SqliteDatabase } from '../src/database'
import { analysisAttempts, analysisScopes, correctionAnalyses } from '../src/database/schema'
import type { AnalysisScope } from '../src/database/repositories/insights-repository'
import { createAnalysisService, type AnalysisBatch, type AnalysisTransport } from '../src/insights'
import { createAnalysisScheduler } from '../src/insights/scheduler'
import { readAnalysisProcessingConfiguration } from '../src/insights/processing-config'
import { createAppResources } from '../src/app-resources'
import { createAuth } from '../src/auth'
import { parseOpenRouterAnalysisReply } from '../src/openrouter/response'
import '../src/fastify-types'

const now = Date.parse('2026-11-25T02:00:00Z')
const en: AnalysisScope = { userId: 'owner', language: 'en' }

function open(t: TestContext, path = ':memory:') {
  const database = new SqliteDatabase(path)
  t.after(() => {
    if (database.db.open) database.close()
  })
  for (const id of ['owner', 'other']) {
    database.db
      .prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)')
      .run(id, id, `${id}@example.test`)
  }
  return database
}

function save(
  db: SqliteDatabase,
  requestId: string,
  input: Partial<AnalysisScope> & {
    original: string
    corrected?: string
    day?: number
    correctionId?: string
    alternative?: boolean
    ownerless?: boolean
    mode?: 'strict' | 'gentle-rewrite'
  },
) {
  const { original, day = 12, correctionId = requestId, corrected = original } = input
  const date = `2026-11-${day}T08:00:00.000Z`
  db.corrections.beginAttempt({
    userId: input.ownerless ? undefined : (input.userId ?? en.userId),
    ids: { correctionId, requestId },
    language: input.language ?? en.language,
    originalText: original,
    modelId: 'fixture/correction',
    promptVersion: 'v1',
    parameters: {},
    startedAt: date,
    isRepeat: input.alternative,
    mode: input.mode,
  })
  db.corrections.finishAttempt(requestId, {
    status: 'succeeded',
    correctedText: corrected,
    endedAt: date,
    durationMs: 1,
    errorCode: null,
    errorMessage: null,
  })
}

function discover(db: SqliteDatabase, scope: AnalysisScope = en) {
  const row = db.drizzle
    .select()
    .from(analysisScopes)
    .where(
      and(eq(analysisScopes.userId, scope.userId), eq(analysisScopes.language, scope.language)),
    )
    .get()!
  db.drizzle.transaction(() => db.insights.discover(row, now), { behavior: 'immediate' })
}

test('settings preserve omitted preferences and record each activation interval', (t) => {
  const { analysisSettings } = open(t)
  assert.deepEqual(analysisSettings.get(en.userId), {
    enabled: false,
    includePunctuation: true,
    prioritizeRecent: true,
    weeklyReportsEnabled: false,
  })
  analysisSettings.update(en.userId, { includePunctuation: false }, now)
  analysisSettings.update(en.userId, { enabled: true }, now + 1)
  analysisSettings.update(en.userId, { enabled: true, weeklyReportsEnabled: true }, now + 2)
  analysisSettings.update(en.userId, { enabled: false }, now + 3)
  analysisSettings.update(en.userId, { enabled: true }, now + 4)
  assert.deepEqual(analysisSettings.get(en.userId), {
    enabled: true,
    includePunctuation: false,
    prioritizeRecent: true,
    weeklyReportsEnabled: true,
  })
  assert.deepEqual(analysisSettings.activations(en.userId), [
    { startedAt: now + 1, endedAt: now + 3 },
    { startedAt: now + 4, endedAt: null },
  ])
})

const fixtureEnv = {
  INSIGHTS_PROCESSING_ENABLED: 'true',
  INSIGHTS_ANALYSIS_CONFIGURATION: '{"model":"fixture/analysis","limits":{"maxItems":4}}',
  INSIGHTS_DAILY_BUDGET_USD: '0.01',
  INSIGHTS_MAX_CALL_USD: '0.001',
  INSIGHTS_RETRY_BASE_SECONDS: '1',
}
const config = readAnalysisProcessingConfiguration(fixtureEnv)!
const article = 'grammar.determiners.article'
const dayMs = 86_400_000
const changed = (db: SqliteDatabase, id: string, scope: Partial<AnalysisScope> = {}, day = 12) =>
  save(db, id, {
    ...scope,
    original: `I saw bird. Text ${id}.`,
    corrected: `I saw a bird. Text ${id}.`,
    day,
  })

type ProviderItems = { id: number; original: string; corrected: string }[]
function providerItems(body: object): ProviderItems {
  const { messages } = body as { messages: { content: string }[] }
  return JSON.parse(messages[1].content) as ProviderItems
}

function reply(items: ProviderItems, costUsd: number | null = 0.0002) {
  return {
    details: {
      returnedModel: 'fixture/analysis',
      costUsd,
      inputTokens: 10,
      outputTokens: 5,
      totalTokens: 15,
    },
    content: JSON.stringify({
      results: items.map(({ id }) => ({
        id,
        edits: [{ ruleId: article, before: '', after: 'a ' }],
      })),
    }),
  }
}

const mockTransport = (send: AnalysisTransport['send']): AnalysisTransport => ({
  send,
  close: async () => {},
})
const worker = (
  db: SqliteDatabase,
  transport: AnalysisTransport,
  clock: () => number,
  configuration = config,
) =>
  createAnalysisScheduler({
    queue: db.analysisQueue,
    analyze: createAnalysisService({ transport }),
    clock,
    configuration,
  })

async function drain(scheduler: ReturnType<typeof worker>) {
  for (let turn = 0; turn < 40; turn++) {
    if (!(await scheduler.runOnce())) return
  }
  assert.fail('Unexpected work after draining the test queue')
}

test('requires explicit provider and budget configuration and canonicalizes the engine settings', () => {
  assert.equal(readAnalysisProcessingConfiguration({}), null)
  for (const override of [
    { INSIGHTS_PROCESSING_ENABLED: 'false' },
    { INSIGHTS_MAX_CALL_USD: '0.02' },
    { INSIGHTS_MAX_CALL_USD: '0.0000001' },
    { INSIGHTS_DAILY_UTC: '24:00' },
    { INSIGHTS_ANALYSIS_CONFIGURATION: '{"model":"fixture/analysis","taxonomyVersion":999}' },
    {
      INSIGHTS_ANALYSIS_CONFIGURATION:
        '{"model":"fixture/analysis","responseFormat":"json_schema"}',
    },
  ])
    assert.equal(readAnalysisProcessingConfiguration({ ...fixtureEnv, ...override }), null)
  for (const limits of [
    { maxTaxonomyBytes: 6000 },
    { maxRequestBytes: 100 },
    { maxTotalTokens: 5000 },
  ]) {
    assert.equal(
      readAnalysisProcessingConfiguration({
        ...fixtureEnv,
        INSIGHTS_ANALYSIS_CONFIGURATION: JSON.stringify({ model: 'fixture/analysis', limits }),
      }),
      null,
    )
  }
  assert.equal(config.dailyUtcMinute, 120)
  assert.equal(config.reservedMicrosPerCall, 1000)
  assert.notEqual(
    readAnalysisProcessingConfiguration({
      ...fixtureEnv,
      INSIGHTS_CONFIGURATION_REVISION: 'rotated-credentials',
    })?.configurationKey,
    config.configurationKey,
  )
})

test('backfill starts with the newest writing dates, stores partial success and spends once per batch', async (t) => {
  const db = open(t)
  let time = now
  changed(db, 'old', en, 10)
  changed(db, 'new', en, 15)
  save(db, 'same-old', {
    original: 'I saw bird. Text old.',
    corrected: 'I saw a bird. Text old.',
    day: 18,
  })
  save(db, 'unchanged', { original: 'No changes.', day: 13 })
  changed(db, 'foreign', { userId: 'other' }, 16)
  changed(db, 'russian', { language: 'ru' }, 16)
  save(db, 'legacy', { original: 'I saw bird.', corrected: 'I saw a bird.', ownerless: true })
  save(db, 'rewrite', {
    original: 'I saw bird.',
    corrected: 'I saw a bird.',
    mode: 'gentle-rewrite',
  })
  db.corrections.beginAttempt({
    userId: en.userId,
    language: en.language,
    ids: { correctionId: 'failure', requestId: 'failure' },
    originalText: 'I saw bird.',
    modelId: 'fixture/correction',
    promptVersion: 'v1',
    parameters: {},
    startedAt: new Date(now).toISOString(),
  })
  db.corrections.finishAttempt('failure', {
    status: 'failed',
    correctedText: null,
    endedAt: new Date(now).toISOString(),
    durationMs: 1,
    errorCode: 'FAILED',
    errorMessage: 'Synthetic failure',
  })
  db.insights.setApproval(en.userId, 'russian', false, now)
  const sent: string[][] = []
  const scheduler = worker(
    db,
    mockTransport(async (body) => {
      assert.equal(db.db.inTransaction, false)
      const items = providerItems(body)
      sent.push(items.map(({ original }) => original))
      return reply(sent.length === 1 ? items.slice(0, 1) : items)
    }),
    () => time,
  )
  assert.equal(db.analysisQueue.requestManual(en), false)
  await drain(scheduler)
  assert.equal(sent.length, 0)
  db.analysisSettings.update(en.userId, { enabled: true }, time)
  assert.equal(db.analysisQueue.requestManual(en), true)
  assert.equal(db.analysisQueue.requestManual(en), true)
  await drain(scheduler)
  assert.deepEqual(sent, [['I saw bird. Text new.', 'I saw bird. Text old.']])
  assert.deepEqual(db.analysisQueue.progress(en, time, config), {
    state: 'ready',
    total: 3,
    completed: 2,
    processing: 0,
    pending: 1,
    retryPending: 1,
    failed: 0,
  })
  assert.deepEqual(db.analysisQueue.spending(time), {
    chargedMicros: 200,
    unknownCosts: 0,
    calls: 1,
  })
  assert.deepEqual(db.insights.processingIssues(en), [
    {
      requestId: 'old',
      correctionId: 'old',
      status: 'retry-pending',
      failureCode: 'missing-result',
      retryAt: now + 1000,
      canRetry: 0,
    },
  ])
  time += 999
  await drain(scheduler)
  assert.equal(sent.length, 1)
  time += 1
  await drain(scheduler)
  assert.deepEqual(sent[1], ['I saw bird. Text old.'])
  const [old, unchanged, latest] = db.insights.completedObservations(en)
  assert.equal(unchanged.mistakes.length, 0)
  assert.equal(latest.mistakes[0].spans[0].original.start, 6)
  assert.equal(db.insights.setMistakeDismissed('other', old.mistakes[0].id, true), false)
  assert.equal(db.insights.setMistakeDismissed(en.userId, old.mistakes[0].id, true), true)
  assert.equal(db.insights.setApproval(en.userId, 'old', false, now), true)
  assert.equal(db.insights.completedObservations(en)[0].requestId, 'same-old')
  assert.equal(db.insights.completedObservations(en)[0].mistakes.length, 0)
  assert.equal(db.insights.setMistakeDismissed(en.userId, old.mistakes[0].id, false), true)
  assert.equal(db.insights.completedObservations(en)[0].mistakes[0].id, old.mistakes[0].id)
  await drain(scheduler)
  assert.equal(sent.length, 2)
})

test('manual batches run first without starving daily work and keep languages in separate calls', async (t) => {
  const db = open(t)
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  db.analysisSettings.update('other', { enabled: true }, now)
  for (let index = 0; index < 5; index++) changed(db, `manual-${index}`, en, 10 + index)
  changed(db, 'scheduled', { userId: 'other' }, 16)
  changed(db, 'separate-language', { language: 'ru' }, 16)
  db.analysisQueue.requestManual(en)
  const sent: string[] = []
  const scheduler = worker(
    db,
    mockTransport(async (body) => {
      const items = providerItems(body)
      assert.equal(items.length, 1)
      sent.push(items[0].original)
      return reply(items)
    }),
    () => now,
    { ...config, engine: { ...config.engine, limits: { maxItems: 1 } } },
  )
  await drain(scheduler)
  assert.deepEqual(
    sent.slice(0, 3),
    [4, 3, 2].map((index) => `I saw bird. Text manual-${index}.`),
  )
  assert.ok(
    sent.findIndex((text) => text.includes('scheduled')) <
      sent.findIndex((text) => text.includes('manual-0')),
  )
  assert.equal(sent.filter((text) => text.includes('separate-language')).length, 1)
})

test('historical discovery advances in bounded pages without moving a recent duplicate into a newer writing date', async (t) => {
  const db = open(t)
  changed(db, 'old', en, 10)
  changed(db, 'newer', en, 11)
  save(db, 'recent-duplicate', {
    original: 'I saw bird. Text old.',
    corrected: 'I saw a bird. Text old.',
    day: 18,
  })
  for (let index = 0; index < 70; index++) {
    save(db, `unchanged-${index}`, { original: `Unchanged text ${index}.`, day: 15 })
  }
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  const calls: string[][] = []
  const scheduler = worker(
    db,
    mockTransport(async (body) => {
      const items = providerItems(body)
      calls.push(items.map(({ original }) => original))
      return reply(items)
    }),
    () => now,
  )
  assert.equal(await scheduler.runOnce(), true)
  assert.ok(db.insights.progress(en).completed > 0 && db.insights.progress(en).completed < 70)
  assert.deepEqual(calls, [])
  await drain(scheduler)
  assert.equal(db.insights.progress(en).completed, 72)
  assert.deepEqual(calls, [['I saw bird. Text newer.', 'I saw bird. Text old.']])
  assert.equal(db.insights.completedObservations(en)[0].submittedAt, '2026-11-10T08:00:00.000Z')
})

test('budget holds unknown charges, carries manual work to reset, and excludes local completions', async (t) => {
  const db = open(t)
  let time = now
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  changed(db, 'first', en, 15)
  changed(db, 'second', en, 14)
  save(db, 'unchanged', { original: 'Both sides match.' })
  const limited = {
    ...config,
    dailyBudgetMicros: 1000,
    engine: { ...config.engine, limits: { maxItems: 1 } },
  }
  const sent: string[] = []
  const scheduler = worker(
    db,
    mockTransport(async (body) => {
      const items = providerItems(body)
      sent.push(items[0].original)
      return reply(items, sent.length === 1 ? null : 0.0002)
    }),
    () => time,
    limited,
  )
  await drain(scheduler)
  assert.equal(sent.length, 1)
  assert.equal(db.analysisQueue.progress(en, time, limited).state, 'paused-budget')
  assert.equal(db.insights.progress(en).completed, 2)
  assert.deepEqual(db.analysisQueue.spending(time), {
    chargedMicros: 1000,
    unknownCosts: 1,
    calls: 1,
  })
  db.analysisQueue.requestManual(en)
  db.analysisQueue.requestManual(en)
  await drain(scheduler)
  assert.equal(sent.length, 1)
  time += dayMs
  await drain(scheduler)
  assert.equal(sent.length, 2)
  assert.equal(db.insights.progress(en).completed, 3)
})

test('transient retries back off, exhaust and allow only bounded manual recovery', async (t) => {
  const db = open(t)
  let time = now
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  changed(db, 'transient')
  let calls = 0
  const scheduler = worker(
    db,
    mockTransport(async () => {
      calls++
      return {
        details: { costUsd: 0.0001 },
        error: { kind: 'retryable', code: 'provider-capacity' },
      }
    }),
    () => time,
  )
  for (const [advance, total] of [
    [0, 1],
    [999, 1],
    [1, 2],
    [1999, 2],
    [1, 3],
  ]) {
    time += advance
    await drain(scheduler)
    assert.equal(calls, total)
  }
  assert.equal(db.insights.progress(en).failed, 1)
  for (let repeat = 0; repeat < 3; repeat++) {
    assert.equal(db.analysisQueue.requestManual(en), true)
    await drain(scheduler)
    assert.equal(calls, 4)
  }
  assert.equal(db.drizzle.select().from(correctionAnalyses).get()?.manualRetries, 1)
  assert.deepEqual(db.analysisQueue.spending(time), {
    chargedMicros: 400,
    unknownCosts: 0,
    calls: 4,
  })
})

test('HTTP 413 fails the affected batch and leaves other work eligible', async (t) => {
  const db = open(t)
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  changed(db, 'rejected', en, 15)
  changed(db, 'unrelated', en, 14)
  const singleItem = { ...config, engine: { ...config.engine, limits: { maxItems: 1 } } }
  let calls = 0
  await drain(
    worker(
      db,
      mockTransport(async (body) => {
        calls++
        return calls === 1
          ? parseOpenRouterAnalysisReply({ status: 413, data: {} })
          : reply(providerItems(body))
      }),
      () => now,
      singleItem,
    ),
  )
  assert.equal(calls, 2)
  assert.equal(db.analysisQueue.progress(en, now, singleItem).state, 'ready')
  assert.equal(db.insights.processingIssues(en)[0].failureCode, 'oversize')
  assert.equal(db.insights.completedObservations(en)[0].requestId, 'unrelated')
})

for (const manual of [false, true]) {
  test(`stale plans cannot bypass the ${manual ? 'manual retry allowance' : 'retry deadline'}`, async (t) => {
    const db = open(t)
    let time = now
    const policy = { ...config, maxAttempts: manual ? 1 : 3 }
    db.analysisSettings.update(en.userId, { enabled: true }, time)
    changed(db, 'retry')
    const scheduler = worker(
      db,
      mockTransport(async () => ({
        details: { costUsd: 0 },
        error: { kind: 'retryable', code: 'provider-capacity' },
      })),
      () => time,
      policy,
    )
    await drain(scheduler)
    time += policy.retryBaseMs
    if (manual) db.analysisQueue.requestManual(en)
    const stale = db.analysisQueue.plan(time, policy, 1)
    if (stale.status !== 'planned') assert.fail('Expected a retry plan')
    assert.equal(await scheduler.runOnce(), true)
    assert.equal(db.analysisQueue.spending(time).calls, 2)
    assert.equal(db.analysisQueue.claim(stale.candidates, time, time + 100, policy), null)
    const job = db.drizzle.select().from(correctionAnalyses).get()!
    if (manual) assert.equal(job.manualRetries, 1)
    else assert.ok(job.retryAt! > time)
  })
}

test('lowering the automatic attempt limit invalidates queued retries and existing claims', async (t) => {
  const db = open(t)
  let time = now
  db.analysisSettings.update(en.userId, { enabled: true }, time)
  changed(db, 'retry')
  const transient = mockTransport(async () => ({
    details: { costUsd: 0.0001 },
    error: { kind: 'retryable', code: 'provider-capacity' },
  }))
  await drain(worker(db, transient, () => time))
  assert.equal(db.insights.progress(en).retryPending, 1)

  time += config.retryBaseMs
  const stale = db.analysisQueue.plan(time, config, 1)
  if (stale.status !== 'planned') assert.fail('Expected a retry plan')
  const lowered = { ...config, maxAttempts: 1, manualRetries: 0 }
  assert.equal(db.analysisQueue.claim(stale.candidates, time, time + 100, lowered), null)
  const claim = db.analysisQueue.claim(stale.candidates, time, time + 100, config)
  assert.ok(claim)
  assert.deepEqual(db.analysisQueue.dispatch(claim, time, lowered), [])
  await drain(
    worker(
      db,
      mockTransport(async () => assert.fail('Retry exceeded current cap')),
      () => time,
      lowered,
    ),
  )

  assert.equal(db.insights.progress(en).retryPending, 0)
  assert.equal(db.insights.progress(en).failed, 1)
  assert.equal(db.insights.processingIssues(en)[0].retryAt, null)
  assert.equal(db.analysisQueue.spending(time).calls, 1)
})

test('configuration repair resumes rejected jobs at the attempt cap and retains their charges', async (t) => {
  const db = open(t)
  let time = now
  const capped = { ...config, maxAttempts: 1, manualRetries: 0 }
  db.analysisSettings.update(en.userId, { enabled: true }, time)
  changed(db, 'rejected')
  changed(db, 'legacy')
  const oldWorker = worker(
    db,
    mockTransport(async () => ({
      details: { costUsd: 0.0002 },
      error: { kind: 'permanent', code: 'provider-rejected' },
    })),
    () => time,
    capped,
  )
  await drain(oldWorker)
  assert.equal(db.insights.progress(en).retryPending, 2)
  assert.equal(db.analysisQueue.progress(en, time, capped).state, 'paused-configuration')
  assert.equal(db.analysisQueue.requestRetry(en, time, capped), false)
  time += capped.retryBaseMs
  await drain(oldWorker)
  assert.equal(db.analysisQueue.spending(time).calls, 1)

  // Databases used with the previous worker can already have terminal configuration failures.
  db.drizzle
    .update(correctionAnalyses)
    .set({ status: 'failed', retryAt: null })
    .where(eq(correctionAnalyses.sourceRequestId, 'legacy'))
    .run()
  await drain(
    worker(
      db,
      mockTransport(async (body) => reply(providerItems(body))),
      () => time,
      { ...capped, configurationKey: 'fixture-corrected-revision' },
    ),
  )
  assert.equal(db.insights.progress(en).completed, 2)
  assert.ok(
    db.drizzle
      .select()
      .from(correctionAnalyses)
      .all()
      .every((job) => job.manualRetries === 0),
  )
  assert.deepEqual(db.analysisQueue.spending(time), {
    chargedMicros: 400,
    unknownCosts: 0,
    calls: 2,
  })
})

test('oversize fails locally and a rejected provider configuration pauses until it is corrected', async (t) => {
  const db = open(t)
  let time = now
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  changed(db, 'changed')
  save(db, 'large', { original: 'Short input.', corrected: 'x'.repeat(10_001), day: 15 })
  const rejected = worker(
    db,
    mockTransport(async () => ({
      details: { costUsd: null },
      error: { kind: 'permanent', code: 'provider-rejected' },
    })),
    () => time,
  )
  await drain(rejected)
  assert.equal(db.analysisQueue.spending(time).calls, 1)
  assert.equal(db.analysisQueue.progress(en, time, config).state, 'paused-configuration')
  assert.equal(db.insights.processingIssues(en)[0].failureCode, 'oversize')
  time += dayMs
  db.analysisQueue.requestManual(en)
  await drain(rejected)
  assert.equal(db.analysisQueue.spending(time).calls, 0)
  const corrected = worker(
    db,
    mockTransport(async (body) => reply(providerItems(body))),
    () => time,
    {
      ...config,
      configurationKey: 'fixture-updated-revision',
    },
  )
  await drain(corrected)
  assert.equal(db.insights.progress(en).completed, 1)
  assert.equal(db.insights.progress(en).failed, 1)
})

test('active processing is single-flight and commits reusable results without publishing ineligible sources', async (t) => {
  const db = open(t)
  let time = now
  for (const id of ['dismissed', 'deleted', 'disabled']) changed(db, id)
  db.analysisSettings.update(en.userId, { enabled: true }, time)
  const sent = Promise.withResolvers<ProviderItems>()
  const response = Promise.withResolvers<ReturnType<typeof reply>>()
  let calls = 0
  const scheduler = worker(
    db,
    mockTransport(async (body) => {
      calls++
      sent.resolve(providerItems(body))
      return response.promise
    }),
    () => time,
  )
  const running = scheduler.runOnce()
  const items = await sent.promise
  assert.equal(items.length, 3)
  assert.equal(db.insights.progress(en).processing, 3)
  assert.equal(db.analysisQueue.requestManual(en), true)
  assert.equal(scheduler.runOnce(), running)
  const competitor = worker(
    db,
    mockTransport(async () => assert.fail('Simultaneous call')),
    () => time,
  )
  assert.equal(await competitor.runOnce(), false)
  assert.equal(db.insights.setApproval(en.userId, 'dismissed', false, ++time), true)
  assert.equal(db.history.softDelete('deleted', en.userId), true)
  db.analysisSettings.update(en.userId, { enabled: false }, ++time)
  assert.equal(db.analysisQueue.requestManual(en), false)
  response.resolve(reply(items))
  assert.equal(await running, true)
  assert.deepEqual(
    db.insights.completedObservations(en).map(({ requestId }) => requestId),
    ['disabled'],
  )
  assert.equal(db.insights.progress(en).total, 1)
  assert.equal(
    db.drizzle
      .select()
      .from(correctionAnalyses)
      .where(eq(correctionAnalyses.status, 'completed'))
      .all().length,
    3,
  )
  assert.equal(db.analysisQueue.spending(time).calls, 1)
  db.analysisSettings.update(en.userId, { enabled: true }, ++time)
  assert.deepEqual(
    db.insights.completedObservations(en).map(({ requestId }) => requestId),
    ['disabled'],
  )
  assert.equal(db.insights.setApproval(en.userId, 'dismissed', true, ++time), true)
  assert.deepEqual(
    db.insights.completedObservations(en).map(({ requestId }) => requestId),
    ['disabled', 'dismissed'],
  )
  await drain(scheduler)
  assert.equal(calls, 1)
})

test('restart recovers a dispatched lease, settles a stale charge and preserves the newer result', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gramika-insights-'))
  const path = join(directory, 'store.sqlite')
  const initial = open(t, path)
  try {
    initial.analysisSettings.update(en.userId, { enabled: true }, now)
    changed(initial, 'work')
    const plan = initial.analysisQueue.plan(now, config, 4)
    assert.equal(plan.status, 'planned')
    if (plan.status !== 'planned') assert.fail('No pending work')
    const preDispatch = initial.analysisQueue.claim(plan.candidates, now, now + 100, config)!
    initial.analysisSettings.update(en.userId, { enabled: false }, now + 1)
    assert.deepEqual(initial.analysisQueue.dispatch(preDispatch, now + 1, config), [])
    assert.equal(initial.analysisQueue.spending(now + 1).calls, 0)
    initial.analysisSettings.update(en.userId, { enabled: true }, now + 2)
    const claim = initial.analysisQueue.claim(plan.candidates, now + 2, now + 100, config)!
    const [item] = initial.analysisQueue.dispatch(claim, now + 12, config)
    assert.equal(item.requestId, 'work')
    assert.equal(initial.analysisQueue.spending(now + 2).unknownCosts, 1)
    initial.close()

    const reopened = new SqliteDatabase(path)
    try {
      let time = now + 109
      let calls = 0
      const analyze = createAnalysisService({
        transport: mockTransport(async (body) => {
          calls++
          return reply(providerItems(body))
        }),
      })
      const scheduler = createAnalysisScheduler({
        queue: reopened.analysisQueue,
        analyze,
        configuration: config,
        clock: () => time,
      })
      assert.equal(await scheduler.runOnce(), false)
      time += 1
      await drain(scheduler)
      assert.equal(reopened.insights.processingIssues(en)[0].failureCode, 'interrupted')
      assert.equal(calls, 0)
      time += 1000
      await drain(scheduler)
      assert.equal(calls, 1)
      assert.equal(reopened.insights.progress(en).completed, 1)
      const [observation] = reopened.insights.completedObservations(en)
      const stale: AnalysisBatch = {
        results: [{ requestId: item.requestId, status: 'succeeded', mistakes: [] }],
        call: {
          analysisVersion: 'analysis-v1',
          promptVersion: 'v1',
          taxonomyVersion: 1,
          durationMs: 1,
          requestedModel: config.engine.model,
          requestBytes: 1,
          estimatedInputTokens: 1,
          itemCount: 1,
          details: { costUsd: 0.0003 },
          validation: 'valid',
          unknownResultIds: 0,
          unidentifiableResults: 0,
        },
      }
      assert.equal(reopened.analysisQueue.finish(claim, stale, time + 1, config), false)
      assert.equal(reopened.analysisQueue.finish(claim, stale, time + 2, config), false)
      assert.deepEqual(reopened.insights.completedObservations(en), [observation])
      assert.deepEqual(reopened.analysisQueue.spending(time), {
        chargedMicros: 500,
        unknownCosts: 0,
        calls: 2,
      })
      assert.deepEqual(reopened.db.pragma('foreign_key_check'), [])
    } finally {
      reopened.close()
    }
  } finally {
    if (initial.db.open) initial.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('the most recent missed daily slot catches up only once across a reopen', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gramika-insights-daily-'))
  const path = join(directory, 'store.sqlite')
  const initial = open(t, path)
  try {
    let time = now + 4 * 3_600_000
    initial.analysisSettings.update(en.userId, { enabled: true }, time)
    changed(initial, 'first')
    let calls = 0
    const transport = mockTransport(async (body) => {
      calls++
      return reply(providerItems(body))
    })
    await drain(worker(initial, transport, () => time))
    assert.equal(calls, 1)
    changed(initial, 'new-work')
    initial.close()
    const reopened = new SqliteDatabase(path)
    try {
      const scheduler = worker(reopened, transport, () => time)
      await drain(scheduler)
      assert.equal(calls, 1)
      time = now + dayMs
      await drain(scheduler)
      assert.equal(calls, 2)
    } finally {
      reopened.close()
    }
  } finally {
    if (initial.db.open) initial.close()
    rmSync(directory, { recursive: true, force: true })
  }
})

test('a storage failure rolls back the batch commit and a repeated completion is idempotent', async (t) => {
  const db = open(t)
  changed(db, 'first')
  changed(db, 'second')
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  const plan = db.analysisQueue.plan(now, config, 4)
  if (plan.status !== 'planned') assert.fail('No pending work')
  const attempt = db.analysisQueue.claim(plan.candidates, now, now + 10_000, config)!
  const items = db.analysisQueue.dispatch(attempt, now, config)
  const analyze = createAnalysisService({
    transport: mockTransport(async (body) => reply(providerItems(body))),
  })
  const result = await analyze(
    items.map(({ requestId, originalText, correctedText, userId, language }) => ({
      requestId,
      originalText,
      correctedText,
      userId,
      language,
    })),
    config.engine,
  )
  const secondAnalysis = items[1].analysisId
  db.db.exec(`CREATE TEMP TRIGGER fail_analysis_commit BEFORE INSERT ON mistakes
    WHEN new.analysis_id = ${secondAnalysis}
    BEGIN SELECT RAISE(ABORT, 'fixture commit failure'); END;`)
  assert.throws(() => db.analysisQueue.finish(attempt, result, now + 1, config))
  assert.equal(db.insights.progress(en).processing, 2)
  assert.equal(db.db.prepare('SELECT count(*) FROM mistakes').pluck().get(), 0)
  assert.deepEqual(db.analysisQueue.spending(now), {
    chargedMicros: 1000,
    unknownCosts: 1,
    calls: 1,
  })
  db.db.exec('DROP TRIGGER fail_analysis_commit')
  assert.equal(db.analysisQueue.finish(attempt, result, now + 1, config), true)
  assert.equal(db.analysisQueue.finish(attempt, result, now + 2, config), false)
  assert.equal(db.insights.progress(en).completed, 2)
  assert.equal(db.db.prepare('SELECT count(*) FROM mistakes').pluck().get(), 2)
  assert.deepEqual(db.analysisQueue.spending(now), {
    chargedMicros: 200,
    unknownCosts: 0,
    calls: 1,
  })
})

test('Fastify starts only injected processing in tests and aborts it before closing resources', async (t) => {
  const database = open(t)
  changed(database, 'shutdown')
  database.analysisSettings.update(en.userId, { enabled: true }, now)
  const app = fastify()
  const contacted = Promise.withResolvers<AbortSignal>()
  let closed = false
  const resources = createAppResources(app, {
    database,
    environment: { NODE_ENV: 'test' },
    analysis: {
      configuration: config,
      clock: () => now,
      transport: {
        send(_body, signal) {
          contacted.resolve(signal)
          return new Promise(() => {})
        },
        async close() {
          assert.equal(database.db.open, true)
          assert.equal(database.insights.processingIssues(en)[0].failureCode, 'aborted')
          assert.equal(database.analysisQueue.spending(now).unknownCosts, 1)
          closed = true
        },
      },
    },
  })
  assert.equal(resources.analysisProcessing?.progress(en).state, 'ready')
  await app.ready()
  // Keep the mock process alive while its first unref'd worker timer fires.
  const keepAlive = setTimeout(() => contacted.reject(new Error('Worker did not start')), 2000)
  try {
    const signal = await contacted.promise
    assert.equal(signal.aborted, false)
    await app.close()
    assert.equal(signal.aborted, true)
    assert.equal(closed, true)
    assert.equal(database.db.open, false)
  } finally {
    clearTimeout(keepAlive)
    if (database.db.open) await app.close()
  }

  const noInjection = open(t)
  noInjection.analysisSettings.update(en.userId, { enabled: true }, now)
  const offline = fastify()
  const offlineResources = createAppResources(offline, {
    database: noInjection,
    environment: { ...fixtureEnv, NODE_ENV: 'test' },
  })
  try {
    await offline.ready()
    assert.equal(offlineResources.analysisProcessing?.progress(en).state, 'paused-configuration')
    assert.equal(noInjection.drizzle.select().from(analysisAttempts).all().length, 0)
  } finally {
    await offline.close()
  }
})

test('authenticated Better Auth account deletion removes personal analysis and legacy history atomically', async (t) => {
  const db = open(t)
  const baseURL = 'http://127.0.0.1:9321'
  const auth = createAuth(db, {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_SECRET: 'fictional-test-only-account-deletion-secret',
    GOOGLE_CLIENT_ID: 'synthetic-id',
    GOOGLE_CLIENT_SECRET: 'synthetic-secret',
  })
  function authRequest(path: string, body: object, cookie?: string) {
    return auth.handler(
      new Request(new URL(`/api/auth/${path}`, baseURL), {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: baseURL,
          ...(cookie ? { cookie } : {}),
        },
        body: JSON.stringify(body),
      }),
    )
  }
  const password = 'Synthetic Test Password 1'
  const signup = await authRequest('sign-up/email', {
    name: 'Delete fixture',
    email: 'delete@example.test',
    password,
  })
  assert.equal(signup.status, 200, await signup.clone().text())
  const {
    user: { id: userId },
  } = (await signup.json()) as { user: { id: string } }
  const cookie = signup.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .join('; ')
  const scope = { ...en, userId }
  const unrelated = '2b342491-b711-46fd-822f-a5e0d9e8a34c'
  db.analysisSettings.update(userId, { enabled: true }, now)
  changed(db, 'owned-deletion', scope)
  changed(db, unrelated, en)
  db.db.exec(`INSERT INTO explanations
    (request_id, original_start, original_end, corrected_start, corrected_end, explanation)
    VALUES ('owned-deletion', 0, 1, 0, 1, 'Synthetic explanation')`)
  db.db.exec(
    `INSERT INTO explanation_attempts VALUES ('synthetic-attempt', 'owned-deletion', '{}')`,
  )
  await drain(
    worker(
      db,
      mockTransport(async (body) => reply(providerItems(body))),
      () => now,
    ),
  )
  assert.equal(db.insights.completedObservations(scope)[0].mistakes.length, 1)
  const unauthorized = await authRequest('delete-user', { password })
  assert.equal(unauthorized.status, 401)
  assert.equal(db.insights.progress(scope).completed, 1)

  changed(db, 'owned-in-flight', scope)
  db.analysisQueue.requestManual(scope)
  const sent = Promise.withResolvers<ProviderItems>()
  const replyAfterDelete = Promise.withResolvers<ReturnType<typeof reply>>()
  const pendingWorker = worker(
    db,
    mockTransport(async (body) => {
      sent.resolve(providerItems(body))
      return replyAfterDelete.promise
    }),
    () => now,
  )
  const processing = pendingWorker.runOnce()
  const items = await sent.promise
  const deleted = await authRequest('delete-user', { password }, cookie)
  assert.equal(deleted.status, 200, await deleted.clone().text())
  replyAfterDelete.resolve(reply(items))
  assert.equal(await processing, true)
  for (const table of [
    'analysis_settings',
    'analysis_activations',
    'analysis_scopes',
    'analysis_submissions',
    'correction_analyses',
    'mistakes',
    'analysis_attempt_items',
    'explanation_attempts',
    'explanations',
  ]) {
    assert.equal(db.db.prepare(`SELECT count(*) AS total FROM ${table}`).pluck().get(), 0, table)
  }
  assert.equal(db.db.prepare('SELECT count(*) FROM user WHERE id = ?').pluck().get(userId), 0)
  assert.equal(
    db.db.prepare('SELECT count(*) FROM session WHERE user_id = ?').pluck().get(userId),
    0,
  )
  assert.equal(db.history.get('owned-deletion', userId), null)
  assert.ok(db.history.get(unrelated, en.userId))
  assert.deepEqual(db.analysisQueue.spending(now), {
    chargedMicros: 400,
    unknownCosts: 0,
    calls: 2,
  })
  assert.deepEqual(db.db.pragma('foreign_key_check'), [])
})

test('normalization deduplicates only outer whitespace and line endings within each owner and language', (t) => {
  const db = open(t)
  save(db, 'exact', { original: '  A\r\nB.\u00a0', day: 10 })
  save(db, 'duplicate', { original: 'A\nB.', day: 15 })
  save(db, 'lone-cr', { original: '\ufeffA\rB.' })
  save(db, 'case', { original: 'a\nB.' })
  save(db, 'space', { original: 'A \nB.' })
  save(db, 'punctuation', { original: 'A\nB!' })
  save(db, 'other-owner', { original: 'A\nB.', userId: 'other' })
  save(db, 'other-language', { original: 'A\nB.', language: 'ru' })
  save(db, 'legacy', { original: 'Userless.', ownerless: true })
  save(db, 'rewrite', { original: 'Rewrite.', mode: 'gentle-rewrite' })
  assert.equal(db.insights.progress(en).total, 4)
  assert.deepEqual(db.insights.completedObservations(en), [])
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  discover(db)
  const observations = db.insights.completedObservations(en)
  assert.equal(observations.length, 4)
  assert.deepEqual(observations[0], {
    analysisId: observations[0].analysisId,
    correctionId: 'exact',
    submissionId: 'exact',
    requestId: 'exact',
    userId: en.userId,
    language: en.language,
    submittedAt: '2026-11-10T08:00:00.000Z',
    originalText: '  A\r\nB.\u00a0',
    correctedText: '  A\r\nB.\u00a0',
    taxonomyVersion: null,
    mistakes: [],
  })
  assert.deepEqual(db.insights.completedObservations({ userId: 'other', language: 'en' }), [])
  assert.deepEqual(db.insights.completedObservations({ userId: en.userId, language: 'ru' }), [])
  assert.equal(db.insights.getApproval(en.userId, 'rewrite'), null)
  assert.equal(db.insights.getApproval(en.userId, 'legacy'), null)
  assert.equal(db.insights.setApproval('other', 'exact', false, now), false)
  assert.deepEqual(db.db.pragma('foreign_key_check'), [])
})

test('sticky representatives keep stable dates and reuse exact pairs across deletion and restoration', (t) => {
  const db = open(t)
  save(db, 'first', { original: 'A text.', day: 10 })
  save(db, 'different', {
    original: 'A text.',
    corrected: 'A short text.',
    correctionId: 'first',
    alternative: true,
    day: 11,
  })
  save(db, 'second', { original: 'A text.', day: 15 })
  save(db, 'normalized-only', { original: ' A text.', day: 18 })
  db.analysisSettings.update(en.userId, { enabled: true }, now)
  discover(db)
  const [first] = db.insights.completedObservations(en)
  assert.equal(first.requestId, 'first')
  assert.equal(db.insights.setApproval(en.userId, 'first', false, now), true)
  assert.equal(db.insights.completedObservations(en)[0].requestId, 'second')
  assert.equal(db.insights.setApproval(en.userId, 'first', true, now), true)
  assert.equal(db.insights.completedObservations(en)[0].requestId, 'second')
  assert.equal(db.history.softDelete('first', en.userId), true)
  const [second] = db.insights.completedObservations(en)
  assert.equal(second.analysisId, first.analysisId)
  assert.equal(second.submittedAt, first.submittedAt)
  assert.equal(db.history.softDelete('second', en.userId), true)
  const [normalized] = db.insights.completedObservations(en)
  assert.equal(normalized.requestId, 'normalized-only')
  assert.notEqual(normalized.analysisId, first.analysisId)
  assert.equal(normalized.submittedAt, first.submittedAt)
  db.analysisSettings.update(en.userId, { enabled: false }, now + 1)
  assert.deepEqual(db.insights.completedObservations(en), [normalized])
  assert.equal(db.insights.progress(en).completed, 1)
  db.analysisSettings.update(en.userId, { enabled: true }, now + 2)
  assert.equal(db.insights.completedObservations(en)[0].analysisId, normalized.analysisId)
})
