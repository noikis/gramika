import { randomBytes } from 'node:crypto'
import Database from 'better-sqlite3'
import { hashPassword } from 'better-auth/crypto'
import { parseConfig, readEnvironment } from '../config'

// The app has no email service, so whoever runs the server resets passwords for the family.
export async function resetPassword(databasePath: string, email: string): Promise<string> {
  // Opens the file directly: the application database class recovers in-flight work on startup,
  // which would interrupt requests of a running server.
  const db = new Database(databasePath, { fileMustExist: true })
  try {
    db.pragma('foreign_keys = ON')
    const password = randomBytes(12).toString('base64url')
    const hash = await hashPassword(password)
    db.transaction(() => {
      const account = db
        .prepare(
          `SELECT account.id, account.user_id AS userId FROM account
           JOIN user ON user.id = account.user_id
           WHERE user.email = ? AND account.provider_id = 'credential'`,
        )
        .get(email.trim().toLowerCase()) as { id: string; userId: string } | undefined
      if (!account) throw new Error('No password account exists for that email address.')
      db.prepare('UPDATE account SET password = ?, updated_at = ? WHERE id = ?').run(
        hash,
        Date.now(),
        account.id,
      )
      db.prepare('DELETE FROM session WHERE user_id = ?').run(account.userId)
    })()
    return password
  } finally {
    db.close()
  }
}

async function main() {
  const email = process.argv[2]
  if (!email) throw new Error('Usage: node dist/admin/reset-password.js <email>')
  const password = await resetPassword(parseConfig(readEnvironment()).databasePath, email)
  process.stdout.write(`New password for ${email}: ${password}\n`)
}

if (require.main === module)
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
