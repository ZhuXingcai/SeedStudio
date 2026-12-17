import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  auditCreative,
  browserMaxContexts,
  configureSharedBrowserPool,
  evaluateNativeHtmlAudit,
  renderDocument,
  renderHtmlNative,
  renderPreviews,
} from '@seedstudio/creative-audit';
import {
  assertValidImageAsset,
  compositeSubjectWithShadow,
  computeSha256,
  inspectImage,
  removeBackgroundLocal,
} from '@seedstudio/media-assets';
import type {
  AssetRefRecord,
  BatchRecord,
  DiskObjectStore,
  JsonRecord,
  StorageRepository,
  VariantRecord,
} from '@seedstudio/storage';
import {
  buildResolvedVariantHtml,
  compileTemplateVariant,
  getOwn,
  LOCALE_CURRENCY_MAP,
  RATIO_DIMENSIONS,
  UNSAFE_OBJECT_KEYS,
  type AuditReport,
  type BrandKit,
  type CompileAssetInput,
  type CompileTemplateVariantResult,
  type FreeformDocument,
  type LocaleId,
  type SafeZoneId,
  type Subject,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import {
  recordToBlueprint,
  recordToBrandKit,
  recordToSubject,
  resolveAssetDiskPath,
} from './adapters.js';
import {
  OrchestratorError,
  type BatchProgressCountsDto,
  type BatchRenderMode,
  type CompactVariantStatusDto,
  type FlatOrNestedBrandKitInput,
  type SubmitBatchResult,
} from './types.js';

export interface VariantOverrideConfig {
  readonly brandKitOverride?: FlatOrNestedBrandKitInput | undefined;
  readonly brandColorOverride?: string | undefined;
  readonly subjectImagePath?: string | undefined;
  readonly sceneImagePath?: string | undefined;
  readonly safeZone?: SafeZoneId | undefined;
  readonly cutoutOverlay?: boolean | undefined;
  readonly expectedCurrency?: string | null | undefined;
}

export interface BatchRuntimeConfig {
  readonly requireSceneAssets?: boolean | undefined;
  readonly safeZone?: SafeZoneId | undefined;
  readonly cutoutOverlay?: boolean | undefined;
  readonly renderMode?: BatchRenderMode | undefined;
  readonly brandKitOverride?: FlatOrNestedBrandKitInput | undefined;
  readonly brandColorOverride?: string | undefined;
  readonly subjectShadowAngleDeg?: number | undefined;
  readonly itemOverridesByVariantId?: Readonly<Record<string, VariantOverrideConfig>> | undefined;
}

export interface RunBatchQueueOptions {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly batchId: string;
  readonly retryFailedOnly?: boolean | undefined;
  readonly concurrency?: number | undefined;
  readonly leaseMs?: number | undefined;
  readonly renderDistDir?: string | undefined;
  readonly variantIdsFilter?: readonly string[] | undefined;
}

/** Validate FONTS_BASE_URL strictly as http: or https: before launching browser jobs. */
export function validateFontsBaseUrl(env: NodeJS.ProcessEnv = process.env): void {
  const raw =
    env.FONTS_BASE_URL?.trim() ||
    env.SEEDSTUDIO_FONTS_URL?.trim() ||
    env.DINGCARD_FONTS_URL?.trim();
  if (!raw) return;
  let parsed: URL | null = null;
  try {
    parsed = new URL(raw);
  } catch {
    parsed = null;
  }
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      `Invalid FONTS_BASE_URL "${raw}": protocol must be http: or https:`,
    );
  }
}

export function resolveClampedMaxContexts(requested?: number): number {
  const base = requested !== undefined && Number.isFinite(requested)
    ? Math.trunc(requested)
    : browserMaxContexts();
  return Math.max(2, Math.min(4, base));
}

function decodeDataUrlBuffer(dataUrl: string): Buffer {
  const idx = dataUrl.indexOf(',');
  const base64 = idx >= 0 ? dataUrl.slice(idx + 1) : dataUrl;
  return Buffer.from(base64, 'base64');
}

function parseBatchConfig(batch: BatchRecord): BatchRuntimeConfig {
  return batch.config as unknown as BatchRuntimeConfig;
}

function parseSafeZone(raw: unknown, fallback: SafeZoneId): SafeZoneId {
  if (raw === 'tiktok' || raw === 'ig-reels' || raw === 'yt-shorts' || raw === 'none') {
    return raw;
  }
  return fallback;
}

function applyBrandColorOverride(brandKit: BrandKit, color?: string): BrandKit {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color.trim())) {
    return brandKit;
  }
  const normalized = color.trim().toLowerCase();
  return {
    ...brandKit,
    palette: {
      ...brandKit.palette,
      primary: normalized,
      accent: normalized,
    },
  };
}

function resolveBrandKitForVariant(
  repo: StorageRepository,
  batch: BatchRecord,
  config: BatchRuntimeConfig,
  override?: VariantOverrideConfig,
): BrandKit {
  const brandRecord = batch.brandId ? repo.getBrandKit(batch.brandId) : null;
  const mergedOverride = override?.brandKitOverride ?? config.brandKitOverride;
  const base = recordToBrandKit(brandRecord, mergedOverride);
  return applyBrandColorOverride(base, override?.brandColorOverride ?? config.brandColorOverride);
}

async function resolveOrCreateCutoutFromPath(
  repo: StorageRepository,
  objectStore: DiskObjectStore,
  subjectImagePath: string,
  batchId: string,
): Promise<string> {
  const resolved = path.resolve(subjectImagePath);
  if (!existsSync(resolved)) {
    throw new OrchestratorError('ASSET_MISSING', `Subject image path not found: ${resolved}`);
  }
  await assertValidImageAsset(resolved);
  const rawSha = await computeSha256(resolved);
  const existingCutouts = repo.listAssets({ kind: 'cutout' });
  const cached = existingCutouts.find((a) => a.metadata.rawSha256 === rawSha);
  if (cached) {
    const cachedDiskPath = resolveAssetDiskPath(objectStore, cached);
    if (existsSync(cachedDiskPath)) {
      return cachedDiskPath;
    }
  }

  const tmpDir = path.join(os.tmpdir(), `seedstudio-cutout-${randomUUID().slice(0, 8)}`);
  await mkdir(tmpDir, { recursive: true });
  try {
    const cutoutOutPath = path.join(tmpDir, 'cutout.png');
    const result = await removeBackgroundLocal(resolved, {
      outputPath: cutoutOutPath,
      trimToAlphaBounds: true,
    });
    const cutoutBytes = await readFile(result.cutoutPath);
    const stored = await objectStore.putContentAddressed('cutouts', 'png', cutoutBytes);
    const existingBySha = repo.getAssetBySha256(stored.sha256);
    if (!existingBySha) {
      repo.registerAsset({
        id: `asset-${randomUUID().slice(0, 12)}`,
        kind: 'cutout',
        batchId,
        relPath: stored.relPath,
        sha256: stored.sha256,
        mime: 'image/png',
        bytes: stored.bytes,
        width: result.width,
        height: result.height,
        alphaBounds: result.alphaBounds,
        metadata: { rawSha256: rawSha, sourcePath: resolved },
      });
    }
    return objectStore.resolveSafePath(stored.relPath);
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function resolveScenePathForVariant(
  repo: StorageRepository,
  objectStore: DiskObjectStore,
  variant: VariantRecord,
  override?: VariantOverrideConfig,
): Promise<string | undefined> {
  const refAssetId = typeof variant.assetRefs.scene_bg === 'string'
    ? variant.assetRefs.scene_bg
    : undefined;
  const assetRecord: AssetRefRecord | null = refAssetId ? repo.getAsset(refAssetId) : null;

  const explicitSource =
    override?.sceneImagePath ??
    (typeof variant.assetRefs.sceneSourcePath === 'string'
      ? variant.assetRefs.sceneSourcePath
      : undefined) ??
    (typeof assetRecord?.metadata.sourcePath === 'string'
      ? assetRecord.metadata.sourcePath
      : undefined);

  if (explicitSource !== undefined) {
    const resolvedSource = path.resolve(explicitSource);
    if (!existsSync(resolvedSource)) {
      throw new OrchestratorError(
        'ASSET_MISSING',
        `Scene asset missing on disk: ${resolvedSource}`,
      );
    }
    await assertValidImageAsset(resolvedSource);
    return resolvedSource;
  }

  if (assetRecord) {
    const diskPath = resolveAssetDiskPath(objectStore, assetRecord);
    if (!existsSync(diskPath)) {
      throw new OrchestratorError('ASSET_MISSING', `Stored scene asset missing: ${diskPath}`);
    }
    return diskPath;
  }

  return undefined;
}

export interface VariantAuditSidecar {
  readonly report: AuditReport;
  readonly documentV44RelPath?: string | null | undefined;
  readonly renderAssetId?: string | null | undefined;
  readonly thumbnailAssetId?: string | null | undefined;
}

function buildAuditSidecarSegments(batchId: string, variantId: string): readonly string[] {
  return [batchId, `${variantId}.audit.json`];
}

function buildAuditSidecarRelPath(batchId: string, variantId: string): string {
  return `v44/${batchId}/${variantId}.audit.json`;
}

/** Delete any stale P0 audit sidecar before re-running or re-queuing a variant. */
export function deleteVariantAuditSidecar(
  objectStore: DiskObjectStore,
  batchId: string,
  variantId: string,
): void {
  const relPath = buildAuditSidecarRelPath(batchId, variantId);
  if (objectStore.exists(relPath)) {
    objectStore.deleteObject(relPath);
  }
}

export async function readVariantAuditSidecarPayload(
  objectStore: DiskObjectStore,
  batchId: string,
  variantId: string,
): Promise<VariantAuditSidecar | null> {
  const relPath = buildAuditSidecarRelPath(batchId, variantId);
  try {
    if (!objectStore.exists(relPath)) {
      return null;
    }
    const parsed = objectStore.readJson<Partial<VariantAuditSidecar>>(relPath);
    if (!parsed.report) {
      return null;
    }
    return {
      report: parsed.report,
      documentV44RelPath: parsed.documentV44RelPath ?? null,
      renderAssetId: parsed.renderAssetId ?? null,
      thumbnailAssetId: parsed.thumbnailAssetId ?? null,
    };
  } catch {
    return null;
  }
}

export async function readVariantAuditSidecar(
  objectStore: DiskObjectStore,
  batchId: string,
  variantId: string,
): Promise<AuditReport | null> {
  const sidecar = await readVariantAuditSidecarPayload(objectStore, batchId, variantId);
  return sidecar?.report ?? null;
}

export function toCompactVariantDto(
  variant: VariantRecord,
  repo: StorageRepository,
  objectStore: DiskObjectStore,
): CompactVariantStatusDto {
  const renderAsset = variant.renderAssetId ? repo.getAsset(variant.renderAssetId) : null;
  const thumbAsset = variant.thumbnailAssetId ? repo.getAsset(variant.thumbnailAssetId) : null;
  const renderPath = renderAsset ? resolveAssetDiskPath(objectStore, renderAsset) : null;
  const thumbnailPath = thumbAsset ? resolveAssetDiskPath(objectStore, thumbAsset) : null;

  return {
    variantId: variant.id,
    templateId: variant.templateId,
    ratio: variant.ratio,
    locale: variant.locale,
    role: variant.role,
    sequenceIndex: variant.sequenceIndex,
    status: variant.status,
    factorTags: variant.factorTags,
    p0Count: variant.p0Count,
    p1Count: variant.p1Count,
    p2Count: variant.p2Count,
    fontsFallback: variant.fontsFallback,
    outputPath: renderPath,
    pngPath: renderPath,
    thumbnailPath,
    errorMessage: variant.errorMessage,
    version: variant.version,
    updatedAt: variant.updatedAt,
  };
}

export function toProgressCountsDto(repo: StorageRepository, batchId: string): BatchProgressCountsDto {
  return repo.getBatchProgressCounts(batchId);
}

function hydrateOmittedSlotDefaults(
  slotValues: Record<string, string>,
  blueprint: TemplateBlueprint,
  brandKit: BrandKit,
  locale: LocaleId,
  subject?: Subject,
): void {
  const slotIds = new Set(blueprint.slots.map((s) => s.id));
  if (
    !Object.prototype.hasOwnProperty.call(slotValues, 'promo_price') &&
    typeof slotValues.price === 'string' &&
    slotIds.has('promo_price')
  ) {
    slotValues.promo_price = slotValues.price;
  }

  if (typeof slotValues.us_points === 'string' && slotIds.has('us_point_1')) {
    const parts = slotValues.us_points
      .split(/[\n·;|]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    ['us_point_1', 'us_point_2', 'us_point_3'].forEach((id, idx) => {
      if (!Object.prototype.hasOwnProperty.call(slotValues, id) && slotIds.has(id) && parts[idx]) {
        slotValues[id] = parts[idx];
      }
    });
  }

  if (typeof slotValues.them_points === 'string' && slotIds.has('them_point_1')) {
    const parts = slotValues.them_points
      .split(/[\n·;|]+/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    ['them_point_1', 'them_point_2', 'them_point_3'].forEach((id, idx) => {
      if (!Object.prototype.hasOwnProperty.call(slotValues, id) && slotIds.has(id) && parts[idx]) {
        slotValues[id] = parts[idx];
      }
    });
  }

  const currency = LOCALE_CURRENCY_MAP[locale].defaultSymbol;
  const subjectTitle = subject?.title ?? subject?.name ?? brandKit.name;

  for (const slot of blueprint.slots) {
    if (UNSAFE_OBJECT_KEYS.has(slot.id)) continue;
    if (Object.prototype.hasOwnProperty.call(slotValues, slot.id)) continue;
    if (slot.kind !== 'text' && slot.kind !== 'badge') continue;
    if (slot.role === 'decoration') continue;

    if (slot.role === 'disclaimer') {
      if (brandKit.defaultDisclaimers[0]) {
        slotValues[slot.id] = brandKit.defaultDisclaimers[0];
      }
      continue;
    }

    if (!slot.required && slot.sampleText === undefined) continue;
    if (slot.defaultValue !== undefined && slot.defaultValue !== slot.sampleText) {
      slotValues[slot.id] = slot.defaultValue;
      continue;
    }

    switch (slot.role) {
      case 'headline':
        slotValues[slot.id] = `${subjectTitle} — Key Highlight`;
        break;
      case 'subheadline':
        slotValues[slot.id] = slot.id.includes('them')
          ? 'Standard Option'
          : `${brandKit.name} Edition`;
        break;
      case 'cta':
        slotValues[slot.id] = 'Learn More';
        break;
      case 'price':
        slotValues[slot.id] = slot.id.includes('orig') || slot.id.includes('anchor')
          ? `${currency}89`
          : `${currency}59`;
        break;
      case 'badge':
        slotValues[slot.id] = 'VERIFIED';
        break;
      default:
        slotValues[slot.id] = slot.id.includes('them')
          ? `Generic ${slot.id.replaceAll('_', ' ')}`
          : `${brandKit.name} ${slot.id.replaceAll('_', ' ')}`;
        break;
    }
  }
}

async function processSingleVariantJob(params: {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly batch: BatchRecord;
  readonly variant: VariantRecord;
  readonly jobId: string;
  readonly workerId: string;
  readonly expectedAttempt: number;
  readonly isV44ActionsJob: boolean;
  readonly renderDistDir?: string | undefined;
}): Promise<void> {
  const {
    repo,
    objectStore,
    batch,
    variant,
    jobId,
    workerId,
    expectedAttempt,
    isV44ActionsJob,
    renderDistDir,
  } = params;

  deleteVariantAuditSidecar(objectStore, batch.id, variant.id);

  const config = parseBatchConfig(batch);
  const itemOverride = getOwn(config.itemOverridesByVariantId, variant.id);
  const tplRecord = repo.getTemplate(variant.templateId);
  if (!tplRecord) {
    throw new OrchestratorError('NOT_FOUND', `Template "${variant.templateId}" not found`);
  }
  const blueprint: TemplateBlueprint = recordToBlueprint(tplRecord);
  const brandKit = resolveBrandKitForVariant(repo, batch, config, itemOverride);

  const safeZone = parseSafeZone(
    itemOverride?.safeZone ?? config.safeZone,
    blueprint.safeZoneDefault ?? 'none',
  );

  const subjectRecord = batch.subjectId ? repo.getSubject(batch.subjectId) : null;
  const subjectCutoutAsset =
    subjectRecord?.cutoutAssetIds[0] !== undefined
      ? repo.getAsset(subjectRecord.cutoutAssetIds[0])
      : null;
  const subject: Subject | undefined = subjectRecord
    ? recordToSubject(subjectRecord, subjectCutoutAsset)
    : undefined;

  const slotValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(variant.slotValues)) {
    if (!UNSAFE_OBJECT_KEYS.has(k) && typeof v === 'string') {
      slotValues[k] = v;
    }
  }
  hydrateOmittedSlotDefaults(slotValues, blueprint, brandKit, variant.locale, subject);

  let workingDoc: FreeformDocument;
  let slotBindings: CompileTemplateVariantResult['slotBindings'] | undefined;
  let compiledDropped: readonly import('@seedstudio/template-dsl').DroppedContentItem[] = [];
  let compileFontsFallback: { readonly families: string[]; readonly note: string } | null = null;

  if (isV44ActionsJob && variant.documentV44RelPath) {
    workingDoc = await objectStore.readJson<FreeformDocument>(variant.documentV44RelPath);
  } else {
    const scenePath = await resolveScenePathForVariant(repo, objectStore, variant, itemOverride);
    const cutoutOverlay = itemOverride?.cutoutOverlay ?? config.cutoutOverlay ?? false;

    let cutoutPath: string | undefined;
    if (subjectCutoutAsset) {
      const diskCutout = resolveAssetDiskPath(objectStore, subjectCutoutAsset);
      if (!existsSync(diskCutout)) {
        throw new OrchestratorError('ASSET_MISSING', `Subject cutout missing on disk: ${diskCutout}`);
      }
      cutoutPath = diskCutout;
    } else if (cutoutOverlay && itemOverride?.subjectImagePath) {
      cutoutPath = await resolveOrCreateCutoutFromPath(
        repo,
        objectStore,
        itemOverride.subjectImagePath,
        batch.id,
      );
    }

    const compileAssets: Record<string, CompileAssetInput> = {};
    for (const [key, assetIdVal] of Object.entries(variant.assetRefs)) {
      if (key === 'scene_bg' || key === 'sceneSourcePath' || typeof assetIdVal !== 'string') {
        continue;
      }
      const assetRec = repo.getAsset(assetIdVal);
      if (assetRec) {
        const diskPath = resolveAssetDiskPath(objectStore, assetRec);
        if (!existsSync(diskPath)) {
          throw new OrchestratorError('ASSET_MISSING', `Bound asset missing on disk: ${diskPath}`);
        }
        compileAssets[key] = {
          src: diskPath,
          ...(assetRec.width !== null ? { width: assetRec.width } : {}),
          ...(assetRec.height !== null ? { height: assetRec.height } : {}),
        };
      }
    }

    const hasSceneBgSlot = blueprint.slots.some((s) => s.id === 'scene_bg');
    const heroSlot = blueprint.slots.find((s) => s.id === 'hero_image' || s.id === 'us_image');

    if (cutoutOverlay && cutoutPath && scenePath) {
      if (hasSceneBgSlot && heroSlot) {
        compileAssets.scene_bg = { src: scenePath };
        compileAssets[heroSlot.id] = { src: cutoutPath };
      } else {
        const dims = RATIO_DIMENSIONS[variant.ratio];
        const tmpCompositeDir = path.join(
          os.tmpdir(),
          `seedstudio-comp-${randomUUID().slice(0, 8)}`,
        );
        await mkdir(tmpCompositeDir, { recursive: true });
        try {
          const compositeOut = path.join(tmpCompositeDir, `${variant.id}.composited.png`);
          const marginX = Math.round(dims.width * 0.08);
          const marginY = Math.round(dims.height * 0.08);
          const comp = await compositeSubjectWithShadow({
            backgroundPath: scenePath,
            cutoutPath,
            outputPath: compositeOut,
            targetDimensions: { width: dims.width, height: dims.height },
            placement: {
              mode: 'box',
              box: {
                x: marginX,
                y: marginY,
                width: dims.width - marginX * 2,
                height: dims.height - marginY * 2,
              },
              anchor: 'bottom-center',
              trimToAlpha: true,
            },
            shadow: {
              enabled: true,
              type: 'directional-contact',
              opacity: 0.44,
              blur: 16,
              ...(config.subjectShadowAngleDeg !== undefined
                ? { lightAngleDeg: config.subjectShadowAngleDeg }
                : {}),
              color: '#1f150c',
            },
          });
          const compBytes = await readFile(comp.outputPath);
          const storedComp = await objectStore.putContentAddressed('scenes', 'png', compBytes);
          if (!repo.getAssetBySha256(storedComp.sha256)) {
            repo.registerAsset({
              id: `asset-${randomUUID().slice(0, 12)}`,
              kind: 'composited_scene',
              batchId: batch.id,
              subjectId: batch.subjectId,
              relPath: storedComp.relPath,
              sha256: storedComp.sha256,
              mime: 'image/png',
              bytes: storedComp.bytes,
              width: comp.width,
              height: comp.height,
            });
          }
          const compDiskPath = objectStore.resolveSafePath(storedComp.relPath);
          const targetSlot = heroSlot?.id ?? 'scene_bg';
          compileAssets[targetSlot] = { src: compDiskPath, width: comp.width, height: comp.height };
        } finally {
          await rm(tmpCompositeDir, { recursive: true, force: true }).catch(() => undefined);
        }
      }
    } else {
      if (scenePath) {
        compileAssets.scene_bg = { src: scenePath };
      }
      if (
        cutoutPath &&
        heroSlot &&
        !Object.prototype.hasOwnProperty.call(compileAssets, heroSlot.id)
      ) {
        compileAssets[heroSlot.id] = { src: cutoutPath };
      }
      if (scenePath) {
        for (const slot of blueprint.slots) {
          if (UNSAFE_OBJECT_KEYS.has(slot.id)) continue;
          const isImg = slot.kind === 'image' || slot.role === 'hero-image';
          if (
            isImg &&
            slot.required &&
            slot.role !== 'logo' &&
            !Object.prototype.hasOwnProperty.call(compileAssets, slot.id)
          ) {
            compileAssets[slot.id] = { src: cutoutPath ?? scenePath };
          }
        }
      }
    }

    if (brandKit.logoAssetId) {
      const logoRec = repo.getAsset(brandKit.logoAssetId);
      if (logoRec) {
        compileAssets[brandKit.logoAssetId] = { src: resolveAssetDiskPath(objectStore, logoRec) };
      }
    }

    if (config.renderMode === 'native-html') {
      const resolvedHtml = buildResolvedVariantHtml({
        blueprint,
        ratio: variant.ratio,
        locale: variant.locale,
        brandKit,
        ...(subject !== undefined ? { subject } : {}),
        slots: slotValues,
        assets: compileAssets,
        safeZone,
      });
      const renderTmpDir = path.join(os.tmpdir(), `seedstudio-native-${randomUUID().slice(0, 8)}`);
      await mkdir(renderTmpDir, { recursive: true });
      let renderAssetId: string | null = null;
      let nativeFontsFallback: { readonly families: string[]; readonly note: string } | null = null;
      try {
        const outPngPath = path.join(renderTmpDir, `${variant.id}.png`);
        const nativeRes = await renderHtmlNative(resolvedHtml.html, {
          width: resolvedHtml.width,
          height: resolvedHtml.height,
          outputPath: outPngPath,
          scale: 1,
          fontStacks: resolvedHtml.fontStacks,
        });
        if (!nativeRes.ok) {
          throw new OrchestratorError(
            'RENDER_ERROR',
            `Native HTML render failed for variant "${variant.id}": ${nativeRes.error}`,
          );
        }
        nativeFontsFallback = nativeRes.fonts ?? null;
        const pngBytes = await readFile(nativeRes.path);
        const pngStored = await objectStore.putScoped(
          'renders',
          [batch.id, `${variant.id}.v${variant.version}.png`],
          pngBytes,
        );
        const pngMeta = await inspectImage(objectStore.resolveSafePath(pngStored.relPath));
        renderAssetId = `asset-${randomUUID().slice(0, 12)}`;
        repo.registerAsset({
          id: renderAssetId,
          kind: 'variant_render',
          batchId: batch.id,
          subjectId: batch.subjectId,
          relPath: pngStored.relPath,
          sha256: pngStored.sha256,
          mime: 'image/png',
          bytes: pngStored.bytes,
          width: pngMeta.width,
          height: pngMeta.height,
        });
      } finally {
        await rm(renderTmpDir, { recursive: true, force: true }).catch(() => undefined);
      }

      const nativeReport = evaluateNativeHtmlAudit({
        blueprint,
        brandKit,
        locale: variant.locale,
        ratio: variant.ratio,
        slots: slotValues,
        assets: compileAssets,
        fontsFallback: nativeFontsFallback,
      });

      if (nativeReport.p0Count > 0) {
        await objectStore.putJson('v44', buildAuditSidecarSegments(batch.id, variant.id), {
          report: nativeReport,
          documentV44RelPath: null,
          renderAssetId,
          thumbnailAssetId: null,
        });
        const p0RuleIds = [
          ...new Set(nativeReport.issues.filter((i) => i.severity === 'P0').map((i) => i.ruleId)),
        ].join(', ');
        const p0Messages = nativeReport.issues
          .filter((i) => i.severity === 'P0')
          .slice(0, 3)
          .map((i) => `${i.ruleId}: ${i.message}`)
          .join('; ');
        repo.markVariantFailed({
          jobId,
          variantId: variant.id,
          workerId,
          expectedAttempt,
          errorMessage: `P0 audit failure [${p0RuleIds}]: ${p0Messages}`,
          auditReport: nativeReport as unknown as JsonRecord,
          p0Count: nativeReport.p0Count,
          p1Count: nativeReport.p1Count,
          p2Count: nativeReport.p2Count,
          fontsFallback: Boolean(nativeFontsFallback),
        });
        return;
      }

      repo.markVariantReady({
        jobId,
        variantId: variant.id,
        workerId,
        expectedAttempt,
        documentV44RelPath: null,
        renderAssetId,
        thumbnailAssetId: null,
        auditReport: nativeReport as unknown as JsonRecord,
        p0Count: nativeReport.p0Count,
        p1Count: nativeReport.p1Count,
        p2Count: nativeReport.p2Count,
        fontsFallback: Boolean(nativeFontsFallback),
      });
      return;
    }

    const compiled = await compileTemplateVariant({
      blueprint,
      ratio: variant.ratio,
      locale: variant.locale,
      brandKit,
      ...(subject !== undefined ? { subject } : {}),
      slots: slotValues,
      assets: compileAssets,
      safeZone,
      skipCheck: true,
      ...(renderDistDir !== undefined ? { renderDistDir } : {}),
    });

    workingDoc = compiled.documentV44;
    slotBindings = compiled.slotBindings;
    compiledDropped = compiled.dropped;
    compileFontsFallback = compiled.fontsFallback;
  }

  const audited = await auditCreative({
    documentV44: workingDoc,
    blueprint,
    brandKit,
    locale: variant.locale,
    ratio: variant.ratio,
    safeZone,
    ...(subject !== undefined ? { subject } : {}),
    ...(slotBindings !== undefined ? { slotBindings } : {}),
    slots: slotValues,
    dropped: compiledDropped,
    fontsFallback: compileFontsFallback,
    fix: true,
    ...(renderDistDir !== undefined ? { renderDistDir } : {}),
  });

  const v44Write = await objectStore.putJson(
    'v44',
    [batch.id, `${variant.id}.v${variant.version}.json`],
    audited.autoFixedDoc,
  );

  const renderTmpDir = path.join(os.tmpdir(), `seedstudio-render-${randomUUID().slice(0, 8)}`);
  await mkdir(renderTmpDir, { recursive: true });
  let renderAssetId: string | null = null;
  let thumbnailAssetId: string | null = null;
  let renderFontsFallback = audited.fontsFallback;

  try {
    const rendered = await renderDocument(audited.autoFixedDoc, {
      outputDir: renderTmpDir,
      baseName: variant.id,
      format: 'png',
      scale: 1,
      ...(renderDistDir !== undefined ? { renderDistDir } : {}),
    });
    if (!rendered.ok || rendered.files.length === 0) {
      throw new OrchestratorError(
        'RENDER_ERROR',
        `Render failed for variant "${variant.id}": ${rendered.ok ? 'no output files' : rendered.error}`,
      );
    }

    if (!renderFontsFallback && rendered.fonts) {
      renderFontsFallback = rendered.fonts;
    }

    const firstFile = rendered.files[0];
    if (!firstFile) {
      throw new OrchestratorError('RENDER_ERROR', `Missing rendered PNG for variant "${variant.id}"`);
    }
    const pngBytes = await readFile(firstFile.path);
    const pngStored = await objectStore.putScoped(
      'renders',
      [batch.id, `${variant.id}.v${variant.version}.png`],
      pngBytes,
    );
    const pngMeta = await inspectImage(objectStore.resolveSafePath(pngStored.relPath));
    renderAssetId = `asset-${randomUUID().slice(0, 12)}`;
    repo.registerAsset({
      id: renderAssetId,
      kind: 'variant_render',
      batchId: batch.id,
      subjectId: batch.subjectId,
      relPath: pngStored.relPath,
      sha256: pngStored.sha256,
      mime: 'image/png',
      bytes: pngStored.bytes,
      width: pngMeta.width,
      height: pngMeta.height,
    });

    let previewDataUrl = rendered.previews[0]?.dataUrl;
    if (!previewDataUrl) {
      const previews = await renderPreviews(
        audited.autoFixedDoc,
        renderDistDir !== undefined ? { renderDistDir } : {},
      );
      previewDataUrl = previews[0]?.dataUrl;
    }
    if (previewDataUrl) {
      const previewBytes = decodeDataUrlBuffer(previewDataUrl);
      const previewStored = await objectStore.putScoped(
        'previews',
        [batch.id, `${variant.id}.v${variant.version}.jpg`],
        previewBytes,
      );
      thumbnailAssetId = `asset-${randomUUID().slice(0, 12)}`;
      repo.registerAsset({
        id: thumbnailAssetId,
        kind: 'template_preview',
        batchId: batch.id,
        subjectId: batch.subjectId,
        relPath: previewStored.relPath,
        sha256: previewStored.sha256,
        mime: 'image/jpeg',
        bytes: previewStored.bytes,
      });
    }
  } finally {
    await rm(renderTmpDir, { recursive: true, force: true }).catch(() => undefined);
  }

  const finalReport: AuditReport = {
    ...audited.report,
    fontsFallback: renderFontsFallback,
  };

  if (audited.p0Count > 0) {
    await objectStore.putJson('v44', buildAuditSidecarSegments(batch.id, variant.id), {
      report: finalReport,
      documentV44RelPath: v44Write.relPath,
      renderAssetId,
      thumbnailAssetId,
    });
    const p0RuleIds = [
      ...new Set(finalReport.issues.filter((i) => i.severity === 'P0').map((i) => i.ruleId)),
    ].join(', ');
    const p0Messages = finalReport.issues
      .filter((i) => i.severity === 'P0')
      .slice(0, 3)
      .map((i) => `${i.ruleId}: ${i.message}`)
      .join('; ');
    repo.markVariantFailed({
      jobId,
      variantId: variant.id,
      workerId,
      expectedAttempt,
      errorMessage: `P0 audit failure [${p0RuleIds}]: ${p0Messages}`,
      auditReport: finalReport as unknown as JsonRecord,
      p0Count: finalReport.p0Count,
      p1Count: finalReport.p1Count,
      p2Count: finalReport.p2Count,
      fontsFallback: Boolean(renderFontsFallback),
    });
    return;
  }

  repo.markVariantReady({
    jobId,
    variantId: variant.id,
    workerId,
    expectedAttempt,
    documentV44RelPath: v44Write.relPath,
    renderAssetId,
    thumbnailAssetId,
    auditReport: finalReport as unknown as JsonRecord,
    p0Count: finalReport.p0Count,
    p1Count: finalReport.p1Count,
    p2Count: finalReport.p2Count,
    fontsFallback: Boolean(renderFontsFallback),
  });
}

let lastConfiguredMaxContexts: number | null = null;

/**
 * Execute queued jobs in SQLite WAL using bounded Chromium BrowserContext concurrency,
 * supporting retryFailedOnly crash/error recovery while leaving untouched healthy variants intact.
 */
export async function runBatchQueue(options: RunBatchQueueOptions): Promise<SubmitBatchResult> {
  const { repo, objectStore, batchId, retryFailedOnly, concurrency, leaseMs, renderDistDir } =
    options;

  validateFontsBaseUrl();

  const batch = repo.getBatch(batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${batchId}" not found`);
  }

  const config = parseBatchConfig(batch);
  if (config.requireSceneAssets === true && batch.status === 'Planned' && !retryFailedOnly) {
    const variants = repo.listVariants(batchId);
    const subjectRecord = batch.subjectId ? repo.getSubject(batch.subjectId) : null;
    const hasSubjectCutout = subjectRecord !== null && subjectRecord.cutoutAssetIds.length > 0;
    const hasMissingScene = variants.some((v) => {
      const tpl = repo.getTemplate(v.templateId);
      const bp = tpl ? recordToBlueprint(tpl) : null;
      if (!bp) {
        return typeof v.assetRefs.scene_bg !== 'string';
      }
      const requiredImageSlots = bp.slots.filter(
        (s) => (s.kind === 'image' || s.role === 'hero-image') && s.required && s.role !== 'logo',
      );
      if (requiredImageSlots.length === 0) {
        return false;
      }
      const itemOverride = getOwn(config.itemOverridesByVariantId, v.id);
      const cutoutOverlay = itemOverride?.cutoutOverlay ?? config.cutoutOverlay ?? false;
      const hasItemSubjectCutout = Boolean(cutoutOverlay && itemOverride?.subjectImagePath);
      return requiredImageSlots.some((s) => {
        if (
          typeof getOwn(v.assetRefs, s.id) === 'string' ||
          typeof v.assetRefs.scene_bg === 'string'
        ) {
          return false;
        }
        if (s.role === 'hero-image' && s.id !== 'scene_bg' && (hasSubjectCutout || hasItemSubjectCutout)) {
          return false;
        }
        return true;
      });
    });
    if (hasMissingScene) {
      throw new OrchestratorError(
        'INVALID_STATE',
        `Batch "${batchId}" requires scene assets before submit_batch; run attach_assets first`,
      );
    }
  }

  repo.reclaimStaleRunning(batchId);

  if (retryFailedOnly) {
    const resetResult = repo.resetFailedVariants(batchId);
    for (const vid of resetResult.variantIds) {
      deleteVariantAuditSidecar(objectStore, batchId, vid);
    }
  }

  repo.enqueueBatchVariants({
    batchId,
    ...(options.variantIdsFilter !== undefined ? { variantIds: options.variantIdsFilter } : {}),
    nextBatchStatus: 'Running',
  });

  const maxContexts = resolveClampedMaxContexts(concurrency);
  if (lastConfiguredMaxContexts !== maxContexts) {
    configureSharedBrowserPool({ maxContexts });
    lastConfiguredMaxContexts = maxContexts;
  }

  const workerPromises = Array.from({ length: maxContexts }, async (_unused, idx) => {
    const workerId = `worker-${idx + 1}-${randomUUID().slice(0, 6)}`;
    for (;;) {
      const claimed = repo.claimNextVariant({
        batchId,
        ...(options.variantIdsFilter !== undefined ? { variantIds: options.variantIdsFilter } : {}),
        workerId,
        leaseMs: leaseMs ?? 90_000,
      });
      if (!claimed) {
        return;
      }

      const freshBatch = repo.getBatch(batchId) ?? batch;
      const isV44ActionsJob = claimed.job.payload.kind === 'v44_actions';
      try {
        await processSingleVariantJob({
          repo,
          objectStore,
          batch: freshBatch,
          variant: claimed.variant,
          jobId: claimed.job.id,
          workerId,
          expectedAttempt: claimed.job.attempt,
          isV44ActionsJob,
          renderDistDir,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try {
          repo.markVariantFailed({
            jobId: claimed.job.id,
            variantId: claimed.variant.id,
            workerId,
            expectedAttempt: claimed.job.attempt,
            errorMessage: message,
          });
        } catch {
          void 0;
        }
      }
    }
  });

  await Promise.all(workerPromises);

  const counts = repo.getBatchProgressCounts(batchId);
  const allVariants = repo.listVariants(batchId);
  const totalP0 = allVariants.reduce((sum, v) => sum + v.p0Count, 0);
  const totalP1 = allVariants.reduce((sum, v) => sum + v.p1Count, 0);
  const totalP2 = allVariants.reduce((sum, v) => sum + v.p2Count, 0);
  const anyFontsFallback = allVariants.some((v) => v.fontsFallback);

  repo.updateBatchStatus(batchId, 'Auditing');
  const finalStatus = counts.failed > 0 ? 'PartialFailed' : 'Ready';
  repo.updateBatchStatus(batchId, finalStatus, {
    summary: {
      counts,
      p0Count: totalP0,
      p1Count: totalP1,
      p2Count: totalP2,
      fontsFallback: anyFontsFallback,
      maxContexts,
    },
  });

  return {
    batchId,
    status: finalStatus,
    maxContexts,
    counts,
    variants: allVariants.map((v) => toCompactVariantDto(v, repo, objectStore)),
  };
}

/** Lazily compile and persist a v44 FreeformDocument for a native-HTML variant on demand. */
export async function compileVariantV44OnDemand(params: {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly variantId: string;
  readonly renderDistDir?: string | undefined;
}): Promise<{ readonly documentV44: FreeformDocument; readonly relPath: string }> {
  const { repo, objectStore, variantId, renderDistDir } = params;
  const variant = repo.getVariant(variantId);
  if (!variant) {
    throw new OrchestratorError('NOT_FOUND', `Variant "${variantId}" not found`);
  }
  const batch = repo.getBatch(variant.batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${variant.batchId}" not found`);
  }
  const config = parseBatchConfig(batch);
  const itemOverride = getOwn(config.itemOverridesByVariantId, variant.id);
  const tplRecord = repo.getTemplate(variant.templateId);
  if (!tplRecord) {
    throw new OrchestratorError('NOT_FOUND', `Template "${variant.templateId}" not found`);
  }
  const blueprint: TemplateBlueprint = recordToBlueprint(tplRecord);
  const brandKit = resolveBrandKitForVariant(repo, batch, config, itemOverride);
  const safeZone = parseSafeZone(
    itemOverride?.safeZone ?? config.safeZone,
    blueprint.safeZoneDefault ?? 'none',
  );
  const subjectRecord = batch.subjectId ? repo.getSubject(batch.subjectId) : null;
  const subjectCutoutAsset =
    subjectRecord?.cutoutAssetIds[0] !== undefined
      ? repo.getAsset(subjectRecord.cutoutAssetIds[0])
      : null;
  const subject: Subject | undefined = subjectRecord
    ? recordToSubject(subjectRecord, subjectCutoutAsset)
    : undefined;

  const slotValues: Record<string, string> = {};
  for (const [k, v] of Object.entries(variant.slotValues)) {
    if (!UNSAFE_OBJECT_KEYS.has(k) && typeof v === 'string') {
      slotValues[k] = v;
    }
  }
  hydrateOmittedSlotDefaults(slotValues, blueprint, brandKit, variant.locale, subject);

  const scenePath = await resolveScenePathForVariant(repo, objectStore, variant, itemOverride);
  const cutoutPath = subjectCutoutAsset
    ? resolveAssetDiskPath(objectStore, subjectCutoutAsset)
    : undefined;
  const compileAssets: Record<string, CompileAssetInput> = {};
  for (const [key, assetIdVal] of Object.entries(variant.assetRefs)) {
    if (key === 'scene_bg' || key === 'sceneSourcePath' || typeof assetIdVal !== 'string') {
      continue;
    }
    const assetRec = repo.getAsset(assetIdVal);
    if (assetRec) {
      const diskPath = resolveAssetDiskPath(objectStore, assetRec);
      if (existsSync(diskPath)) {
        compileAssets[key] = { src: diskPath };
      }
    }
  }
  const hasSceneBgSlot = blueprint.slots.some((s) => s.id === 'scene_bg');
  const heroSlot = blueprint.slots.find((s) => s.id === 'hero_image' || s.id === 'us_image');
  const cutoutOverlay = itemOverride?.cutoutOverlay ?? config.cutoutOverlay ?? false;
  if (cutoutOverlay && cutoutPath && scenePath && !(hasSceneBgSlot && heroSlot)) {
    const dims = RATIO_DIMENSIONS[variant.ratio];
    const tmpCompDir = path.join(os.tmpdir(), `seedstudio-lazycomp-${randomUUID().slice(0, 8)}`);
    await mkdir(tmpCompDir, { recursive: true });
    try {
      const marginX = Math.round(dims.width * 0.08);
      const marginY = Math.round(dims.height * 0.08);
      const comp = await compositeSubjectWithShadow({
        backgroundPath: scenePath,
        cutoutPath,
        outputPath: path.join(tmpCompDir, `${variant.id}.composited.png`),
        targetDimensions: { width: dims.width, height: dims.height },
        placement: {
          mode: 'box',
          box: {
            x: marginX,
            y: marginY,
            width: dims.width - marginX * 2,
            height: dims.height - marginY * 2,
          },
          anchor: 'bottom-center',
          trimToAlpha: true,
        },
        shadow: {
          enabled: true,
          type: 'directional-contact',
          opacity: 0.44,
          blur: 16,
          ...(config.subjectShadowAngleDeg !== undefined
            ? { lightAngleDeg: config.subjectShadowAngleDeg }
            : {}),
          color: '#1f150c',
        },
      });
      const compBytes = await readFile(comp.outputPath);
      const storedComp = await objectStore.putContentAddressed('scenes', 'png', compBytes);
      const targetSlot = heroSlot?.id ?? 'scene_bg';
      compileAssets[targetSlot] = {
        src: objectStore.resolveSafePath(storedComp.relPath),
        width: comp.width,
        height: comp.height,
      };
    } finally {
      await rm(tmpCompDir, { recursive: true, force: true }).catch(() => undefined);
    }
  } else {
    if (scenePath) {
      compileAssets.scene_bg = { src: scenePath };
    }
    if (cutoutPath && heroSlot && !Object.prototype.hasOwnProperty.call(compileAssets, heroSlot.id)) {
      compileAssets[heroSlot.id] = { src: cutoutPath };
    }
  }
  if (brandKit.logoAssetId) {
    const logoRec = repo.getAsset(brandKit.logoAssetId);
    if (logoRec) {
      compileAssets[brandKit.logoAssetId] = { src: resolveAssetDiskPath(objectStore, logoRec) };
    }
  }

  const compiled = await compileTemplateVariant({
    blueprint,
    ratio: variant.ratio,
    locale: variant.locale,
    brandKit,
    ...(subject !== undefined ? { subject } : {}),
    slots: slotValues,
    assets: compileAssets,
    safeZone,
    skipCheck: true,
    ...(renderDistDir !== undefined ? { renderDistDir } : {}),
  });

  const audited = await auditCreative({
    documentV44: compiled.documentV44,
    blueprint,
    brandKit,
    locale: variant.locale,
    ratio: variant.ratio,
    safeZone,
    ...(subject !== undefined ? { subject } : {}),
    slotBindings: compiled.slotBindings,
    slots: slotValues,
    dropped: compiled.dropped,
    fontsFallback: compiled.fontsFallback,
    fix: true,
    ...(renderDistDir !== undefined ? { renderDistDir } : {}),
  });

  const written = await objectStore.putJson(
    'v44',
    [batch.id, `${variant.id}.v${variant.version}.json`],
    audited.autoFixedDoc,
  );
  return {
    documentV44: audited.autoFixedDoc,
    relPath: written.relPath,
  };
}
