import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  auditCreative,
  closeSharedBrowser,
  type AuditCreativeResult,
} from '@seedstudio/creative-audit';
import {
  analyzeSubjectLighting,
  assertValidImageAsset,
  computeSha256,
  createConfiguredAssetProvider,
  inspectImage,
  removeBackgroundLocal,
} from '@seedstudio/media-assets';
import {
  openStorage,
  type AssetRefRecord,
  type DiskObjectStore,
  type JsonRecord,
  type StorageContext,
  type StorageRepository,
  type SubjectRecord,
} from '@seedstudio/storage';
import {
  inspectHtmlTemplate,
  normalizeFreeformDocument,
  RATIO_DIMENSIONS,
  RATIO_IDS,
  toTemplateSummaryCard,
  UNSAFE_OBJECT_KEYS,
  type RatioId,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import {
  assertSafeIdentifier,
  blueprintToUpsertInput,
  ensureBuiltinTemplates,
  inferBlueprintAndBrandForStandaloneDoc,
  normalizeBrandKitInput,
  recordToBlueprint,
  resolveAssetDiskPath,
} from './adapters.js';
import { analyzeBatchAttributionCsv } from './attribution.js';
import { auditBatchSummary } from './auditSummary.js';
import { exportBatchArchive } from './exporter.js';
import { iterateFromWinner, mutateBatchVariants, saveVariantV44Document } from './mutator.js';
import { planBatchVariants } from './planners.js';
import {
  compileVariantV44OnDemand,
  runBatchQueue,
  toCompactVariantDto,
  toProgressCountsDto,
  type BatchRuntimeConfig,
  type VariantOverrideConfig,
} from './queueWorker.js';
import {
  startReviewServer,
  type ReviewServerOrchestratorPort,
  type RunningReviewServer,
} from './reviewServer.js';
import {
  OrchestratorError,
  type AnalyzeAttributionInput,
  type AnalyzeAttributionResult,
  type AttachAssetsInput,
  type AttachAssetsResult,
  type AuditBatchInput,
  type AuditBatchResult,
  type ExportBatchInput,
  type ExportBatchResult,
  type FlatOrNestedBrandKitInput,
  type GenerateBatchScenesInput,
  type GenerateBatchScenesResult,
  type GetBatchStatusInput,
  type GetBatchStatusResult,
  type IterateWinnerInput,
  type IterateWinnerResult,
  type ListTemplatesFilter,
  type ListTemplatesResult,
  type ManageTemplateInput,
  type ManageTemplateResult,
  type MutateVariantsInput,
  type MutateVariantsResult,
  type PlanBatchInput,
  type PlanBatchResult,
  type RegisterSubjectInput,
  type RegisterSubjectResult,
  type RegisterTemplateFromHtmlInput,
  type RegisterTemplateFromHtmlResult,
  type SubmitBatchInput,
  type SubmitBatchResult,
  type SubjectLightingDto,
  type UpsertBrandKitResult,
} from './types.js';

function readLightingFromAsset(asset: AssetRefRecord | null): SubjectLightingDto | null {
  const raw = asset?.metadata?.lighting;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const candidate = raw as Record<string, unknown>;
  if (
    typeof candidate.promptGuidance !== 'string' ||
    typeof candidate.suggestedShadowAngleDeg !== 'number' ||
    typeof candidate.estimatedKelvin !== 'number' ||
    typeof candidate.dominantHex !== 'string'
  ) {
    return null;
  }
  return candidate as unknown as SubjectLightingDto;
}

function resolveSubjectLighting(
  repo: StorageRepository,
  subject: SubjectRecord | null,
): SubjectLightingDto | null {
  if (!subject) return null;
  for (const id of [...subject.cutoutAssetIds, ...subject.rawAssetIds]) {
    const lighting = readLightingFromAsset(repo.getAsset(id));
    if (lighting) return lighting;
  }
  return null;
}

export interface SeedStudioOrchestratorOptions {
  readonly dataDir?: string | undefined;
  readonly dbPath?: string | undefined;
  readonly objectRootDir?: string | undefined;
  readonly renderDistDir?: string | undefined;
  readonly webDistDir?: string | undefined;
  readonly maxContexts?: number | undefined;
  readonly now?: (() => number) | undefined;
}

function resolveDefaultPaths(options: SeedStudioOrchestratorOptions): {
  readonly dataDir: string;
  readonly dbPath: string;
  readonly objectRootDir: string;
} {
  const dataDir = path.resolve(
    options.dataDir ?? process.env.SEEDSTUDIO_DATA_DIR ?? path.join(process.cwd(), '.seedstudio'),
  );
  const dbPath = path.resolve(options.dbPath ?? path.join(dataDir, 'seedstudio.db'));
  const objectRootDir = path.resolve(options.objectRootDir ?? path.join(dataDir, 'objects'));
  return { dataDir, dbPath, objectRootDir };
}

function extFromFormat(format: string): string {
  const lower = format.toLowerCase();
  if (lower === 'jpeg' || lower === 'jpg') return 'jpg';
  if (lower === 'webp') return 'webp';
  return 'png';
}

function mimeFromExt(ext: string): string {
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  return 'image/png';
}

function slugifyName(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 && !UNSAFE_OBJECT_KEYS.has(cleaned)
    ? cleaned
    : `tpl-${randomUUID().slice(0, 8)}`;
}

/** Unified SeedStudio orchestration service coordinating Storage, MediaAssets, TemplateDSL, CreativeAudit, and ReviewServer. */
export class SeedStudioOrchestrator implements ReviewServerOrchestratorPort {
  private readonly storage: StorageContext;
  private readonly options: SeedStudioOrchestratorOptions;
  private reviewServer: RunningReviewServer | null = null;

  constructor(storage: StorageContext, options: SeedStudioOrchestratorOptions = {}) {
    this.storage = storage;
    this.options = options;
    ensureBuiltinTemplates(this.storage.repository);
  }

  get repository(): StorageRepository {
    return this.storage.repository;
  }

  get objectStore(): DiskObjectStore {
    return this.storage.objectStore;
  }

  static create(options: SeedStudioOrchestratorOptions = {}): SeedStudioOrchestrator {
    const paths = resolveDefaultPaths(options);
    const storage = openStorage({
      dbPath: paths.dbPath,
      objectRootDir: paths.objectRootDir,
      ...(options.now !== undefined ? { now: options.now } : {}),
    });
    return new SeedStudioOrchestrator(storage, options);
  }

  async close(): Promise<void> {
    if (this.reviewServer) {
      await this.reviewServer.close().catch(() => undefined);
      this.reviewServer = null;
    }
    await closeSharedBrowser().catch(() => undefined);
    this.storage.close();
  }

  upsertBrandKit(input: FlatOrNestedBrandKitInput): UpsertBrandKitResult {
    const { upsert, dsl } = normalizeBrandKitInput(input);
    const saved = this.repository.upsertBrandKit(upsert);
    return {
      brandId: saved.id,
      name: saved.name,
      defaultLocale: dsl.defaultLocale,
      defaultCurrency: dsl.defaultCurrency,
      forbiddenWords: [...saved.forbiddenWords],
      defaultDisclaimers: [...saved.defaultDisclaimers],
    };
  }

  async registerSubject(input: RegisterSubjectInput): Promise<RegisterSubjectResult> {
    const title = input.name.trim();
    if (title.length === 0) {
      throw new OrchestratorError('INVALID_INPUT', 'Subject name cannot be empty');
    }
    const subjectId =
      input.id !== undefined
        ? assertSafeIdentifier(input.id, 'Subject id')
        : `subj-${randomUUID().slice(0, 8)}`;
    let effectiveBrandId: string | null = null;
    if (input.brandId !== undefined) {
      const trimmedBrandId = assertSafeIdentifier(input.brandId, 'brandId');
      if (!this.repository.getBrandKit(trimmedBrandId)) {
        throw new OrchestratorError('NOT_FOUND', `BrandKit "${trimmedBrandId}" not found`);
      }
      effectiveBrandId = trimmedBrandId;
    }

    const resolvedImagePath = path.resolve(input.imagePath);
    if (!existsSync(resolvedImagePath)) {
      throw new OrchestratorError('NOT_FOUND', `Subject image file not found: ${resolvedImagePath}`);
    }

    let meta;
    try {
      meta = await assertValidImageAsset(resolvedImagePath);
    } catch (error) {
      throw new OrchestratorError(
        'INVALID_INPUT',
        error instanceof Error ? error.message : String(error),
        { cause: error },
      );
    }

    let lighting: SubjectLightingDto | null =
      input.cutout === false
        ? await analyzeSubjectLighting(resolvedImagePath).catch(() => null)
        : null;

    const rawBytes = await readFile(resolvedImagePath);
    const rawExt = extFromFormat(meta.format);
    const storedRaw = await this.objectStore.putContentAddressed('scenes', rawExt, rawBytes);
    let rawAsset = this.repository.getAssetBySha256(storedRaw.sha256);
    if (!rawAsset) {
      rawAsset = this.repository.registerAsset({
        id: `asset-${randomUUID().slice(0, 12)}`,
        kind: 'raw_subject',
        subjectId,
        relPath: storedRaw.relPath,
        sha256: storedRaw.sha256,
        mime: mimeFromExt(rawExt),
        bytes: storedRaw.bytes,
        width: meta.width,
        height: meta.height,
        metadata: {
          sourcePath: resolvedImagePath,
          ...(lighting ? { lighting: lighting as unknown as JsonRecord } : {}),
        },
      });
    } else if (!lighting) {
      lighting = readLightingFromAsset(rawAsset);
    }

    const cutoutAssetIds: string[] = [];
    const cutoutPaths: string[] = [];
    let alphaBounds: RegisterSubjectResult['alphaBounds'] = null;

    if (input.cutout !== false) {
      const tmpDir = path.join(os.tmpdir(), `seedstudio-subj-${randomUUID().slice(0, 8)}`);
      await mkdir(tmpDir, { recursive: true });
      try {
        const tmpOut = path.join(tmpDir, 'cutout.png');
        const cutoutRes = await removeBackgroundLocal(resolvedImagePath, {
          outputPath: tmpOut,
          trimToAlphaBounds: true,
          ...(input.model !== undefined ? { model: input.model } : {}),
        });
        lighting = await analyzeSubjectLighting(cutoutRes.cutoutPath).catch(() => null);
        const cutoutBytes = await readFile(cutoutRes.cutoutPath);
        const storedCutout = await this.objectStore.putContentAddressed('cutouts', 'png', cutoutBytes);
        let cutoutAsset = this.repository.getAssetBySha256(storedCutout.sha256);
        if (!cutoutAsset) {
          cutoutAsset = this.repository.registerAsset({
            id: `asset-${randomUUID().slice(0, 12)}`,
            kind: 'cutout',
            subjectId,
            relPath: storedCutout.relPath,
            sha256: storedCutout.sha256,
            mime: 'image/png',
            bytes: storedCutout.bytes,
            width: cutoutRes.width,
            height: cutoutRes.height,
            alphaBounds: cutoutRes.alphaBounds,
            metadata: {
              rawSha256: storedRaw.sha256,
              sourcePath: resolvedImagePath,
              ...(lighting ? { lighting: lighting as unknown as JsonRecord } : {}),
            },
          });
        } else if (!lighting) {
          lighting = readLightingFromAsset(cutoutAsset);
        }
        cutoutAssetIds.push(cutoutAsset.id);
        cutoutPaths.push(resolveAssetDiskPath(this.objectStore, cutoutAsset));
        alphaBounds = cutoutRes.alphaBounds;
      } finally {
        await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
      }
    }

    this.repository.upsertSubject({
      id: subjectId,
      brandId: effectiveBrandId,
      title,
      sku: input.sku ?? null,
      sourceUrl: input.sourceUrl ?? null,
      locale: input.locale ?? null,
      claims: input.claims ?? [],
      rawAssetIds: [rawAsset.id],
      cutoutAssetIds,
    });

    return {
      subjectId,
      name: title,
      rawAssetIds: [rawAsset.id],
      cutoutAssetIds,
      cutoutPaths,
      alphaBounds,
      lighting,
    };
  }

  listTemplates(filter: ListTemplatesFilter = {}): ListTemplatesResult {
    ensureBuiltinTemplates(this.repository);
    const records = this.repository.listTemplates({
      ...(filter.mode !== undefined ? { mode: filter.mode } : {}),
      ...(filter.category !== undefined ? { category: filter.category } : {}),
      ...(filter.ratio !== undefined ? { ratio: filter.ratio } : {}),
      ...(filter.q !== undefined ? { q: filter.q } : {}),
      ...(filter.includeArchived !== undefined ? { includeArchived: filter.includeArchived } : {}),
    });

    const templates = records.map((rec) => toTemplateSummaryCard(recordToBlueprint(rec)));
    return {
      templates,
      total: templates.length,
    };
  }

  async registerTemplateFromHtml(
    input: RegisterTemplateFromHtmlInput,
  ): Promise<RegisterTemplateFromHtmlResult> {
    const explicitId =
      input.id !== undefined ? assertSafeIdentifier(input.id, 'Template id') : undefined;

    let htmlSource = input.html ?? '';
    let derivedName = input.name?.trim();
    if (!htmlSource && input.htmlPath) {
      const resolved = path.resolve(input.htmlPath);
      if (!existsSync(resolved)) {
        throw new OrchestratorError('NOT_FOUND', `Template HTML file not found: ${resolved}`);
      }
      htmlSource = await readFile(resolved, 'utf8');
      if (!derivedName) {
        derivedName = path.basename(resolved, path.extname(resolved));
      }
    }

    if (!htmlSource || htmlSource.trim().length === 0) {
      throw new OrchestratorError('INVALID_INPUT', 'Template HTML source cannot be empty');
    }

    const ratios: readonly RatioId[] =
      input.ratios && input.ratios.length > 0 ? input.ratios : RATIO_IDS;

    const inspected = await inspectHtmlTemplate(htmlSource, ratios, {
      ...(this.options.renderDistDir !== undefined
        ? { renderDistDir: this.options.renderDistDir }
        : {}),
    });

    const baseSlug = slugifyName(explicitId || derivedName || 'custom-template');
    const existing = this.repository.getTemplate(baseSlug);
    const templateId =
      explicitId ??
      (existing?.sourceKind === 'builtin'
        ? `custom-${baseSlug}-${createHash('sha256').update(htmlSource).digest('hex').slice(0, 6)}`
        : baseSlug);

    const nowIso = new Date().toISOString();
    const bp: TemplateBlueprint = {
      id: templateId,
      name: derivedName || templateId,
      mode: input.mode ?? 'both',
      category: input.category ?? 'custom',
      description: input.description ?? `Custom HTML template ${derivedName || templateId}`,
      styles: ['custom-html'],
      supportedRatios: inspected.supportedRatios,
      html: htmlSource,
      slots: inspected.slots,
      safeZoneDefault: input.safeZoneDefault ?? 'none',
      ...(input.requiredDisclaimer !== undefined
        ? { requiredDisclaimer: input.requiredDisclaimer }
        : {}),
      strictHeroRatio: input.strictHeroRatio ?? false,
      approvedColourPairs: [],
      decorationNames: inspected.decorationNames,
      templateNodeNames: inspected.templateNodeNames,
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    this.repository.upsertTemplate(blueprintToUpsertInput(bp));

    return {
      templateId: bp.id,
      name: bp.name,
      supportedRatios: bp.supportedRatios,
      slotIds: bp.slots.map((s) => s.id),
      notes: inspected.notes,
    };
  }

  manageTemplate(input: ManageTemplateInput): ManageTemplateResult {
    if (input.action === 'archive') {
      const updated = this.repository.archiveTemplate(input.templateId);
      return {
        templateId: updated.id,
        action: 'archive',
        archived: updated.archivedAt !== null,
      };
    }
    if (input.action === 'unarchive') {
      const existing = this.repository.getTemplate(input.templateId);
      if (!existing) {
        throw new OrchestratorError('NOT_FOUND', `Template "${input.templateId}" not found`);
      }
      const updated = this.repository.upsertTemplate({
        id: existing.id,
        name: existing.name,
        sourceKind: existing.sourceKind,
        mode: existing.mode,
        category: existing.category,
        tags: existing.tags,
        htmlSource: existing.htmlSource,
        supportedRatios: existing.supportedRatios,
        slotSchema: existing.slotSchema,
        previewAssetIds: existing.previewAssetIds,
        archivedAt: null,
      });
      return {
        templateId: updated.id,
        action: 'unarchive',
        archived: false,
      };
    }
    const deleted = this.repository.deleteTemplate(input.templateId);
    if (!deleted) {
      throw new OrchestratorError('NOT_FOUND', `Template "${input.templateId}" not found`);
    }
    return {
      templateId: input.templateId,
      action: 'delete',
      deleted: true,
    };
  }

  planBatch(input: PlanBatchInput): PlanBatchResult {
    ensureBuiltinTemplates(this.repository);

    let effectiveBrandId: string | null = null;
    if (input.brandId !== undefined) {
      const trimmedBrandId = assertSafeIdentifier(input.brandId, 'brandId');
      if (!this.repository.getBrandKit(trimmedBrandId)) {
        throw new OrchestratorError('NOT_FOUND', `BrandKit "${trimmedBrandId}" not found`);
      }
      effectiveBrandId = trimmedBrandId;
    } else if (input.brandKit) {
      const upserted = this.upsertBrandKit(input.brandKit);
      effectiveBrandId = upserted.brandId;
    }

    let effectiveSubjectId: string | null = null;
    let subjectRecord: SubjectRecord | null = null;
    if (input.subjectId !== undefined) {
      const trimmedSubjectId = assertSafeIdentifier(input.subjectId, 'subjectId');
      subjectRecord = this.repository.getSubject(trimmedSubjectId);
      if (!subjectRecord) {
        throw new OrchestratorError('NOT_FOUND', `Subject "${trimmedSubjectId}" not found`);
      }
      effectiveSubjectId = trimmedSubjectId;
    }

    let effectiveParentBatchId: string | null = null;
    if (input.parentBatchId !== undefined) {
      const trimmedParentId = assertSafeIdentifier(input.parentBatchId, 'parentBatchId');
      if (!this.repository.getBatch(trimmedParentId)) {
        throw new OrchestratorError('NOT_FOUND', `Parent batch "${trimmedParentId}" not found`);
      }
      effectiveParentBatchId = trimmedParentId;
    }

    const batchId = `batch-${randomUUID().slice(0, 12)}`;
    const subjectLighting = resolveSubjectLighting(this.repository, subjectRecord);
    const planned = planBatchVariants(
      batchId,
      input,
      this.repository,
      subjectRecord?.title,
      subjectLighting,
    );

    const itemOverridesByVariantId: Record<string, VariantOverrideConfig> = {};
    for (const v of planned.variants) {
      const override: VariantOverrideConfig = {
        safeZone: v.safeZone,
        cutoutOverlay: v.cutoutOverlay,
        ...(v.brandKitOverride !== undefined ? { brandKitOverride: v.brandKitOverride } : {}),
        ...(v.subjectImagePath !== undefined ? { subjectImagePath: v.subjectImagePath } : {}),
        ...(v.sceneImagePath !== undefined ? { sceneImagePath: v.sceneImagePath } : {}),
        ...(v.expectedCurrency !== undefined ? { expectedCurrency: v.expectedCurrency } : {}),
      };
      itemOverridesByVariantId[v.id] = override;
    }

    const runtimeConfig: BatchRuntimeConfig = {
      ...(input.requireSceneAssets !== undefined
        ? { requireSceneAssets: input.requireSceneAssets }
        : {}),
      ...(input.safeZone !== undefined ? { safeZone: input.safeZone } : {}),
      ...(input.cutoutOverlay !== undefined ? { cutoutOverlay: input.cutoutOverlay } : {}),
      ...(input.renderMode !== undefined ? { renderMode: input.renderMode } : {}),
      ...(input.brandKit !== undefined ? { brandKitOverride: input.brandKit } : {}),
      ...(subjectLighting !== null
        ? { subjectShadowAngleDeg: subjectLighting.suggestedShadowAngleDeg }
        : {}),
      itemOverridesByVariantId,
    };

    const batchName = input.name?.trim() || `${input.mode}-${batchId}`;
    this.repository.createBatch({
      id: batchId,
      parentBatchId: effectiveParentBatchId,
      brandId: effectiveBrandId,
      subjectId: effectiveSubjectId,
      mode: input.mode,
      status: 'Planned',
      config: runtimeConfig as unknown as JsonRecord,
      assetBriefs: planned.assetBriefs as unknown as readonly JsonRecord[],
    });

    this.repository.createVariants(
      planned.variants.map((v) => ({
        id: v.id,
        batchId,
        templateId: v.templateId,
        ratio: v.ratio,
        locale: v.locale,
        role: v.role,
        sequenceIndex: v.sequenceIndex,
        factorTags: v.factorTags,
        slotValues: v.slotValues,
        assetRefs: {
          ...v.assetRefs,
          ...(v.sceneImagePath !== undefined
            ? { sceneSourcePath: path.resolve(v.sceneImagePath) }
            : {}),
        },
        status: 'queued',
      })),
    );

    return {
      batchId,
      name: batchName,
      mode: input.mode,
      status: 'Planned',
      samplingStrategy: planned.samplingStrategy,
      variantCount: planned.variants.length,
      variantIds: planned.variants.map((v) => v.id),
      assetBriefs: planned.assetBriefs,
      ...(input.parentBatchId !== undefined ? { parentBatchId: input.parentBatchId } : {}),
    };
  }

  async attachAssets(input: AttachAssetsInput): Promise<AttachAssetsResult> {
    const batch = this.repository.getBatch(input.batchId);
    if (!batch) {
      throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
    }
    if (!input.assets || input.assets.length === 0) {
      throw new OrchestratorError('INVALID_INPUT', 'attach_assets requires at least 1 asset path');
    }
    let targetSlot = 'scene_bg';
    if (input.targetSlot !== undefined) {
      const trimmedSlot = input.targetSlot.trim();
      if (trimmedSlot.length === 0) {
        throw new OrchestratorError('INVALID_INPUT', 'targetSlot cannot be empty');
      }
      if (UNSAFE_OBJECT_KEYS.has(trimmedSlot)) {
        throw new OrchestratorError('INVALID_INPUT', `Forbidden targetSlot "${trimmedSlot}"`);
      }
      targetSlot = trimmedSlot;
    }
    if (input.assetBindings) {
      for (const slotKey of Object.keys(input.assetBindings)) {
        const trimmedKey = slotKey.trim();
        if (trimmedKey.length === 0 || UNSAFE_OBJECT_KEYS.has(trimmedKey)) {
          throw new OrchestratorError('INVALID_INPUT', `Forbidden assetBindings key "${slotKey}"`);
        }
      }
    }

    const variants = this.repository.listVariants(batch.id);
    const config = batch.config as unknown as BatchRuntimeConfig;
    const itemOverrides = config.itemOverridesByVariantId ?? {};
    const subjectPathsSet = new Set(
      Object.values(itemOverrides)
        .map((o) => o.subjectImagePath)
        .filter((p): p is string => typeof p === 'string')
        .map((p) => path.resolve(p)),
    );

    const warnings: string[] = [];
    const registered: Array<{ readonly asset: AssetRefRecord; readonly sourcePath: string }> = [];

    for (const rawPath of input.assets) {
      const resolved = path.resolve(rawPath);
      if (!existsSync(resolved)) {
        throw new OrchestratorError('ASSET_MISSING', `Asset file not found: ${resolved}`);
      }
      let meta;
      try {
        meta = await assertValidImageAsset(resolved);
      } catch (error) {
        throw new OrchestratorError(
          'INVALID_INPUT',
          error instanceof Error ? error.message : String(error),
          { cause: error },
        );
      }

      for (const variant of variants) {
        const dims = RATIO_DIMENSIONS[variant.ratio];
        const targetRatio = dims.width / dims.height;
        const relDiff = Math.abs(meta.aspectRatio - targetRatio) / targetRatio;
        const isOppositeOrientation =
          (meta.aspectRatio > 1.25 && targetRatio < 0.85) ||
          (meta.aspectRatio < 0.8 && targetRatio > 1.25);
        if (isOppositeOrientation || relDiff > 0.65) {
          warnings.push(
            `Aspect ratio mismatch: "${path.basename(resolved)}" (${meta.width}x${meta.height}, ${meta.aspectRatio.toFixed(2)}) vs variant ${variant.ratio} (${dims.width}x${dims.height})`,
          );
          break;
        }
      }

      const bytes = await readFile(resolved);
      const ext = extFromFormat(meta.format);
      const stored = await this.objectStore.putContentAddressed('scenes', ext, bytes);
      const sha256 = await computeSha256(resolved);
      let assetRec = this.repository.getAssetBySha256(sha256);
      if (!assetRec) {
        assetRec = this.repository.registerAsset({
          id: `asset-${randomUUID().slice(0, 12)}`,
          kind: 'scene_bg',
          batchId: batch.id,
          relPath: stored.relPath,
          sha256: stored.sha256,
          mime: mimeFromExt(ext),
          bytes: stored.bytes,
          width: meta.width,
          height: meta.height,
          metadata: { sourcePath: resolved },
        });
      }
      registered.push({ asset: assetRec, sourcePath: resolved });
    }

    const bySourcePath = new Map(registered.map((r) => [r.sourcePath, r]));
    const sceneCandidates = registered.filter((r) => !subjectPathsSet.has(r.sourcePath));
    const fallbackPool = sceneCandidates.length > 0 ? sceneCandidates : registered;

    const updateStmt = this.storage.db.prepare(
      'UPDATE variants SET asset_refs_json = ?, updated_at = ? WHERE id = ?',
    );
    const nowTs = Date.now();

    const bindTx = this.storage.db.transaction(() => {
      variants.forEach((variant, idx) => {
        const override = itemOverrides[variant.id];
        const nextRefs: Record<string, unknown> = { ...variant.assetRefs };

        if (targetSlot === 'scene_bg' && override?.sceneImagePath) {
          const matched = bySourcePath.get(path.resolve(override.sceneImagePath));
          if (matched) {
            nextRefs[targetSlot] = matched.asset.id;
            nextRefs.sceneSourcePath = matched.sourcePath;
          }
        } else {
          const picked = fallbackPool[idx % fallbackPool.length];
          if (picked) {
            nextRefs[targetSlot] = picked.asset.id;
            if (targetSlot === 'scene_bg') {
              nextRefs.sceneSourcePath = picked.sourcePath;
            }
          }
        }

        if (input.assetBindings) {
          for (const [slotKey, assetPathOrId] of Object.entries(input.assetBindings)) {
            const matched = bySourcePath.get(path.resolve(assetPathOrId));
            nextRefs[slotKey] = matched ? matched.asset.id : assetPathOrId;
            if (slotKey === 'scene_bg') {
              if (matched) {
                nextRefs.sceneSourcePath = matched.sourcePath;
              } else {
                delete nextRefs.sceneSourcePath;
              }
            }
          }
        }

        updateStmt.run(JSON.stringify(nextRefs), nowTs, variant.id);
      });
    });
    bindTx.immediate();

    const nextBriefs = batch.assetBriefs.map((brief, idx) => {
      const picked = fallbackPool[idx % fallbackPool.length];
      if (!picked) return brief;
      if (input.briefId && brief.id !== input.briefId) return brief;
      const briefTargetSlot =
        typeof brief.targetSlot === 'string' ? brief.targetSlot : 'scene_bg';
      if (!input.briefId && briefTargetSlot !== targetSlot) return brief;
      return {
        ...brief,
        attachedAssetId: picked.asset.id,
      };
    });

    const updatedBatch = this.repository.attachBatchAssets(batch.id, {
      assetBriefs: nextBriefs,
      status: 'AssetsReady',
    });

    return {
      batchId: updatedBatch.id,
      status: updatedBatch.status,
      assetIds: registered.map((r) => r.asset.id),
      warnings,
    };
  }

  async generateBatchScenes(input: GenerateBatchScenesInput): Promise<GenerateBatchScenesResult> {
    const batch = this.repository.getBatch(input.batchId);
    if (!batch) {
      throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
    }
    const briefs = batch.assetBriefs;
    if (briefs.length === 0) {
      throw new OrchestratorError('INVALID_STATE', `Batch "${input.batchId}" has no assetBriefs`);
    }
    const maxCount = Math.max(1, Math.min(briefs.length, input.count ?? Math.min(3, briefs.length)));
    const tmpDir = path.join(os.tmpdir(), `seedstudio-gen-scenes-${randomUUID().slice(0, 8)}`);
    await mkdir(tmpDir, { recursive: true });
    try {
      const provider = createConfiguredAssetProvider({
        outputDir: tmpDir,
        ...(input.provider !== undefined ? { provider: input.provider } : {}),
        ...(input.apiKey !== undefined ? { apiKey: input.apiKey } : {}),
        ...(input.baseUrl !== undefined ? { baseUrl: input.baseUrl } : {}),
        ...(input.model !== undefined ? { model: input.model } : {}),
      });
      const durablePaths: string[] = [];
      for (let i = 0; i < maxCount; i += 1) {
        const rawBrief = briefs[i] as Record<string, unknown> | undefined;
        if (!rawBrief) continue;
        const aspectRaw = rawBrief.aspectRatio;
        const aspectRatio: RatioId =
          aspectRaw === '1:1' || aspectRaw === '4:5' || aspectRaw === '9:16' || aspectRaw === '16:9'
            ? aspectRaw
            : '1:1';
        const dims = RATIO_DIMENSIONS[aspectRatio];
        const generated = await provider.generate({
          id: typeof rawBrief.id === 'string' ? rawBrief.id : `${batch.id}-brief-${i + 1}`,
          prompt:
            typeof rawBrief.prompt === 'string' && rawBrief.prompt.trim().length > 0
              ? rawBrief.prompt
              : 'Clean minimalist editorial studio surface with generous negative space',
          aspectRatio,
          targetWidth:
            typeof rawBrief.targetWidth === 'number' ? rawBrief.targetWidth : dims.width,
          targetHeight:
            typeof rawBrief.targetHeight === 'number' ? rawBrief.targetHeight : dims.height,
        });
        const bytes = await readFile(generated.path);
        const stored = await this.objectStore.putContentAddressed('scenes', 'png', bytes);
        durablePaths.push(this.objectStore.resolveSafePath(stored.relPath));
      }
      const attached = await this.attachAssets({
        batchId: batch.id,
        assets: durablePaths,
      });
      return {
        batchId: batch.id,
        providerId: provider.id,
        generatedCount: durablePaths.length,
        assetIds: attached.assetIds,
        paths: durablePaths,
      };
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  async submitBatch(input: SubmitBatchInput): Promise<SubmitBatchResult> {
    return runBatchQueue({
      repo: this.repository,
      objectStore: this.objectStore,
      batchId: input.batchId,
      retryFailedOnly: input.retryFailedOnly,
      concurrency: input.concurrency ?? this.options.maxContexts,
      leaseMs: input.leaseMs,
      renderDistDir: this.options.renderDistDir,
    });
  }

  getBatchStatus(input: GetBatchStatusInput): GetBatchStatusResult {
    const batch = this.repository.getBatch(input.batchId);
    if (!batch) {
      throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
    }
    const variants = this.repository.listVariants(batch.id, {
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.templateId !== undefined ? { templateId: input.templateId } : {}),
      ...(input.ratio !== undefined ? { ratio: input.ratio } : {}),
      ...(input.locale !== undefined ? { locale: input.locale } : {}),
    });

    return {
      batchId: batch.id,
      mode: batch.mode,
      status: batch.status,
      counts: toProgressCountsDto(this.repository, batch.id),
      summary: batch.summary,
      variants: variants.map((v) => toCompactVariantDto(v, this.repository, this.objectStore)),
    };
  }

  async mutateVariants(input: MutateVariantsInput): Promise<MutateVariantsResult> {
    return mutateBatchVariants({
      repo: this.repository,
      objectStore: this.objectStore,
      input,
      renderDistDir: this.options.renderDistDir,
    });
  }

  async saveVariantDocument(variantId: string, documentV44: unknown) {
    return saveVariantV44Document({
      repo: this.repository,
      objectStore: this.objectStore,
      variantId,
      documentV44,
      renderDistDir: this.options.renderDistDir,
    });
  }

  async auditBatch(input: AuditBatchInput): Promise<AuditBatchResult> {
    return auditBatchSummary({
      repo: this.repository,
      objectStore: this.objectStore,
      input,
      renderDistDir: this.options.renderDistDir,
    });
  }

  async exportBatch(input: ExportBatchInput): Promise<ExportBatchResult> {
    return exportBatchArchive({
      repo: this.repository,
      objectStore: this.objectStore,
      input,
    });
  }

  iterateWinner(input: IterateWinnerInput): IterateWinnerResult {
    return iterateFromWinner({
      repo: this.repository,
      input,
    });
  }

  analyzeAttributionCsv(input: AnalyzeAttributionInput): AnalyzeAttributionResult {
    return analyzeBatchAttributionCsv(this.repository, input);
  }

  async openReviewBoard(input: {
    readonly batchId: string;
    readonly port?: number | undefined;
    readonly host?: string | undefined;
  }): Promise<{ readonly batchId: string; readonly url: string; readonly port: number }> {
    const batch = this.repository.getBatch(input.batchId);
    if (!batch) {
      throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
    }
    if (batch.status === 'Ready' || batch.status === 'PartialFailed') {
      this.repository.updateBatchStatus(batch.id, 'Reviewing');
    }

    if (!this.reviewServer) {
      this.reviewServer = await startReviewServer(this, {
        ...(input.port !== undefined ? { port: input.port } : {}),
        ...(input.host !== undefined ? { host: input.host } : {}),
        ...(this.options.webDistDir !== undefined ? { webDistDir: this.options.webDistDir } : {}),
      });
    }

    return {
      batchId: batch.id,
      url: `${this.reviewServer.url}?batchId=${encodeURIComponent(batch.id)}`,
      port: this.reviewServer.port,
    };
  }

  /** Audit (and optionally autoFix + rewrite) a standalone FreeformDocument v44 JSON file. */
  async checkDocumentFile(
    filePath: string,
    options: { readonly fix?: boolean | undefined; readonly write?: boolean | undefined } = {},
  ): Promise<{
    readonly ok: boolean;
    readonly p0Count: number;
    readonly p1Count: number;
    readonly p2Count: number;
    readonly issues: AuditCreativeResult['issues'];
    readonly summary: string;
    readonly fontsFallback: AuditCreativeResult['fontsFallback'];
  }> {
    const resolved = path.resolve(filePath);
    if (!existsSync(resolved)) {
      throw new OrchestratorError('NOT_FOUND', `Document file not found: ${resolved}`);
    }
    const rawText = (await readFile(resolved, 'utf8')).replace(/^\uFEFF/, '');
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch (error) {
      throw new OrchestratorError('INVALID_INPUT', `Invalid JSON in "${resolved}"`, { cause: error });
    }

    const normalized = normalizeFreeformDocument(parsed);
    if (!normalized) {
      return {
        ok: false,
        p0Count: 1,
        p1Count: 0,
        p2Count: 0,
        issues: [],
        summary: 'Invalid FreeformDocument v44 schema',
        fontsFallback: null,
      };
    }

    const meta = inferBlueprintAndBrandForStandaloneDoc(normalized);
    const audited = await auditCreative({
      documentV44: normalized,
      blueprint: meta.blueprint,
      brandKit: meta.brandKit,
      locale: meta.locale,
      ratio: meta.ratio,
      safeZone: meta.safeZone,
      fix: options.fix ?? false,
      ...(this.options.renderDistDir !== undefined
        ? { renderDistDir: this.options.renderDistDir }
        : {}),
    });

    if (options.write && options.fix) {
      await writeFile(resolved, `${JSON.stringify(audited.autoFixedDoc, null, 2)}\n`, 'utf8');
    }

    return {
      ok: audited.p0Count === 0,
      p0Count: audited.p0Count,
      p1Count: audited.p1Count,
      p2Count: audited.p2Count,
      issues: audited.issues,
      summary: audited.summary,
      fontsFallback: audited.fontsFallback,
    };
  }

  static async inspectAssetMetadata(filePath: string) {
    return inspectImage(filePath);
  }

  async ensureVariantV44Document(variantId: string) {
    const variant = this.repository.getVariant(variantId);
    if (!variant) {
      throw new OrchestratorError('NOT_FOUND', `Variant "${variantId}" not found`);
    }
    if (variant.documentV44RelPath) {
      return this.objectStore.readJson(variant.documentV44RelPath);
    }
    const compiled = await compileVariantV44OnDemand({
      repo: this.repository,
      objectStore: this.objectStore,
      variantId,
      renderDistDir: this.options.renderDistDir,
    });
    this.storage.db
      .prepare('UPDATE variants SET document_v44_rel_path = ?, updated_at = ? WHERE id = ?')
      .run(compiled.relPath, Date.now(), variant.id);
    return compiled.documentV44;
  }
}
