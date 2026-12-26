import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CorrectionFailure, ExplanationFailure } from '@gramota/contracts'
import fastify from 'fastify'
import application from '../src/app'
import { createAuth, registerAuthRoutes } from '../src/auth'
import { SqliteDatabase } from '../src/database'
import { createRateLimiter } from '../src/rate-limit'

test('the limiter counts each key against every window', () => {
  let now = 0
  const take = createRateLimiter(
    [
      { max: 2, windowMs: 1000 },
      { max: 3, windowMs: 10_000 },
    ],
    () => now,
  )
  assert.equal(take('a'), 0)
  assert.equal(take('a'), 0)
  assert.equal(take('a'), 1)
  assert.equal(take('b'), 0)

  // The rejected call above must not have used up the longer window.
  now = 1000
  assert.equal(take('a'), 0)
  assert.equal(take('a'), 9)

  now = 10_000
  assert.equal(take('a'), 0)
})

test('AI routes share one allowance per user', async (t) => {
  const api = fastify()
  t.after(() => api.close())
  const database = new SqliteDatabase(':memory:')
  const baseURL = 'http://localhost:9323'
  const auth = createAuth(database, {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_SECRET: 'fictional-rate-limit-test-secret',
  })
  registerAuthRoutes(api, auth, baseURL)
  let providerCalls = 0
  await application(api, {
    correction: {
      environment: {
        NODE_ENV: 'development',
        OPENROUTER_API_KEY: 'synthetic',
        DICTIONARY_BASE_URL: 'http://127.0.0.1:1',
      },
      database,
      transport: {
        async send() {
          providerCalls++
          return { correctedText: 'Synthetic.', errorCode: null, details: {} }
        },
        async close() {},
      },
    },
  })

  async function signUp(email: string) {
    const response = await api.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: baseURL },
      payload: { email, name: 'limit', password: 'A Local Test Password 1' },
    })
    assert.equal(response.statusCode, 200, response.body)
    return response.cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
  }
  const cookie = await signUp('first@example.test')
  const correct = (text: string, session = cookie) =>
    api.inject({
      method: 'POST',
      url: '/api/corrections',
      headers: { cookie: session },
      payload: { text, language: 'en', modelId: 'google/gemma-4-26b-a4b-it', mode: 'strict' },
    })
  const post = (url: string) =>
    api.inject({ method: 'POST', url, headers: { cookie }, payload: {} })

  for (let attempt = 0; attempt < 10; attempt++)
    assert.equal((await correct(`synthetic ${attempt}`)).statusCode, 200)

  const blocked = await correct('synthetic 10')
  assert.equal(blocked.statusCode, 429)
  assert.equal(CorrectionFailure.parse(blocked.json()).error.code, 'RATE_LIMITED')
  assert.ok(Number(blocked.headers['retry-after']) > 0)

  const explanation = await post('/api/explanations')
  assert.equal(explanation.statusCode, 429)
  assert.equal(ExplanationFailure.parse(explanation.json()).error.code, 'RATE_LIMITED')
  assert.equal(providerCalls, 10)

  assert.equal((await post('/api/explanations/lookup')).statusCode, 400)
  assert.equal((await api.inject({ url: '/api/history', headers: { cookie } })).statusCode, 200)

  const other = await signUp('second@example.test')
  assert.equal((await correct('synthetic other', other)).statusCode, 200)
})
