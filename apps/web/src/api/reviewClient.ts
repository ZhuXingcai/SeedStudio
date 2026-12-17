import type {
  AnalyzeAttributionResult,
  BatchProgressCountsDto,
  ReviewBatchListItem,
  ReviewBoardBatchPayload,
  ReviewBrandKitItemDto,
  ReviewBrandKitUpsertRequest,
  ReviewCreateBatchRequest,
  ReviewDocumentResponse,
  ReviewIterateBatchRequest,
  ReviewMutateRequest,
  ReviewSaveDocumentRequest,
  ReviewSubjectItemDto,
  ReviewSubjectUploadRequest,
  ReviewSubjectUploadResponse,
  ReviewTemplateOptionDto,
  ReviewTriageRequest,
  ReviewVariantCard,
} from '@seedstudio/orchestrator/types';

export interface SingleDecisionResponse {
  readonly variantId: string;
  readonly status: string;
  readonly counts: BatchProgressCountsDto;
}

export interface BulkTriageResponse {
  readonly updatedCount: number;
  readonly counts: BatchProgressCountsDto;
  readonly variants: readonly ReviewVariantCard[];
}

export interface SaveDocumentResponse {
  readonly variantId: string;
  readonly batchId: string;
  readonly status: string;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly thumbnailUrl: string;
  readonly renderUrl: string;
}

async function parseApiResponse<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: unknown };
      if (typeof errBody.error === 'string' && errBody.error.length > 0) {
        detail = errBody.error;
      }
    } catch {
      detail = `HTTP ${res.status} ${res.statusText}`;
    }
    throw new Error(detail);
  }
  return (await res.json()) as T;
}

/** Fetch all available batches for the batch switcher dropdown. */
export async function fetchBatchList(): Promise<ReviewBatchListItem[]> {
  const res = await fetch('/api/batches', {
    signal: AbortSignal.timeout(15_000),
  });
  const data = await parseApiResponse<{ batches: ReviewBatchListItem[] }>(res);
  return data.batches;
}

/** Fetch a specific batch review payload, or the latest batch when batchId is omitted. */
export async function fetchBatchPayload(
  batchId?: string | null,
): Promise<ReviewBoardBatchPayload> {
  const endpoint = batchId
    ? `/api/batches/${encodeURIComponent(batchId)}`
    : '/api/batches/current';
  const res = await fetch(endpoint, {
    signal: AbortSignal.timeout(20_000),
  });
  return parseApiResponse<ReviewBoardBatchPayload>(res);
}

/** Persist a single variant Keep/Reject decision. */
export async function triageSingleVariant(
  variantId: string,
  decision: 'kept' | 'rejected',
): Promise<SingleDecisionResponse> {
  const res = await fetch(`/api/variants/${encodeURIComponent(variantId)}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision }),
    signal: AbortSignal.timeout(15_000),
  });
  return parseApiResponse<SingleDecisionResponse>(res);
}

/** Persist bulk Keep/Reject decisions across multiple variants in a batch. */
export async function triageBulkVariants(
  batchId: string,
  request: ReviewTriageRequest,
): Promise<BulkTriageResponse> {
  const res = await fetch(`/api/batches/${encodeURIComponent(batchId)}/triage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(20_000),
  });
  return parseApiResponse<BulkTriageResponse>(res);
}

/** Re-render selected variants with updated slot text or BrandKit color override. */
export async function mutateBatchVariants(
  batchId: string,
  request: ReviewMutateRequest,
): Promise<ReviewBoardBatchPayload> {
  const res = await fetch(`/api/batches/${encodeURIComponent(batchId)}/mutate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(90_000),
  });
  return parseApiResponse<ReviewBoardBatchPayload>(res);
}

/** Load a variant's v44 FreeformDocument for on-demand SingleImageCanvasEditor editing. */
export async function fetchVariantDocument(
  variantId: string,
): Promise<ReviewDocumentResponse> {
  const res = await fetch(`/api/variants/${encodeURIComponent(variantId)}/v44`, {
    signal: AbortSignal.timeout(20_000),
  });
  return parseApiResponse<ReviewDocumentResponse>(res);
}

/** Save an edited v44 FreeformDocument and trigger server-side re-render + audit. */
export async function saveVariantDocument(
  variantId: string,
  request: ReviewSaveDocumentRequest,
): Promise<SaveDocumentResponse> {
  const res = await fetch(`/api/variants/${encodeURIComponent(variantId)}/v44`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(90_000),
  });
  return parseApiResponse<SaveDocumentResponse>(res);
}

/** Build the download URL for attribution-named batch ZIP + manifest export. */
export function getBatchExportUrl(batchId: string): string {
  return `/api/batches/${encodeURIComponent(batchId)}/export.zip`;
}

/** Fetch available built-in and custom template options for the New Batch wizard. */
export async function fetchTemplateOptions(): Promise<ReviewTemplateOptionDto[]> {
  const res = await fetch('/api/templates', {
    signal: AbortSignal.timeout(15_000),
  });
  const data = await parseApiResponse<{ templates: ReviewTemplateOptionDto[] }>(res);
  return data.templates;
}

/** Upload a product photo for local cutout and lighting profile detection. */
export async function uploadReviewSubject(
  request: ReviewSubjectUploadRequest,
): Promise<ReviewSubjectUploadResponse> {
  const res = await fetch('/api/subjects/upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(90_000),
  });
  return parseApiResponse<ReviewSubjectUploadResponse>(res);
}

/** Plan, attach optional scene, render, and audit a new batch from the review UI. */
export async function createReviewBatch(
  request: ReviewCreateBatchRequest,
): Promise<ReviewBoardBatchPayload> {
  const res = await fetch('/api/batches/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(180_000),
  });
  return parseApiResponse<ReviewBoardBatchPayload>(res);
}

/** Fetch saved BrandKit library entries for reuse across batches. */
export async function fetchBrandKits(): Promise<ReviewBrandKitItemDto[]> {
  const res = await fetch('/api/brand-kits', {
    signal: AbortSignal.timeout(15_000),
  });
  const data = await parseApiResponse<{ brandKits: ReviewBrandKitItemDto[] }>(res);
  return data.brandKits;
}

/** Create or update a reusable BrandKit. */
export async function saveReviewBrandKit(
  request: ReviewBrandKitUpsertRequest,
): Promise<ReviewBrandKitItemDto> {
  const res = await fetch('/api/brand-kits', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(15_000),
  });
  return parseApiResponse<ReviewBrandKitItemDto>(res);
}

/** Fetch previously uploaded and cut-out product subjects for reuse across batches. */
export async function fetchSubjects(): Promise<ReviewSubjectItemDto[]> {
  const res = await fetch('/api/subjects', {
    signal: AbortSignal.timeout(15_000),
  });
  const data = await parseApiResponse<{ subjects: ReviewSubjectItemDto[] }>(res);
  return data.subjects;
}

/** Upload Meta/TikTok/SeedStudio attribution CSV to rank batch creatives and factor lift. */
export async function analyzeBatchAttribution(
  batchId: string,
  csvText: string,
): Promise<AnalyzeAttributionResult> {
  const res = await fetch(`/api/batches/${encodeURIComponent(batchId)}/attribution`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ csvText }),
    signal: AbortSignal.timeout(30_000),
  });
  return parseApiResponse<AnalyzeAttributionResult>(res);
}

/** Iterate a winning variant into a newly rendered child batch locking selected attribution factors. */
export async function iterateWinnerBatch(
  batchId: string,
  request: ReviewIterateBatchRequest,
): Promise<ReviewBoardBatchPayload> {
  const res = await fetch(`/api/batches/${encodeURIComponent(batchId)}/iterate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(request),
    signal: AbortSignal.timeout(180_000),
  });
  return parseApiResponse<ReviewBoardBatchPayload>(res);
}
