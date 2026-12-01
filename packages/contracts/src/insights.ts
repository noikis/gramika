import { z } from "zod";
import { CorrectionLanguage } from "./correction.js";

export const ANALYSIS_APPROVAL_RESPONSE_HEADER = "x-gramika-analysis-approval";

const Count = z.int().nonnegative();
export const InsightsTimestamp = z.iso.datetime({ precision: 3 });
export const InsightsTaxonomyId = z
  .string()
  .max(120)
  .regex(/^[a-z][a-z_]*(\.[a-z][a-z_]*)*$/);
export const InsightsPositiveParam = z
  .string()
  .max(16)
  .regex(/^[1-9]\d*$/)
  .transform(Number)
  .pipe(z.int().positive());
const Limit = InsightsPositiveParam.pipe(z.int().max(50)).default(20);

export const AnalysisSettings = z.strictObject({
  enabled: z.boolean(),
  includePunctuation: z.boolean(),
  prioritizeRecent: z.boolean(),
  weeklyReportsEnabled: z.boolean(),
});
export const AnalysisSettingsPatch = AnalysisSettings.partial();
export const InsightsLanguageQuery = z.strictObject({
  language: CorrectionLanguage,
});
export type InsightsLanguageQuery = z.infer<typeof InsightsLanguageQuery>;
export const InsightsPeriod = z.enum(["7d", "30d", "90d", "all"]);
export type InsightsPeriod = z.infer<typeof InsightsPeriod>;
export const InsightsOverviewQuery = InsightsLanguageQuery.extend({
  period: InsightsPeriod.default("30d"),
  category: InsightsTaxonomyId.optional(),
});
export type InsightsOverviewQuery = z.infer<typeof InsightsOverviewQuery>;
export const InsightsWeaknessQuery = InsightsOverviewQuery.extend({
  topic: InsightsTaxonomyId.optional(),
  rule: InsightsTaxonomyId.optional(),
});
export type InsightsWeaknessQuery = z.infer<typeof InsightsWeaknessQuery>;

const DateRange = z.strictObject({
  from: InsightsTimestamp.nullable(),
  to: InsightsTimestamp,
});
export const InsightsCoverage = z.strictObject({
  total: Count,
  completed: Count,
  pending: Count,
  processing: Count,
  failed: Count,
  retryPending: Count,
  remaining: Count,
});
export type InsightsCoverage = z.infer<typeof InsightsCoverage>;
export const InsightsMetrics = z.strictObject({
  texts: Count,
  words: Count,
  mistakes: Count,
  mistakesPer100Words: z.number().nonnegative().nullable(),
  errorFreeTexts: Count,
  errorFreePercent: z.number().min(0).max(100).nullable(),
});
export type InsightsMetrics = z.infer<typeof InsightsMetrics>;

const TaxonomyLabel = z.strictObject({
  id: InsightsTaxonomyId,
  label: z.string(),
  labelKey: z.string(),
});
const TaxonomyRule = TaxonomyLabel.extend({
  kind: z.enum(["specific", "category-fallback", "topic-fallback"]),
});
export const InsightsClassification = z.strictObject({
  version: z.int().positive(),
  category: TaxonomyLabel,
  topic: TaxonomyLabel.nullable(),
  rule: TaxonomyRule,
});
export type InsightsClassification = z.infer<typeof InsightsClassification>;
export const InsightsTaxonomyQuery = InsightsLanguageQuery.extend({
  version: InsightsPositiveParam.optional(),
});
export const InsightsTaxonomy = InsightsLanguageQuery.extend({
  version: z.int().positive(),
  versions: z.array(z.int().positive()),
  categories: z.array(
    TaxonomyLabel.extend({
      fallback: TaxonomyRule,
      topics: z.array(
        TaxonomyLabel.extend({
          fallback: TaxonomyRule,
          rules: z.array(TaxonomyRule),
        }),
      ),
    }),
  ),
});

export const InsightsFrequency = z.strictObject({
  occurrences: Count,
  affectedTexts: Count,
});
export type InsightsFrequency = z.infer<typeof InsightsFrequency>;
const DistributionRow = TaxonomyLabel.extend(InsightsFrequency.shape).extend({
  categoryId: InsightsTaxonomyId,
  topicId: InsightsTaxonomyId.nullable(),
  kind: TaxonomyRule.shape.kind.optional(),
});
export const InsightsDistribution = z.strictObject({
  categories: z.array(DistributionRow),
  topics: z.array(DistributionRow),
  rules: z.array(DistributionRow),
});
export type InsightsDistribution = z.infer<typeof InsightsDistribution>;
const TrendBucket = DateRange.extend({
  coverage: InsightsCoverage,
  metrics: InsightsMetrics,
  topics: z.array(
    TaxonomyLabel.extend({
      mistakes: Count,
      words: Count,
      mistakesPer100Words: InsightsMetrics.shape.mistakesPer100Words,
    }),
  ),
});
export const InsightsOverview = InsightsLanguageQuery.extend({
  period: InsightsPeriod,
  range: DateRange,
  includePunctuation: z.boolean(),
  category: InsightsTaxonomyId.nullable(),
  coverage: InsightsCoverage,
  metrics: InsightsMetrics,
  distribution: InsightsDistribution,
  granularity: z.enum(["day", "week", "month", "year"]),
  trends: z.array(TrendBucket),
});

export const InsightsWeakness = z.strictObject({
  classification: InsightsClassification,
  period: InsightsFrequency,
  recent: InsightsFrequency,
  allTime: InsightsFrequency,
  recurringSince: InsightsTimestamp.nullable(),
});
export type InsightsWeakness = z.infer<typeof InsightsWeakness>;
export const InsightsWeaknesses = InsightsLanguageQuery.extend({
  period: InsightsPeriod,
  range: DateRange,
  recentFrom: InsightsTimestamp,
  prioritizeRecent: z.boolean(),
  includePunctuation: z.boolean(),
  filters: z.strictObject({
    category: InsightsTaxonomyId.nullable(),
    topic: InsightsTaxonomyId.nullable(),
    rule: InsightsTaxonomyId.nullable(),
  }),
  coverage: InsightsCoverage,
  frequency: z.strictObject({
    period: InsightsFrequency,
    recent: InsightsFrequency,
    allTime: InsightsFrequency,
  }),
  items: z.array(
    InsightsWeakness.extend({ rank: z.int().positive().nullable() }),
  ),
});

const Cursor = <T>(idSchema: z.ZodType<T>) =>
  z
    .string()
    .max(61)
    .refine((value) => {
      const [date, id, extra] = value.split("/");
      return (
        extra === undefined &&
        InsightsTimestamp.safeParse(date).success &&
        idSchema.safeParse(id).success
      );
    });
export const InsightsAffectedQuery = InsightsWeaknessQuery.extend({
  limit: Limit,
  before: Cursor(z.uuid()).optional(),
});
export type InsightsAffectedQuery = z.infer<typeof InsightsAffectedQuery>;
export const InsightsAffected = z.strictObject({
  items: z
    .array(
      z.strictObject({
        submittedAt: InsightsTimestamp,
        correctionId: z.uuid(),
        requestId: z.uuid(),
        words: Count,
        mistakes: Count,
      }),
    )
    .max(50),
  nextBefore: z.string().nullable(),
});

export const InsightsMistakeQuery = InsightsWeaknessQuery.extend({
  from: InsightsTimestamp.optional(),
  to: InsightsTimestamp.optional(),
  dismissed: z.enum(["all", "active", "dismissed"]).default("active"),
  limit: Limit,
  before: Cursor(InsightsPositiveParam).optional(),
}).refine(
  ({ from, to }) => from === undefined || to === undefined || from < to,
);
export type InsightsMistakeQuery = z.infer<typeof InsightsMistakeQuery>;
const Anchor = z.strictObject({ start: Count, end: Count, text: z.string() });
const Context = z.strictObject({ start: Count, text: z.string() });
export const InsightsMistake = z.strictObject({
  id: z.int().positive(),
  language: CorrectionLanguage,
  submittedAt: InsightsTimestamp,
  classification: InsightsClassification,
  spans: z.array(z.strictObject({ original: Anchor, corrected: Anchor })),
  context: z.array(z.strictObject({ original: Context, corrected: Context })),
  dismissed: z.boolean(),
  included: z.boolean(),
  reported: z.boolean(),
  correctionId: z.uuid(),
  requestId: z.uuid(),
});
export const InsightsMistakes = z.strictObject({
  items: z.array(InsightsMistake).max(50),
  nextBefore: z.string().nullable(),
});
export type InsightsMistakes = z.infer<typeof InsightsMistakes>;
export const InsightsMistakePatch = z.strictObject({ dismissed: z.boolean() });
export const InsightsMistakeReport = z.strictObject({
  reason: z.string().trim().min(1).max(500).optional(),
});
export const InsightsMistakeReported = z.strictObject({
  reported: z.literal(true),
});
export const InsightsApproval = z.strictObject({ approved: z.boolean() });

const QueueState = z.enum([
  "disabled",
  "ready",
  "paused-budget",
  "paused-configuration",
]);
const StatusKind = z.enum([
  "disabled",
  "idle",
  "processing",
  "incomplete",
  "paused-budget",
  "paused-configuration",
  "failed",
  "complete",
]);
const ProcessingSummary = z.strictObject({
  state: StatusKind,
  worker: QueueState,
  scheduled: z.boolean(),
  nextRetryAt: InsightsTimestamp.nullable(),
  eligibleRetries: Count,
  coverage: InsightsCoverage,
});
export const InsightsSettingsResponse = AnalysisSettings.extend({
  processing: z.strictObject({ en: ProcessingSummary, ru: ProcessingSummary }),
});
export const InsightsProcessingStatus = InsightsLanguageQuery.extend(
  ProcessingSummary.shape,
).extend({
  issues: z
    .array(
      z.strictObject({
        requestId: z.uuid(),
        correctionId: z.uuid(),
        status: z.enum(["failed", "retry-pending"]),
        failureCode: z.string().max(64),
        retryAt: InsightsTimestamp.nullable(),
        canRetry: z.boolean(),
      }),
    )
    .max(50),
});
export const InsightsTriggerResponse = InsightsLanguageQuery.extend({
  accepted: z.boolean(),
  scheduled: z.boolean(),
  worker: QueueState,
});
export type InsightsTriggerResponse = z.infer<typeof InsightsTriggerResponse>;

const ReportSample = z.strictObject({
  coverage: InsightsCoverage,
  metrics: InsightsMetrics,
});
const ReportPeriod = z.strictObject({
  from: InsightsTimestamp,
  to: InsightsTimestamp,
});
const ReportComparison = z.strictObject({
  previous: ReportSample.extend({ period: ReportPeriod }),
  state: z.enum([
    "comparable",
    "insufficient-sample",
    "incomplete-coverage",
    "partial-activation",
  ]),
  direction: z.enum(["increase", "decrease", "stable"]).nullable(),
  changePer100Words: z.number().nullable(),
  relativeChangePercent: z.number().nullable(),
});
export const InsightsReportSnapshot = z.strictObject({
  version: z.literal(1),
  templateKey: z.literal("insights.reports.weekly.v1"),
  language: CorrectionLanguage,
  period: ReportPeriod,
  generatedAt: InsightsTimestamp,
  preferences: AnalysisSettings,
  activeRanges: z.array(ReportPeriod),
  ...ReportSample.shape,
  comparison: ReportComparison,
  categories: z.array(DistributionRow),
  topics: z.array(DistributionRow),
  recurring: z.array(InsightsWeakness),
  newRecurring: z.object({
    state: z.enum(["known", "incomplete-history"]),
    items: z.array(InsightsWeakness),
  }),
});
export type InsightsReportSnapshot = z.infer<typeof InsightsReportSnapshot>;
export const InsightsReportQuery = InsightsLanguageQuery.extend({
  limit: Limit,
  before: InsightsTimestamp.optional(),
});
export type InsightsReportQuery = z.infer<typeof InsightsReportQuery>;
export const InsightsReportSummary = InsightsReportSnapshot.pick({
  language: true,
  period: true,
  generatedAt: true,
  coverage: true,
  metrics: true,
}).extend({ id: z.int().positive() });
export const InsightsReports = z.strictObject({
  items: z.array(InsightsReportSummary).max(50),
  nextBefore: InsightsTimestamp.nullable(),
});
export const InsightsReport = z.strictObject({
  id: z.int().positive(),
  snapshot: InsightsReportSnapshot,
});

export const InsightsErrorCode = z.enum([
  "UNAUTHORIZED",
  "INVALID_INPUT",
  "NOT_FOUND",
  "INSIGHTS_UNAVAILABLE",
]);
export type InsightsErrorCode = z.infer<typeof InsightsErrorCode>;
export const INSIGHTS_ERROR_MESSAGES: Record<InsightsErrorCode, string> = {
  UNAUTHORIZED: "Sign in to access Insights.",
  INVALID_INPUT: "The Insights request is invalid.",
  NOT_FOUND: "The item was not found.",
  INSIGHTS_UNAVAILABLE:
    "Could not complete the Insights request. Please try again later.",
};
export const InsightsFailure = z.strictObject({
  error: z.strictObject({ code: InsightsErrorCode, message: z.string() }),
});
