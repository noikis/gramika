import { sql } from 'drizzle-orm'
import {
  type AnySQLiteColumn,
  check,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type {
  ExplanationAttempt,
  ExplanationRequest,
  CorrectionLanguage,
  HistoryRequest,
  InsightsReportSnapshot,
} from '@gramota/contracts'
import type { AnalysisSpan } from '../insights/types'
import { defaultAnalysisSettings, type AnalysisJobStatus } from '../insights/processing-types'

// Match ECMAScript trim and normalize CRLF and lone CR without altering internal text.
export const normalizedAnalysisOriginal = (column: AnySQLiteColumn) => sql<string>`trim(
  replace(replace(${column}, char(13, 10), char(10)), char(13), char(10)),
  char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197,
       8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)
)`

export const user = sqliteTable('user', {
  id: text('id').primaryKey().notNull(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const session = sqliteTable('session', {
  id: text('id').primaryKey().notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  token: text('token').notNull().unique(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
})

export const account = sqliteTable('account', {
  id: text('id').primaryKey().notNull(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: integer('access_token_expires_at', { mode: 'timestamp_ms' }),
  refreshTokenExpiresAt: integer('refresh_token_expires_at', { mode: 'timestamp_ms' }),
  scope: text('scope'),
  password: text('password'),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey().notNull(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
  updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull(),
})

export const corrections = sqliteTable(
  'corrections',
  {
    id: text('id').primaryKey().notNull(),
    userId: text('user_id').references(() => user.id),
    createdAt: text('created_at').notNull(),
    lastUsedAt: text('last_used_at').notNull().default(''),
    deletedAt: text('deleted_at'),
    originalText: text('original_text').notNull(),
    language: text('language').$type<CorrectionLanguage>().notNull().default('ru'),
    analysisOriginal: text('analysis_original').generatedAlwaysAs(
      (): ReturnType<typeof normalizedAnalysisOriginal> =>
        normalizedAnalysisOriginal(corrections.originalText),
      { mode: 'virtual' },
    ),
  },
  (table) => [
    index('corrections_analysis_original')
      .on(table.userId, table.language, table.analysisOriginal, table.createdAt, table.id)
      .where(sql`${table.userId} IS NOT NULL`),
    index('corrections_analysis_scan').on(table.userId, table.language, table.createdAt, table.id),
  ],
)
export const modelRequests = sqliteTable(
  'model_requests',
  {
    id: text('id').primaryKey().notNull(),
    correctionId: text('correction_id')
      .notNull()
      .references(() => corrections.id),
    requestedModel: text('requested_model').notNull(),
    mode: text('mode').$type<HistoryRequest['mode']>().notNull().default('strict'),
    returnedModel: text('returned_model'),
    provider: text('provider'),
    openrouterGenerationId: text('openrouter_generation_id'),
    promptVersion: text('prompt_version').notNull(),
    parameters: text('parameters_json', { mode: 'json' }).$type<object>().notNull(),
    correctedText: text('corrected_text'),
    startedAt: text('started_at').notNull(),
    endedAt: text('ended_at'),
    appRequestTimeMs: integer('duration_ms'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    totalTokens: integer('total_tokens'),
    reasoningTokens: integer('reasoning_tokens'),
    cachedInputTokens: integer('cached_input_tokens'),
    cacheWriteTokens: integer('cache_write_tokens'),
    costUsd: real('cost_usd'),
    generationTimeMs: real('generation_time_ms'),
    upstreamInferenceCostUsd: real('upstream_inference_cost_usd'),
    upstreamPromptCostUsd: real('upstream_prompt_cost_usd'),
    upstreamCompletionCostUsd: real('upstream_completion_cost_usd'),
    routingStrategy: text('routing_strategy'),
    routingRegion: text('routing_region'),
    routingAttempt: integer('routing_attempt'),
    isByok: integer('is_byok', { mode: 'boolean' }),
    finishReason: text('finish_reason'),
    status: text('status').$type<HistoryRequest['status']>().notNull(),
    analysisApproved: integer('analysis_approved', { mode: 'boolean' }).notNull().default(true),
    errorCode: text('error_code'),
    errorMessage: text('error_message'),
  },
  (table) => [
    index('model_requests_correction').on(table.correctionId),
    check('requests_mode', sql`${table.mode} IN ('strict', 'gentle-rewrite')`),
    check('requests_parameters_json', sql`json_valid(${table.parameters})`),
    ...[
      table.appRequestTimeMs,
      table.inputTokens,
      table.outputTokens,
      table.totalTokens,
      table.reasoningTokens,
      table.cachedInputTokens,
      table.cacheWriteTokens,
      table.costUsd,
      table.generationTimeMs,
      table.upstreamInferenceCostUsd,
      table.upstreamPromptCostUsd,
      table.upstreamCompletionCostUsd,
      table.routingAttempt,
    ].map((column) => check(`${column.name}_nonnegative`, sql`${column} >= 0`)),
    check('requests_is_byok', sql`${table.isByok} IN (0, 1)`),
    check('requests_status', sql`${table.status} IN ('pending', 'succeeded', 'failed')`),
    check(
      'requests_outcome',
      sql`
    (${table.status} = 'pending'
      AND ${table.correctedText} IS NULL AND ${table.endedAt} IS NULL
      AND ${table.appRequestTimeMs} IS NULL AND ${table.errorCode} IS NULL
      AND ${table.errorMessage} IS NULL)
    OR (${table.status} = 'succeeded'
      AND length(${table.correctedText}) > 0 AND ${table.correctedText} IS NOT NULL
      AND ${table.endedAt} IS NOT NULL AND ${table.appRequestTimeMs} IS NOT NULL
      AND ${table.errorCode} IS NULL AND ${table.errorMessage} IS NULL)
    OR (${table.status} = 'failed'
      AND ${table.correctedText} IS NULL AND ${table.endedAt} IS NOT NULL
      AND ${table.errorCode} IS NOT NULL AND ${table.errorMessage} IS NOT NULL)`,
    ),
  ],
)

export const modelPreference = sqliteTable(
  'model_preference',
  {
    id: integer('id').primaryKey(),
    userId: text('user_id').references(() => user.id, { onDelete: 'cascade' }),
    modelId: text('model_id').notNull(),
  },
  (table) => [check('model_preference_singleton', sql`${table.id} = 1`)],
)

export const userModelPreference = sqliteTable('user_model_preference', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  modelId: text('model_id').notNull(),
})

export const explanations = sqliteTable(
  'explanations',
  {
    requestId: text('request_id')
      .notNull()
      .references(() => modelRequests.id),
    originalStart: integer('original_start').notNull(),
    originalEnd: integer('original_end').notNull(),
    correctedStart: integer('corrected_start').notNull(),
    correctedEnd: integer('corrected_end').notNull(),
    explanation: text('explanation').notNull(),
    deletedAt: text('deleted_at'),
    selectionKey: text('selection_key').notNull().default('legacy'),
    selection: text('selection_json', { mode: 'json' }).$type<ExplanationRequest>(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.requestId,
        table.originalStart,
        table.originalEnd,
        table.correctedStart,
        table.correctedEnd,
        table.selectionKey,
      ],
    }),
    check(
      'explanation_original_range',
      sql`${table.originalStart} >= 0 AND ${table.originalEnd} >= ${table.originalStart}`,
    ),
    check(
      'explanation_corrected_range',
      sql`${table.correctedStart} >= 0 AND ${table.correctedEnd} >= ${table.correctedStart}`,
    ),
    check('explanation_nonempty', sql`length(trim(${table.explanation})) > 0`),
    check(
      'explanation_selection_json',
      sql`${table.selection} IS NULL OR json_valid(${table.selection})`,
    ),
  ],
)

export const explanationAttempts = sqliteTable(
  'explanation_attempts',
  {
    id: text('id').primaryKey().notNull(),
    requestId: text('request_id')
      .notNull()
      .references(() => modelRequests.id),
    record: text('record_json', { mode: 'json' }).$type<ExplanationAttempt>().notNull(),
  },
  (table) => [check('explanation_attempt_record_json', sql`json_valid(${table.record})`)],
)

export const analysisSettings = sqliteTable('analysis_settings', {
  userId: text('user_id')
    .primaryKey()
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  enabled: integer('enabled', { mode: 'boolean' })
    .notNull()
    .default(defaultAnalysisSettings.enabled),
  includePunctuation: integer('include_punctuation', { mode: 'boolean' })
    .notNull()
    .default(defaultAnalysisSettings.includePunctuation),
  prioritizeRecent: integer('prioritize_recent', { mode: 'boolean' })
    .notNull()
    .default(defaultAnalysisSettings.prioritizeRecent),
  weeklyReportsEnabled: integer('weekly_reports_enabled', { mode: 'boolean' })
    .notNull()
    .default(defaultAnalysisSettings.weeklyReportsEnabled),
})

export const analysisActivations = sqliteTable(
  'analysis_activations',
  {
    id: integer('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => analysisSettings.userId, { onDelete: 'cascade' }),
    startedAt: integer('started_at').notNull(),
    endedAt: integer('ended_at'),
  },
  (table) => [
    index('analysis_activations_user').on(table.userId, table.startedAt),
    uniqueIndex('analysis_activations_open')
      .on(table.userId)
      .where(sql`${table.endedAt} IS NULL`),
  ],
)

export const analysisScopes = sqliteTable(
  'analysis_scopes',
  {
    userId: text('user_id')
      .notNull()
      .references(() => analysisSettings.userId, { onDelete: 'cascade' }),
    language: text('language').$type<CorrectionLanguage>().notNull(),
    scanDate: text('scan_date'),
    scanId: text('scan_id'),
    scanComplete: integer('scan_complete', { mode: 'boolean' }).notNull().default(false),
    manualRequested: integer('manual_requested', { mode: 'boolean' }).notNull().default(false),
    lastServed: integer('last_served').notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.userId, table.language] })],
)

export const analysisDirtyCorrections = sqliteTable(
  'analysis_dirty_corrections',
  {
    correctionId: text('correction_id')
      .primaryKey()
      .notNull()
      .references(() => corrections.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => analysisSettings.userId, { onDelete: 'cascade' }),
    language: text('language').$type<CorrectionLanguage>().notNull(),
    createdAt: text('created_at').notNull(),
  },
  (table) => [
    index('analysis_dirty_scope').on(
      table.userId,
      table.language,
      table.createdAt,
      table.correctionId,
    ),
  ],
)

export const analysisSubmissions = sqliteTable(
  'analysis_submissions',
  {
    id: text('id')
      .primaryKey()
      .notNull()
      .references(() => corrections.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => analysisSettings.userId, { onDelete: 'cascade' }),
    language: text('language').$type<CorrectionLanguage>().notNull(),
    submittedAt: text('submitted_at').notNull(),
    representativeRequestId: text('representative_request_id').references(() => modelRequests.id, {
      onDelete: 'set null',
    }),
    analysisId: integer('analysis_id').references((): AnySQLiteColumn => correctionAnalyses.id, {
      onDelete: 'set null',
    }),
  },
  (table) => [
    index('analysis_submission_scope').on(
      table.userId,
      table.language,
      table.submittedAt,
      table.id,
    ),
  ],
)

export const correctionAnalyses = sqliteTable(
  'correction_analyses',
  {
    id: integer('id').primaryKey(),
    submissionId: text('submission_id')
      .notNull()
      .references(() => analysisSubmissions.id, { onDelete: 'cascade' }),
    sourceRequestId: text('source_request_id')
      .notNull()
      .references(() => modelRequests.id, { onDelete: 'cascade' }),
    status: text('status').$type<AnalysisJobStatus>().notNull().default('pending'),
    attemptCount: integer('attempt_count').notNull().default(0),
    manualRetries: integer('manual_retries').notNull().default(0),
    retryAt: integer('retry_at'),
    claimId: text('claim_id').references(() => analysisAttempts.id),
    failureCode: text('failure_code'),
    failureRetryable: integer('failure_retryable', { mode: 'boolean' }).notNull().default(false),
    createdAt: integer('created_at').notNull(),
    completedAt: integer('completed_at'),
    requestedModel: text('requested_model'),
    returnedModel: text('returned_model'),
    analysisVersion: text('analysis_version'),
    promptVersion: text('prompt_version'),
    taxonomyVersion: integer('taxonomy_version'),
  },
  (table) => [
    uniqueIndex('analysis_source_request').on(table.sourceRequestId),
    index('analysis_pair_submission').on(table.submissionId),
    index('analysis_retry').on(table.status, table.retryAt),
    index('analysis_claim').on(table.claimId),
  ],
)

export const mistakes = sqliteTable(
  'mistakes',
  {
    id: integer('id').primaryKey(),
    analysisId: integer('analysis_id')
      .notNull()
      .references(() => correctionAnalyses.id, { onDelete: 'cascade' }),
    ruleId: text('rule_id').notNull(),
    spans: text('spans_json', { mode: 'json' }).$type<AnalysisSpan[]>().notNull(),
    dismissed: integer('dismissed', { mode: 'boolean' }).notNull().default(false),
  },
  (table) => [index('mistakes_analysis_rule').on(table.analysisId, table.ruleId)],
)

export const mistakeFeedback = sqliteTable('mistake_feedback', {
  mistakeId: integer('mistake_id')
    .primaryKey()
    .references(() => mistakes.id, { onDelete: 'cascade' }),
  reason: text('reason'),
  createdAt: integer('created_at').notNull(),
})

export const weeklyAnalysisReports = sqliteTable(
  'weekly_analysis_reports',
  {
    id: integer('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    language: text('language').$type<CorrectionLanguage>().notNull(),
    weekStart: text('week_start').notNull(),
    snapshot: text('snapshot_json', { mode: 'json' }).$type<InsightsReportSnapshot>().notNull(),
  },
  (table) => [
    uniqueIndex('weekly_analysis_report_scope').on(table.userId, table.language, table.weekStart),
  ],
)

export const analysisAttempts = sqliteTable(
  'analysis_attempts',
  {
    id: text('id').primaryKey().notNull(),
    claimedAt: integer('claimed_at').notNull(),
    leaseUntil: integer('lease_until').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    requestedModel: text('requested_model').notNull(),
    returnedModel: text('returned_model'),
    durationMs: integer('duration_ms'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    totalTokens: integer('total_tokens'),
    itemCount: integer('item_count'),
    estimatedInputTokens: integer('estimated_input_tokens'),
    actualCostUsd: real('actual_cost_usd'),
    reservedMicros: integer('reserved_micros').notNull(),
    outcome: text('outcome'),
    failureCode: text('failure_code'),
  },
  (table) => [
    uniqueIndex('analysis_single_active_attempt')
      .on(sql`(1)`)
      .where(sql`${table.finishedAt} IS NULL`),
    index('analysis_attempts_budget_window').on(table.startedAt),
  ],
)

export const analysisAttemptItems = sqliteTable(
  'analysis_attempt_items',
  {
    attemptId: text('attempt_id')
      .notNull()
      .references(() => analysisAttempts.id, { onDelete: 'cascade' }),
    analysisId: integer('analysis_id')
      .notNull()
      .references(() => correctionAnalyses.id, { onDelete: 'cascade' }),
    requestId: text('request_id')
      .notNull()
      .references(() => modelRequests.id, { onDelete: 'cascade' }),
  },
  (table) => [
    primaryKey({ columns: [table.attemptId, table.analysisId] }),
    index('analysis_attempt_items_analysis').on(table.analysisId),
  ],
)

export const analysisRuntime = sqliteTable('analysis_runtime', {
  id: integer('id').primaryKey(),
  lastDailySlot: integer('last_daily_slot'),
  dailyActive: integer('daily_active', { mode: 'boolean' }).notNull().default(false),
  sequence: integer('sequence').notNull().default(0),
  manualStreak: integer('manual_streak').notNull().default(0),
  blockedConfiguration: text('blocked_configuration'),
})
