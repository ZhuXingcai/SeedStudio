import { z } from 'zod';

/** Supported aspect ratios across SeedStudio templates and variants. */
export const RATIO_IDS = ['1:1', '4:5', '9:16', '16:9'] as const;
export const RatioIdSchema = z.enum(RATIO_IDS);
export type RatioId = z.infer<typeof RatioIdSchema>;

/** Supported locales across SeedStudio templates and variants. */
export const LOCALE_IDS = ['en', 'de', 'fr', 'es', 'ja', 'ko', 'zh'] as const;
export const LocaleIdSchema = z.enum(LOCALE_IDS);
export type LocaleId = z.infer<typeof LocaleIdSchema>;

/** Canonical variant lifecycle statuses persisted in SQLite. */
export const VARIANT_LIFECYCLE_STATUSES = [
  'queued',
  'running',
  'ready',
  'failed',
  'kept',
  'rejected',
] as const;
export const VariantLifecycleStatusSchema = z.enum(VARIANT_LIFECYCLE_STATUSES);
export type VariantLifecycleStatus = z.infer<typeof VariantLifecycleStatusSchema>;

/** Canonical batch generation modes. */
export const BATCH_MODES = ['matrix', 'series'] as const;
export const BatchModeSchema = z.enum(BATCH_MODES);
export type BatchMode = z.infer<typeof BatchModeSchema>;

/** Canonical batch lifecycle statuses matching `docs/statechart.md`. */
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

/** Template origin classification. */
export const TEMPLATE_SOURCE_KINDS = ['builtin', 'custom'] as const;
export const TemplateSourceKindSchema = z.enum(TEMPLATE_SOURCE_KINDS);
export type TemplateSourceKind = z.infer<typeof TemplateSourceKindSchema>;

/** Supported generation modes for a template blueprint. */
export const TEMPLATE_MODES = ['matrix', 'series', 'both'] as const;
export const TemplateModeSchema = z.enum(TEMPLATE_MODES);
export type TemplateMode = z.infer<typeof TemplateModeSchema>;

/** Allowed asset classifications stored in `assets`. */
export const ASSET_KINDS = [
  'raw_subject',
  'cutout',
  'scene_bg',
  'brand_logo',
  'composited_scene',
  'template_preview',
  'variant_render',
  'contact_sheet',
  'export_zip',
] as const;
export const AssetKindSchema = z.enum(ASSET_KINDS);
export type AssetKind = z.infer<typeof AssetKindSchema>;

/** Background job categories persisted in `jobs`. */
export const JOB_KINDS = ['render_variant', 'mutate_variant', 'audit_variant'] as const;
export const JobKindSchema = z.enum(JOB_KINDS);
export type JobKind = z.infer<typeof JobKindSchema>;

/** Persistent job execution statuses. */
export const JOB_STATUSES = ['queued', 'running', 'completed', 'failed'] as const;
export const JobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof JobStatusSchema>;

/** Allowed root scope folders inside `DiskObjectStore`. */
export const OBJECT_SCOPES = [
  'cutouts',
  'scenes',
  'v44',
  'renders',
  'previews',
  'exports',
  'tmp',
] as const;
export const ObjectScopeSchema = z.enum(OBJECT_SCOPES);
export type ObjectScope = z.infer<typeof ObjectScopeSchema>;

/** Generic JSON object schema for extensible storage columns. */
export const JsonRecordSchema = z.record(z.string(), z.unknown());
export type JsonRecord = z.infer<typeof JsonRecordSchema>;

/** Bounding box of non-transparent foreground pixels. */
export const AlphaBoundsSchema = z.object({
  x: z.number().int().nonnegative(),
  y: z.number().int().nonnegative(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type AlphaBounds = z.infer<typeof AlphaBoundsSchema>;

/** Persisted BrandKit record. */
export interface BrandKitRecord {
  readonly id: string;
  readonly name: string;
  readonly logoAssetId: string | null;
  readonly palette: JsonRecord;
  readonly fonts: JsonRecord;
  readonly tone: string;
  readonly forbiddenWords: readonly string[];
  readonly defaultDisclaimers: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Input payload to create or update a BrandKit. */
export interface UpsertBrandKitInput {
  readonly id: string;
  readonly name: string;
  readonly logoAssetId?: string | null | undefined;
  readonly palette?: JsonRecord | undefined;
  readonly fonts?: JsonRecord | undefined;
  readonly tone?: string | undefined;
  readonly forbiddenWords?: readonly string[] | undefined;
  readonly defaultDisclaimers?: readonly string[] | undefined;
}

/** Persisted Subject record. */
export interface SubjectRecord {
  readonly id: string;
  readonly brandId: string | null;
  readonly title: string;
  readonly sku: string | null;
  readonly sourceUrl: string | null;
  readonly locale: LocaleId | null;
  readonly priceInfo: JsonRecord | null;
  readonly claims: readonly string[];
  readonly rawAssetIds: readonly string[];
  readonly cutoutAssetIds: readonly string[];
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Input payload to create or update a Subject. */
export interface UpsertSubjectInput {
  readonly id: string;
  readonly brandId?: string | null | undefined;
  readonly title: string;
  readonly sku?: string | null | undefined;
  readonly sourceUrl?: string | null | undefined;
  readonly locale?: LocaleId | null | undefined;
  readonly priceInfo?: JsonRecord | null | undefined;
  readonly claims?: readonly string[] | undefined;
  readonly rawAssetIds?: readonly string[] | undefined;
  readonly cutoutAssetIds?: readonly string[] | undefined;
}

/** Persisted TemplateBlueprint record. */
export interface TemplateBlueprintRecord {
  readonly id: string;
  readonly name: string;
  readonly sourceKind: TemplateSourceKind;
  readonly mode: TemplateMode;
  readonly category: string;
  readonly tags: readonly string[];
  readonly htmlSource: string;
  readonly supportedRatios: readonly RatioId[];
  readonly slotSchema: JsonRecord;
  readonly previewAssetIds: readonly string[];
  readonly archivedAt: number | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Input payload to create or update a TemplateBlueprint. */
export interface UpsertTemplateInput {
  readonly id: string;
  readonly name: string;
  readonly sourceKind: TemplateSourceKind;
  readonly mode: TemplateMode;
  readonly category: string;
  readonly tags?: readonly string[] | undefined;
  readonly htmlSource: string;
  readonly supportedRatios: readonly RatioId[];
  readonly slotSchema?: JsonRecord | undefined;
  readonly previewAssetIds?: readonly string[] | undefined;
  readonly archivedAt?: number | null | undefined;
}

/** Query filter for listing templates. */
export interface TemplateListFilter {
  readonly mode?: TemplateMode | undefined;
  readonly category?: string | undefined;
  readonly ratio?: RatioId | undefined;
  readonly includeArchived?: boolean | undefined;
  readonly q?: string | undefined;
}

/** Persisted AssetRef record. */
export interface AssetRefRecord {
  readonly id: string;
  readonly kind: AssetKind;
  readonly batchId: string | null;
  readonly subjectId: string | null;
  readonly relPath: string;
  readonly sha256: string;
  readonly mime: string;
  readonly bytes: number;
  readonly width: number | null;
  readonly height: number | null;
  readonly alphaBounds: AlphaBounds | null;
  readonly providerId: string | null;
  readonly metadata: JsonRecord;
  readonly createdAt: number;
}

/** Input payload to register an AssetRef row. */
export interface RegisterAssetInput {
  readonly id: string;
  readonly kind: AssetKind;
  readonly batchId?: string | null | undefined;
  readonly subjectId?: string | null | undefined;
  readonly relPath: string;
  readonly sha256: string;
  readonly mime: string;
  readonly bytes: number;
  readonly width?: number | null | undefined;
  readonly height?: number | null | undefined;
  readonly alphaBounds?: AlphaBounds | null | undefined;
  readonly providerId?: string | null | undefined;
  readonly metadata?: JsonRecord | undefined;
}

/** Query filter for listing assets. */
export interface AssetListFilter {
  readonly kind?: AssetKind | undefined;
  readonly batchId?: string | undefined;
  readonly subjectId?: string | undefined;
}

/** Persisted Batch record. */
export interface BatchRecord {
  readonly id: string;
  readonly parentBatchId: string | null;
  readonly brandId: string | null;
  readonly subjectId: string | null;
  readonly mode: BatchMode;
  readonly status: BatchStatus;
  readonly config: JsonRecord;
  readonly assetBriefs: readonly JsonRecord[];
  readonly costEstimate: JsonRecord;
  readonly summary: JsonRecord | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Input payload to create a Batch. */
export interface CreateBatchInput {
  readonly id: string;
  readonly parentBatchId?: string | null | undefined;
  readonly brandId?: string | null | undefined;
  readonly subjectId?: string | null | undefined;
  readonly mode: BatchMode;
  readonly status?: BatchStatus | undefined;
  readonly config: JsonRecord;
  readonly assetBriefs?: readonly JsonRecord[] | undefined;
  readonly costEstimate?: JsonRecord | undefined;
  readonly summary?: JsonRecord | null | undefined;
}

/** Optional patches applied alongside batch status transitions. */
export interface UpdateBatchPatch {
  readonly assetBriefs?: readonly JsonRecord[] | undefined;
  readonly costEstimate?: JsonRecord | undefined;
  readonly summary?: JsonRecord | null | undefined;
  readonly config?: JsonRecord | undefined;
}

/** Input for `attachBatchAssets`. */
export interface AttachBatchAssetsInput {
  readonly assetBriefs?: readonly JsonRecord[] | undefined;
  readonly status?: BatchStatus | undefined;
  readonly summary?: JsonRecord | null | undefined;
}

/** Query filter for listing batches. */
export interface BatchListFilter {
  readonly status?: BatchStatus | undefined;
  readonly mode?: BatchMode | undefined;
}

/** Aggregated variant lifecycle counts for a batch. */
export interface BatchProgressCounts {
  readonly total: number;
  readonly queued: number;
  readonly running: number;
  readonly ready: number;
  readonly failed: number;
  readonly kept: number;
  readonly rejected: number;
}

/** Persisted Variant record. */
export interface VariantRecord {
  readonly id: string;
  readonly batchId: string;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly role: string | null;
  readonly sequenceIndex: number;
  readonly factorTags: JsonRecord;
  readonly slotValues: JsonRecord;
  readonly assetRefs: JsonRecord;
  readonly documentV44RelPath: string | null;
  readonly renderAssetId: string | null;
  readonly thumbnailAssetId: string | null;
  readonly auditReport: JsonRecord | null;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly fontsFallback: boolean;
  readonly status: VariantLifecycleStatus;
  readonly errorMessage: string | null;
  readonly attemptCount: number;
  readonly version: number;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Input payload to create a Variant row. */
export interface CreateVariantInput {
  readonly id: string;
  readonly batchId: string;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly role?: string | null | undefined;
  readonly sequenceIndex?: number | undefined;
  readonly factorTags?: JsonRecord | undefined;
  readonly slotValues?: JsonRecord | undefined;
  readonly assetRefs?: JsonRecord | undefined;
  readonly documentV44RelPath?: string | null | undefined;
  readonly status?: VariantLifecycleStatus | undefined;
}

/** Query filter for listing variants in a batch. */
export interface VariantListFilter {
  readonly status?: VariantLifecycleStatus | undefined;
  readonly templateId?: string | undefined;
  readonly ratio?: RatioId | undefined;
  readonly locale?: LocaleId | undefined;
  readonly hasP0?: boolean | undefined;
}

/** Patch payload to enqueue a targeted variant mutation. */
export interface PrepareVariantMutationPatch {
  readonly slotValues?: JsonRecord | undefined;
  readonly assetRefs?: JsonRecord | undefined;
  readonly documentV44RelPath?: string | null | undefined;
  readonly jobPayload?: JsonRecord | undefined;
  readonly priority?: number | undefined;
}

/** Persisted Job record. */
export interface JobRecord {
  readonly id: string;
  readonly batchId: string;
  readonly variantId: string;
  readonly kind: JobKind;
  readonly status: JobStatus;
  readonly priority: number;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly workerId: string | null;
  readonly leaseExpiresAt: number | null;
  readonly payload: JsonRecord;
  readonly errorMessage: string | null;
  readonly createdAt: number;
  readonly startedAt: number | null;
  readonly finishedAt: number | null;
  readonly updatedAt: number;
}

/** Parameters to enqueue queued variants into the persistent job queue. */
export interface EnqueueBatchVariantsInput {
  readonly batchId: string;
  readonly variantIds?: readonly string[] | undefined;
  readonly kind?: JobKind | undefined;
  readonly priority?: number | undefined;
  readonly maxAttempts?: number | undefined;
  readonly payloadByVariantId?: Readonly<Record<string, JsonRecord>> | undefined;
  readonly nextBatchStatus?: BatchStatus | undefined;
}

/** Result returned by `enqueueBatchVariants`. */
export interface EnqueueBatchVariantsResult {
  readonly enqueuedCount: number;
  readonly jobIds: readonly string[];
}

/** Parameters to atomically claim the next queued job and variant. */
export interface ClaimNextVariantInput {
  readonly batchId?: string | undefined;
  readonly variantIds?: readonly string[] | undefined;
  readonly workerId: string;
  readonly leaseMs?: number | undefined;
}

/** Claimed job + variant pair returned to a worker. */
export interface ClaimedVariantJob {
  readonly job: JobRecord;
  readonly variant: VariantRecord;
}

/** Parameters to mark a running variant job as ready. */
export interface MarkVariantReadyInput {
  readonly jobId: string;
  readonly variantId: string;
  readonly workerId?: string | undefined;
  readonly expectedAttempt?: number | undefined;
  readonly documentV44RelPath: string | null;
  readonly renderAssetId?: string | null | undefined;
  readonly thumbnailAssetId?: string | null | undefined;
  readonly auditReport?: JsonRecord | null | undefined;
  readonly p0Count?: number | undefined;
  readonly p1Count?: number | undefined;
  readonly p2Count?: number | undefined;
  readonly fontsFallback?: boolean | undefined;
}

/** Parameters to mark a running variant job as failed. */
export interface MarkVariantFailedInput {
  readonly jobId: string;
  readonly variantId: string;
  readonly workerId?: string | undefined;
  readonly expectedAttempt?: number | undefined;
  readonly errorMessage: string;
  readonly auditReport?: JsonRecord | null | undefined;
  readonly p0Count?: number | undefined;
  readonly p1Count?: number | undefined;
  readonly p2Count?: number | undefined;
  readonly fontsFallback?: boolean | undefined;
}

/** Summary of failed variants reset back to queued. */
export interface ResetFailedVariantsResult {
  readonly resetCount: number;
  readonly variantIds: readonly string[];
}

/** Summary of stale running jobs reclaimed on startup or lease expiry. */
export interface ReclaimStaleRunningResult {
  readonly requeuedCount: number;
  readonly failedCount: number;
  readonly variantIds: readonly string[];
}

/** Metadata returned by content-addressed disk writes. */
export interface ContentAddressedWriteResult {
  readonly relPath: string;
  readonly sha256: string;
  readonly bytes: number;
  readonly deduplicated: boolean;
}

/** Metadata returned by scoped disk writes. */
export interface ScopedWriteResult {
  readonly relPath: string;
  readonly sha256: string;
  readonly bytes: number;
}

/** Package health indicator preserved for downstream callers. */
export interface StorageHealth {
  readonly packageName: '@seedstudio/storage';
  readonly status: 'ready';
}

/** Options to open SQLite WAL database and scoped object store. */
export interface OpenStorageOptions {
  readonly dbPath: string;
  readonly objectRootDir: string;
  readonly busyTimeoutMs?: number | undefined;
  readonly now?: (() => number) | undefined;
}
