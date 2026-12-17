export type BatchMode = 'matrix' | 'series';

export type RatioId = '1:1' | '4:5' | '9:16' | '16:9';

export type LocaleId = 'en' | 'de' | 'fr' | 'es' | 'ja' | 'ko' | 'zh';

export type SafeZoneId = 'tiktok' | 'ig-reels' | 'yt-shorts' | 'none';

export type VariantLifecycleStatus =
  | 'queued'
  | 'running'
  | 'ready'
  | 'failed'
  | 'kept'
  | 'rejected';

export type BatchStatus =
  | 'Planned'
  | 'AssetsReady'
  | 'Running'
  | 'Auditing'
  | 'Ready'
  | 'PartialFailed'
  | 'Reviewing'
  | 'Exported';

export type AuditSeverity = 'P0' | 'P1' | 'P2';

export type SeriesRole =
  | 'clean-hero'
  | 'lifestyle-banner'
  | 'spec-table'
  | 'how-to-steps'
  | 'whats-in-box'
  | 'trust-guarantee';

export type SamplingStrategy = 'cartesian' | 'orthogonal' | 'series';

export interface OrchestratorAssetBrief {
  readonly id: string;
  readonly prompt: string;
  readonly aspectRatio: RatioId;
  readonly targetSlot?: string | undefined;
  readonly targetWidth?: number | undefined;
  readonly targetHeight?: number | undefined;
  readonly safeAreaHint?: string | undefined;
  readonly attachedAssetId?: string | undefined;
}

export interface OrchestratorSummary {
  readonly mode: BatchMode;
  readonly ratio: RatioId;
  readonly variantStatus: VariantLifecycleStatus;
  readonly worstSeverity: AuditSeverity;
  readonly assetBriefs: readonly OrchestratorAssetBrief[];
}

export type OrchestratorErrorCode =
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'CONFLICT'
  | 'INVALID_STATE'
  | 'ASSET_MISSING'
  | 'EXPORT_EMPTY'
  | 'PAYLOAD_TOO_LARGE'
  | 'RENDER_ERROR';

/** Structured error thrown by SeedStudioOrchestrator operations. */
export class OrchestratorError extends Error {
  readonly code: OrchestratorErrorCode;

  constructor(code: OrchestratorErrorCode, message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'OrchestratorError';
    this.code = code;
  }
}

export interface FlatOrNestedBrandKitInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly primaryColor?: string | undefined;
  readonly secondaryColor?: string | undefined;
  readonly accentColor?: string | undefined;
  readonly backgroundColor?: string | undefined;
  readonly surfaceColor?: string | undefined;
  readonly textColor?: string | undefined;
  readonly mutedColor?: string | undefined;
  readonly fontFamily?: string | undefined;
  readonly headingFont?: string | undefined;
  readonly bodyFont?: string | undefined;
  readonly palette?: Readonly<Record<string, string>> | undefined;
  readonly typography?: {
    readonly headingFont?: string | undefined;
    readonly bodyFont?: string | undefined;
    readonly localeOverrides?:
      | Readonly<
          Record<
            string,
            | {
                readonly headingFont?: string | undefined;
                readonly bodyFont?: string | undefined;
              }
            | undefined
          >
        >
      | undefined;
  } | undefined;
  readonly logoAssetId?: string | undefined;
  readonly defaultLocale?: LocaleId | undefined;
  readonly defaultCurrency?: string | undefined;
  readonly forbiddenWords?: readonly string[] | undefined;
  readonly defaultDisclaimers?: readonly string[] | undefined;
  readonly disclaimer?: string | undefined;
  readonly approvedColourPairs?: readonly (readonly [string, string])[] | undefined;
  readonly tone?: string | undefined;
}

export interface UpsertBrandKitResult {
  readonly brandId: string;
  readonly name: string;
  readonly defaultLocale: LocaleId;
  readonly defaultCurrency: string;
  readonly forbiddenWords: readonly string[];
  readonly defaultDisclaimers: readonly string[];
}

export interface RegisterSubjectInput {
  readonly id?: string | undefined;
  readonly name: string;
  readonly imagePath: string;
  readonly cutout?: boolean | undefined;
  readonly model?: 'small' | 'medium' | undefined;
  readonly brandId?: string | undefined;
  readonly sku?: string | undefined;
  readonly sourceUrl?: string | undefined;
  readonly locale?: LocaleId | undefined;
  readonly claims?: readonly string[] | undefined;
  readonly disclaimer?: string | undefined;
}

export interface SubjectLightingDto {
  readonly temperatureBand: 'warm' | 'neutral' | 'cool';
  readonly estimatedKelvin: number;
  readonly direction: 'top-left' | 'top-right' | 'side-left' | 'side-right' | 'front-soft';
  readonly suggestedShadowAngleDeg: number;
  readonly dominantHex: string;
  readonly promptGuidance: string;
}

export interface RegisterSubjectResult {
  readonly subjectId: string;
  readonly name: string;
  readonly rawAssetIds: readonly string[];
  readonly cutoutAssetIds: readonly string[];
  readonly cutoutPaths: readonly string[];
  readonly alphaBounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly lighting?: SubjectLightingDto | null | undefined;
}

export interface ListTemplatesFilter {
  readonly mode?: 'matrix' | 'series' | 'both' | undefined;
  readonly category?: string | undefined;
  readonly ratio?: RatioId | undefined;
  readonly q?: string | undefined;
  readonly includeArchived?: boolean | undefined;
}

export interface TemplateSummaryCard {
  readonly id: string;
  readonly name: string;
  readonly mode: 'matrix' | 'series' | 'both';
  readonly category: string;
  readonly description: string;
  readonly styles: readonly string[];
  readonly supportedRatios: readonly RatioId[];
  readonly seriesRole?: SeriesRole | undefined;
  readonly slotIds: readonly string[];
  readonly archived: boolean;
}

export interface ListTemplatesResult {
  readonly templates: readonly TemplateSummaryCard[];
  readonly total: number;
}

export interface RegisterTemplateFromHtmlInput {
  readonly id?: string | undefined;
  readonly name?: string | undefined;
  readonly html?: string | undefined;
  readonly htmlPath?: string | undefined;
  readonly ratios?: readonly RatioId[] | undefined;
  readonly mode?: 'matrix' | 'series' | 'both' | undefined;
  readonly category?: string | undefined;
  readonly description?: string | undefined;
  readonly safeZoneDefault?: SafeZoneId | undefined;
  readonly strictHeroRatio?: boolean | undefined;
  readonly requiredDisclaimer?: string | undefined;
}

export interface RegisterTemplateFromHtmlResult {
  readonly templateId: string;
  readonly name: string;
  readonly supportedRatios: readonly RatioId[];
  readonly slotIds: readonly string[];
  readonly notes: readonly { readonly page: number; readonly target: string; readonly message: string }[];
}

export interface ManageTemplateInput {
  readonly templateId: string;
  readonly action: 'archive' | 'unarchive' | 'delete';
}

export interface ManageTemplateResult {
  readonly templateId: string;
  readonly action: 'archive' | 'unarchive' | 'delete';
  readonly archived?: boolean | undefined;
  readonly deleted?: boolean | undefined;
}

export interface PlanBatchItemInput {
  readonly id: string;
  readonly templateId: string;
  readonly templateHtmlPath?: string | undefined;
  readonly ratios: readonly RatioId[];
  readonly locale?: LocaleId | undefined;
  readonly additionalLocales?: readonly LocaleId[] | undefined;
  readonly expectedCurrency?: string | null | undefined;
  readonly safeZone?: SafeZoneId | undefined;
  readonly cutoutOverlay?: boolean | undefined;
  readonly factorTags?: Readonly<Record<string, string>> | undefined;
  readonly brandKit?: FlatOrNestedBrandKitInput | undefined;
  readonly subjectImage?: string | undefined;
  readonly sceneImage?: string | undefined;
  readonly slots?: Readonly<Record<string, string>> | undefined;
  readonly role?: string | undefined;
}

export type BatchRenderMode = 'v44' | 'native-html';

export interface PlanBatchInput {
  readonly mode: BatchMode;
  readonly name?: string | undefined;
  readonly brandId?: string | undefined;
  readonly brandKit?: FlatOrNestedBrandKitInput | undefined;
  readonly subjectId?: string | undefined;
  readonly templates?: readonly string[] | undefined;
  readonly roles?: readonly SeriesRole[] | undefined;
  readonly ratios?: readonly RatioId[] | undefined;
  readonly angles?: readonly string[] | undefined;
  readonly locales?: readonly LocaleId[] | undefined;
  readonly sceneAssets?: readonly string[] | undefined;
  readonly slots?: Readonly<Record<string, string>> | undefined;
  readonly maxVariants?: number | undefined;
  readonly safeZone?: SafeZoneId | undefined;
  readonly cutoutOverlay?: boolean | undefined;
  readonly renderMode?: BatchRenderMode | undefined;
  readonly requireSceneAssets?: boolean | undefined;
  readonly items?: readonly PlanBatchItemInput[] | undefined;
  readonly parentBatchId?: string | undefined;
}

export interface PlanBatchResult {
  readonly batchId: string;
  readonly name: string;
  readonly mode: BatchMode;
  readonly status: BatchStatus;
  readonly samplingStrategy: SamplingStrategy;
  readonly variantCount: number;
  readonly variantIds: readonly string[];
  readonly assetBriefs: readonly OrchestratorAssetBrief[];
  readonly parentBatchId?: string | undefined;
}

export interface AttachAssetsInput {
  readonly batchId: string;
  readonly assets: readonly string[];
  readonly targetSlot?: string | undefined;
  readonly assetBindings?: Readonly<Record<string, string>> | undefined;
  readonly briefId?: string | undefined;
}

export interface AttachAssetsResult {
  readonly batchId: string;
  readonly status: BatchStatus;
  readonly assetIds: readonly string[];
  readonly warnings: readonly string[];
}

export interface GenerateBatchScenesInput {
  readonly batchId: string;
  readonly provider?: 'auto' | 'openai' | 'gemini' | 'stub-local' | undefined;
  readonly count?: number | undefined;
  readonly apiKey?: string | undefined;
  readonly baseUrl?: string | undefined;
  readonly model?: string | undefined;
}

export interface GenerateBatchScenesResult {
  readonly batchId: string;
  readonly providerId: string;
  readonly generatedCount: number;
  readonly assetIds: readonly string[];
  readonly paths: readonly string[];
}

export interface AttributionVariantMetricsDto {
  readonly variantId: string;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly hookAngle: string | null;
  readonly sceneAssetId: string | null;
  readonly impressions: number;
  readonly clicks: number;
  readonly spend: number;
  readonly conversions: number;
  readonly revenue: number;
  readonly ctr: number;
  readonly roas: number;
  readonly cpa: number | null;
  readonly score: number;
}

export interface AttributionFactorLiftDto {
  readonly dimension: 'templateId' | 'ratio' | 'locale' | 'hookAngle' | 'sceneAssetId';
  readonly value: string;
  readonly variantCount: number;
  readonly impressions: number;
  readonly clicks: number;
  readonly spend: number;
  readonly revenue: number;
  readonly avgCtr: number;
  readonly avgRoas: number;
  readonly score: number;
}

export interface AnalyzeAttributionInput {
  readonly batchId: string;
  readonly csvText: string;
}

export interface AnalyzeAttributionResult {
  readonly batchId: string;
  readonly matchedRowCount: number;
  readonly unmatchedRows: readonly string[];
  readonly variants: readonly AttributionVariantMetricsDto[];
  readonly factorLift: readonly AttributionFactorLiftDto[];
  readonly recommendedWinnerVariantId: string | null;
  readonly recommendedLockFactors: readonly string[];
  readonly summary: string;
}

export interface SubmitBatchInput {
  readonly batchId: string;
  readonly retryFailedOnly?: boolean | undefined;
  readonly concurrency?: number | undefined;
  readonly leaseMs?: number | undefined;
}

export interface BatchProgressCountsDto {
  readonly total: number;
  readonly queued: number;
  readonly running: number;
  readonly ready: number;
  readonly failed: number;
  readonly kept: number;
  readonly rejected: number;
}

export interface CompactVariantStatusDto {
  readonly variantId: string;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly role: string | null;
  readonly sequenceIndex: number;
  readonly status: VariantLifecycleStatus;
  readonly factorTags: Readonly<Record<string, unknown>>;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly fontsFallback: boolean;
  readonly outputPath: string | null;
  readonly pngPath: string | null;
  readonly thumbnailPath: string | null;
  readonly errorMessage: string | null;
  readonly version: number;
  readonly updatedAt: number;
}

export interface SubmitBatchResult {
  readonly batchId: string;
  readonly status: BatchStatus;
  readonly maxContexts: number;
  readonly counts: BatchProgressCountsDto;
  readonly variants: readonly CompactVariantStatusDto[];
}

export interface GetBatchStatusInput {
  readonly batchId: string;
  readonly status?: VariantLifecycleStatus | undefined;
  readonly templateId?: string | undefined;
  readonly ratio?: RatioId | undefined;
  readonly locale?: LocaleId | undefined;
}

export interface GetBatchStatusResult {
  readonly batchId: string;
  readonly mode: BatchMode;
  readonly status: BatchStatus;
  readonly counts: BatchProgressCountsDto;
  readonly summary: Readonly<Record<string, unknown>> | null;
  readonly variants: readonly CompactVariantStatusDto[];
}

export interface MutateVariantsInput {
  readonly batchId: string;
  readonly variantIds?: readonly string[] | undefined;
  readonly slotPatch?: Readonly<Record<string, string>> | undefined;
  readonly brandColor?: string | undefined;
  readonly actions?: readonly Record<string, unknown>[] | undefined;
}

export interface MutateVariantsResult {
  readonly batchId: string;
  readonly status: BatchStatus;
  readonly mutatedVariantIds: readonly string[];
  readonly counts: BatchProgressCountsDto;
}

export interface CompactAuditIssueDto {
  readonly variantId: string;
  readonly ruleId: string;
  readonly severity: AuditSeverity;
  readonly slotId: string | null;
  readonly message: string;
}

export interface ContactSheetSummaryDto {
  readonly index: number;
  readonly path: string;
  readonly mimeType: 'image/png' | 'image/jpeg';
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly tileCount: number;
  readonly variantIds: readonly string[];
}

export interface AuditBatchInput {
  readonly batchId: string;
  readonly format?: 'png' | 'jpeg' | undefined;
}

export interface AuditBatchResult {
  readonly batchId: string;
  readonly status: BatchStatus;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly silentDropCount: number;
  readonly autoFixedCount: number;
  readonly fontsFallback: { readonly families: readonly string[]; readonly note: string } | null;
  readonly issues: readonly CompactAuditIssueDto[];
  readonly summary: string;
  readonly contactSheets: readonly ContactSheetSummaryDto[];
  readonly omittedCount: number;
}

export interface ExportBatchInput {
  readonly batchId: string;
  readonly outDir?: string | undefined;
  readonly includeReadyIfNoneKept?: boolean | undefined;
}

export interface ExportBatchResult {
  readonly batchId: string;
  readonly zipPath: string;
  readonly manifestJsonPath: string;
  readonly manifestCsvPath: string;
  readonly files: readonly string[];
  readonly count: number;
}

export interface IterateWinnerInput {
  readonly variantId: string;
  readonly lockFactors?: readonly string[] | undefined;
  readonly templates?: readonly string[] | undefined;
  readonly ratios?: readonly RatioId[] | undefined;
  readonly locales?: readonly LocaleId[] | undefined;
  readonly angles?: readonly string[] | undefined;
  readonly maxVariants?: number | undefined;
}

export interface IterateWinnerResult {
  readonly batchId: string;
  readonly parentBatchId: string;
  readonly winnerVariantId: string;
  readonly lockedFactors: readonly string[];
  readonly variantCount: number;
  readonly variantIds: readonly string[];
  readonly assetBriefs: readonly OrchestratorAssetBrief[];
}

export interface ReviewSafeAreaInsets {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export interface ReviewVariantCard {
  readonly variantId: string;
  readonly batchId: string;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly role: string | null;
  readonly sequenceIndex: number;
  readonly status: VariantLifecycleStatus;
  readonly safeZone: SafeZoneId;
  readonly factorTags: Readonly<Record<string, unknown>>;
  readonly slotValues: Readonly<Record<string, string>>;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly fontsFallback: boolean;
  readonly issues: readonly CompactAuditIssueDto[];
  readonly thumbnailUrl: string | null;
  readonly renderUrl: string | null;
  readonly safeAreaInsets: Record<SafeZoneId, ReviewSafeAreaInsets>;
  readonly updatedAt: number;
}

export interface ReviewFilterOptions {
  readonly templates: readonly string[];
  readonly scenes: readonly string[];
  readonly angles: readonly string[];
  readonly locales: readonly LocaleId[];
  readonly ratios: readonly RatioId[];
  readonly slots: readonly string[];
}

export interface ReviewBoardBatchPayload {
  readonly batchId: string;
  readonly mode: BatchMode;
  readonly status: BatchStatus;
  readonly counts: BatchProgressCountsDto;
  readonly filterOptions: ReviewFilterOptions;
  readonly variants: readonly ReviewVariantCard[];
}

export interface ReviewBatchListItem {
  readonly batchId: string;
  readonly mode: BatchMode;
  readonly status: BatchStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface ReviewTriageRequest {
  readonly variantIds: readonly string[];
  readonly decision: 'kept' | 'rejected';
}

export interface ReviewMutateRequest {
  readonly variantIds?: readonly string[] | undefined;
  readonly slotPatch?: Readonly<Record<string, string>> | undefined;
  readonly brandColor?: string | undefined;
}

export interface ReviewDocumentResponse {
  readonly variantId: string;
  readonly batchId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly documentV44: unknown;
}

export interface ReviewSaveDocumentRequest {
  readonly documentV44: unknown;
}

export interface ReviewTemplateOptionDto {
  readonly id: string;
  readonly name: string;
  readonly mode: BatchMode | 'both';
  readonly category: string;
  readonly seriesRole: SeriesRole | null;
  readonly supportedRatios: readonly RatioId[];
  readonly slotIds: readonly string[];
}

export interface ReviewSubjectUploadRequest {
  readonly name: string;
  readonly dataUrl: string;
  readonly cutout?: boolean | undefined;
}

export interface ReviewSubjectUploadResponse {
  readonly subjectId: string;
  readonly name: string;
  readonly cutoutAssetId: string | null;
  readonly cutoutUrl: string | null;
  readonly lighting: SubjectLightingDto | null;
}

export interface ReviewBrandKitItemDto {
  readonly brandId: string;
  readonly name: string;
  readonly primary: string;
  readonly accent: string;
  readonly defaultLocale: LocaleId;
  readonly forbiddenWords: readonly string[];
  readonly updatedAt: number;
}

export interface ReviewBrandKitUpsertRequest {
  readonly id?: string | undefined;
  readonly name: string;
  readonly primary?: string | undefined;
  readonly accent?: string | undefined;
  readonly defaultLocale?: LocaleId | undefined;
  readonly forbiddenWords?: readonly string[] | undefined;
  readonly defaultDisclaimers?: readonly string[] | undefined;
}

export interface ReviewSubjectItemDto {
  readonly subjectId: string;
  readonly name: string;
  readonly cutoutAssetId: string | null;
  readonly cutoutUrl: string | null;
  readonly lighting: SubjectLightingDto | null;
  readonly updatedAt: number;
}

export interface ReviewCreateBatchRequest {
  readonly name?: string | undefined;
  readonly mode: BatchMode;
  readonly brandId?: string | undefined;
  readonly subjectId?: string | undefined;
  readonly templateIds: readonly string[];
  readonly ratios: readonly RatioId[];
  readonly locales: readonly LocaleId[];
  readonly safeZone?: SafeZoneId | undefined;
  readonly renderMode?: BatchRenderMode | undefined;
  readonly brandName?: string | undefined;
  readonly brandColor?: string | undefined;
  readonly headline: string;
  readonly subheadline?: string | undefined;
  readonly cta?: string | undefined;
  readonly callouts?: readonly string[] | undefined;
  readonly sceneDataUrl?: string | undefined;
  readonly autoGenerateScenes?: boolean | undefined;
  readonly sceneProvider?: 'auto' | 'openai' | 'gemini' | 'stub-local' | undefined;
  readonly cutoutOverlay?: boolean | undefined;
}

export interface ReviewIterateBatchRequest {
  readonly variantId: string;
  readonly lockFactors?: readonly string[] | undefined;
  readonly maxVariants?: number | undefined;
}
