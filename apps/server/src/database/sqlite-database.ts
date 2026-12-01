import {
  createExplanationRepository,
  recoverInterruptedExplanations,
} from './repositories/explanation-repository'
import Database from 'better-sqlite3'
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { migrateDatabase } from './migrations'
import {
  createCorrectionRepository,
  recoverInterruptedAttempts,
} from './repositories/correction-repository'
import { createHistoryRepository, registerHistorySearch } from './repositories/history-repository'
import { createModelPreferenceRepository } from './repositories/model-preference-repository'
import { createAnalysisSettingsRepository } from './repositories/analysis-settings-repository'
import { createInsightsRepository } from './repositories/insights-repository'
import { createAnalysisQueueRepository } from './repositories/analysis-queue-repository'
import { createReportRepository } from './repositories/report-repository'
import { countOriginalWords } from '../insights/analytics/statistics'
import * as schema from './schema'

const BUSY_TIMEOUT_MS = 5000

export type DatabaseClient = BetterSQLite3Database<typeof schema>

export class SqliteDatabase {
  readonly explanations: ReturnType<typeof createExplanationRepository>
  readonly db: Database.Database
  readonly corrections: ReturnType<typeof createCorrectionRepository>
  readonly history: ReturnType<typeof createHistoryRepository>
  readonly modelPreferences: ReturnType<typeof createModelPreferenceRepository>
  readonly analysisSettings: ReturnType<typeof createAnalysisSettingsRepository>
  readonly insights: ReturnType<typeof createInsightsRepository>
  readonly analysisQueue: ReturnType<typeof createAnalysisQueueRepository>
  readonly reports: ReturnType<typeof createReportRepository>
  readonly drizzle

  constructor(path: string, now = new Date().toISOString()) {
    this.db = this.openConnection(path)

    try {
      registerHistorySearch(this.db)
      this.db.function('insights_words', { deterministic: true }, countOriginalWords)
      const database = this.createDrizzleClient()
      this.drizzle = database
      migrateDatabase(database)
      recoverInterruptedAttempts(database, now)
      recoverInterruptedExplanations(database, now)

      this.explanations = createExplanationRepository(database)
      this.corrections = createCorrectionRepository(database)
      this.analysisSettings = createAnalysisSettingsRepository(database)
      this.insights = createInsightsRepository(database)
      this.analysisQueue = createAnalysisQueueRepository(database, this.insights)
      this.reports = createReportRepository(database)
      this.history = createHistoryRepository(database, (id, timestamp) =>
        this.insights.reconcile(id, timestamp, false),
      )
      this.modelPreferences = createModelPreferenceRepository(database)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  close() {
    this.db.close()
  }

  checkHealth() {
    this.modelPreferences.get()
  }

  private openConnection(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })

    const db = new Database(path, { timeout: BUSY_TIMEOUT_MS })
    try {
      db.pragma('foreign_keys = ON')
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }

  private createDrizzleClient() {
    return drizzle(this.db, { logger: false, schema })
  }
}
