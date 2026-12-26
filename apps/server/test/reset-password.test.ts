import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { resetPassword } from '../src/admin/reset-password'
import { createAuth } from '../src/auth'
import { SqliteDatabase } from '../src/database'

test('resetting a password replaces it and signs the user out', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gramika-reset-'))
  const path = join(directory, 'test.sqlite')
  const database = new SqliteDatabase(path)
  t.after(() => {
    database.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const baseURL = 'http://localhost:9325'
  const auth = createAuth(database, {
    BETTER_AUTH_URL: baseURL,
    BETTER_AUTH_SECRET: 'fictional-reset-test-secret',
  })
  const post = (route: string, body: object) =>
    auth.handler(
      new Request(`${baseURL}/api/auth/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: baseURL },
        body: JSON.stringify(body),
      }),
    )
  const email = 'relative@example.test'
  const oldPassword = 'A Local Test Password 1'
  const signUp = await post('sign-up/email', { email, name: 'relative', password: oldPassword })
  const cookie = signUp.headers.getSetCookie().join('; ')

  const password = await resetPassword(path, ' Relative@Example.test ')

  assert.equal(await auth.api.getSession({ headers: new Headers({ cookie }) }), null)
  assert.equal((await post('sign-in/email', { email, password: oldPassword })).status, 401)
  assert.equal((await post('sign-in/email', { email, password })).status, 200)
  await assert.rejects(resetPassword(path, 'nobody@example.test'), /No password account/)
})
