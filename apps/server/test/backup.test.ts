import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { backupDatabase } from '../src/admin/backup'
import { createAuth } from '../src/auth'
import { SqliteDatabase } from '../src/database'

test('a backup of a running database restores accounts, and old backups are pruned', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'gramika-backup-'))
  // Hooks run in the order added, and Windows cannot delete an open database.
  const open: SqliteDatabase[] = []
  t.after(() => {
    for (const database of open) database.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const path = join(directory, 'live.sqlite')
  const baseURL = 'http://localhost:9326'
  const environment = { BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: 'fictional-backup-secret' }
  const post = (database: SqliteDatabase, route: string) =>
    createAuth(database, environment).handler(
      new Request(`${baseURL}/api/auth/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: baseURL },
        body: JSON.stringify({
          email: 'relative@example.test',
          name: 'relative',
          password: 'A Local Test Password 1',
        }),
      }),
    )

  const live = new SqliteDatabase(path)
  open.push(live)
  assert.equal((await post(live, 'sign-up/email')).status, 200)
  await backupDatabase(path, new Date('2026-01-01T00:00:00Z'), 2)
  await backupDatabase(path, new Date('2026-01-02T00:00:00Z'), 2)
  const latest = await backupDatabase(path, new Date('2026-01-03T00:00:00Z'), 2)
  assert.equal(readdirSync(dirname(latest)).length, 2)

  const restoredPath = join(directory, 'restored.sqlite')
  copyFileSync(latest, restoredPath)
  const restored = new SqliteDatabase(restoredPath)
  open.push(restored)
  assert.equal((await post(restored, 'sign-in/email')).status, 200)
})
