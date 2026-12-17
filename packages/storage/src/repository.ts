import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { z } from 'zod';
import { openDatabase } from './db';
import { StorageError } from './errors';
import { DiskObjectStore } from './objectStore';
import {
  AlphaBoundsSchema,
  AssetKindSchema,
  BatchModeSchema,
  BatchStatusSchema,
  JobKindSchema,
  JobStatusSchema,
  JsonRecordSchema,
  LocaleIdSchema,
  RatioIdSchema,
  TemplateModeSchema,
  TemplateSourceKindSchema,
  VariantLifecycleStatusSchema,
  type AlphaBounds,
  type AssetListFilter,
  type AssetRefRecord,
  type AttachBatchAssetsInput,
  type BatchListFilter,
  type BatchProgressCounts,
  type BatchRecord,
  type BrandKitRecord,
  type ClaimNextVariantInput,
  type ClaimedVariantJob,
  type CreateBatchInput,
  type CreateVariantInput,
  type EnqueueBatchVariantsInput,
  type EnqueueBatchVariantsResult,
  type JobRecord,
  type MarkVariantFailedInput,
  type MarkVariantReadyInput,
  type OpenStorageOptions,
  type PrepareVariantMutationPatch,
  type ReclaimStaleRunningResult,
  type RegisterAssetInput,
  type ResetFailedVariantsResult,
  type StorageHealth,
  type SubjectRecord,
  type TemplateBlueprintRecord,
  type TemplateListFilter,
  type UpdateBatchPatch,
  type UpsertBrandKitInput,
  type UpsertSubjectInput,
  type UpsertTemplateInput,
  type VariantLifecycleStatus,
  type VariantListFilter,
  type VariantRecord,
} from './types';

const StringArraySchema = z.array(z.string());
const RatioArraySchema = z.array(RatioIdSchema);
const JsonRecordArraySchema = z.array(JsonRecordSchema);

interface RawRow {
  readonly [key: string]: unknown;
}

function parseJsonColumn<T>(raw: unknown, schema: z.ZodType<T>, context: string): T {
  if (typeof raw !== 'string') {
    throw new StorageError('DATABASE_ERROR', `Expected JSON string for ${context}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new StorageError('DATABASE_ERROR', `Malformed JSON in ${context}`, { cause: error });
  }
  const result = schema.safeParse(parsed);
  if (!result.success) {
    throw new StorageError('VALIDATION_ERROR', `Schema mismatch in ${context}: ${result.error.message}`);
  }
  return result.data;
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string') {
    throw new StorageError('DATABASE_ERROR', `Expected string for ${field}`);
  }
  return value;
}

function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'string') {
    throw new StorageError('DATABASE_ERROR', `Expected nullable string for ${field}`);
  }
  return value;
}

function asNumber(value: unknown, field: string): number {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new StorageError('DATABASE_ERROR', `Expected number for ${field}`);
  }
  return value;
}

function asNullableNumber(value: unknown, field: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new StorageError('DATABASE_ERROR', `Expected nullable number for ${field}`);
  }
  return value;
}

function decodeBrandKitRow(row: RawRow): BrandKitRecord {
  return {
    id: asString(row.id, 'brand_kits.id'),
    name: asString(row.name, 'brand_kits.name'),
    logoAssetId: asNullableString(row.logo_asset_id, 'brand_kits.logo_asset_id'),
    palette: parseJsonColumn(row.palette_json, JsonRecordSchema, 'brand_kits.palette_json'),
    fonts: parseJsonColumn(row.fonts_json, JsonRecordSchema, 'brand_kits.fonts_json'),
    tone: asString(row.tone, 'brand_kits.tone'),
    forbiddenWords: parseJsonColumn(
      row.forbidden_words_json,
      StringArraySchema,
      'brand_kits.forbidden_words_json',
    ),
    defaultDisclaimers: parseJsonColumn(
      row.default_disclaimers_json,
      StringArraySchema,
      'brand_kits.default_disclaimers_json',
    ),
    createdAt: asNumber(row.created_at, 'brand_kits.created_at'),
    updatedAt: asNumber(row.updated_at, 'brand_kits.updated_at'),
  };
}

function decodeSubjectRow(row: RawRow): SubjectRecord {
  const rawLocale = asNullableString(row.locale, 'subjects.locale');
  const locale = rawLocale !== null ? LocaleIdSchema.parse(rawLocale) : null;
  const rawPrice = asNullableString(row.price_info_json, 'subjects.price_info_json');
  const priceInfo = rawPrice !== null
    ? parseJsonColumn(rawPrice, JsonRecordSchema, 'subjects.price_info_json')
    : null;

  return {
    id: asString(row.id, 'subjects.id'),
    brandId: asNullableString(row.brand_id, 'subjects.brand_id'),
    title: asString(row.title, 'subjects.title'),
    sku: asNullableString(row.sku, 'subjects.sku'),
    sourceUrl: asNullableString(row.source_url, 'subjects.source_url'),
    locale,
    priceInfo,
    claims: parseJsonColumn(row.claims_json, StringArraySchema, 'subjects.claims_json'),
    rawAssetIds: parseJsonColumn(
      row.raw_asset_ids_json,
      StringArraySchema,
      'subjects.raw_asset_ids_json',
    ),
    cutoutAssetIds: parseJsonColumn(
      row.cutout_asset_ids_json,
      StringArraySchema,
      'subjects.cutout_asset_ids_json',
    ),
    createdAt: asNumber(row.created_at, 'subjects.created_at'),
    updatedAt: asNumber(row.updated_at, 'subjects.updated_at'),
  };
}

function decodeTemplateRow(row: RawRow): TemplateBlueprintRecord {
  return {
    id: asString(row.id, 'templates.id'),
    name: asString(row.name, 'templates.name'),
    sourceKind: TemplateSourceKindSchema.parse(asString(row.source_kind, 'templates.source_kind')),
    mode: TemplateModeSchema.parse(asString(row.mode, 'templates.mode')),
    category: asString(row.category, 'templates.category'),
    tags: parseJsonColumn(row.tags_json, StringArraySchema, 'templates.tags_json'),
    htmlSource: asString(row.html_source, 'templates.html_source'),
    supportedRatios: parseJsonColumn(
      row.supported_ratios_json,
      RatioArraySchema,
      'templates.supported_ratios_json',
    ),
    slotSchema: parseJsonColumn(row.slot_schema_json, JsonRecordSchema, 'templates.slot_schema_json'),
    previewAssetIds: parseJsonColumn(
      row.preview_asset_ids_json,
      StringArraySchema,
      'templates.preview_asset_ids_json',
    ),
    archivedAt: asNullableNumber(row.archived_at, 'templates.archived_at'),
    createdAt: asNumber(row.created_at, 'templates.created_at'),
    updatedAt: asNumber(row.updated_at, 'templates.updated_at'),
  };
}

function decodeAssetRow(row: RawRow): AssetRefRecord {
  const rawBounds = asNullableString(row.alpha_bounds_json, 'assets.alpha_bounds_json');
  const alphaBounds: AlphaBounds | null = rawBounds !== null
    ? parseJsonColumn(rawBounds, AlphaBoundsSchema, 'assets.alpha_bounds_json')
    : null;

  return {
    id: asString(row.id, 'assets.id'),
    kind: AssetKindSchema.parse(asString(row.kind, 'assets.kind')),
    batchId: asNullableString(row.batch_id, 'assets.batch_id'),
    subjectId: asNullableString(row.subject_id, 'assets.subject_id'),
    relPath: asString(row.rel_path, 'assets.rel_path'),
    sha256: asString(row.sha256, 'assets.sha256'),
    mime: asString(row.mime, 'assets.mime'),
    bytes: asNumber(row.bytes, 'assets.bytes'),
    width: asNullableNumber(row.width, 'assets.width'),
    height: asNullableNumber(row.height, 'assets.height'),
    alphaBounds,
    providerId: asNullableString(row.provider_id, 'assets.provider_id'),
    metadata: parseJsonColumn(row.metadata_json, JsonRecordSchema, 'assets.metadata_json'),
    createdAt: asNumber(row.created_at, 'assets.created_at'),
  };
}

function decodeBatchRow(row: RawRow): BatchRecord {
  const rawSummary = asNullableString(row.summary_json, 'batches.summary_json');
  const summary = rawSummary !== null
    ? parseJsonColumn(rawSummary, JsonRecordSchema, 'batches.summary_json')
    : null;

  return {
    id: asString(row.id, 'batches.id'),
    parentBatchId: asNullableString(row.parent_batch_id, 'batches.parent_batch_id'),
    brandId: asNullableString(row.brand_id, 'batches.brand_id'),
    subjectId: asNullableString(row.subject_id, 'batches.subject_id'),
    mode: BatchModeSchema.parse(asString(row.mode, 'batches.mode')),
    status: BatchStatusSchema.parse(asString(row.status, 'batches.status')),
    config: parseJsonColumn(row.config_json, JsonRecordSchema, 'batches.config_json'),
    assetBriefs: parseJsonColumn(
      row.asset_briefs_json,
      JsonRecordArraySchema,
      'batches.asset_briefs_json',
    ),
    costEstimate: parseJsonColumn(
      row.cost_estimate_json,
      JsonRecordSchema,
      'batches.cost_estimate_json',
    ),
    summary,
    createdAt: asNumber(row.created_at, 'batches.created_at'),
    updatedAt: asNumber(row.updated_at, 'batches.updated_at'),
  };
}

function decodeVariantRow(row: RawRow): VariantRecord {
  const rawAudit = asNullableString(row.audit_report_json, 'variants.audit_report_json');
  const auditReport = rawAudit !== null
    ? parseJsonColumn(rawAudit, JsonRecordSchema, 'variants.audit_report_json')
    : null;

  return {
    id: asString(row.id, 'variants.id'),
    batchId: asString(row.batch_id, 'variants.batch_id'),
    templateId: asString(row.template_id, 'variants.template_id'),
    ratio: RatioIdSchema.parse(asString(row.ratio, 'variants.ratio')),
    locale: LocaleIdSchema.parse(asString(row.locale, 'variants.locale')),
    role: asNullableString(row.role, 'variants.role'),
    sequenceIndex: asNumber(row.sequence_index, 'variants.sequence_index'),
    factorTags: parseJsonColumn(row.factor_tags_json, JsonRecordSchema, 'variants.factor_tags_json'),
    slotValues: parseJsonColumn(row.slot_values_json, JsonRecordSchema, 'variants.slot_values_json'),
    assetRefs: parseJsonColumn(row.asset_refs_json, JsonRecordSchema, 'variants.asset_refs_json'),
    documentV44RelPath: asNullableString(row.document_v44_rel_path, 'variants.document_v44_rel_path'),
    renderAssetId: asNullableString(row.render_asset_id, 'variants.render_asset_id'),
    thumbnailAssetId: asNullableString(row.thumbnail_asset_id, 'variants.thumbnail_asset_id'),
    auditReport,
    p0Count: asNumber(row.p0_count, 'variants.p0_count'),
    p1Count: asNumber(row.p1_count, 'variants.p1_count'),
    p2Count: asNumber(row.p2_count, 'variants.p2_count'),
    fontsFallback: asNumber(row.fonts_fallback, 'variants.fonts_fallback') !== 0,
    status: VariantLifecycleStatusSchema.parse(asString(row.status, 'variants.status')),
    errorMessage: asNullableString(row.error_message, 'variants.error_message'),
    attemptCount: asNumber(row.attempt_count, 'variants.attempt_count'),
    version: asNumber(row.version, 'variants.version'),
    createdAt: asNumber(row.created_at, 'variants.created_at'),
    updatedAt: asNumber(row.updated_at, 'variants.updated_at'),
  };
}

function decodeJobRow(row: RawRow): JobRecord {
  return {
    id: asString(row.id, 'jobs.id'),
    batchId: asString(row.batch_id, 'jobs.batch_id'),
    variantId: asString(row.variant_id, 'jobs.variant_id'),
    kind: JobKindSchema.parse(asString(row.kind, 'jobs.kind')),
    status: JobStatusSchema.parse(asString(row.status, 'jobs.status')),
    priority: asNumber(row.priority, 'jobs.priority'),
    attempt: asNumber(row.attempt, 'jobs.attempt'),
    maxAttempts: asNumber(row.max_attempts, 'jobs.max_attempts'),
    workerId: asNullableString(row.worker_id, 'jobs.worker_id'),
    leaseExpiresAt: asNullableNumber(row.lease_expires_at, 'jobs.lease_expires_at'),
    payload: parseJsonColumn(row.payload_json, JsonRecordSchema, 'jobs.payload_json'),
    errorMessage: asNullableString(row.error_message, 'jobs.error_message'),
    createdAt: asNumber(row.created_at, 'jobs.created_at'),
    startedAt: asNullableNumber(row.started_at, 'jobs.started_at'),
    finishedAt: asNullableNumber(row.finished_at, 'jobs.finished_at'),
    updatedAt: asNumber(row.updated_at, 'jobs.updated_at'),
  };
}

function wrapSqliteError(error: unknown, fallbackMessage: string): never {
  if (error instanceof StorageError) {
    throw error;
  }
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { readonly code?: unknown }).code)
      : '';
  if (code.startsWith('SQLITE_CONSTRAINT')) {
    throw new StorageError('CONFLICT', fallbackMessage, { cause: error });
  }
  throw new StorageError('DATABASE_ERROR', fallbackMessage, { cause: error });
}

/** Transactional SQLite WAL repository for SeedStudio domain entities and job queue. */
export class StorageRepository {
  private readonly db: Database.Database;
  private readonly now: () => number;

  constructor(db: Database.Database, now: () => number = () => Date.now()) {
    this.db = db;
    this.now = now;
  }

  /** Inserts or updates a BrandKit by `id`, preserving `createdAt` on update. */
  upsertBrandKit(input: UpsertBrandKitInput): BrandKitRecord {
    const timestamp = this.now();
    try {
      this.db
        .prepare(
          `INSERT INTO brand_kits (
            id, name, logo_asset_id, palette_json, fonts_json, tone,
            forbidden_words_json, default_disclaimers_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            logo_asset_id = excluded.logo_asset_id,
            palette_json = excluded.palette_json,
            fonts_json = excluded.fonts_json,
            tone = excluded.tone,
            forbidden_words_json = excluded.forbidden_words_json,
            default_disclaimers_json = excluded.default_disclaimers_json,
            updated_at = excluded.updated_at`,
        )
        .run(
          input.id,
          input.name,
          input.logoAssetId ?? null,
          JSON.stringify(input.palette ?? {}),
          JSON.stringify(input.fonts ?? {}),
          input.tone ?? '',
          JSON.stringify(input.forbiddenWords ?? []),
          JSON.stringify(input.defaultDisclaimers ?? []),
          timestamp,
          timestamp,
        );
    } catch (error) {
      wrapSqliteError(error, `Failed to upsert brand kit "${input.id}"`);
    }

    const saved = this.getBrandKit(input.id);
    if (!saved) {
      throw new StorageError('DATABASE_ERROR', `BrandKit "${input.id}" missing after upsert`);
    }
    return saved;
  }

  /** Fetches a BrandKit by `id`. */
  getBrandKit(id: string): BrandKitRecord | null {
    const row = this.db.prepare('SELECT * FROM brand_kits WHERE id = ?').get(id) as RawRow | undefined;
    return row ? decodeBrandKitRow(row) : null;
  }

  /** Lists all persisted BrandKits ordered by most recently updated. */
  listBrandKits(): readonly BrandKitRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM brand_kits ORDER BY updated_at DESC, id ASC')
      .all() as RawRow[];
    return rows.map(decodeBrandKitRow);
  }

  /** Deletes a BrandKit by `id`. */
  deleteBrandKit(id: string): boolean {
    const info = this.db.prepare('DELETE FROM brand_kits WHERE id = ?').run(id);
    return info.changes > 0;
  }

  /** Inserts or updates a Subject by `id`, preserving `createdAt` on update. */
  upsertSubject(input: UpsertSubjectInput): SubjectRecord {
    const timestamp = this.now();
    try {
      this.db
        .prepare(
          `INSERT INTO subjects (
            id, brand_id, title, sku, source_url, locale, price_info_json,
            claims_json, raw_asset_ids_json, cutout_asset_ids_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            brand_id = excluded.brand_id,
            title = excluded.title,
            sku = excluded.sku,
            source_url = excluded.source_url,
            locale = excluded.locale,
            price_info_json = excluded.price_info_json,
            claims_json = excluded.claims_json,
            raw_asset_ids_json = excluded.raw_asset_ids_json,
            cutout_asset_ids_json = excluded.cutout_asset_ids_json,
            updated_at = excluded.updated_at`,
        )
        .run(
          input.id,
          input.brandId ?? null,
          input.title,
          input.sku ?? null,
          input.sourceUrl ?? null,
          input.locale ?? null,
          input.priceInfo !== undefined && input.priceInfo !== null
            ? JSON.stringify(input.priceInfo)
            : null,
          JSON.stringify(input.claims ?? []),
          JSON.stringify(input.rawAssetIds ?? []),
          JSON.stringify(input.cutoutAssetIds ?? []),
          timestamp,
          timestamp,
        );
    } catch (error) {
      wrapSqliteError(error, `Failed to upsert subject "${input.id}"`);
    }

    const saved = this.getSubject(input.id);
    if (!saved) {
      throw new StorageError('DATABASE_ERROR', `Subject "${input.id}" missing after upsert`);
    }
    return saved;
  }

  /** Fetches a Subject by `id`. */
  getSubject(id: string): SubjectRecord | null {
    const row = this.db.prepare('SELECT * FROM subjects WHERE id = ?').get(id) as RawRow | undefined;
    return row ? decodeSubjectRow(row) : null;
  }

  /** Lists Subjects, optionally filtered by `brandId`. */
  listSubjects(brandId?: string): readonly SubjectRecord[] {
    const rows = (
      brandId !== undefined
        ? this.db
            .prepare('SELECT * FROM subjects WHERE brand_id = ? ORDER BY updated_at DESC, id ASC')
            .all(brandId)
        : this.db.prepare('SELECT * FROM subjects ORDER BY updated_at DESC, id ASC').all()
    ) as RawRow[];
    return rows.map(decodeSubjectRow);
  }

  /** Deletes a Subject by `id`. */
  deleteSubject(id: string): boolean {
    const info = this.db.prepare('DELETE FROM subjects WHERE id = ?').run(id);
    return info.changes > 0;
  }

  /** Inserts or updates a TemplateBlueprint by `id`, refusing `'builtin'` -> `'custom'` downgrades. */
  upsertTemplate(input: UpsertTemplateInput): TemplateBlueprintRecord {
    const upsertTx = this.db.transaction((): TemplateBlueprintRecord => {
      const existing = this.getTemplate(input.id);
      if (existing && existing.sourceKind === 'builtin' && input.sourceKind === 'custom') {
        throw new StorageError(
          'CONFLICT',
          `Cannot downgrade builtin template "${input.id}" to custom`,
        );
      }

      const timestamp = this.now();
      this.db
        .prepare(
          `INSERT INTO templates (
            id, name, source_kind, mode, category, tags_json, html_source,
            supported_ratios_json, slot_schema_json, preview_asset_ids_json,
            archived_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(id) DO UPDATE SET
            name = excluded.name,
            source_kind = excluded.source_kind,
            mode = excluded.mode,
            category = excluded.category,
            tags_json = excluded.tags_json,
            html_source = excluded.html_source,
            supported_ratios_json = excluded.supported_ratios_json,
            slot_schema_json = excluded.slot_schema_json,
            preview_asset_ids_json = excluded.preview_asset_ids_json,
            archived_at = excluded.archived_at,
            updated_at = excluded.updated_at`,
        )
        .run(
          input.id,
          input.name,
          input.sourceKind,
          input.mode,
          input.category,
          JSON.stringify(input.tags ?? []),
          input.htmlSource,
          JSON.stringify(input.supportedRatios),
          JSON.stringify(input.slotSchema ?? {}),
          JSON.stringify(input.previewAssetIds ?? []),
          input.archivedAt ?? null,
          timestamp,
          timestamp,
        );

      const saved = this.getTemplate(input.id);
      if (!saved) {
        throw new StorageError('DATABASE_ERROR', `Template "${input.id}" missing after upsert`);
      }
      return saved;
    });

    try {
      return upsertTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to upsert template "${input.id}"`);
    }
  }

  /** Fetches a TemplateBlueprint by `id`. */
  getTemplate(id: string): TemplateBlueprintRecord | null {
    const row = this.db.prepare('SELECT * FROM templates WHERE id = ?').get(id) as RawRow | undefined;
    return row ? decodeTemplateRow(row) : null;
  }

  /** Lists templates matching optional mode, category, ratio, archive, and search filters. */
  listTemplates(filter?: TemplateListFilter): readonly TemplateBlueprintRecord[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (!filter?.includeArchived) {
      conditions.push('archived_at IS NULL');
    }
    if (filter?.mode !== undefined) {
      if (filter.mode === 'both') {
        conditions.push("mode = 'both'");
      } else {
        conditions.push("(mode = ? OR mode = 'both')");
        params.push(filter.mode);
      }
    }
    if (filter?.category !== undefined) {
      conditions.push('category = ?');
      params.push(filter.category);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM templates ${whereClause} ORDER BY source_kind ASC, id ASC`)
      .all(...params) as RawRow[];

    let records = rows.map(decodeTemplateRow);

    if (filter?.ratio !== undefined) {
      const targetRatio = filter.ratio;
      records = records.filter((tpl) => tpl.supportedRatios.includes(targetRatio));
    }

    if (filter?.q !== undefined && filter.q.trim().length > 0) {
      const needle = filter.q.trim().toLowerCase();
      records = records.filter(
        (tpl) =>
          tpl.id.toLowerCase().includes(needle) ||
          tpl.name.toLowerCase().includes(needle) ||
          tpl.category.toLowerCase().includes(needle) ||
          tpl.tags.some((tag) => tag.toLowerCase().includes(needle)),
      );
    }

    return records;
  }

  /** Soft-archives a template by setting `archived_at`. */
  archiveTemplate(id: string): TemplateBlueprintRecord {
    const timestamp = this.now();
    const info = this.db
      .prepare('UPDATE templates SET archived_at = COALESCE(archived_at, ?), updated_at = ? WHERE id = ?')
      .run(timestamp, timestamp, id);
    if (info.changes === 0) {
      throw new StorageError('NOT_FOUND', `Template "${id}" not found`);
    }
    const updated = this.getTemplate(id);
    if (!updated) {
      throw new StorageError('DATABASE_ERROR', `Template "${id}" missing after archive`);
    }
    return updated;
  }

  /** Permanently deletes a custom unreferenced template; rejects builtin or referenced ones. */
  deleteTemplate(id: string): boolean {
    const deleteTx = this.db.transaction((): boolean => {
      const existing = this.getTemplate(id);
      if (!existing) {
        return false;
      }
      if (existing.sourceKind === 'builtin') {
        throw new StorageError('CONFLICT', `Cannot delete builtin template "${id}"`);
      }
      const refRow = this.db
        .prepare('SELECT COUNT(*) AS cnt FROM variants WHERE template_id = ?')
        .get(id) as { readonly cnt: number };
      if (refRow.cnt > 0) {
        throw new StorageError(
          'CONFLICT',
          `Cannot delete template "${id}" because ${refRow.cnt} variant(s) reference it`,
        );
      }
      const info = this.db.prepare('DELETE FROM templates WHERE id = ?').run(id);
      return info.changes > 0;
    });

    try {
      return deleteTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to delete template "${id}"`);
    }
  }

  /** Registers an AssetRef row in SQLite. */
  registerAsset(input: RegisterAssetInput): AssetRefRecord {
    const timestamp = this.now();
    try {
      this.db
        .prepare(
          `INSERT INTO assets (
            id, kind, batch_id, subject_id, rel_path, sha256, mime, bytes,
            width, height, alpha_bounds_json, provider_id, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.kind,
          input.batchId ?? null,
          input.subjectId ?? null,
          input.relPath,
          input.sha256,
          input.mime,
          input.bytes,
          input.width ?? null,
          input.height ?? null,
          input.alphaBounds !== undefined && input.alphaBounds !== null
            ? JSON.stringify(input.alphaBounds)
            : null,
          input.providerId ?? null,
          JSON.stringify(input.metadata ?? {}),
          timestamp,
        );
    } catch (error) {
      wrapSqliteError(error, `Failed to register asset "${input.id}"`);
    }

    const saved = this.getAsset(input.id);
    if (!saved) {
      throw new StorageError('DATABASE_ERROR', `Asset "${input.id}" missing after insert`);
    }
    return saved;
  }

  /** Fetches an AssetRef by `id`. */
  getAsset(id: string): AssetRefRecord | null {
    const row = this.db.prepare('SELECT * FROM assets WHERE id = ?').get(id) as RawRow | undefined;
    return row ? decodeAssetRow(row) : null;
  }

  /** Fetches the first AssetRef matching a SHA-256 digest. */
  getAssetBySha256(sha256: string): AssetRefRecord | null {
    const row = this.db
      .prepare('SELECT * FROM assets WHERE sha256 = ? ORDER BY created_at ASC LIMIT 1')
      .get(sha256) as RawRow | undefined;
    return row ? decodeAssetRow(row) : null;
  }

  /** Lists AssetRef rows matching optional `kind`, `batchId`, and `subjectId` filters. */
  listAssets(filter?: AssetListFilter): readonly AssetRefRecord[] {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter?.kind !== undefined) {
      conditions.push('kind = ?');
      params.push(filter.kind);
    }
    if (filter?.batchId !== undefined) {
      conditions.push('batch_id = ?');
      params.push(filter.batchId);
    }
    if (filter?.subjectId !== undefined) {
      conditions.push('subject_id = ?');
      params.push(filter.subjectId);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM assets ${whereClause} ORDER BY created_at DESC, id ASC`)
      .all(...params) as RawRow[];
    return rows.map(decodeAssetRow);
  }

  /** Deletes an AssetRef row by `id`. */
  deleteAsset(id: string): boolean {
    const info = this.db.prepare('DELETE FROM assets WHERE id = ?').run(id);
    return info.changes > 0;
  }

  /** Creates a new Batch row. */
  createBatch(input: CreateBatchInput): BatchRecord {
    const timestamp = this.now();
    try {
      this.db
        .prepare(
          `INSERT INTO batches (
            id, parent_batch_id, brand_id, subject_id, mode, status, config_json,
            asset_briefs_json, cost_estimate_json, summary_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.id,
          input.parentBatchId ?? null,
          input.brandId ?? null,
          input.subjectId ?? null,
          input.mode,
          input.status ?? 'Planned',
          JSON.stringify(input.config),
          JSON.stringify(input.assetBriefs ?? []),
          JSON.stringify(input.costEstimate ?? {}),
          input.summary !== undefined && input.summary !== null
            ? JSON.stringify(input.summary)
            : null,
          timestamp,
          timestamp,
        );
    } catch (error) {
      wrapSqliteError(error, `Failed to create batch "${input.id}"`);
    }

    const saved = this.getBatch(input.id);
    if (!saved) {
      throw new StorageError('DATABASE_ERROR', `Batch "${input.id}" missing after insert`);
    }
    return saved;
  }

  /** Fetches a Batch by `id`. */
  getBatch(id: string): BatchRecord | null {
    const row = this.db.prepare('SELECT * FROM batches WHERE id = ?').get(id) as RawRow | undefined;
    return row ? decodeBatchRow(row) : null;
  }

  /** Lists Batches filtered optionally by `status` and `mode`. */
  listBatches(filter?: BatchListFilter): readonly BatchRecord[] {
    const conditions: string[] = [];
    const params: unknown[] = [];
    if (filter?.status !== undefined) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.mode !== undefined) {
      conditions.push('mode = ?');
      params.push(filter.mode);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.db
      .prepare(`SELECT * FROM batches ${whereClause} ORDER BY created_at DESC, id ASC`)
      .all(...params) as RawRow[];
    return rows.map(decodeBatchRow);
  }

  /** Updates a batch's status and optional metadata fields atomically. */
  updateBatchStatus(
    id: string,
    status: BatchRecord['status'],
    patch?: UpdateBatchPatch,
  ): BatchRecord {
    const updateTx = this.db.transaction((): BatchRecord => {
      const existing = this.getBatch(id);
      if (!existing) {
        throw new StorageError('NOT_FOUND', `Batch "${id}" not found`);
      }

      const timestamp = this.now();
      const nextAssetBriefs = patch?.assetBriefs ?? existing.assetBriefs;
      const nextCostEstimate = patch?.costEstimate ?? existing.costEstimate;
      const nextConfig = patch?.config ?? existing.config;
      const nextSummary = patch && 'summary' in patch ? (patch.summary ?? null) : existing.summary;

      this.db
        .prepare(
          `UPDATE batches SET
            status = ?,
            config_json = ?,
            asset_briefs_json = ?,
            cost_estimate_json = ?,
            summary_json = ?,
            updated_at = ?
          WHERE id = ?`,
        )
        .run(
          status,
          JSON.stringify(nextConfig),
          JSON.stringify(nextAssetBriefs),
          JSON.stringify(nextCostEstimate),
          nextSummary !== null ? JSON.stringify(nextSummary) : null,
          timestamp,
          id,
        );

      const updated = this.getBatch(id);
      if (!updated) {
        throw new StorageError('DATABASE_ERROR', `Batch "${id}" missing after update`);
      }
      return updated;
    });

    try {
      return updateTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to update batch "${id}"`);
    }
  }

  /** Attaches resolved asset briefs and advances batch status (defaults to `AssetsReady`). */
  attachBatchAssets(batchId: string, input: AttachBatchAssetsInput): BatchRecord {
    const patch: UpdateBatchPatch = {
      ...(input.assetBriefs !== undefined ? { assetBriefs: input.assetBriefs } : {}),
      ...(input.summary !== undefined ? { summary: input.summary } : {}),
    };
    return this.updateBatchStatus(batchId, input.status ?? 'AssetsReady', patch);
  }

  /** Returns variant status breakdown counts for a batch. */
  getBatchProgressCounts(batchId: string): BatchProgressCounts {
    const rows = this.db
      .prepare('SELECT status, COUNT(*) AS cnt FROM variants WHERE batch_id = ? GROUP BY status')
      .all(batchId) as Array<{ readonly status: VariantLifecycleStatus; readonly cnt: number }>;

    let queued = 0;
    let running = 0;
    let ready = 0;
    let failed = 0;
    let kept = 0;
    let rejected = 0;

    for (const row of rows) {
      switch (row.status) {
        case 'queued':
          queued = row.cnt;
          break;
        case 'running':
          running = row.cnt;
          break;
        case 'ready':
          ready = row.cnt;
          break;
        case 'failed':
          failed = row.cnt;
          break;
        case 'kept':
          kept = row.cnt;
          break;
        case 'rejected':
          rejected = row.cnt;
          break;
      }
    }

    return {
      total: queued + running + ready + failed + kept + rejected,
      queued,
      running,
      ready,
      failed,
      kept,
      rejected,
    };
  }

  /** Inserts a collection of variants in one immediate transaction. */
  createVariants(variants: readonly CreateVariantInput[]): readonly VariantRecord[] {
    if (variants.length === 0) {
      return [];
    }

    const insertTx = this.db.transaction((): readonly VariantRecord[] => {
      const timestamp = this.now();
      const insertStmt = this.db.prepare(
        `INSERT INTO variants (
          id, batch_id, template_id, ratio, locale, role, sequence_index,
          factor_tags_json, slot_values_json, asset_refs_json,
          document_v44_rel_path, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const item of variants) {
        insertStmt.run(
          item.id,
          item.batchId,
          item.templateId,
          item.ratio,
          item.locale,
          item.role ?? null,
          item.sequenceIndex ?? 0,
          JSON.stringify(item.factorTags ?? {}),
          JSON.stringify(item.slotValues ?? {}),
          JSON.stringify(item.assetRefs ?? {}),
          item.documentV44RelPath ?? null,
          item.status ?? 'queued',
          timestamp,
          timestamp,
        );
      }

      const created: VariantRecord[] = [];
      for (const item of variants) {
        const saved = this.getVariant(item.id);
        if (!saved) {
          throw new StorageError('DATABASE_ERROR', `Variant "${item.id}" missing after insert`);
        }
        created.push(saved);
      }
      return created;
    });

    try {
      return insertTx.immediate();
    } catch (error) {
      wrapSqliteError(error, 'Failed to create variants');
    }
  }

  /** Fetches a Variant by `id`. */
  getVariant(id: string): VariantRecord | null {
    const row = this.db.prepare('SELECT * FROM variants WHERE id = ?').get(id) as RawRow | undefined;
    return row ? decodeVariantRow(row) : null;
  }

  /** Lists variants in a batch matching optional dimension/status/P0 filters. */
  listVariants(batchId: string, filter?: VariantListFilter): readonly VariantRecord[] {
    const conditions: string[] = ['batch_id = ?'];
    const params: unknown[] = [batchId];

    if (filter?.status !== undefined) {
      conditions.push('status = ?');
      params.push(filter.status);
    }
    if (filter?.templateId !== undefined) {
      conditions.push('template_id = ?');
      params.push(filter.templateId);
    }
    if (filter?.ratio !== undefined) {
      conditions.push('ratio = ?');
      params.push(filter.ratio);
    }
    if (filter?.locale !== undefined) {
      conditions.push('locale = ?');
      params.push(filter.locale);
    }
    if (filter?.hasP0 !== undefined) {
      conditions.push(filter.hasP0 ? 'p0_count > 0' : 'p0_count = 0');
    }

    const rows = this.db
      .prepare(
        `SELECT * FROM variants WHERE ${conditions.join(' AND ')} ORDER BY sequence_index ASC, created_at ASC, id ASC`,
      )
      .all(...params) as RawRow[];
    return rows.map(decodeVariantRow);
  }

  /** Marks a variant as `'kept'` or `'rejected'`. */
  updateVariantDecision(id: string, decision: 'kept' | 'rejected'): VariantRecord {
    const timestamp = this.now();
    const info = this.db
      .prepare('UPDATE variants SET status = ?, updated_at = ? WHERE id = ?')
      .run(decision, timestamp, id);
    if (info.changes === 0) {
      throw new StorageError('NOT_FOUND', `Variant "${id}" not found`);
    }
    const updated = this.getVariant(id);
    if (!updated) {
      throw new StorageError('DATABASE_ERROR', `Variant "${id}" missing after decision update`);
    }
    return updated;
  }

  /** Bulk-updates kept/rejected triage status for selected variants within a batch. */
  bulkUpdateVariantDecision(
    batchId: string,
    variantIds: readonly string[],
    decision: 'kept' | 'rejected',
  ): number {
    if (variantIds.length === 0) {
      return 0;
    }

    const bulkTx = this.db.transaction((): number => {
      const timestamp = this.now();
      const stmt = this.db.prepare(
        'UPDATE variants SET status = ?, updated_at = ? WHERE batch_id = ? AND id = ?',
      );
      let updatedCount = 0;
      for (const variantId of variantIds) {
        const info = stmt.run(decision, timestamp, batchId, variantId);
        updatedCount += info.changes;
      }
      return updatedCount;
    });

    return bulkTx.immediate();
  }

  /** Bumps variant version, applies targeted slot/asset updates, and queues a `mutate_variant` job. */
  prepareVariantMutation(
    variantId: string,
    patch: PrepareVariantMutationPatch,
  ): { readonly variant: VariantRecord; readonly job: JobRecord } {
    const mutateTx = this.db.transaction((): { readonly variant: VariantRecord; readonly job: JobRecord } => {
      const existing = this.getVariant(variantId);
      if (!existing) {
        throw new StorageError('NOT_FOUND', `Variant "${variantId}" not found`);
      }
      if (existing.status === 'running') {
        throw new StorageError(
          'CONFLICT',
          `Cannot mutate variant "${variantId}" while it is running`,
        );
      }
      const activeRunningJob = this.db
        .prepare("SELECT id FROM jobs WHERE variant_id = ? AND status = 'running' LIMIT 1")
        .get(variantId) as { readonly id: string } | undefined;
      if (activeRunningJob !== undefined) {
        throw new StorageError(
          'CONFLICT',
          `Cannot mutate variant "${variantId}" while job "${activeRunningJob.id}" is running`,
        );
      }

      const timestamp = this.now();
      this.db
        .prepare(
          `UPDATE jobs SET
            status = 'failed',
            error_message = 'Superseded by variant mutation',
            finished_at = ?,
            updated_at = ?
          WHERE variant_id = ? AND status = 'queued'`,
        )
        .run(timestamp, timestamp, variantId);

      const nextSlotValues = patch.slotValues ?? existing.slotValues;
      const nextAssetRefs = patch.assetRefs ?? existing.assetRefs;
      const nextDocPath =
        'documentV44RelPath' in patch
          ? (patch.documentV44RelPath ?? null)
          : existing.documentV44RelPath;

      this.db
        .prepare(
          `UPDATE variants SET
            slot_values_json = ?,
            asset_refs_json = ?,
            document_v44_rel_path = ?,
            status = 'queued',
            error_message = NULL,
            version = version + 1,
            updated_at = ?
          WHERE id = ?`,
        )
        .run(
          JSON.stringify(nextSlotValues),
          JSON.stringify(nextAssetRefs),
          nextDocPath,
          timestamp,
          variantId,
        );

      const jobId = randomUUID();
      this.db
        .prepare(
          `INSERT INTO jobs (
            id, batch_id, variant_id, kind, status, priority, attempt, max_attempts,
            payload_json, created_at, updated_at
          ) VALUES (?, ?, ?, 'mutate_variant', 'queued', ?, 0, 3, ?, ?, ?)`,
        )
        .run(
          jobId,
          existing.batchId,
          variantId,
          patch.priority ?? 10,
          JSON.stringify(patch.jobPayload ?? {}),
          timestamp,
          timestamp,
        );

      const updatedVariant = this.getVariant(variantId);
      const jobRow = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId) as RawRow | undefined;
      if (!updatedVariant || !jobRow) {
        throw new StorageError('DATABASE_ERROR', `Failed to load mutated variant or job for "${variantId}"`);
      }

      return {
        variant: updatedVariant,
        job: decodeJobRow(jobRow),
      };
    });

    try {
      return mutateTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to prepare mutation for variant "${variantId}"`);
    }
  }

  /** Enqueues jobs for `'queued'` variants in a batch that lack an active queued/running job. */
  enqueueBatchVariants(input: EnqueueBatchVariantsInput): EnqueueBatchVariantsResult {
    const enqueueTx = this.db.transaction((): EnqueueBatchVariantsResult => {
      const batch = this.getBatch(input.batchId);
      if (!batch) {
        throw new StorageError('NOT_FOUND', `Batch "${input.batchId}" not found`);
      }

      const timestamp = this.now();
      const jobIds: string[] = [];

      if (input.variantIds === undefined || input.variantIds.length > 0) {
        const candidates = this.listVariants(input.batchId, { status: 'queued' });
        const allowedSet =
          input.variantIds !== undefined ? new Set(input.variantIds) : null;

        const activeJobCheck = this.db.prepare(
          "SELECT 1 FROM jobs WHERE variant_id = ? AND status IN ('queued', 'running') LIMIT 1",
        );
        const insertJob = this.db.prepare(
          `INSERT INTO jobs (
            id, batch_id, variant_id, kind, status, priority, attempt, max_attempts,
            payload_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?, ?)`,
        );

        const kind = input.kind ?? 'render_variant';
        const priority = input.priority ?? 0;
        const maxAttempts = Math.max(1, Math.trunc(input.maxAttempts ?? 3));

        for (const variant of candidates) {
          if (allowedSet !== null && !allowedSet.has(variant.id)) {
            continue;
          }
          const existingActive = activeJobCheck.get(variant.id);
          if (existingActive !== undefined) {
            continue;
          }

          const jobId = randomUUID();
          const payload = input.payloadByVariantId?.[variant.id] ?? {};
          insertJob.run(
            jobId,
            input.batchId,
            variant.id,
            kind,
            priority,
            maxAttempts,
            JSON.stringify(payload),
            timestamp,
            timestamp,
          );
          jobIds.push(jobId);
        }
      }

      if (input.nextBatchStatus !== undefined) {
        this.db
          .prepare('UPDATE batches SET status = ?, updated_at = ? WHERE id = ?')
          .run(input.nextBatchStatus, timestamp, input.batchId);
      }

      return {
        enqueuedCount: jobIds.length,
        jobIds,
      };
    });

    try {
      return enqueueTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to enqueue variants for batch "${input.batchId}"`);
    }
  }

  /** Atomically claims the next highest-priority queued job/variant inside `BEGIN IMMEDIATE`. */
  claimNextVariant(input: ClaimNextVariantInput): ClaimedVariantJob | null {
    const leaseMs = Math.max(1000, Math.trunc(input.leaseMs ?? 60_000));
    if (input.variantIds !== undefined && input.variantIds.length === 0) {
      return null;
    }

    const claimTx = this.db.transaction((): ClaimedVariantJob | null => {
      const conditions: string[] = ["j.status = 'queued'", "v.status = 'queued'"];
      const params: unknown[] = [];
      if (input.batchId !== undefined) {
        conditions.push('j.batch_id = ?');
        params.push(input.batchId);
      }
      if (input.variantIds !== undefined) {
        const placeholders = input.variantIds.map(() => '?').join(', ');
        conditions.push(`j.variant_id IN (${placeholders})`);
        params.push(...input.variantIds);
      }
      const row = this.db
        .prepare(
          `SELECT j.id AS job_id, j.variant_id AS variant_id
          FROM jobs j
          INNER JOIN variants v ON v.id = j.variant_id
          WHERE ${conditions.join(' AND ')}
          ORDER BY j.priority DESC, j.created_at ASC, v.sequence_index ASC, j.id ASC
          LIMIT 1`,
        )
        .get(...params) as { readonly job_id: string; readonly variant_id: string } | undefined;

      if (!row) {
        return null;
      }

      const timestamp = this.now();
      const leaseExpiresAt = timestamp + leaseMs;

      this.db
        .prepare(
          `UPDATE jobs SET
            status = 'running',
            attempt = attempt + 1,
            worker_id = ?,
            lease_expires_at = ?,
            started_at = COALESCE(started_at, ?),
            updated_at = ?
          WHERE id = ?`,
        )
        .run(input.workerId, leaseExpiresAt, timestamp, timestamp, row.job_id);

      this.db
        .prepare(
          `UPDATE variants SET
            status = 'running',
            attempt_count = attempt_count + 1,
            error_message = NULL,
            updated_at = ?
          WHERE id = ?`,
        )
        .run(timestamp, row.variant_id);

      const jobRow = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(row.job_id) as RawRow | undefined;
      const variant = this.getVariant(row.variant_id);
      if (!jobRow || !variant) {
        throw new StorageError('DATABASE_ERROR', `Claimed job "${row.job_id}" missing after update`);
      }

      return {
        job: decodeJobRow(jobRow),
        variant,
      };
    });

    try {
      return claimTx.immediate();
    } catch (error) {
      wrapSqliteError(error, 'Failed to claim next variant job');
    }
  }

  /** Marks a running variant and its job as ready with rendered/audited outputs. */
  markVariantReady(input: MarkVariantReadyInput): VariantRecord {
    const readyTx = this.db.transaction((): VariantRecord => {
      const jobRow = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(input.jobId) as RawRow | undefined;
      if (!jobRow) {
        throw new StorageError('NOT_FOUND', `Job "${input.jobId}" not found`);
      }
      const job = decodeJobRow(jobRow);
      if (job.variantId !== input.variantId) {
        throw new StorageError(
          'CONFLICT',
          `Job "${input.jobId}" belongs to variant "${job.variantId}", not "${input.variantId}"`,
        );
      }
      if (job.status !== 'running') {
        throw new StorageError(
          'INVALID_STATE',
          `Job "${input.jobId}" has status "${job.status}", expected "running"`,
        );
      }
      if (input.workerId !== undefined && job.workerId !== input.workerId) {
        throw new StorageError(
          'CONFLICT',
          `Job "${input.jobId}" is held by worker "${job.workerId ?? 'none'}", not "${input.workerId}"`,
        );
      }
      if (input.expectedAttempt !== undefined && job.attempt !== input.expectedAttempt) {
        throw new StorageError(
          'CONFLICT',
          `Job "${input.jobId}" is at attempt ${job.attempt}, expected ${input.expectedAttempt}`,
        );
      }

      const existingVariant = this.getVariant(input.variantId);
      if (!existingVariant) {
        throw new StorageError('NOT_FOUND', `Variant "${input.variantId}" not found`);
      }
      if (existingVariant.status !== 'running') {
        throw new StorageError(
          'INVALID_STATE',
          `Variant "${input.variantId}" has status "${existingVariant.status}", expected "running"`,
        );
      }

      const timestamp = this.now();
      const jobInfo = this.db
        .prepare(
          `UPDATE jobs SET
            status = 'completed',
            lease_expires_at = NULL,
            error_message = NULL,
            finished_at = ?,
            updated_at = ?
          WHERE id = ? AND status = 'running'`,
        )
        .run(timestamp, timestamp, input.jobId);
      if (jobInfo.changes === 0) {
        throw new StorageError('CONFLICT', `Job "${input.jobId}" is no longer running`);
      }

      const variantInfo = this.db
        .prepare(
          `UPDATE variants SET
            status = 'ready',
            document_v44_rel_path = ?,
            render_asset_id = ?,
            thumbnail_asset_id = ?,
            audit_report_json = ?,
            p0_count = ?,
            p1_count = ?,
            p2_count = ?,
            fonts_fallback = ?,
            error_message = NULL,
            updated_at = ?
          WHERE id = ? AND status = 'running'`,
        )
        .run(
          input.documentV44RelPath,
          input.renderAssetId ?? null,
          input.thumbnailAssetId ?? null,
          input.auditReport !== undefined && input.auditReport !== null
            ? JSON.stringify(input.auditReport)
            : null,
          input.p0Count ?? 0,
          input.p1Count ?? 0,
          input.p2Count ?? 0,
          input.fontsFallback ? 1 : 0,
          timestamp,
          input.variantId,
        );
      if (variantInfo.changes === 0) {
        throw new StorageError('CONFLICT', `Variant "${input.variantId}" is no longer running`);
      }

      const updated = this.getVariant(input.variantId);
      if (!updated) {
        throw new StorageError('NOT_FOUND', `Variant "${input.variantId}" not found`);
      }
      return updated;
    });

    try {
      return readyTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to mark variant "${input.variantId}" ready`);
    }
  }

  /** Marks a running variant and its job as failed, leaving all sibling variants untouched. */
  markVariantFailed(input: MarkVariantFailedInput): VariantRecord {
    const failTx = this.db.transaction((): VariantRecord => {
      const jobRow = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(input.jobId) as RawRow | undefined;
      if (!jobRow) {
        throw new StorageError('NOT_FOUND', `Job "${input.jobId}" not found`);
      }
      const job = decodeJobRow(jobRow);
      if (job.variantId !== input.variantId) {
        throw new StorageError(
          'CONFLICT',
          `Job "${input.jobId}" belongs to variant "${job.variantId}", not "${input.variantId}"`,
        );
      }
      if (job.status !== 'running') {
        throw new StorageError(
          'INVALID_STATE',
          `Job "${input.jobId}" has status "${job.status}", expected "running"`,
        );
      }
      if (input.workerId !== undefined && job.workerId !== input.workerId) {
        throw new StorageError(
          'CONFLICT',
          `Job "${input.jobId}" is held by worker "${job.workerId ?? 'none'}", not "${input.workerId}"`,
        );
      }
      if (input.expectedAttempt !== undefined && job.attempt !== input.expectedAttempt) {
        throw new StorageError(
          'CONFLICT',
          `Job "${input.jobId}" is at attempt ${job.attempt}, expected ${input.expectedAttempt}`,
        );
      }

      const existingVariant = this.getVariant(input.variantId);
      if (!existingVariant) {
        throw new StorageError('NOT_FOUND', `Variant "${input.variantId}" not found`);
      }
      if (existingVariant.status !== 'running') {
        throw new StorageError(
          'INVALID_STATE',
          `Variant "${input.variantId}" has status "${existingVariant.status}", expected "running"`,
        );
      }

      const timestamp = this.now();
      const jobInfo = this.db
        .prepare(
          `UPDATE jobs SET
            status = 'failed',
            lease_expires_at = NULL,
            error_message = ?,
            finished_at = ?,
            updated_at = ?
          WHERE id = ? AND status = 'running'`,
        )
        .run(input.errorMessage, timestamp, timestamp, input.jobId);
      if (jobInfo.changes === 0) {
        throw new StorageError('CONFLICT', `Job "${input.jobId}" is no longer running`);
      }

      const variantInfo = this.db
        .prepare(
          `UPDATE variants SET
            status = 'failed',
            audit_report_json = ?,
            p0_count = ?,
            p1_count = ?,
            p2_count = ?,
            fonts_fallback = ?,
            error_message = ?,
            updated_at = ?
          WHERE id = ? AND status = 'running'`,
        )
        .run(
          input.auditReport !== undefined && input.auditReport !== null
            ? JSON.stringify(input.auditReport)
            : null,
          input.p0Count ?? 0,
          input.p1Count ?? 0,
          input.p2Count ?? 0,
          input.fontsFallback ? 1 : 0,
          input.errorMessage,
          timestamp,
          input.variantId,
        );
      if (variantInfo.changes === 0) {
        throw new StorageError('CONFLICT', `Variant "${input.variantId}" is no longer running`);
      }

      const updated = this.getVariant(input.variantId);
      if (!updated) {
        throw new StorageError('NOT_FOUND', `Variant "${input.variantId}" not found`);
      }
      return updated;
    });

    try {
      return failTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to mark variant "${input.variantId}" failed`);
    }
  }

  /**
   * Resets only `'failed'` variants in a batch back to `'queued'` (`retryFailedOnly`),
   * leaving `'ready'`, `'kept'`, and `'rejected'` variants completely untouched.
   */
  resetFailedVariants(batchId: string): ResetFailedVariantsResult {
    const resetTx = this.db.transaction((): ResetFailedVariantsResult => {
      const batch = this.getBatch(batchId);
      if (!batch) {
        throw new StorageError('NOT_FOUND', `Batch "${batchId}" not found`);
      }

      const failedRows = this.db
        .prepare("SELECT id FROM variants WHERE batch_id = ? AND status = 'failed' ORDER BY sequence_index ASC, id ASC")
        .all(batchId) as Array<{ readonly id: string }>;

      if (failedRows.length === 0) {
        return { resetCount: 0, variantIds: [] };
      }

      const timestamp = this.now();
      const variantIds: string[] = [];

      // INVARIANT(SEED-007): Only rows with status='failed' may transition to 'queued'; ready/kept/rejected stay untouched.
      const updateVariantStmt = this.db.prepare(
        "UPDATE variants SET status = 'queued', error_message = NULL, updated_at = ? WHERE id = ? AND status = 'failed'",
      );
      const findLatestFailedJobStmt = this.db.prepare(
        `SELECT kind, priority, max_attempts, payload_json
        FROM jobs
        WHERE variant_id = ? AND status = 'failed'
        ORDER BY updated_at DESC, created_at DESC, rowid DESC
        LIMIT 1`,
      );
      const findActiveJobStmt = this.db.prepare(
        "SELECT 1 FROM jobs WHERE variant_id = ? AND status IN ('queued', 'running') LIMIT 1",
      );
      const insertJobStmt = this.db.prepare(
        `INSERT INTO jobs (
          id, batch_id, variant_id, kind, status, priority, attempt, max_attempts,
          payload_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'queued', ?, 0, ?, ?, ?, ?)`,
      );

      for (const row of failedRows) {
        const info = updateVariantStmt.run(timestamp, row.id);
        if (info.changes === 0) {
          continue;
        }
        variantIds.push(row.id);

        const activeJob = findActiveJobStmt.get(row.id);
        if (activeJob !== undefined) {
          continue;
        }

        const latestFailedJob = findLatestFailedJobStmt.get(row.id) as
          | {
              readonly kind: string;
              readonly priority: number;
              readonly max_attempts: number;
              readonly payload_json: string;
            }
          | undefined;

        insertJobStmt.run(
          randomUUID(),
          batchId,
          row.id,
          latestFailedJob?.kind ?? 'render_variant',
          latestFailedJob?.priority ?? 0,
          latestFailedJob?.max_attempts ?? 3,
          latestFailedJob?.payload_json ?? '{}',
          timestamp,
          timestamp,
        );
      }

      return {
        resetCount: variantIds.length,
        variantIds,
      };
    });

    try {
      return resetTx.immediate();
    } catch (error) {
      wrapSqliteError(error, `Failed to reset failed variants for batch "${batchId}"`);
    }
  }

  /** Reclaims running jobs whose worker lease expired (or lacks a lease) on recovery. */
  reclaimStaleRunning(batchId?: string): ReclaimStaleRunningResult {
    const reclaimTx = this.db.transaction((): ReclaimStaleRunningResult => {
      const timestamp = this.now();
      const staleRows = (
        batchId !== undefined
          ? this.db
              .prepare(
                `SELECT * FROM jobs
                WHERE batch_id = ? AND status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
                ORDER BY created_at ASC`,
              )
              .all(batchId, timestamp)
          : this.db
              .prepare(
                `SELECT * FROM jobs
                WHERE status = 'running' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)
                ORDER BY created_at ASC`,
              )
              .all(timestamp)
      ) as RawRow[];

      let requeuedCount = 0;
      let failedCount = 0;
      const variantIds: string[] = [];

      // INVARIANT(SEED-007): Rotate job.id when requeuing expired leases so stale workers holding the old jobId are permanently fenced.
      const expireOldJobStmt = this.db.prepare(
        `UPDATE jobs SET
          status = 'failed',
          lease_expires_at = NULL,
          error_message = 'Lease expired; reclaimed',
          finished_at = ?,
          updated_at = ?
        WHERE id = ? AND status = 'running'`,
      );
      const insertRotatedQueuedJobStmt = this.db.prepare(
        `INSERT INTO jobs (
          id, batch_id, variant_id, kind, status, priority, attempt, max_attempts,
          payload_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'queued', ?, ?, ?, ?, ?, ?)`,
      );
      const requeueVariantStmt = this.db.prepare(
        "UPDATE variants SET status = 'queued', updated_at = ? WHERE id = ? AND status = 'running'",
      );
      const failJobStmt = this.db.prepare(
        `UPDATE jobs SET
          status = 'failed',
          lease_expires_at = NULL,
          error_message = 'Max attempts exceeded after stale lease',
          finished_at = ?,
          updated_at = ?
        WHERE id = ? AND status = 'running'`,
      );
      const failVariantStmt = this.db.prepare(
        `UPDATE variants SET
          status = 'failed',
          error_message = 'Max attempts exceeded after stale lease',
          updated_at = ?
        WHERE id = ? AND status = 'running'`,
      );

      for (const raw of staleRows) {
        const job = decodeJobRow(raw);
        variantIds.push(job.variantId);
        if (job.attempt < job.maxAttempts) {
          const expired = expireOldJobStmt.run(timestamp, timestamp, job.id);
          if (expired.changes > 0) {
            insertRotatedQueuedJobStmt.run(
              randomUUID(),
              job.batchId,
              job.variantId,
              job.kind,
              job.priority,
              job.attempt,
              job.maxAttempts,
              JSON.stringify(job.payload),
              timestamp,
              timestamp,
            );
            requeueVariantStmt.run(timestamp, job.variantId);
            requeuedCount += 1;
          }
        } else {
          failJobStmt.run(timestamp, timestamp, job.id);
          failVariantStmt.run(timestamp, job.variantId);
          failedCount += 1;
        }
      }

      return { requeuedCount, failedCount, variantIds };
    });

    try {
      return reclaimTx.immediate();
    } catch (error) {
      wrapSqliteError(error, 'Failed to reclaim stale running jobs');
    }
  }

  /** Lists jobs for a batch ordered by creation time. */
  listJobs(batchId: string): readonly JobRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM jobs WHERE batch_id = ? ORDER BY created_at ASC, id ASC')
      .all(batchId) as RawRow[];
    return rows.map(decodeJobRow);
  }
}

/** Combined SQLite repository and disk object store handle. */
export interface StorageContext {
  readonly db: Database.Database;
  readonly objectStore: DiskObjectStore;
  readonly repository: StorageRepository;
  close(): void;
}

/** Opens the SeedStudio storage subsystem (SQLite WAL + migrations + DiskObjectStore). */
export function openStorage(options: OpenStorageOptions): StorageContext {
  const { db } = openDatabase({
    dbPath: options.dbPath,
    ...(options.busyTimeoutMs !== undefined ? { busyTimeoutMs: options.busyTimeoutMs } : {}),
    ...(options.now !== undefined ? { now: options.now } : {}),
  });

  try {
    const objectStore = new DiskObjectStore(options.objectRootDir);
    const repository = new StorageRepository(db, options.now);
    return {
      db,
      objectStore,
      repository,
      close(): void {
        db.close();
      },
    };
  } catch (error) {
    db.close();
    throw error;
  }
}

/** Returns package readiness descriptor for `@seedstudio/storage`. */
export function getStorageHealth(): StorageHealth {
  return { packageName: '@seedstudio/storage', status: 'ready' };
}
