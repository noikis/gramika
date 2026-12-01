import { CorrectionLanguage } from '@gramota/contracts'
import { and, eq, isNull } from 'drizzle-orm'
import { z } from 'zod'
import { analysisActivations, analysisScopes, analysisSettings } from '../schema'
import type { DatabaseClient } from '../sqlite-database'
import { defaultAnalysisSettings } from '../../insights/processing-types'

const Settings = z.strictObject({
  enabled: z.boolean(),
  includePunctuation: z.boolean(),
  prioritizeRecent: z.boolean(),
  weeklyReportsEnabled: z.boolean(),
})
const SettingsPatch = Settings.partial()

export function createAnalysisSettingsRepository(db: DatabaseClient) {
  function get(userId: string): z.infer<typeof Settings> {
    const row = db.select().from(analysisSettings).where(eq(analysisSettings.userId, userId)).get()
    return {
      enabled: row?.enabled ?? defaultAnalysisSettings.enabled,
      includePunctuation: row?.includePunctuation ?? defaultAnalysisSettings.includePunctuation,
      prioritizeRecent: row?.prioritizeRecent ?? defaultAnalysisSettings.prioritizeRecent,
      weeklyReportsEnabled:
        row?.weeklyReportsEnabled ?? defaultAnalysisSettings.weeklyReportsEnabled,
    }
  }

  return {
    get,
    update(userId: string, patch: z.input<typeof SettingsPatch>, now: number) {
      const values = SettingsPatch.parse(patch)
      return db.transaction(
        (tx) => {
          const previous = get(userId)
          const next = {
            enabled: values.enabled ?? previous.enabled,
            includePunctuation: values.includePunctuation ?? previous.includePunctuation,
            prioritizeRecent: values.prioritizeRecent ?? previous.prioritizeRecent,
            weeklyReportsEnabled: values.weeklyReportsEnabled ?? previous.weeklyReportsEnabled,
          }
          tx.insert(analysisSettings)
            .values({ userId, ...next })
            .onConflictDoUpdate({ target: analysisSettings.userId, set: next })
            .run()
          if (next.enabled && !previous.enabled) {
            tx.insert(analysisActivations).values({ userId, startedAt: now }).run()
            tx.insert(analysisScopes)
              .values(CorrectionLanguage.options.map((language) => ({ userId, language })))
              .onConflictDoNothing()
              .run()
          } else if (!next.enabled && previous.enabled) {
            tx.update(analysisActivations)
              .set({ endedAt: now })
              .where(
                and(eq(analysisActivations.userId, userId), isNull(analysisActivations.endedAt)),
              )
              .run()
            tx.update(analysisScopes)
              .set({ manualRequested: false })
              .where(eq(analysisScopes.userId, userId))
              .run()
          }
          return next
        },
        { behavior: 'immediate' },
      )
    },
    activations(userId: string) {
      return db
        .select({ startedAt: analysisActivations.startedAt, endedAt: analysisActivations.endedAt })
        .from(analysisActivations)
        .where(eq(analysisActivations.userId, userId))
        .orderBy(analysisActivations.startedAt, analysisActivations.id)
        .all()
    },
  }
}
