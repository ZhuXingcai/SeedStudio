import { z } from 'zod';
import { AuditReportSchema, DroppedContentItemSchema } from './audit.js';
import { LocaleIdSchema, RatioIdSchema, SafeZoneIdSchema } from './primitives.js';
import { SeriesRoleSchema } from './template.js';

export const BATCH_MODES = ['matrix', 'series'] as const;
export const BatchModeSchema = z.enum(BATCH_MODES);
export type BatchMode = z.infer<typeof BatchModeSchema>;

export const FactorTagsSchema = z.object({
  templateId: z.string().min(1),
  sceneAssetId: z.string().optional(),
  hookAngle: z.string().optional(),
  locale: LocaleIdSchema,
  ratio: RatioIdSchema,
  seriesRole: SeriesRoleSchema.optional(),
  orderIndex: z.number().int().nonnegative().optional(),
  custom: z.record(z.string(), z.string()).optional(),
});
export type FactorTags = z.infer<typeof FactorTagsSchema>;

export const VARIANT_STATUSES = [
  'queued',
  'running',
  'ready',
  'failed',
  'kept',
  'rejected',
] as const;
export const VariantStatusSchema = z.enum(VARIANT_STATUSES);
export type VariantStatus = z.infer<typeof VariantStatusSchema>;

export const VariantSchema = z.object({
  id: z.string().min(1),
  batchId: z.string().min(1),
  status: VariantStatusSchema,
  templateId: z.string().min(1),
  ratio: RatioIdSchema,
  locale: LocaleIdSchema,
  safeZone: SafeZoneIdSchema.default('none'),
  factorTags: FactorTagsSchema,
  slotValues: z.record(z.string(), z.string()),
  assetBindings: z.record(z.string(), z.string()),
  documentPath: z.string().optional(),
  renderPath: z.string().optional(),
  previewPath: z.string().optional(),
  auditReport: AuditReportSchema.optional(),
  dropped: z.array(DroppedContentItemSchema).default([]),
  error: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Variant = z.infer<typeof VariantSchema>;

export const BatchAssetBriefSchema = z.object({
  id: z.string().min(1),
  prompt: z.string().min(1),
  aspectRatio: RatioIdSchema,
  targetSlot: z.string().optional(),
  attachedAssetId: z.string().optional(),
});
export type BatchAssetBrief = z.infer<typeof BatchAssetBriefSchema>;

export const BATCH_STATUSES = [
  'Planned',
  'AssetsReady',
  'Running',
  'Auditing',
  'Ready',
  'PartialFailed',
  'Reviewing',
  'Exported',
] as const;
export const BatchStatusSchema = z.enum(BATCH_STATUSES);
export type BatchStatus = z.infer<typeof BatchStatusSchema>;

export const SAMPLING_STRATEGIES = ['cartesian', 'orthogonal', 'series'] as const;
export const SamplingStrategySchema = z.enum(SAMPLING_STRATEGIES);
export type SamplingStrategy = z.infer<typeof SamplingStrategySchema>;

export const BatchSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  mode: BatchModeSchema,
  brandKitId: z.string().min(1),
  subjectId: z.string().min(1),
  status: BatchStatusSchema,
  samplingStrategy: SamplingStrategySchema.default('cartesian'),
  assetBriefs: z.array(BatchAssetBriefSchema).default([]),
  variantIds: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Batch = z.infer<typeof BatchSchema>;
