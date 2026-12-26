import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAuth } from '../src/auth'
import { SqliteDatabase } from '../src/database'

test('ALLOWED_EMAILS restricts new accounts but not existing sign-ins', async (t) => {
  const database = new SqliteDatabase(':memory:')
  t.after(() => database.close())
  const baseURL = 'http://localhost:9324'
  const environment = {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_SECRET: 'fictional-allowlist-test-secret',
  }
  const post = (auth: ReturnType<typeof createAuth>, path: string, email: string) =>
    auth.handler(
      new Request(`${baseURL}/api/auth/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: baseURL },
        body: JSON.stringify({ email, name: 'guest', password: 'A Local Test Password 1' }),
      }),
    )

  const open = createAuth(database, environment)
  assert.equal((await post(open, 'sign-up/email', 'early@example.test')).status, 200)

  const restricted = createAuth(database, {
    ...environment,
    ALLOWED_EMAILS: ' Relative@Example.test , other@example.test ',
  })
  assert.equal((await post(restricted, 'sign-up/email', 'relative@example.test')).status, 200)
  const rejected = await post(restricted, 'sign-up/email', 'stranger@example.test')
  assert.equal(rejected.status, 403)
  assert.equal(((await rejected.json()) as { code: string }).code, 'SIGNUP_NOT_ALLOWED')
  assert.equal((await post(restricted, 'sign-in/email', 'early@example.test')).status, 200)
})
