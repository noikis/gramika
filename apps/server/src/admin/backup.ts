import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import Database from 'better-sqlite3'
import { parseConfig, readEnvironment } from '../config'

const KEPT_BACKUPS = 14
const BACKUP_NAME = /^gramota-.*\.sqlite$/u

// Copying the file of a running server can catch a half-written page; SQLite's backup cannot.
export async function backupDatabase(
  databasePath: string,
  now = new Date(),
  kept = KEPT_BACKUPS,
): Promise<string> {
  const directory = join(dirname(databasePath), 'backups')
  mkdirSync(directory, { recursive: true })
  const target = join(directory, `gramota-${now.toISOString().replace(/[:.]/gu, '-')}.sqlite`)
  const source = new Database(databasePath, { fileMustExist: true })
  try {
    await source.backup(target)
  } finally {
    source.close()
  }

  const copy = new Database(target, { readonly: true })
  try {
    if (copy.pragma('integrity_check', { simple: true }) !== 'ok')
      throw new Error(`The backup failed its integrity check: ${target}`)
  } finally {
    copy.close()
  }

  const backups = readdirSync(directory).filter((name) => BACKUP_NAME.test(name))
  for (const name of backups.sort().slice(0, -kept)) rmSync(join(directory, name))
  return target
}

if (require.main === module)
  backupDatabase(parseConfig(readEnvironment()).databasePath).then(
    (target) => process.stdout.write(`${target}\n`),
    (error: unknown) => {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
      process.exitCode = 1
    },
  )
