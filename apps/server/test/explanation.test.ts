import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { readMigrationFiles } from 'drizzle-orm/migrator'
import {
  DEFAULT_MODEL_ID,
  MODELS,
  ExplanationInput,
  ExpressionExplanationInput,
  type CorrectionMode,
} from '@gramota/contracts'
import { explanationSelection } from '@gramota/contracts/text-diff'
import { diffText } from '@gramota/text-diff'
import { SqliteDatabase } from '../src/database'
import { migrateDatabase } from '../src/database/migrations'
import { CorrectionError, type CorrectionTransport } from '../src/correction'
import { createExplanationService } from '../src/explanation'
import {
  CHANGE_EXPLANATION_CORE_PROMPT,
  STRICT_CHANGE_EXPLANATION_INSTRUCTIONS,
  REWRITE_CHANGE_EXPLANATION_INSTRUCTIONS,
  REWRITE_CHANGE_EXPLANATION_PROMPT,
  REWRITE_CHANGE_EXPLANATION_PROMPT_VERSION,
  STRICT_CHANGE_EXPLANATION_PROMPT,
  STRICT_CHANGE_EXPLANATION_PROMPT_VERSION,
  EXPRESSION_EXPLANATION_PROMPT,
  EXPRESSION_EXPLANATION_PROMPT_VERSION,
} from '../src/explanation/prompts'
import application from '../src/app'
import { mockOpenRouterTransport } from './mock-transport'
import { fixtures as diffFixtures } from './fixtures/text-diff-fixtures'

const at = '2026-10-21T00:00:00.000Z'
const answer = 'Слово «помощь» пишется с мягким знаком на конце.'
function seed(
  db: SqliteDatabase,
  modelId = DEFAULT_MODEL_ID as string,
  mode: CorrectionMode = 'strict',
  originalText = 'Нужна помощ. Нужна помощ.',
  correctedText = 'Нужна помощь. Нужна помощь.',
) {
  const ids = { correctionId: randomUUID(), requestId: randomUUID() }
  db.corrections.beginAttempt({
    language: 'ru',
    ids,
    originalText,
    modelId,
    mode,
    promptVersion: mode === 'strict' ? 'strict-v3' : 'rewrite-v1',
    parameters: {},
    startedAt: at,
  })
  db.corrections.finishAttempt(ids.requestId, {
    status: 'succeeded',
    correctedText,
    endedAt: at,
    durationMs: 1,
    errorCode: null,
    errorMessage: null,
    costUsd: 0.01,
  })
  return {
    ...ids,
    selection: explanationSelection(ids.requestId, diffText(originalText, correctedText).groups[0]),
  }
}
function transport(
  send: CorrectionTransport['send'] = async () => ({
    correctedText: answer,
    errorCode: null,
    details: {},
  }),
): CorrectionTransport {
  return { send, async close() {} }
}
function service(db: SqliteDatabase, send?: CorrectionTransport['send']) {
  return createExplanationService({
    repository: db.explanations,
    transport: transport(send),
    isAvailable: true,
  })
}
function hasCode(code: string) {
  return (error: unknown) => error instanceof CorrectionError && error.code === code
}

test('expression explanations use edited selection context and persist independently', async (t) => {
  const db = new SqliteDatabase(':memory:')
  t.after(() => db.close())
  const { requestId } = seed(
    db,
    DEFAULT_MODEL_ID as string,
    'strict',
    'Нужна помощь.',
    'Нужна помощь!',
  )
  const selection = ExpressionExplanationInput.parse({
    version: 3,
    requestId,
    kind: 'expression',
    mode: 'strict',
    source: 'edited',
    correctedRange: { start: 6, end: 12 },
    value: 'помощь',
  })
  let calls = 0
  const explain = service(db, async (body) => {
    calls++
    const request = body as { messages: { content: string }[] }
    assert.equal(request.messages[0].content, EXPRESSION_EXPLANATION_PROMPT)
    const input = JSON.parse(request.messages[1].content)
    assert.equal(input.selectedExpression.source, 'edited')
    assert.equal(input.selectedExpression.value, 'помощь')
    assert.equal(input.editedText, 'Нужна помощь!')
    assert.equal(input.originalText, undefined)
    return { correctedText: answer, errorCode: null, details: { costUsd: 0.2 } }
  })
  assert.equal(EXPRESSION_EXPLANATION_PROMPT_VERSION, 'expression-explain-v1')
  assert.deepEqual(await explain.lookup(selection), { result: null })
  const result = await explain.explain(selection)
  assert.equal(result.explanation, answer)
  assert.equal(calls, 1)
  assert.deepEqual(await explain.lookup(selection), { result })
  const recorded = db.explanations.metrics(requestId).attempts[0]?.selection
  assert.equal(recorded && 'kind' in recorded ? recorded.kind : undefined, 'expression')

  await assert.rejects(explain.explain({ ...selection, value: 'другая' }), hasCode('INVALID_INPUT'))
  assert.equal(calls, 1)
})

test('expression explanations use original selection context and a distinct identity', async (t) => {
  const db = new SqliteDatabase(':memory:')
  t.after(() => db.close())
  const { requestId } = seed(
    db,
    DEFAULT_MODEL_ID as string,
    'strict',
    'Нужна помощь.',
    'Нужна помощь!',
  )
  const selection = ExpressionExplanationInput.parse({
    version: 3,
    requestId,
    kind: 'expression',
    mode: 'strict',
    source: 'original',
    originalRange: { start: 6, end: 12 },
    value: 'помощь',
  })
  let calls = 0
  const explain = service(db, async (body) => {
    calls++
    const request = body as { messages: { content: string }[] }
    const input = JSON.parse(request.messages[1].content)
    assert.equal(input.selectedExpression.source, 'original')
    assert.equal(input.selectedExpression.value, 'помощь')
    assert.equal(input.originalText, 'Нужна помощь.')
    assert.equal(input.editedText, undefined)
    return { correctedText: answer, errorCode: null, details: { costUsd: 0.2 } }
  })
  const result = await explain.explain(selection)
  assert.equal(result.explanation, answer)
  assert.equal(calls, 1)
  assert.deepEqual(await explain.lookup(selection), { result })

  const edited = ExpressionExplanationInput.parse({
    version: 3,
    requestId,
    kind: 'expression',
    mode: 'strict',
    source: 'edited',
    correctedRange: { start: 6, end: 12 },
    value: 'помощь',
  })
  assert.deepEqual(await explain.lookup(edited), { result: null })
  await assert.rejects(explain.explain({ ...selection, value: 'помощ!' }), hasCode('INVALID_INPUT'))
})

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`each correcting model receives the exact prompt, full context and selected occurrence only on demand (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    for (const model of MODELS) {
      const { selection } = seed(db, model.id, mode)
      const before = db.db.prepare('SELECT * FROM model_requests').all()
      let calls = 0
      const explain = service(db, async (body, _signal, isRejectReasoning) => {
        calls++
        const request = body as {
          model: string
          reasoning: object
          messages: { role: string; content: string }[]
        }
        assert.equal(request.model, model.id)
        assert.equal(isRejectReasoning, model.id === DEFAULT_MODEL_ID)
        assert.deepEqual(
          request.reasoning,
          model.id === DEFAULT_MODEL_ID ? { enabled: false } : { effort: 'minimal' },
        )
        assert.equal(
          request.messages[0].content,
          mode === 'strict' ? STRICT_CHANGE_EXPLANATION_PROMPT : REWRITE_CHANGE_EXPLANATION_PROMPT,
        )
        assert.equal(
          STRICT_CHANGE_EXPLANATION_PROMPT,
          `${CHANGE_EXPLANATION_CORE_PROMPT}\n\n${STRICT_CHANGE_EXPLANATION_INSTRUCTIONS}`,
        )
        assert.equal(
          REWRITE_CHANGE_EXPLANATION_PROMPT,
          `${CHANGE_EXPLANATION_CORE_PROMPT}\n\n${REWRITE_CHANGE_EXPLANATION_INSTRUCTIONS}`,
        )
        assert.equal(STRICT_CHANGE_EXPLANATION_PROMPT_VERSION, 'explain-v1')
        assert.equal(REWRITE_CHANGE_EXPLANATION_PROMPT_VERSION, 'explain-rewrite-v1')
        const input = JSON.parse(request.messages[1].content)
        assert.equal(input.mode, mode)
        assert.equal(input.originalText, 'Нужна помощ. Нужна помощ.')
        assert.equal(input.editedText, 'Нужна помощь. Нужна помощь.')
        assert.equal(input.selectedChange.originalFragments[0].text, 'помощ')
        assert.equal(input.selectedChange.editedFragments[0].text, 'помощь')
        assert.deepEqual(input.comparisonContext.originalRange, selection.originalRange)
        assert.deepEqual(input.comparisonContext.editedRange, selection.correctedRange)
        return { correctedText: answer, errorCode: null, details: { costUsd: 0.5 } }
      })
      assert.deepEqual(explain.lookup(selection), { result: null })
      assert.equal(calls, 0)
      assert.equal((await explain.explain(selection)).explanation, answer)
      assert.equal((await explain.explain(selection)).explanation, answer)
      assert.equal(explain.lookup(selection).result?.explanation, answer)
      assert.equal(calls, 1)
      assert.deepEqual(db.db.prepare('SELECT * FROM model_requests').all(), before)
      const second = explanationSelection(
        selection.requestId,
        diffText('Нужна помощ. Нужна помощ.', 'Нужна помощь. Нужна помощь.').groups[1],
      )
      assert.equal(explain.lookup(second).result, null)
    }
  })
}

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`saved explanations survive reopening, need no configured model and never cross result identity (${mode})`, async (t) => {
    const directory = mkdtempSync(join(tmpdir(), 'gramota-explain-'))
    const path = join(directory, 'db.sqlite')
    const db = new SqliteDatabase(path)
    const { selection } = seed(db, DEFAULT_MODEL_ID, mode)
    await service(db).explain(selection)
    db.close()
    const reopened = new SqliteDatabase(path)
    t.after(() => {
      reopened.close()
      rmSync(directory, { recursive: true, force: true })
    })
    const offline = createExplanationService({
      repository: reopened.explanations,
      transport: null,
      isAvailable: false,
    })
    assert.equal(offline.lookup(selection).result?.explanation, answer)
    assert.equal((await offline.explain(selection)).explanation, answer)
    assert.equal(offline.lookup(seed(reopened, DEFAULT_MODEL_ID, mode).selection).result, null)
  })
}

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`invalid, unknown, failed and deleted selections do not call the model (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    const { selection, correctionId } = seed(db, DEFAULT_MODEL_ID, mode)
    let calls = 0
    const explain = service(db, async () => {
      calls++
      throw Error('unexpected')
    })
    const invalid = [
      {},
      { ...selection, requestId: randomUUID() },
      { ...selection, originalRange: { start: -1, end: 4 } },
      { ...selection, originalRange: { start: 10, end: 9 } },
      { ...selection, correctedRange: { start: 6, end: 999 } },
      { ...selection, originalRange: { start: 0, end: 5 }, correctedRange: { start: 0, end: 5 } },
      seed(db, 'removed/model', mode).selection,
    ]
    for (const value of invalid)
      await assert.rejects(explain.explain(value), hasCode('INVALID_INPUT'))
    const failed = seed(db, DEFAULT_MODEL_ID, mode)
    db.db
      .prepare(
        "UPDATE model_requests SET status='failed', corrected_text=NULL, error_code='TIMEOUT', error_message='Timed out' WHERE id=?",
      )
      .run(failed.requestId)
    await assert.rejects(explain.explain(failed.selection), hasCode('INVALID_INPUT'))
    db.db.prepare('UPDATE corrections SET deleted_at=? WHERE id=?').run(at, correctionId)
    assert.throws(() => explain.lookup(selection), hasCode('INVALID_INPUT'))
    await assert.rejects(explain.explain(selection), hasCode('INVALID_INPUT'))
    assert.equal(calls, 0)
    assert.equal(
      ExplanationInput.safeParse({ ...selection, modelId: DEFAULT_MODEL_ID }).success,
      false,
    )
  })
}

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`insertions, deletions, spacing and grouped phrases retain exact UTF-16 context (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    for (const [original, corrected] of [
      ['Аня привет', 'Аня, привет'],
      ['Привет!!', 'Привет!'],
      ['😀  привет', '😀 привет'],
      ['никого подтверждение', 'никакого подтверждения'],
      ...diffFixtures
        .filter((fixture) =>
          [
            'separator-forward',
            'separator-reverse',
            'move-multiword',
            'unicode-graphemes',
            'rewrite',
          ].includes(fixture.id),
        )
        .map((fixture) => [fixture.original, fixture.corrected]),
    ]) {
      const { requestId } = seed(db, DEFAULT_MODEL_ID, mode, original, corrected)
      for (const group of diffText(original, corrected).groups) {
        const selection = explanationSelection(requestId, group)
        const explain = service(db, async (body) => {
          const data = JSON.parse((body as { messages: { content: string }[] }).messages[1].content)
          assert.deepEqual(
            data.selectedChange.originalFragments,
            selection.originalSpans.map((range) => ({
              range,
              text: original.slice(range.start, range.end),
            })),
          )
          assert.deepEqual(
            data.selectedChange.editedFragments,
            selection.correctedSpans.map((range) => ({
              range,
              text: corrected.slice(range.start, range.end),
            })),
          )
          return { correctedText: answer, errorCode: null, details: {} }
        })
        assert.deepEqual(explain.lookup(selection), { result: null })
        await explain.explain(selection)
        assert(explain.lookup(selection).result, 'genuine recomputed selection remains available')
        await assert.rejects(
          explain.explain({ ...selection, originalRange: { start: 1, end: 2 } }),
          hasCode('INVALID_INPUT'),
        )
      }
    }
  })
}

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`duplicate concurrent generation is coalesced and deletion during generation prevents saving (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    for (const isDeleted of [false, true]) {
      const { selection, correctionId } = seed(db, DEFAULT_MODEL_ID, mode)
      let release!: () => void
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      let calls = 0
      const explain = service(db, async () => {
        calls++
        await gate
        return { correctedText: answer, errorCode: null, details: {} }
      })
      const first = explain.explain(selection)
      const second = explain.explain(selection)
      if (isDeleted)
        db.db.prepare('UPDATE corrections SET deleted_at=? WHERE id=?').run(at, correctionId)
      release()
      if (isDeleted) {
        await Promise.all([
          assert.rejects(first, hasCode('INVALID_INPUT')),
          assert.rejects(second, hasCode('INVALID_INPUT')),
        ])
        assert.equal(db.explanations.get(selection), null)
      } else {
        assert.deepEqual(await first, await second)
        assert.equal(db.explanations.get(selection), answer)
      }
      assert.equal(calls, 1)
    }
  })
}

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`timeout, invalid response, upstream failure and reasoning are not saved; explicit retry can succeed (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    for (const code of [
      'TIMEOUT',
      'INVALID_RESPONSE',
      'UPSTREAM_ERROR',
      'REASONING_NOT_DISABLED',
    ] as const) {
      const { selection } = seed(db, DEFAULT_MODEL_ID, mode)
      let signal: AbortSignal | undefined
      const failing = mockOpenRouterTransport({
        async send(_body, requestSignal) {
          signal = requestSignal
          if (code === 'TIMEOUT') return new Promise(() => {})
          if (code === 'UPSTREAM_ERROR') throw Error('synthetic failure')
          return {
            status: 200,
            data: {
              choices: [
                {
                  finish_reason: code === 'INVALID_RESPONSE' ? 'length' : 'stop',
                  message: { role: 'assistant', content: answer, reasoning: 'hidden reasoning' },
                },
              ],
            },
          }
        },
        async close() {},
      })
      const explain = createExplanationService({
        repository: db.explanations,
        transport: failing,
        isAvailable: true,
        timeoutMs: 5,
      })
      await assert.rejects(explain.explain(selection), hasCode(code))
      if (code === 'TIMEOUT') assert.equal(signal?.aborted, true)
      assert.equal(db.explanations.get(selection), null)
      assert.equal((await service(db).explain(selection)).explanation, answer)
    }
  })
}

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`registered API validates payloads, serves saved lookup, and handles storage failures (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    const { selection } = seed(db, DEFAULT_MODEL_ID, mode)
    const app = Fastify()
    await application(app, {
      correction: {
        database: db,
        transport: transport(),
        environment: { NODE_ENV: 'development', OPENROUTER_API_KEY: 'fictional-test-key' },
      },
    })
    t.after(() => app.close())
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, payload })
    assert.deepEqual((await post('/api/explanations/lookup', selection)).json(), { result: null })
    assert.equal((await post('/api/explanations', selection)).json().explanation, answer)
    assert.equal(
      (await post('/api/explanations/lookup', selection)).json().result.explanation,
      answer,
    )
    assert.equal((await post('/api/explanations', {})).statusCode, 400)
    assert.equal((await post('/api/explanations', { text: 'x'.repeat(70000) })).statusCode, 413)
    db.explanations.get = () => {
      throw Error('private database path')
    }
    const failure = await post('/api/explanations/lookup', selection)
    assert.equal(failure.statusCode, 503)
    assert.equal(failure.json().error.code, 'STORAGE_ERROR')
    assert.equal(failure.body.includes('private'), false)
  })
}

test('additive migration preserves existing data and is applied once', () => {
  const raw = new Database(':memory:')
  try {
    const migrations = readMigrationFiles({ migrationsFolder: join(__dirname, '../drizzle') })
    raw.exec(
      'CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)',
    )
    for (const migration of migrations.slice(0, 3)) {
      raw.transaction(() => {
        for (const statement of migration.sql) raw.exec(statement)
        raw
          .prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
          .run(migration.hash, migration.folderMillis)
      })()
    }
    raw
      .prepare(
        'INSERT INTO corrections (id, created_at, original_text, language, deleted_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run('synthetic', at, 'Текст.', 'ru', at)
    raw.prepare('UPDATE model_preference SET model_id=? WHERE id=1').run(MODELS[1].id)
    raw
      .prepare(
        `INSERT INTO model_requests
      (id, correction_id, requested_model, mode, prompt_version, parameters_json, started_at,
       ended_at, duration_ms, status, corrected_text, cost_usd)
      VALUES ('saved-result', 'synthetic', ?, 'strict', 'strict-v3', '{}', ?, ?, 10, 'succeeded', 'Текст!', 0.01)`,
      )
      .run(DEFAULT_MODEL_ID, at, at)
    const [oldCorrections, oldRequests, oldPreference] = [
      'corrections',
      'model_requests',
      'model_preference',
    ].map((table) => raw.prepare(`SELECT * FROM ${table}`).all())
    migrateDatabase(drizzle(raw))
    assert.deepEqual(
      ['corrections', 'model_requests', 'model_preference'].map((table) =>
        raw.prepare(`SELECT * FROM ${table}`).all(),
      ),
      [
        oldCorrections.map((row) => ({
          ...(row as object),
          user_id: null,
          last_used_at: at,
          analysis_original: 'Текст.',
        })),
        oldRequests.map((row) => ({ ...(row as object), analysis_approved: 1 })),
        oldPreference.map((row) => ({ ...(row as object), user_id: null })),
      ],
    )
    assert.deepEqual(raw.prepare('SELECT * FROM explanations').all(), [])
    migrateDatabase(drizzle(raw))
    assert.equal(
      (raw.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get() as { n: number }).n,
      migrations.length,
    )
  } finally {
    raw.close()
  }
})

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`Gemini app explanations accept reasoning metadata while Gemma explanations still reject it (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    for (const model of MODELS) {
      const { selection } = seed(db, model.id, mode)
      const explain = createExplanationService({
        repository: db.explanations,
        isAvailable: true,
        transport: mockOpenRouterTransport({
          async send(body) {
            assert.equal((body as { model: string }).model, model.id)
            assert.deepEqual(
              (body as { reasoning: object }).reasoning,
              model.id === DEFAULT_MODEL_ID ? { enabled: false } : { effort: 'minimal' },
            )
            return {
              status: 200,
              data: {
                choices: [
                  {
                    finish_reason: 'stop',
                    message: {
                      role: 'assistant',
                      content: answer,
                      reasoning: 'synthetic reasoning',
                      reasoning_details: [{ type: 'reasoning.text', text: 'synthetic reasoning' }],
                    },
                  },
                ],
                usage: { completion_tokens_details: { reasoning_tokens: 0 } },
              },
            }
          },
          async close() {},
        }),
      })
      if (model.id === DEFAULT_MODEL_ID) {
        await assert.rejects(explain.explain(selection), hasCode('REASONING_NOT_DISABLED'))
        assert.equal(db.explanations.get(selection), null)
      } else {
        assert.equal((await explain.explain(selection)).explanation, answer)
        assert.equal(db.explanations.get(selection), answer)
      }
    }
  })
}

test('unknown saved modes are rejected for lookup and generation without a model call', async () => {
  const source = {
    originalText: 'Текст',
    language: 'ru' as const,
    correctedText: 'Текст!',
    modelId: DEFAULT_MODEL_ID,
    mode: 'unsupported',
  }
  let calls = 0
  const explain = createExplanationService({
    repository: {
      recordAttempt() {},
      metrics: () => ({ attempts: [], legacySelections: [] }),
      getSource: () => source,
      get: () => null,
      save: (_selection, text) => text,
    },
    transport: transport(async () => {
      calls++
      throw Error('unexpected')
    }),
    isAvailable: true,
  })
  const selection = explanationSelection(
    randomUUID(),
    diffText(source.originalText, source.correctedText).groups[0],
  )
  assert.throws(() => explain.lookup(selection), hasCode('INVALID_INPUT'))
  await assert.rejects(explain.explain(selection), hasCode('INVALID_INPUT'))
  assert.equal(calls, 0)
})

for (const mode of ['strict', 'gentle-rewrite'] as const) {
  test(`individual explanation metrics retain selection, failed costs and reuse without new calls (${mode})`, async (t) => {
    const db = new SqliteDatabase(':memory:')
    t.after(() => db.close())
    for (const model of MODELS) {
      const { selection, correctionId } = seed(db, model.id, mode)
      const second = explanationSelection(
        selection.requestId,
        diffText('Нужна помощ. Нужна помощ.', 'Нужна помощь. Нужна помощь.').groups[1],
      )
      let calls = 0
      const explain = service(db, async () => {
        calls++
        return {
          ...(calls === 1
            ? { correctedText: null, errorCode: 'INVALID_RESPONSE' as const }
            : { correctedText: answer, errorCode: null }),
          details: {
            inputTokens: 100 + calls,
            outputTokens: 20,
            totalTokens: 120 + calls,
            reasoningTokens: 3,
            cachedInputTokens: 5,
            costUsd: calls * 0.001,
            upstreamInferenceCostUsd: 0.0005,
            generationTimeMs: 1500,
            returnedModel: model.id,
            provider: 'Synthetic provider',
            openrouterGenerationId: 'synthetic-id',
          },
        }
      })
      assert.deepEqual(explain.metrics({ requestId: selection.requestId }), {
        attempts: [],
        legacySelections: [],
      })
      await assert.rejects(explain.explain(selection), hasCode('INVALID_RESPONSE'))
      await explain.explain(selection)
      await explain.explain(second)
      await explain.explain(selection)
      explain.lookup(second)
      assert.equal(calls, 3)
      const { attempts, legacySelections } = explain.metrics({ requestId: selection.requestId })
      assert.equal(attempts.length, 3)
      assert.deepEqual(legacySelections, [])
      assert.equal(new Set(attempts.map((attempt) => attempt.id)).size, 3)
      const failed = attempts.find((attempt) => attempt.status === 'failed')!
      assert.equal(failed.costUsd, 0.001)
      assert.equal(failed.inputTokens, 101)
      assert.equal(failed.errorCode, 'INVALID_RESPONSE')
      assert.deepEqual(failed.selection, selection)
      assert.equal(attempts.filter((attempt) => attempt.status === 'succeeded').length, 2)
      for (const attempt of attempts) {
        assert.equal(attempt.requestedModel, model.id)
        assert.equal(attempt.returnedModel, model.id)
        assert.equal(attempt.promptVersion, mode === 'strict' ? 'explain-v1' : 'explain-rewrite-v1')
        assert.equal(attempt.generationTimeMs, 1500)
        assert.equal(attempt.reasoningTokens, 3)
        assert.equal(attempt.upstreamInferenceCostUsd, 0.0005)
        assert.ok(attempt.appRequestTimeMs! >= 0)
        assert.ok(attempt.endedAt)
        assert.equal('correctedText' in attempt, false)
      }
      assert.equal(db.history.get(correctionId)!.requests[0].costUsd, 0.01)
      db.history.softDelete(correctionId)
      assert.throws(
        () => explain.metrics({ requestId: selection.requestId }),
        hasCode('INVALID_INPUT'),
      )
    }
  })
}

test('legacy explanation metrics stay unavailable and recorded metrics survive reopening', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gramota-explanation-metrics-'))
  const path = join(directory, 'db.sqlite')
  let db = new SqliteDatabase(path)
  t.after(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const legacy = seed(db).selection
  db.db
    .prepare(
      'INSERT INTO explanations (request_id, original_start, original_end, corrected_start, corrected_end, explanation, deleted_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      legacy.requestId,
      legacy.originalRange.start,
      legacy.originalRange.end,
      legacy.correctedRange.start,
      legacy.correctedRange.end,
      answer,
      at,
    )
  const legacySelection = {
    requestId: legacy.requestId,
    originalRange: legacy.originalRange,
    correctedRange: legacy.correctedRange,
  }
  const tracked = seed(db).selection
  await service(db, async () => ({
    correctedText: answer,
    errorCode: null,
    details: { costUsd: 0, inputTokens: 0 },
  })).explain(tracked)
  const before = service(db).metrics({ requestId: tracked.requestId })
  db.explanations.recordAttempt({
    ...before.attempts[0],
    id: randomUUID(),
    status: 'pending',
    endedAt: null,
    appRequestTimeMs: null,
    costUsd: null,
  })

  db.close()
  db = new SqliteDatabase(path)
  const offline = createExplanationService({
    repository: db.explanations,
    transport: null,
    isAvailable: false,
  })
  const reopened = offline.metrics({ requestId: tracked.requestId })
  assert.deepEqual(
    reopened.attempts.filter((attempt) => attempt.status === 'succeeded'),
    before.attempts,
  )
  const interrupted = reopened.attempts.find((attempt) => attempt.status === 'interrupted')!
  assert.ok(interrupted.endedAt)
  assert.equal(interrupted.appRequestTimeMs, null)
  assert.equal(interrupted.costUsd, null)
  assert.equal(before.attempts[0].costUsd, 0)
  assert.equal(before.attempts[0].inputTokens, 0)
  assert.equal(before.attempts[0].outputTokens, null)
  assert.deepEqual(offline.metrics({ requestId: legacy.requestId }), {
    attempts: [],
    legacySelections: [legacySelection],
  })
  await assert.rejects(offline.explain(legacy), hasCode('NOT_CONFIGURED'))
  assert.deepEqual(offline.metrics({ requestId: legacy.requestId }), {
    attempts: [],
    legacySelections: [legacySelection],
  })
})

test('metrics API validates identifiers and never generates an explanation', async (t) => {
  const db = new SqliteDatabase(':memory:')
  const { requestId, correctionId } = seed(db)
  const app = Fastify()
  await application(app, {
    correction: {
      database: db,
      transport: transport(async () => {
        throw Error('must not call model')
      }),
      environment: { NODE_ENV: 'development', OPENROUTER_API_KEY: 'fictional-test-key' },
    },
  })
  t.after(() => app.close())
  const post = (payload: object) =>
    app.inject({ method: 'POST', url: '/api/explanations/metrics', payload })
  assert.deepEqual((await post({ requestId })).json(), { attempts: [], legacySelections: [] })
  for (const payload of [
    {},
    { requestId: 'bad' },
    { requestId: randomUUID() },
    { requestId, extra: true },
  ])
    assert.equal((await post(payload)).statusCode, 400)
  db.history.softDelete(correctionId)
  assert.equal((await post({ requestId })).statusCode, 400)
})

test('multi-span migration soft-deletes saved content once and preserves missing-metrics evidence', () => {
  const raw = new Database(':memory:')
  raw.pragma('foreign_keys = ON')
  try {
    const migrations = readMigrationFiles({ migrationsFolder: join(__dirname, '../drizzle') })
    raw.exec(
      'CREATE TABLE __drizzle_migrations (id SERIAL PRIMARY KEY, hash TEXT NOT NULL, created_at NUMERIC)',
    )
    for (const migration of migrations.slice(0, 6)) {
      raw.transaction(() => {
        for (const statement of migration.sql) raw.exec(statement)
        raw
          .prepare('INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)')
          .run(migration.hash, migration.folderMillis)
      })()
    }
    raw
      .prepare(
        "INSERT INTO corrections (id, created_at, last_used_at, original_text, language) VALUES ('synthetic', ?, ?, 'Текст', 'ru')",
      )
      .run(at, at)
    raw
      .prepare(
        "INSERT INTO model_requests (id, correction_id, requested_model, prompt_version, parameters_json, started_at, ended_at, duration_ms, status, corrected_text) VALUES ('synthetic-request', 'synthetic', ?, 'strict-v3', '{}', ?, ?, 1, 'succeeded', 'Текст!')",
      )
      .run(DEFAULT_MODEL_ID, at, at)
    raw
      .prepare(
        "INSERT INTO explanations (request_id, original_start, original_end, corrected_start, corrected_end, explanation) VALUES ('synthetic-request', 5, 5, 5, 6, ?)",
      )
      .run(answer)
    const before = raw.prepare('SELECT * FROM explanations').all()
    migrateDatabase(drizzle(raw))
    migrateDatabase(drizzle(raw))
    const after = raw.prepare('SELECT * FROM explanations').all() as Record<string, unknown>[]
    assert.equal(after.length, before.length)
    assert.ok(after[0].deleted_at)
    assert.equal(after[0].selection_key, 'legacy')
    assert.equal(after[0].explanation, answer)
    const deletedAt = after[0].deleted_at
    migrateDatabase(drizzle(raw))
    assert.equal(
      (raw.prepare('SELECT deleted_at FROM explanations').get() as { deleted_at: string })
        .deleted_at,
      deletedAt,
    )
    assert.deepEqual(raw.prepare('SELECT * FROM explanation_attempts').all(), [])
  } finally {
    raw.close()
  }
})

test('movement payload identifies exact moved words separately from context; no automatic explanation', async (t) => {
  const db = new SqliteDatabase(':memory:')
  t.after(() => db.close())
  const original = 'Я пока не могу точно обещать.'
  const corrected = 'Я не могу пока точно обещать.'
  const { selection } = seed(db, DEFAULT_MODEL_ID, 'gentle-rewrite', original, corrected)
  let calls = 0
  const explain = service(db, async (body) => {
    calls++
    const payload = JSON.parse((body as { messages: { content: string }[] }).messages[1].content)
    assert.equal(payload.selectedChange.kind, 'move')
    assert.deepEqual(payload.selectedChange.originalFragments, [
      { range: { start: 2, end: 6 }, text: 'пока' },
    ])
    assert.deepEqual(payload.selectedChange.editedFragments, [
      { range: { start: 10, end: 14 }, text: 'пока' },
    ])
    assert.equal(payload.comparisonContext.originalFragment, 'пока не могу')
    assert.equal(payload.comparisonContext.editedFragment, 'не могу пока')
    assert.equal(payload.selectedChange.originalFragment, undefined)
    return { correctedText: 'Изменилось положение слова «пока».', errorCode: null, details: {} }
  })
  assert.equal(explain.lookup(selection).result, null)
  assert.equal(calls, 0)
  for (const invalid of [
    { ...selection, version: 1 },
    { ...selection, kind: 'replace' },
    { ...selection, originalSpans: [{ start: 2, end: 14 }] },
    { ...selection, originalSpans: [...selection.originalSpans, ...selection.originalSpans] },
    { ...selection, correctedSpans: [] },
  ])
    await assert.rejects(explain.explain(invalid), hasCode('INVALID_INPUT'))
  assert.equal(calls, 0)
  await explain.explain(selection)
  await explain.explain(selection)
  assert.equal(calls, 1)
  assert.deepEqual(
    explain.metrics({ requestId: selection.requestId }).attempts[0].selection,
    selection,
  )
})

test('saved identities distinguish exact selections sharing context and do not reuse soft-deleted content', (t) => {
  const db = new SqliteDatabase(':memory:')
  t.after(() => db.close())
  const { requestId } = seed(db)
  const groups = diffText('Нужна помощ. Нужна помощ.', 'Нужна помощь. Нужна помощь.').groups
  const selections = groups.map((group) => ({
    ...explanationSelection(requestId, group),
    originalRange: { start: 0, end: 24 },
    correctedRange: { start: 0, end: 26 },
  }))
  db.explanations.save(selections[0], 'Первое объяснение.')
  db.explanations.save(selections[1], 'Второе объяснение.')
  assert.equal(db.explanations.get(selections[0]), 'Первое объяснение.')
  assert.equal(db.explanations.get(selections[1]), 'Второе объяснение.')
  db.db.prepare('UPDATE explanations SET deleted_at=?').run(at)
  assert.equal(db.explanations.get(selections[0]), null)
  assert.equal(db.explanations.get(selections[1]), null)
})

test('historical range-only attempt records remain readable with their real usage', async (t) => {
  const db = new SqliteDatabase(':memory:')
  t.after(() => db.close())
  const { selection } = seed(db)
  const explain = service(db, async () => ({
    correctedText: answer,
    errorCode: null,
    details: { costUsd: 0.02, inputTokens: 50 },
  }))
  await explain.explain(selection)
  const attempt = explain.metrics({ requestId: selection.requestId }).attempts[0]
  const historical = {
    ...attempt,
    selection: {
      requestId: selection.requestId,
      originalRange: selection.originalRange,
      correctedRange: selection.correctedRange,
    },
  }
  db.db
    .prepare('UPDATE explanation_attempts SET record_json=? WHERE id=?')
    .run(JSON.stringify(historical), attempt.id)
  assert.deepEqual(explain.metrics({ requestId: selection.requestId }).attempts, [historical])
})
