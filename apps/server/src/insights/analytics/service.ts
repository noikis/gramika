import type {
  InsightsAffectedQuery,
  InsightsOverviewQuery,
  InsightsPeriod,
  InsightsWeaknessQuery,
} from '@gramota/contracts'
import {
  type AnalysisScope,
  type ObservationRange,
  summarizeCoverage,
} from '../../database/repositories/insights-repository'
import type { SqliteDatabase } from '../../database/sqlite-database'
import {
  classification,
  filterRules,
  isPunctuation,
  matchesClassification,
  type ClassificationFilters,
} from './classification'
import { rate, rounded, statistics, type Observation } from './statistics'
import { weaknessStatistics, within } from './weaknesses'

export const DAY_MS = 86_400_000
export const iso = (time: number) => new Date(time).toISOString()
const days = { '7d': 7, '30d': 30, '90d': 90 }
export function periodRange(period: InsightsPeriod, now: number) {
  return { from: period === 'all' ? undefined : iso(now - days[period] * DAY_MS), to: iso(now) }
}

export function monday(time: number) {
  const date = new Date(time)
  date.setUTCHours(0, 0, 0, 0)
  return date.getTime() - ((date.getUTCDay() + 6) % 7) * DAY_MS
}

type Granularity = 'day' | 'week' | 'month' | 'year'
function bucketStart(time: number, granularity: Granularity) {
  if (granularity === 'week') return monday(time)
  const date = new Date(time)
  date.setUTCHours(0, 0, 0, 0)
  if (granularity === 'month' || granularity === 'year') date.setUTCDate(1)
  if (granularity === 'year') date.setUTCMonth(0)
  return date.getTime()
}

function nextBucket(time: number, granularity: Granularity) {
  if (granularity === 'day' || granularity === 'week')
    return time + (granularity === 'day' ? 1 : 7) * DAY_MS
  const date = new Date(time)
  if (granularity === 'month') date.setUTCMonth(date.getUTCMonth() + 1)
  else date.setUTCFullYear(date.getUTCFullYear() + 1)
  return date.getTime()
}

type Database = Pick<SqliteDatabase, 'insights' | 'analysisSettings' | 'drizzle'>
type DailyCoverage = ReturnType<Database['insights']['coverageRows']>
function timeline(
  period: InsightsPeriod,
  range: ReturnType<typeof periodRange>,
  rows: DailyCoverage,
  observations: Observation[],
  topics: ReturnType<typeof statistics>['distribution']['topics'],
) {
  const start = range.from ?? rows[0]?.date
  const granularity: Granularity =
    period === '7d' || period === '30d'
      ? 'day'
      : period === '90d'
        ? 'week'
        : start && Date.parse(range.to) - Date.parse(start) > 5 * 366 * DAY_MS
          ? 'year'
          : 'month'
  if (!start) return { granularity, trends: [] }

  const coverageByTime = new Map<number, DailyCoverage>()
  for (const row of rows) {
    const key = bucketStart(Date.parse(row.date), granularity)
    const group = coverageByTime.get(key) ?? []
    group.push(row)
    coverageByTime.set(key, group)
  }
  const observationsByTime = new Map<number, Observation[]>()
  for (const row of observations) {
    const key = bucketStart(Date.parse(row.submittedAt), granularity)
    const group = observationsByTime.get(key) ?? []
    group.push(row)
    observationsByTime.set(key, group)
  }

  const trends = []
  for (
    let time = bucketStart(Date.parse(start), granularity);
    iso(time) < range.to;
    time = nextBucket(time, granularity)
  ) {
    const { metrics, distribution } = statistics(observationsByTime.get(time) ?? [])
    const trendTopics = new Map(distribution.topics.map((row) => [row.id, row.occurrences]))
    trends.push({
      from: iso(time) < start && range.from ? range.from : iso(time),
      to: [iso(nextBucket(time, granularity)), range.to].sort()[0],
      metrics,
      coverage: summarizeCoverage(coverageByTime.get(time) ?? []),
      topics: topics.map(({ id, label, labelKey }) => {
        const mistakes = trendTopics.get(id) ?? 0
        return {
          id,
          label,
          labelKey,
          mistakes,
          words: metrics.words,
          mistakesPer100Words: rounded(rate(mistakes, metrics.words)),
        }
      }),
    })
  }
  return { granularity, trends }
}

export function createAnalyticsService(db: Database) {
  function observations(
    scope: AnalysisScope,
    range: ObservationRange,
    includePunctuation: boolean,
    filters: ClassificationFilters = {},
  ): Observation[] {
    return db.insights
      .analyticalObservations(scope, range)
      .map(({ rules, taxonomyVersion, ...observation }) => ({
        ...observation,
        mistakes: rules
          .map((id) => classification(scope.language, taxonomyVersion, id))
          .filter(
            (path) =>
              (includePunctuation || !isPunctuation(path)) && matchesClassification(path, filters),
          ),
      }))
  }
  const coverage = (scope: AnalysisScope, range: ObservationRange) =>
    summarizeCoverage(db.insights.coverageRows(scope, range))

  return {
    observations,
    coverage,
    overview(userId: string, query: InsightsOverviewQuery, now: number) {
      return db.drizzle.transaction(() => {
        const { language, period, category } = query
        const scope = { userId, language }
        const range = periodRange(period, now)
        const { includePunctuation } = db.analysisSettings.get(userId)
        const selected = observations(scope, range, includePunctuation, { category })
        const aggregate = statistics(selected)
        const rows = db.insights.coverageRows(scope, range, true)
        return {
          language,
          period,
          range: { from: range.from ?? null, to: range.to },
          includePunctuation,
          category: category ?? null,
          coverage: summarizeCoverage(rows),
          ...aggregate,
          ...timeline(period, range, rows, selected, aggregate.distribution.topics),
        }
      })
    },
    weaknesses(userId: string, query: InsightsWeaknessQuery, now: number) {
      return db.drizzle.transaction(() => {
        const { language, period, category, topic, rule } = query
        const scope = { userId, language }
        const range = periodRange(period, now)
        const recentFrom = iso(now - 30 * DAY_MS)
        const { includePunctuation, prioritizeRecent } = db.analysisSettings.get(userId)
        const selected = observations(scope, { to: range.to }, includePunctuation, {
          category,
          topic,
          rule,
        })
        let rank = 0
        const items = weaknessStatistics(selected, range, recentFrom, prioritizeRecent)
          .filter((item) => item.recurringSince || topic || rule)
          .map((item) => ({ ...item, rank: item.recurringSince ? ++rank : null }))
        const frequency = (scope: ObservationRange) => {
          let occurrences = 0
          let affectedTexts = 0
          for (const { submittedAt, mistakes } of selected) {
            if (!mistakes.length || !within(submittedAt, scope)) continue
            occurrences += mistakes.length
            affectedTexts++
          }
          return { occurrences, affectedTexts }
        }
        return {
          language,
          period,
          range: { from: range.from ?? null, to: range.to },
          recentFrom,
          includePunctuation,
          prioritizeRecent,
          filters: { category: category ?? null, topic: topic ?? null, rule: rule ?? null },
          coverage: coverage(scope, range),
          frequency: {
            period: frequency(range),
            recent: frequency({ from: recentFrom }),
            allTime: frequency({}),
          },
          items,
        }
      })
    },
    affected(userId: string, query: InsightsAffectedQuery, now: number) {
      return db.drizzle.transaction(() => {
        const { language, period, category, topic, rule, limit } = query
        const { includePunctuation } = db.analysisSettings.get(userId)
        const before = query.before?.split('/')
        const rows = db.insights.affectedPage({ userId, language }, periodRange(period, now), {
          before: before ? { submittedAt: before[0], correctionId: before[1] } : undefined,
          classifications:
            category || topic || rule || !includePunctuation
              ? filterRules(language, { category, topic, rule }, includePunctuation)
              : undefined,
          limit,
        })
        const items = rows.slice(0, limit)
        const last = items.at(-1)
        return {
          items,
          nextBefore:
            rows.length > limit && last ? `${last.submittedAt}/${last.correctionId}` : null,
        }
      })
    },
  }
}
