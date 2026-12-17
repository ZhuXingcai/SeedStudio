import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat } from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import {
  resolveSafeZoneInsetsPx,
  UNSAFE_OBJECT_KEYS,
  type AuditReport,
  type FreeformDocument,
} from '@seedstudio/template-dsl';
import {
  StorageError,
  type DiskObjectStore,
  type StorageRepository,
  type VariantRecord,
} from '@seedstudio/storage';
import { z } from 'zod';
import { recordToBlueprint, recordToBrandKit, resolveAssetDiskPath } from './adapters.js';
import { readVariantAuditSidecarPayload, type BatchRuntimeConfig } from './queueWorker.js';
import {
  buildCreatorSlotValues,
  decodeImageDataUrl,
  MAX_IMAGE_UPLOAD_BODY_BYTES,
  resolveSeriesRolesFromTemplateIds,
  ReviewAttributionSchema,
  ReviewBrandKitUpsertSchema,
  ReviewCreateBatchSchema,
  ReviewGenerateScenesSchema,
  ReviewIterateBatchSchema,
  ReviewSubjectUploadSchema,
} from './reviewCreateHelpers.js';
import {
  OrchestratorError,
  type AnalyzeAttributionInput,
  type AnalyzeAttributionResult,
  type AttachAssetsInput,
  type AttachAssetsResult,
  type BatchProgressCountsDto,
  type CompactAuditIssueDto,
  type ExportBatchInput,
  type ExportBatchResult,
  type FlatOrNestedBrandKitInput,
  type GenerateBatchScenesInput,
  type GenerateBatchScenesResult,
  type IterateWinnerInput,
  type IterateWinnerResult,
  type ListTemplatesFilter,
  type ListTemplatesResult,
  type MutateVariantsInput,
  type MutateVariantsResult,
  type PlanBatchInput,
  type PlanBatchResult,
  type RegisterSubjectInput,
  type RegisterSubjectResult,
  type ReviewBatchListItem,
  type ReviewBoardBatchPayload,
  type ReviewBrandKitItemDto,
  type ReviewDocumentResponse,
  type ReviewFilterOptions,
  type ReviewSafeAreaInsets,
  type ReviewSubjectItemDto,
  type ReviewSubjectUploadResponse,
  type ReviewTemplateOptionDto,
  type ReviewVariantCard,
  type SafeZoneId,
  type SubjectLightingDto,
  type SubmitBatchInput,
  type SubmitBatchResult,
  type UpsertBrandKitResult,
} from './types.js';

export interface ReviewServerOrchestratorPort {
  readonly repository: StorageRepository;
  readonly objectStore: DiskObjectStore;
  listTemplates(filter?: ListTemplatesFilter): ListTemplatesResult;
  upsertBrandKit(input: FlatOrNestedBrandKitInput): UpsertBrandKitResult;
  registerSubject(input: RegisterSubjectInput): Promise<RegisterSubjectResult>;
  planBatch(input: PlanBatchInput): PlanBatchResult;
  attachAssets(input: AttachAssetsInput): Promise<AttachAssetsResult>;
  generateBatchScenes(input: GenerateBatchScenesInput): Promise<GenerateBatchScenesResult>;
  submitBatch(input: SubmitBatchInput): Promise<SubmitBatchResult>;
  mutateVariants(input: MutateVariantsInput): Promise<MutateVariantsResult>;
  analyzeAttributionCsv(input: AnalyzeAttributionInput): AnalyzeAttributionResult;
  iterateWinner(input: IterateWinnerInput): IterateWinnerResult;
  ensureVariantV44Document(variantId: string): Promise<unknown>;
  saveVariantDocument(
    variantId: string,
    documentV44: unknown,
  ): Promise<{
    readonly variantId: string;
    readonly batchId: string;
    readonly status: string;
    readonly p0Count: number;
    readonly p1Count: number;
    readonly p2Count: number;
  }>;
  exportBatch(input: ExportBatchInput): Promise<ExportBatchResult>;
}

export interface CreateReviewAppOptions {
  readonly webDistDir?: string | undefined;
}

export interface StartReviewServerOptions extends CreateReviewAppOptions {
  readonly port?: number | undefined;
  readonly host?: string | undefined;
}

export interface RunningReviewServer {
  readonly url: string;
  readonly port: number;
  readonly server: http.Server;
  close(): Promise<void>;
}

const MIME_MAP: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2',
};

const DEFAULT_MAX_JSON_BODY_BYTES = 2 * 1024 * 1024;
const MAX_V44_BODY_BYTES = 32 * 1024 * 1024;

const ReviewTriageBodySchema = z.object({
  variantIds: z.array(z.string().trim().min(1)).min(1),
  decision: z.enum(['kept', 'rejected']),
});

function safeRecord<V extends z.core.SomeType>(valueSchema: V, fieldLabel: string) {
  return z.preprocess((val, ctx) => {
    if (val !== null && typeof val === 'object' && !Array.isArray(val)) {
      for (const key of Object.keys(val as Record<string, unknown>)) {
        if (UNSAFE_OBJECT_KEYS.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: `Forbidden ${fieldLabel} key "${key}"`,
          });
        }
      }
    }
    return val;
  }, z.record(z.string(), valueSchema));
}

const ReviewMutateBodySchema = z.object({
  variantIds: z.array(z.string().trim().min(1)).min(1).optional(),
  slotPatch: safeRecord(z.string(), 'slotPatch').optional(),
  brandColor: z.string().optional(),
});

function safeDecodeParam(raw: string, label: string): string {
  try {
    return decodeURIComponent(raw);
  } catch (error) {
    throw new OrchestratorError('INVALID_INPUT', `Malformed URL parameter "${label}"`, {
      cause: error,
    });
  }
}

async function readAssetBytesOr404(filePath: string, assetId: string): Promise<Buffer> {
  try {
    return await readFile(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new OrchestratorError('NOT_FOUND', `Asset file not found for "${assetId}"`, {
        cause: error,
      });
    }
    throw error;
  }
}

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  setCorsHeaders(res);
  const body = JSON.stringify(payload);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  };
  if (statusCode === 413) {
    headers.Connection = 'close';
  }
  res.writeHead(statusCode, headers);
  res.end(body);
}

function sendError(res: ServerResponse, error: unknown): void {
  if (error instanceof OrchestratorError) {
    const status =
      error.code === 'PAYLOAD_TOO_LARGE'
        ? 413
        : error.code === 'NOT_FOUND'
          ? 404
          : error.code === 'CONFLICT'
            ? 409
            : error.code === 'INVALID_INPUT' || error.code === 'INVALID_STATE' || error.code === 'EXPORT_EMPTY'
              ? 400
              : 500;
    sendJson(res, status, { error: error.message, code: error.code });
    return;
  }
  if (error instanceof StorageError) {
    const status =
      error.code === 'NOT_FOUND'
        ? 404
        : error.code === 'CONFLICT'
          ? 409
          : error.code === 'VALIDATION_ERROR' ||
              error.code === 'INVALID_STATE' ||
              error.code === 'INVALID_PATH' ||
              error.code === 'PATH_TRAVERSAL'
            ? 400
            : 500;
    sendJson(res, status, { error: error.message, code: error.code });
    return;
  }
  const message = error instanceof Error ? error.message : String(error);
  sendJson(res, 500, { error: message });
}

async function readJsonBody(
  req: IncomingMessage,
  maxBytes = DEFAULT_MAX_JSON_BODY_BYTES,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : (chunk as Buffer);
    totalBytes += buf.byteLength;
    if (totalBytes > maxBytes) {
      req.resume();
      throw new OrchestratorError(
        'PAYLOAD_TOO_LARGE',
        `Request body exceeds ${maxBytes} byte limit`,
      );
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (raw.length === 0) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new OrchestratorError('INVALID_INPUT', 'Expected JSON object request body');
    }
    return parsed as Record<string, unknown>;
  } catch (error) {
    if (error instanceof OrchestratorError) throw error;
    throw new OrchestratorError('INVALID_INPUT', 'Invalid JSON request body', { cause: error });
  }
}

function resolveWebDistDir(explicit?: string): string | null {
  const moduleWebDist = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../../../apps/web/dist',
  );
  const candidates = [
    explicit,
    process.env.SEEDSTUDIO_WEB_DIST_DIR,
    path.resolve(process.cwd(), 'apps', 'web', 'dist'),
    moduleWebDist,
  ];
  for (const dir of candidates) {
    if (!dir) continue;
    const resolved = path.resolve(dir);
    if (existsSync(path.join(resolved, 'index.html'))) {
      return resolved;
    }
  }
  return null;
}

function normalizeSafeZone(raw: unknown): SafeZoneId {
  return raw === 'tiktok' || raw === 'ig-reels' || raw === 'yt-shorts' ? raw : 'none';
}

function escapeHtmlAttr(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildFallbackBoardHtml(payload: ReviewBoardBatchPayload | null): string {
  const mode = payload?.mode ?? 'matrix';
  const batchId = payload?.batchId ?? 'none';
  const status = payload?.status ?? 'Planned';
  const counts = payload?.counts ?? {
    total: 0,
    queued: 0,
    running: 0,
    ready: 0,
    failed: 0,
    kept: 0,
    rejected: 0,
  };
  const cards = (payload?.variants ?? [])
    .map(
      (v) => `<div data-testid="variant-card-${escapeHtmlAttr(v.variantId)}">
        <article data-testid="variant-card" data-variant-id="${escapeHtmlAttr(v.variantId)}" style="border:1px solid #cbd5e1;border-radius:12px;padding:12px;background:#fff;">
          ${v.thumbnailUrl ? `<img data-testid="variant-thumbnail" src="${escapeHtmlAttr(v.thumbnailUrl)}" alt="${escapeHtmlAttr(v.variantId)}" style="width:100%;max-height:240px;object-fit:contain;" />` : ''}
          <div data-testid="variant-factor-tags">${escapeHtmlAttr(v.templateId)} · ${escapeHtmlAttr(v.ratio)} · ${escapeHtmlAttr(v.locale)}</div>
          <div data-testid="variant-audit-badges">P0:${v.p0Count} P1:${v.p1Count} P2:${v.p2Count}</div>
        </article>
      </div>`,
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SeedStudio Review Board — ${escapeHtmlAttr(batchId)}</title>
</head>
<body style="font-family:system-ui,sans-serif;margin:24px;background:#f8fafc;color:#0f172a;">
  <header data-testid="review-board-header" data-mode="${escapeHtmlAttr(mode)}" style="display:flex;justify-content:space-between;align-items:center;margin-bottom:20px;">
    <div>
      <h1>SeedStudio Review Board (${escapeHtmlAttr(batchId)})</h1>
      <span data-testid="batch-status-badge">${escapeHtmlAttr(status)}</span>
      <span data-testid="batch-progress-counts">Total:${counts.total} Ready:${counts.ready} Kept:${counts.kept} Rejected:${counts.rejected} Failed:${counts.failed}</span>
    </div>
    <a data-testid="export-zip-btn" href="/api/batches/${encodeURIComponent(batchId)}/export.zip">Export ZIP</a>
  </header>
  <main data-testid="variant-grid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:16px;">
    ${cards}
  </main>
</body>
</html>`;
}

async function buildVariantCard(
  variant: VariantRecord,
  variantSafeZone: SafeZoneId,
  store: DiskObjectStore,
): Promise<ReviewVariantCard> {
  const sidecar =
    variant.status === 'failed'
      ? await readVariantAuditSidecarPayload(store, variant.batchId, variant.id)
      : null;
  const report: AuditReport | null =
    variant.status === 'failed'
      ? (sidecar?.report ?? null)
      : (variant.auditReport as unknown as AuditReport | null);

  const issues: CompactAuditIssueDto[] = (report?.issues ?? []).map((issue) => ({
    variantId: variant.id,
    ruleId: issue.ruleId,
    severity: issue.severity,
    slotId: issue.slotId,
    message: issue.message,
  }));

  if (variant.status === 'failed' && !report && variant.errorMessage) {
    issues.push({
      variantId: variant.id,
      ruleId: 'render-error',
      severity: 'P0',
      slotId: null,
      message: variant.errorMessage,
    });
  }

  const p0Count = report
    ? report.p0Count
    : variant.status === 'failed' && variant.errorMessage
      ? Math.max(1, variant.p0Count)
      : variant.p0Count;
  const p1Count = report ? report.p1Count : variant.p1Count;
  const p2Count = report ? report.p2Count : variant.p2Count;
  const fontsFallback = report ? Boolean(report.fontsFallback) : variant.fontsFallback;

  const effectiveThumbAssetId =
    variant.thumbnailAssetId ??
    variant.renderAssetId ??
    sidecar?.thumbnailAssetId ??
    sidecar?.renderAssetId ??
    null;
  const effectiveRenderAssetId = variant.renderAssetId ?? sidecar?.renderAssetId ?? null;
  const useThumbnailRoute = Boolean(variant.thumbnailAssetId ?? sidecar?.thumbnailAssetId);

  const safeAreaInsets: Record<SafeZoneId, ReviewSafeAreaInsets> = {
    none: resolveSafeZoneInsetsPx(variant.ratio, 'none'),
    tiktok: resolveSafeZoneInsetsPx(variant.ratio, 'tiktok'),
    'ig-reels': resolveSafeZoneInsetsPx(variant.ratio, 'ig-reels'),
    'yt-shorts': resolveSafeZoneInsetsPx(variant.ratio, 'yt-shorts'),
  };

  const slotValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(variant.slotValues)) {
    if (typeof v === 'string') slotValues[k] = v;
  }

  return {
    variantId: variant.id,
    batchId: variant.batchId,
    templateId: variant.templateId,
    ratio: variant.ratio,
    locale: variant.locale,
    role: variant.role,
    sequenceIndex: variant.sequenceIndex,
    status: variant.status,
    safeZone: variantSafeZone,
    factorTags: variant.factorTags,
    slotValues,
    p0Count,
    p1Count,
    p2Count,
    fontsFallback,
    issues,
    thumbnailUrl: effectiveThumbAssetId
      ? `/api/variants/${encodeURIComponent(variant.id)}/${useThumbnailRoute ? 'thumbnail' : 'render'}?v=${variant.version}`
      : null,
    renderUrl: effectiveRenderAssetId
      ? `/api/variants/${encodeURIComponent(variant.id)}/render?v=${variant.version}`
      : null,
    safeAreaInsets,
    updatedAt: variant.updatedAt,
  };
}

async function buildReviewBoardPayload(
  repo: StorageRepository,
  store: DiskObjectStore,
  batchId: string,
): Promise<ReviewBoardBatchPayload> {
  const batch = repo.getBatch(batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${batchId}" not found`);
  }
  const counts: BatchProgressCountsDto = repo.getBatchProgressCounts(batch.id);
  const variantsRaw = repo.listVariants(batch.id);
  const runtimeConfig = batch.config as unknown as BatchRuntimeConfig;
  const batchSafeZone = normalizeSafeZone(runtimeConfig.safeZone);

  const variants = await Promise.all(
    variantsRaw.map((v) => {
      const perVariantSafeZone = normalizeSafeZone(
        runtimeConfig.itemOverridesByVariantId?.[v.id]?.safeZone ?? batchSafeZone,
      );
      return buildVariantCard(v, perVariantSafeZone, store);
    }),
  );
  const templates = [...new Set(variants.map((v) => v.templateId))];
  const scenes = [
    ...new Set(
      variants
        .map((v) => v.factorTags.sceneAssetId)
        .filter((x): x is string => typeof x === 'string' && x.length > 0),
    ),
  ];
  const angles = [
    ...new Set(
      variants
        .map((v) => v.factorTags.hookAngle ?? v.factorTags.angle)
        .filter((x): x is string => typeof x === 'string' && x.length > 0),
    ),
  ];
  const locales = [...new Set(variants.map((v) => v.locale))];
  const ratios = [...new Set(variants.map((v) => v.ratio))];
  const slots = [
    ...new Set(variants.flatMap((v) => Object.keys(v.slotValues))),
  ];

  const filterOptions: ReviewFilterOptions = {
    templates,
    scenes,
    angles,
    locales,
    ratios,
    slots,
  };

  return {
    batchId: batch.id,
    mode: batch.mode,
    status: batch.status,
    counts,
    filterOptions,
    variants,
  };
}

/** Create a Node HTTP request listener exposing the SeedStudio Batch Review API and static board. */
export function createReviewApp(
  orchestrator: ReviewServerOrchestratorPort,
  options: CreateReviewAppOptions = {},
): http.RequestListener {
  const webDistDir = resolveWebDistDir(options.webDistDir);

  return (req: IncomingMessage, res: ServerResponse): void => {
    void (async () => {
      setCorsHeaders(res);
      const method = (req.method ?? 'GET').toUpperCase();
      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const rawUrl = req.url ?? '/';
      const parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
      const pathname = parsedUrl.pathname;
      const repo = orchestrator.repository;
      const store = orchestrator.objectStore;

      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === 'GET' && pathname === '/api/templates') {
        const listed = orchestrator.listTemplates({ includeArchived: false });
        const templates: ReviewTemplateOptionDto[] = listed.templates.map((tpl) => {
          const rec = repo.getTemplate(tpl.id);
          const bp = rec ? recordToBlueprint(rec) : null;
          return {
            id: tpl.id,
            name: tpl.name,
            mode: tpl.mode,
            category: tpl.category,
            seriesRole: bp?.seriesRole ?? null,
            supportedRatios: tpl.supportedRatios,
            slotIds: tpl.slotIds,
          };
        });
        sendJson(res, 200, { templates });
        return;
      }

      if (method === 'GET' && pathname === '/api/brand-kits') {
        const brandKits: ReviewBrandKitItemDto[] = repo.listBrandKits().map((rec) => {
          const dsl = recordToBrandKit(rec);
          return {
            brandId: rec.id,
            name: rec.name,
            primary: dsl.palette.primary,
            accent: dsl.palette.accent,
            defaultLocale: dsl.defaultLocale,
            forbiddenWords: [...rec.forbiddenWords],
            updatedAt: rec.updatedAt,
          };
        });
        sendJson(res, 200, { brandKits });
        return;
      }

      if (method === 'POST' && pathname === '/api/brand-kits') {
        const rawBody = await readJsonBody(req);
        const parsed = ReviewBrandKitUpsertSchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid brand kit payload: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const saved = orchestrator.upsertBrandKit({
          ...(parsed.data.id !== undefined ? { id: parsed.data.id } : {}),
          name: parsed.data.name,
          ...(parsed.data.primary !== undefined ? { primaryColor: parsed.data.primary } : {}),
          ...(parsed.data.accent !== undefined ? { accentColor: parsed.data.accent } : {}),
          ...(parsed.data.defaultLocale !== undefined
            ? { defaultLocale: parsed.data.defaultLocale }
            : {}),
          ...(parsed.data.forbiddenWords !== undefined
            ? { forbiddenWords: parsed.data.forbiddenWords }
            : {}),
          ...(parsed.data.defaultDisclaimers !== undefined
            ? { defaultDisclaimers: parsed.data.defaultDisclaimers }
            : {}),
        });
        const rec = repo.getBrandKit(saved.brandId);
        const dsl = rec ? recordToBrandKit(rec) : null;
        const dto: ReviewBrandKitItemDto = {
          brandId: saved.brandId,
          name: saved.name,
          primary: dsl?.palette.primary ?? parsed.data.primary ?? '#2563eb',
          accent: dsl?.palette.accent ?? parsed.data.accent ?? '#f97316',
          defaultLocale: saved.defaultLocale,
          forbiddenWords: [...saved.forbiddenWords],
          updatedAt: rec?.updatedAt ?? Date.now(),
        };
        sendJson(res, 201, dto);
        return;
      }

      if (method === 'GET' && pathname === '/api/subjects') {
        const subjects: ReviewSubjectItemDto[] = repo.listSubjects().map((sub) => {
          const previewAssetId = sub.cutoutAssetIds[0] ?? sub.rawAssetIds[0] ?? null;
          let lighting: SubjectLightingDto | null = null;
          for (const assetId of [...sub.cutoutAssetIds, ...sub.rawAssetIds]) {
            const rawLighting = repo.getAsset(assetId)?.metadata?.lighting;
            if (rawLighting && typeof rawLighting === 'object' && !Array.isArray(rawLighting)) {
              const candidate = rawLighting as Record<string, unknown>;
              if (
                typeof candidate.promptGuidance === 'string' &&
                typeof candidate.estimatedKelvin === 'number'
              ) {
                lighting = candidate as unknown as SubjectLightingDto;
                break;
              }
            }
          }
          return {
            subjectId: sub.id,
            name: sub.title,
            cutoutAssetId: previewAssetId,
            cutoutUrl: previewAssetId ? `/api/assets/${encodeURIComponent(previewAssetId)}` : null,
            lighting,
            updatedAt: sub.updatedAt,
          };
        });
        sendJson(res, 200, { subjects });
        return;
      }

      if (method === 'POST' && pathname === '/api/subjects/upload') {
        const rawBody = await readJsonBody(req, MAX_IMAGE_UPLOAD_BODY_BYTES);
        const parsed = ReviewSubjectUploadSchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid subject upload: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const decoded = decodeImageDataUrl(parsed.data.dataUrl);
        const storedUpload = await store.putContentAddressed(
          'scenes',
          decoded.ext,
          decoded.bytes,
        );
        const durablePath = store.resolveSafePath(storedUpload.relPath);
        const registered = await orchestrator.registerSubject({
          name: parsed.data.name,
          imagePath: durablePath,
          cutout: parsed.data.cutout ?? true,
        });
        const previewAssetId =
          registered.cutoutAssetIds[0] ?? registered.rawAssetIds[0] ?? null;
        const payload: ReviewSubjectUploadResponse = {
          subjectId: registered.subjectId,
          name: registered.name,
          cutoutAssetId: previewAssetId,
          cutoutUrl: previewAssetId
            ? `/api/assets/${encodeURIComponent(previewAssetId)}`
            : null,
          lighting: registered.lighting ?? null,
        };
        sendJson(res, 201, payload);
        return;
      }

      if (method === 'POST' && pathname === '/api/batches/create') {
        const rawBody = await readJsonBody(req, MAX_IMAGE_UPLOAD_BODY_BYTES);
        const parsed = ReviewCreateBatchSchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid batch create request: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const body = parsed.data;
        orchestrator.listTemplates({ includeArchived: false });
        let brandId: string | undefined = body.brandId;
        if (!brandId && (body.brandName || body.brandColor)) {
          const brandRes = orchestrator.upsertBrandKit({
            name: body.brandName ?? 'Studio Brand',
            ...(body.brandColor ? { primaryColor: body.brandColor } : {}),
            defaultLocale: body.locales[0] ?? 'en',
          });
          brandId = brandRes.brandId;
        }
        const slots = buildCreatorSlotValues({
          headline: body.headline,
          locales: body.locales,
          ...(body.subheadline !== undefined ? { subheadline: body.subheadline } : {}),
          ...(body.cta !== undefined ? { cta: body.cta } : {}),
          ...(body.callouts !== undefined ? { callouts: body.callouts } : {}),
          ...(body.brandName !== undefined ? { brandName: body.brandName } : {}),
        });
        const seriesRoles =
          body.mode === 'series'
            ? resolveSeriesRolesFromTemplateIds(body.templateIds, (id) => {
                const rec = repo.getTemplate(id);
                return rec ? (recordToBlueprint(rec).seriesRole ?? null) : null;
              })
            : [];
        if (body.mode === 'series' && seriesRoles.length === 0) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            'Select at least one series role template for series mode',
          );
        }
        const willHaveScene = Boolean(body.sceneDataUrl || body.autoGenerateScenes);
        const planned = orchestrator.planBatch({
          ...(body.name ? { name: body.name } : {}),
          mode: body.mode,
          ...(brandId ? { brandId } : {}),
          ...(body.subjectId ? { subjectId: body.subjectId } : {}),
          ...(body.mode === 'matrix'
            ? { templates: body.templateIds }
            : { roles: seriesRoles }),
          ratios: body.ratios,
          locales: body.locales,
          ...(body.safeZone ? { safeZone: body.safeZone } : {}),
          ...(body.renderMode ? { renderMode: body.renderMode } : {}),
          cutoutOverlay: body.cutoutOverlay ?? Boolean(body.subjectId && willHaveScene),
          slots,
          maxVariants: 16,
        });
        let attachedScenePath: string | null = null;
        if (body.sceneDataUrl) {
          const decodedScene = decodeImageDataUrl(body.sceneDataUrl);
          const storedScene = await store.putContentAddressed(
            'scenes',
            decodedScene.ext,
            decodedScene.bytes,
          );
          attachedScenePath = store.resolveSafePath(storedScene.relPath);
          await orchestrator.attachAssets({
            batchId: planned.batchId,
            assets: [attachedScenePath],
          });
        } else if (body.autoGenerateScenes) {
          const generated = await orchestrator.generateBatchScenes({
            batchId: planned.batchId,
            provider: body.sceneProvider ?? 'auto',
            count: 1,
          });
          attachedScenePath = generated.paths[0] ?? null;
        }
        const subjectRec = body.subjectId ? repo.getSubject(body.subjectId) : null;
        const subjectAssetId = subjectRec?.cutoutAssetIds[0] ?? subjectRec?.rawAssetIds[0] ?? null;
        const subjectAsset = subjectAssetId ? repo.getAsset(subjectAssetId) : null;
        const subjectDiskPath = subjectAsset ? resolveAssetDiskPath(store, subjectAsset) : null;
        const selectedSlotIds = new Set<string>();
        for (const tplId of body.templateIds) {
          const rec = repo.getTemplate(tplId);
          if (rec) {
            for (const slot of recordToBlueprint(rec).slots) {
              selectedSlotIds.add(slot.id);
            }
          }
        }
        const extraBindings: Record<string, string> = {};
        if (selectedSlotIds.has('before_image') && (attachedScenePath ?? subjectDiskPath)) {
          extraBindings.before_image = (attachedScenePath ?? subjectDiskPath)!;
        }
        if (selectedSlotIds.has('after_image') && (subjectDiskPath ?? attachedScenePath)) {
          extraBindings.after_image = (subjectDiskPath ?? attachedScenePath)!;
        }
        if (selectedSlotIds.has('them_image') && attachedScenePath) {
          extraBindings.them_image = attachedScenePath;
        }
        for (const [slotName, assetPath] of Object.entries(extraBindings)) {
          await orchestrator.attachAssets({
            batchId: planned.batchId,
            assets: [assetPath],
            targetSlot: slotName,
          });
        }
        await orchestrator.submitBatch({ batchId: planned.batchId });
        const payload = await buildReviewBoardPayload(repo, store, planned.batchId);
        sendJson(res, 201, payload);
        return;
      }

      if (method === 'GET' && pathname === '/api/batches') {
        const list = repo.listBatches();
        const batches: ReviewBatchListItem[] = list.map((b) => ({
          batchId: b.id,
          mode: b.mode,
          status: b.status,
          createdAt: b.createdAt,
          updatedAt: b.updatedAt,
        }));
        sendJson(res, 200, { batches });
        return;
      }

      if (method === 'GET' && pathname === '/api/batches/current') {
        const list = repo.listBatches();
        const latest = list[0];
        if (!latest) {
          throw new OrchestratorError('NOT_FOUND', 'No batches available');
        }
        sendJson(res, 200, await buildReviewBoardPayload(repo, store, latest.id));
        return;
      }

      const batchGetMatch = /^\/api\/batches\/([^/]+)$/.exec(pathname);
      if (method === 'GET' && batchGetMatch?.[1]) {
        const batchId = safeDecodeParam(batchGetMatch[1], 'batchId');
        sendJson(res, 200, await buildReviewBoardPayload(repo, store, batchId));
        return;
      }

      const variantImgMatch = /^\/api\/variants\/([^/]+)\/(thumbnail|render)$/.exec(pathname);
      if (method === 'GET' && variantImgMatch?.[1] && variantImgMatch[2]) {
        const variantId = safeDecodeParam(variantImgMatch[1], 'variantId');
        const kind = variantImgMatch[2];
        const variant = repo.getVariant(variantId);
        if (!variant) {
          throw new OrchestratorError('NOT_FOUND', `Variant "${variantId}" not found`);
        }
        const sidecar =
          variant.status === 'failed'
            ? await readVariantAuditSidecarPayload(store, variant.batchId, variant.id)
            : null;
        const assetId =
          kind === 'thumbnail'
            ? (variant.thumbnailAssetId ??
              variant.renderAssetId ??
              sidecar?.thumbnailAssetId ??
              sidecar?.renderAssetId ??
              null)
            : (variant.renderAssetId ?? sidecar?.renderAssetId ?? null);
        if (!assetId) {
          throw new OrchestratorError('NOT_FOUND', `No ${kind} image for variant "${variantId}"`);
        }
        const asset = repo.getAsset(assetId);
        if (!asset) {
          throw new OrchestratorError('NOT_FOUND', `Asset "${assetId}" not found`);
        }
        const bytes = await readAssetBytesOr404(resolveAssetDiskPath(store, asset), asset.id);
        res.writeHead(200, {
          'Content-Type': asset.mime,
          'Content-Length': bytes.length,
          'Cache-Control': 'no-store',
        });
        res.end(bytes);
        return;
      }

      const assetMatch = /^\/api\/assets\/([^/]+)$/.exec(pathname);
      if (method === 'GET' && assetMatch?.[1]) {
        const assetId = safeDecodeParam(assetMatch[1], 'assetId');
        const asset = repo.getAsset(assetId);
        if (!asset) {
          throw new OrchestratorError('NOT_FOUND', `Asset "${assetId}" not found`);
        }
        const bytes = await readAssetBytesOr404(resolveAssetDiskPath(store, asset), asset.id);
        res.writeHead(200, {
          'Content-Type': asset.mime,
          'Content-Length': bytes.length,
          'Cache-Control': 'no-store',
        });
        res.end(bytes);
        return;
      }

      const batchTriageMatch = /^\/api\/batches\/([^/]+)\/(triage|decision)$/.exec(pathname);
      if (method === 'POST' && batchTriageMatch?.[1]) {
        const batchId = safeDecodeParam(batchTriageMatch[1], 'batchId');
        const rawBody = await readJsonBody(req);
        const parsedBody = ReviewTriageBodySchema.safeParse(rawBody);
        if (!parsedBody.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            'Triage requires variantIds (non-empty string[]) and decision ("kept" | "rejected")',
          );
        }
        const body = parsedBody.data;
        const updatedCount = repo.bulkUpdateVariantDecision(
          batchId,
          body.variantIds,
          body.decision,
        );
        const payload = await buildReviewBoardPayload(repo, store, batchId);
        sendJson(res, 200, {
          updatedCount,
          counts: payload.counts,
          variants: payload.variants,
        });
        return;
      }

      const variantDecisionMatch = /^\/api\/variants\/([^/]+)(?:\/decision)?$/.exec(pathname);
      if (
        (method === 'POST' || method === 'PATCH') &&
        variantDecisionMatch?.[1] &&
        !pathname.endsWith('/v44') &&
        !pathname.endsWith('/document')
      ) {
        const variantId = safeDecodeParam(variantDecisionMatch[1], 'variantId');
        const body = await readJsonBody(req);
        const decision = body.decision;
        if (decision !== 'kept' && decision !== 'rejected') {
          throw new OrchestratorError(
            'INVALID_INPUT',
            'Decision must be "kept" or "rejected"',
          );
        }
        const updated = repo.updateVariantDecision(variantId, decision);
        const counts = repo.getBatchProgressCounts(updated.batchId);
        sendJson(res, 200, {
          variantId: updated.id,
          status: updated.status,
          counts,
        });
        return;
      }

      const batchGenScenesMatch = /^\/api\/batches\/([^/]+)\/generate-scenes$/.exec(pathname);
      if (method === 'POST' && batchGenScenesMatch?.[1]) {
        const batchId = safeDecodeParam(batchGenScenesMatch[1], 'batchId');
        const rawBody = await readJsonBody(req);
        const parsed = ReviewGenerateScenesSchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid generate-scenes request: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const result = await orchestrator.generateBatchScenes({
          batchId,
          ...(parsed.data.provider !== undefined ? { provider: parsed.data.provider } : {}),
          ...(parsed.data.count !== undefined ? { count: parsed.data.count } : {}),
          ...(parsed.data.model !== undefined ? { model: parsed.data.model } : {}),
        });
        sendJson(res, 200, result);
        return;
      }

      const batchAttributionMatch = /^\/api\/batches\/([^/]+)\/attribution$/.exec(pathname);
      if (method === 'POST' && batchAttributionMatch?.[1]) {
        const batchId = safeDecodeParam(batchAttributionMatch[1], 'batchId');
        const rawBody = await readJsonBody(req);
        const parsed = ReviewAttributionSchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid attribution request: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const report = orchestrator.analyzeAttributionCsv({
          batchId,
          csvText: parsed.data.csvText,
        });
        sendJson(res, 200, report);
        return;
      }

      const batchIterateMatch = /^\/api\/batches\/([^/]+)\/iterate$/.exec(pathname);
      if (method === 'POST' && batchIterateMatch?.[1]) {
        const batchId = safeDecodeParam(batchIterateMatch[1], 'batchId');
        const rawBody = await readJsonBody(req);
        const parsed = ReviewIterateBatchSchema.safeParse(rawBody);
        if (!parsed.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid iterate request: ${parsed.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const targetVariant = repo.getVariant(parsed.data.variantId);
        if (!targetVariant || targetVariant.batchId !== batchId) {
          throw new OrchestratorError(
            'NOT_FOUND',
            `Variant "${parsed.data.variantId}" not found in batch "${batchId}"`,
          );
        }
        const iterated = orchestrator.iterateWinner({
          variantId: parsed.data.variantId,
          ...(parsed.data.lockFactors !== undefined ? { lockFactors: parsed.data.lockFactors } : {}),
          ...(parsed.data.maxVariants !== undefined ? { maxVariants: parsed.data.maxVariants } : {}),
        });
        await orchestrator.submitBatch({ batchId: iterated.batchId });
        sendJson(res, 201, await buildReviewBoardPayload(repo, store, iterated.batchId));
        return;
      }

      const batchMutateMatch = /^\/api\/batches\/([^/]+)\/mutate$/.exec(pathname);
      if (method === 'POST' && batchMutateMatch?.[1]) {
        const batchId = safeDecodeParam(batchMutateMatch[1], 'batchId');
        const rawBody = await readJsonBody(req);
        const parsedBody = ReviewMutateBodySchema.safeParse(rawBody);
        if (!parsedBody.success) {
          throw new OrchestratorError(
            'INVALID_INPUT',
            `Invalid mutate request body: ${parsedBody.error.issues[0]?.message ?? 'schema mismatch'}`,
          );
        }
        const body = parsedBody.data;
        await orchestrator.mutateVariants({
          batchId,
          ...(body.variantIds !== undefined ? { variantIds: body.variantIds } : {}),
          ...(body.slotPatch !== undefined ? { slotPatch: body.slotPatch } : {}),
          ...(body.brandColor !== undefined ? { brandColor: body.brandColor } : {}),
        });
        sendJson(res, 200, await buildReviewBoardPayload(repo, store, batchId));
        return;
      }

      const variantDocMatch = /^\/api\/variants\/([^/]+)\/(v44|document)$/.exec(pathname);
      if (variantDocMatch?.[1]) {
        const variantId = safeDecodeParam(variantDocMatch[1], 'variantId');
        if (method === 'GET') {
          const variant = repo.getVariant(variantId);
          if (!variant) {
            throw new OrchestratorError('NOT_FOUND', `Variant "${variantId}" not found`);
          }
          const sidecar =
            variant.status === 'failed' && !variant.documentV44RelPath
              ? await readVariantAuditSidecarPayload(store, variant.batchId, variant.id)
              : null;
          const docRelPath = variant.documentV44RelPath ?? sidecar?.documentV44RelPath ?? null;
          const documentV44 = docRelPath
            ? await store.readJson<FreeformDocument>(docRelPath)
            : ((await orchestrator.ensureVariantV44Document(variant.id)) as FreeformDocument);
          const payload: ReviewDocumentResponse = {
            variantId: variant.id,
            batchId: variant.batchId,
            ratio: variant.ratio,
            locale: variant.locale,
            documentV44,
          };
          sendJson(res, 200, payload);
          return;
        }
        if (method === 'PUT') {
          const body = await readJsonBody(req, MAX_V44_BODY_BYTES);
          const saved = await orchestrator.saveVariantDocument(variantId, body.documentV44);
          sendJson(res, 200, {
            ...saved,
            thumbnailUrl: `/api/variants/${encodeURIComponent(variantId)}/thumbnail?t=${Date.now()}`,
            renderUrl: `/api/variants/${encodeURIComponent(variantId)}/render?t=${Date.now()}`,
          });
          return;
        }
      }

      const batchExportMatch = /^\/api\/batches\/([^/]+)\/export(?:\.zip)?$/.exec(pathname);
      if ((method === 'GET' || method === 'POST') && batchExportMatch?.[1]) {
        const batchId = safeDecodeParam(batchExportMatch[1], 'batchId');
        const tmpOut = path.join(os.tmpdir(), `seedstudio-http-export-${randomUUID().slice(0, 8)}`);
        await mkdir(tmpOut, { recursive: true });
        try {
          const exported = await orchestrator.exportBatch({
            batchId,
            outDir: tmpOut,
            includeReadyIfNoneKept: true,
          });
          const zipBytes = await readFile(exported.zipPath);
          res.writeHead(200, {
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="seedstudio-${batchId}.zip"`,
            'Content-Length': zipBytes.length,
            'Cache-Control': 'no-store',
          });
          res.end(zipBytes);
        } finally {
          await rm(tmpOut, { recursive: true, force: true }).catch(() => undefined);
        }
        return;
      }

      if (method === 'GET' && webDistDir && pathname !== '/api' && !pathname.startsWith('/api/')) {
        const cleanRel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
        const candidate = path.resolve(webDistDir, cleanRel);
        const rel = path.relative(webDistDir, candidate);
        if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
          const info = await stat(candidate).catch(() => null);
          const target = info && info.isFile() ? candidate : path.join(webDistDir, 'index.html');
          if (existsSync(target)) {
            const bytes = await readFile(target);
            const ext = path.extname(target).toLowerCase();
            res.writeHead(200, {
              'Content-Type': MIME_MAP[ext] ?? 'application/octet-stream',
            });
            res.end(bytes);
            return;
          }
        }
      }

      if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
        const requestedBatchId = parsedUrl.searchParams.get('batchId');
        const targetBatchId = requestedBatchId ?? repo.listBatches()[0]?.id ?? null;
        const payload = targetBatchId ? await buildReviewBoardPayload(repo, store, targetBatchId) : null;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(buildFallbackBoardHtml(payload));
        return;
      }

      sendJson(res, 404, { error: `Not found: ${method} ${pathname}` });
    })().catch((error) => {
      if (!res.headersSent) {
        sendError(res, error);
      } else {
        res.end();
      }
    });
  };
}

/** Start a local HTTP server for the SeedStudio Batch Review Board. */
export async function startReviewServer(
  orchestrator: ReviewServerOrchestratorPort,
  options: StartReviewServerOptions = {},
): Promise<RunningReviewServer> {
  const host = options.host ?? '127.0.0.1';
  const port = options.port ?? 0;
  const listener = createReviewApp(orchestrator, options);
  const server = http.createServer(listener);

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address() as AddressInfo | null;
  const actualPort = addr?.port ?? port;
  const url = `http://${host}:${actualPort}/`;

  return {
    url,
    port: actualPort,
    server,
    async close(): Promise<void> {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      });
    },
  };
}
