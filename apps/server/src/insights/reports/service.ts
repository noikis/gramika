import { InsightsReportSnapshot } from '@gramota/contracts'
import type { AnalysisScope } from '../../database/repositories/insights-repository'
import type { SqliteDatabase } from '../../database/sqlite-database'
import { createAnalyticsService, DAY_MS, iso, monday } from '../analytics/service'
import { statistics } from '../analytics/statistics'
import { weaknessStatistics } from '../analytics/weaknesses'
import {
  activeRanges,
  compareWeekly,
  inActiveRanges,
  sampleCoverage,
  type ReportPeriod,
} from './generator'

const WEEK_MS = 7 * DAY_MS
const REPORT_WAIT_MS = 6 * 60 * 60 * 1000
const REPORT_TOP = 5

export function createWeeklyReports(
  db: Pick<SqliteDatabase, 'analysisSettings' | 'drizzle' | 'insights' | 'reports'>,
  dailyUtcMinute: number,
  hasProcessor: boolean,
) {
  const analytics = createAnalyticsService(db)
  // Cursor only limits work per tick. The unique snapshot key handles restarts and multiple instances.
  let after: AnalysisScope | undefined
  let lastWeek: string | undefined

  function generate(
    scope: AnalysisScope,
    period: ReportPeriod,
    now: number,
    waitForProcessing: boolean,
  ) {
    return db.drizzle.transaction(
      () => {
        const { userId, language } = scope
        const preferences = db.analysisSettings.get(userId)
        if (
          !preferences.enabled ||
          !preferences.weeklyReportsEnabled ||
          db.reports.has(scope, period.from)
        )
          return false
        const activations = db.analysisSettings.activations(userId)
        const currentRanges = activeRanges(period, activations)
        if (!currentRanges.length) return false
        const coverage = sampleCoverage(
          currentRanges.map((range) => analytics.coverage(scope, range)),
        )
        if (!coverage.completed || (waitForProcessing && (coverage.pending || coverage.processing)))
          return false

        const previousPeriod = { from: iso(Date.parse(period.from) - WEEK_MS), to: period.from }
        const previousRanges = activeRanges(previousPeriod, activations)
        const priorCoverage = sampleCoverage(
          previousRanges.map((range) => analytics.coverage(scope, range)),
        )
        const history = analytics.observations(
          scope,
          { to: period.to },
          preferences.includePunctuation,
        )
        const current = history.filter((row) => inActiveRanges(row, currentRanges))
        const previous = history.filter((row) => inActiveRanges(row, previousRanges))
        const { metrics, distribution } = statistics(current)
        const whole = (ranges: ReportPeriod[], week: ReportPeriod) =>
          ranges.length === 1 && ranges[0].from === week.from && ranges[0].to === week.to
        const comparison = compareWeekly(
          { coverage, metrics },
          {
            coverage: priorCoverage,
            metrics: statistics(previous).metrics,
            period: previousPeriod,
          },
          whole(currentRanges, period) && whole(previousRanges, previousPeriod),
        )
        const recentFrom = iso(Date.parse(period.to) - 30 * DAY_MS)
        const ranked = weaknessStatistics(history, period, recentFrom, preferences.prioritizeRecent)
        const weekFrequency = new Map(
          distribution.rules.map(({ id, occurrences, affectedTexts }) => [
            id,
            { occurrences, affectedTexts },
          ]),
        )
        const reportRules = ranked
          .filter((item) => item.recurringSince && weekFrequency.has(item.classification.rule.id))
          .map((item) => ({ ...item, period: weekFrequency.get(item.classification.rule.id)! }))
        const incomplete = analytics.coverage(scope, { to: period.to }).remaining > 0
        // Include earlier activity in chronology, including backfill; only threshold crossings
        // during this report's active ranges qualify.
        const newlyRecurring = incomplete
          ? []
          : reportRules.filter(
              ({ recurringSince }) =>
                recurringSince && inActiveRanges({ submittedAt: recurringSince }, currentRanges),
            )
        return db.reports.insert(
          userId,
          InsightsReportSnapshot.parse({
            version: 1,
            templateKey: 'insights.reports.weekly.v1',
            language,
            period,
            generatedAt: iso(now),
            preferences,
            activeRanges: currentRanges,
            coverage,
            metrics,
            comparison,
            categories: distribution.categories.slice(0, REPORT_TOP),
            topics: distribution.topics.slice(0, REPORT_TOP),
            recurring: reportRules.slice(0, REPORT_TOP),
            newRecurring: {
              state: incomplete ? 'incomplete-history' : 'known',
              items: newlyRecurring,
            },
          }),
        )
      },
      { behavior: 'immediate' },
    )
  }

  return {
    tick(now: number) {
      const end = monday(now)
      const scheduledAt = end + dailyUtcMinute * 60_000
      if (now < scheduledAt) return 0
      const period = { from: iso(end - WEEK_MS), to: iso(end) }
      if (lastWeek !== period.from) after = undefined
      lastWeek = period.from
      const waitForProcessing =
        hasProcessor && now < Math.min(end + DAY_MS, scheduledAt + REPORT_WAIT_MS)
      const candidates = db.reports.candidates(period, after)
      const generated = candidates.filter((scope) =>
        generate(scope, period, now, waitForProcessing),
      ).length
      after = candidates.length === 32 ? candidates.at(-1) : undefined
      return generated
    },
  }
}
