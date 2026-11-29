import type Database from 'better-sqlite3'
import { join } from 'node:path'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import type { DatabaseClient } from './sqlite-database'

const MIGRATIONS_FOLDER = join(__dirname, '../../drizzle')

export function migrateDatabase(db: DatabaseClient & { $client: Database.Database }) {
  // SQLite requires disabling FK enforcement before the transaction that rebuilds
  // the parent corrections table. The migration checks all references before commit.
  const sqlite = db.$client
  const foreignKeys = sqlite.pragma('foreign_keys', { simple: true })
  sqlite.pragma('foreign_keys = OFF')
  try {
    migrate(db, { migrationsFolder: MIGRATIONS_FOLDER })
  } finally {
    if (foreignKeys) sqlite.pragma('foreign_keys = ON')
  }
}
