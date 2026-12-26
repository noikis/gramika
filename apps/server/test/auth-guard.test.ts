import assert from 'node:assert/strict'
import { test } from 'node:test'
import fastify from 'fastify'
import application from '../src/app'
import { createAuth, registerAuthRoutes } from '../src/auth'
import { SqliteDatabase } from '../src/database'

test('percent-encoded API paths cannot skip authentication', async (t) => {
  const api = fastify()
  t.after(() => api.close())
  const database = new SqliteDatabase(':memory:')
  const baseURL = 'http://localhost:9322'
  const auth = createAuth(database, {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_SECRET: 'fictional-auth-guard-test-secret',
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
        async send(): Promise<never> {
          providerCalls++
          throw new Error('Tests must stay offline')
        },
        async close() {},
      },
    },
  })

  const requests = [
    { method: 'GET', url: 'history' },
    { method: 'GET', url: 'correction-config' },
    { method: 'GET', url: 'insights/settings' },
    {
      method: 'PUT',
      url: 'model-preference',
      payload: { modelId: 'google/gemini-3.1-flash-lite' },
    },
    {
      method: 'POST',
      url: 'corrections',
      payload: {
        text: 'synthetic text',
        language: 'en',
        modelId: 'google/gemma-4-26b-a4b-it',
        mode: 'strict',
      },
    },
    {
      method: 'POST',
      url: 'translations',
      payload: { text: 'synthetic text', source: 'en', target: 'ru', scope: 'original' },
    },
    { method: 'POST', url: 'dictionary/lookup', payload: { word: 'дом' } },
  ] as const

  for (const { url, ...request } of requests) {
    const plain = await api.inject({ ...request, url: `/api/${url}` })
    const encoded = await api.inject({ ...request, url: `/%61pi/${url}` })
    assert.ok(plain.statusCode >= 400, `${url}: ${plain.statusCode}`)
    assert.equal(encoded.statusCode, plain.statusCode, url)
  }
  assert.equal(providerCalls, 0)

  const signUp = await api.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: baseURL },
    payload: { email: 'guard@example.test', name: 'guard', password: 'A Local Test Password 1' },
  })
  assert.equal(signUp.statusCode, 200, signUp.body)
  const cookie = signUp.cookies.map(({ name, value }) => `${name}=${value}`).join('; ')
  for (const url of ['/api/history', '/%61pi/history'])
    assert.equal((await api.inject({ url, headers: { cookie } })).statusCode, 200, url)
})
