import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import Fastify from 'fastify'
import { CorrectionSuccess, DEFAULT_MODEL_ID, MODELS } from '@gramota/contracts'
import { explanationSelection } from '@gramota/contracts/text-diff'
import { diffText } from '@gramota/text-diff'
import {
  correctionPrompts,
  createCorrectionService,
  OPENROUTER_REQUEST_DEFAULTS,
} from '../src/correction'
import { SqliteDatabase } from '../src/database'
import { createExplanationService } from '../src/explanation'
import { explanationPrompts } from '../src/explanation/prompts'
import { correctionRoutes } from '../src/routes/corrections'
import { createRateLimiter } from '../src/rate-limit'
import { historyRoutes } from '../src/routes/history'

const original = "She don't like coffee."
const corrected = "She doesn't like coffee."
const now = '2026-10-19T00:00:00.000Z'

test('correction routes isolate cached results and validate language and ownership on repeats', async (t) => {
  const database = new SqliteDatabase(':memory:')
  for (const id of ['author', 'other']) {
    database.db
      .prepare('INSERT INTO user (id, name, email, created_at, updated_at) VALUES (?, ?, ?, 0, 0)')
      .run(id, id, id + '@example.test')
  }
  const prompts: string[] = []
  const correct = createCorrectionService({
    repository: database.corrections,
    isAvailable: true,
    transport: {
      async send(body) {
        const { messages } = body as { messages: { content: string }[] }
        prompts.push(messages[0].content)
        assert.equal(messages[1].content, original)
        return { correctedText: corrected, errorCode: null, details: {} }
      },
      async close() {},
    },
  })
  const app = Fastify()
  app.addHook('onRequest', async (request) => {
    request.authUserId = request.headers['x-test-user'] === 'other' ? 'other' : 'author'
  })
  // No rules: this test repeats requests to check cache isolation, not limits.
  await correctionRoutes(app, correct, createRateLimiter([]))
  await historyRoutes(app, database.history)
  t.after(async () => {
    await app.close()
    database.close()
  })
  const post = (language: string, extra = {}, user = 'author') =>
    app.inject({
      method: 'POST',
      url: '/api/corrections',
      headers: { 'x-test-user': user },
      payload: { language, text: original, modelId: DEFAULT_MODEL_ID, ...extra },
    })
  const ru = CorrectionSuccess.parse((await post('ru')).json())
  const en = CorrectionSuccess.parse((await post('en')).json())
  assert.equal(ru.language, 'ru')
  assert.equal(en.language, 'en')
  assert.notEqual(en.correctionId, ru.correctionId)
  assert.deepEqual((await post('ru')).json(), { ...ru, isCached: true })
  assert.deepEqual((await post('en')).json(), { ...en, isCached: true })

  for (const forceRefresh of [false, true]) {
    for (const [language, user, text] of [
      ['ru', 'author', original],
      ['en', 'other', original],
      ['en', 'author', 'Different text.'],
    ]) {
      const response = await post(
        language,
        { correctionId: en.correctionId, forceRefresh, text },
        user,
      )
      assert.equal(response.statusCode, 400)
      assert.equal(response.json().error.code, 'INVALID_INPUT')
    }
  }
  assert.equal((await post('fr')).statusCode, 400)
  assert.equal((await post('en', {}, 'other')).json().isCached, false)
  const opinion = CorrectionSuccess.parse(
    (
      await post('en', {
        correctionId: en.correctionId,
        modelId: MODELS[1].id,
      })
    ).json(),
  )
  const regenerated = CorrectionSuccess.parse(
    (
      await post('en', {
        correctionId: en.correctionId,
        forceRefresh: true,
      })
    ).json(),
  )
  const rewrite = CorrectionSuccess.parse(
    (
      await post('en', {
        correctionId: en.correctionId,
        mode: 'gentle-rewrite',
      })
    ).json(),
  )
  for (const attempt of [opinion, regenerated, rewrite]) {
    assert.equal(attempt.language, 'en')
    assert.equal(attempt.correctionId, en.correctionId)
    assert.notEqual(attempt.requestId, en.requestId)
  }
  const strictPrompt = correctionPrompts.en.strict.text
  assert.deepEqual(prompts, [
    correctionPrompts.ru.strict.text,
    strictPrompt,
    strictPrompt,
    strictPrompt,
    strictPrompt,
    correctionPrompts.en['gentle-rewrite'].text,
  ])

  const english = (await app.inject('/api/history/' + en.correctionId)).json()
  const russian = (await app.inject('/api/history/' + ru.correctionId)).json()
  assert.equal(english.language, 'en')
  assert.equal(russian.language, 'ru')
  assert.deepEqual(
    english.requests.map((request: { promptVersion: string }) => request.promptVersion).sort(),
    ['en-rewrite-v1', 'en-strict-v1', 'en-strict-v1', 'en-strict-v1'],
  )
  assert.equal(russian.requests[0].promptVersion, 'strict-v3')
  assert.deepEqual(
    (await app.inject('/api/history'))
      .json()
      .items.map((item: { language: string }) => item.language)
      .sort(),
    ['en', 'ru'],
  )

  const cache = {
    userId: 'author',
    originalText: original,
    modelId: DEFAULT_MODEL_ID,
    mode: 'strict' as const,
    parameters: OPENROUTER_REQUEST_DEFAULTS,
    forceRefresh: false,
    usedAt: now,
  }
  assert.equal(
    database.corrections.findReusable({ ...cache, language: 'en', promptVersion: 'strict-v3' }),
    null,
  )
  assert.equal(
    database.corrections.findReusable({ ...cache, language: 'en', promptVersion: 'en-strict-v2' }),
    null,
  )
  assert.equal(
    database.corrections.findReusable({ ...cache, language: 'ru', promptVersion: 'strict-v3' })
      ?.requestId,
    ru.requestId,
  )
})

test('English change and expression explanations select versioned prompts from the stored source', async (t) => {
  const database = new SqliteDatabase(':memory:')
  t.after(() => database.close())
  const sent: string[] = []
  const service = createExplanationService({
    repository: database.explanations,
    isAvailable: true,
    transport: {
      async send(body) {
        sent.push((body as { messages: { content: string }[] }).messages[0].content)
        return {
          correctedText: 'Use �does� with a third-person singular subject.',
          errorCode: null,
          details: {},
        }
      },
      async close() {},
    },
  })
  for (const mode of ['strict', 'gentle-rewrite'] as const) {
    const ids = { correctionId: randomUUID(), requestId: randomUUID() }
    database.corrections.beginAttempt({
      ids,
      originalText: original,
      language: 'en',
      modelId: DEFAULT_MODEL_ID,
      mode,
      promptVersion: correctionPrompts.en[mode].version,
      parameters: {},
      startedAt: now,
    })
    database.corrections.finishAttempt(ids.requestId, {
      status: 'succeeded',
      correctedText: corrected,
      endedAt: now,
      durationMs: 2,
      errorCode: null,
      errorMessage: null,
    })
    const group = diffText(original, corrected).groups[0]
    const selection = explanationSelection(ids.requestId, group)
    database.explanations.save(selection, 'Incompatible legacy cache answer.')
    assert.equal(service.lookup(selection).result, null)
    const outcome = await service.explain(selection)
    assert.deepEqual(service.lookup(selection).result, outcome)
    assert.deepEqual(await service.explain(selection), outcome)
    assert.equal(sent.at(-1), explanationPrompts.en[mode].text)
    assert.equal(database.explanations.get(selection, undefined, 'en-explain-v2'), null)

    const expression = {
      version: 3,
      kind: 'expression',
      requestId: ids.requestId,
      mode,
      source: 'edited',
      correctedRange: { start: 4, end: 11 },
      value: corrected.slice(4, 11),
    } as const
    assert.equal(service.lookup(expression).result, null)
    const expressionOutcome = await service.explain(expression)
    assert.deepEqual(await service.explain(expression), expressionOutcome)
    assert.equal(sent.at(-1), explanationPrompts.en.expression.text)
    assert.deepEqual(
      database.explanations
        .metrics(ids.requestId)
        .attempts.map(({ promptVersion }) => promptVersion)
        .sort(),
      [explanationPrompts.en[mode].version, 'en-expression-explain-v1'].sort(),
    )
  }
  assert.equal(sent.length, 4)
})
