import assert from 'node:assert/strict'
import { test } from 'node:test'
import Fastify from 'fastify'
import { assertAuthConfigured, registerAuthRoutes, type createAuth } from '../src/auth'

async function addressSeenByAuth(clientIpHeader?: string) {
  const app = Fastify()
  const auth = {
    handler: async (request: Request) => new Response(request.headers.get('x-forwarded-for')),
  } as unknown as ReturnType<typeof createAuth>
  registerAuthRoutes(app, auth, 'http://localhost', clientIpHeader)
  const response = await app.inject({
    url: '/api/auth/ok',
    remoteAddress: '10.0.0.2',
    headers: { 'x-forwarded-for': '203.0.113.9', 'x-real-ip': '198.51.100.7' },
  })
  await app.close()
  return response.body
}

test('a client cannot choose the address its sign-in attempts are counted under', async () => {
  assert.equal(await addressSeenByAuth(), '10.0.0.2')
  assert.equal(await addressSeenByAuth('x-real-ip'), '198.51.100.7')
})

test('production refuses to start without an auth secret', () => {
  assert.throws(() => assertAuthConfigured({ NODE_ENV: 'production' }), /BETTER_AUTH_SECRET/)
  assertAuthConfigured({ NODE_ENV: 'production', BETTER_AUTH_SECRET: 'fictional' })
  assertAuthConfigured({ NODE_ENV: 'development' })
})
