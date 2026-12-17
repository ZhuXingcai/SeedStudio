import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';
import type { DiskObjectStore, StorageRepository, VariantRecord } from '@seedstudio/storage';
import { resolveAssetDiskPath } from './adapters.js';
import {
  OrchestratorError,
  type ExportBatchInput,
  type ExportBatchResult,
} from './types.js';

export interface ExportBatchOptions {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly input: ExportBatchInput;
}

function sanitizeSegment(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return fallback;
  }
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replaceAll(':', 'x')
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

function csvEscape(value: string): string {
  if (value.includes(',') || value.includes('"') || value.includes('\n') || value.includes('\r')) {
    return `"${value.replaceAll('"', '""')}"`;
  }
  return value;
}

function buildAttributionFileName(variant: VariantRecord, index: number): string {
  const seq = String(index + 1).padStart(2, '0');
  const templateSlug = sanitizeSegment(variant.factorTags.templateId ?? variant.templateId, 'tpl');
  const sceneSlug = sanitizeSegment(variant.factorTags.sceneAssetId ?? variant.factorTags.itemId, 'scene');
  const angleSlug = sanitizeSegment(
    variant.factorTags.hookAngle ?? variant.factorTags.angle ?? variant.role,
    'std',
  );
  const ratioSlug = sanitizeSegment(variant.ratio, '1x1');
  const shortId = sanitizeSegment(variant.id.slice(-8), 'var');
  return `${seq}_${templateSlug}_${sceneSlug}_${angleSlug}_${variant.locale}_${ratioSlug}_${shortId}.png`;
}

export interface ExportedManifestEntry {
  readonly variantId: string;
  readonly fileName: string;
  readonly templateId: string;
  readonly ratio: string;
  readonly locale: string;
  readonly role: string | null;
  readonly status: string;
  readonly factorTags: Readonly<Record<string, unknown>>;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly fontsFallback: boolean;
}

/**
 * Package kept (or passing ready) variants into an attribution-named ZIP archive
 * along with manifest.json and manifest.csv written both inside the ZIP and outDir.
 */
export async function exportBatchArchive(options: ExportBatchOptions): Promise<ExportBatchResult> {
  const { repo, objectStore, input } = options;
  const batch = repo.getBatch(input.batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
  }

  const allVariants = repo.listVariants(batch.id);
  const kept = allVariants.filter((v) => v.status === 'kept' && v.renderAssetId !== null);
  const exportable =
    kept.length > 0
      ? kept
      : input.includeReadyIfNoneKept !== false
        ? allVariants.filter(
            (v) => v.status === 'ready' && v.p0Count === 0 && v.renderAssetId !== null,
          )
        : [];

  if (exportable.length === 0) {
    throw new OrchestratorError(
      'EXPORT_EMPTY',
      `Batch "${batch.id}" has 0 kept or passing ready variants to export`,
    );
  }

  const outDir = input.outDir
    ? path.resolve(input.outDir)
    : path.dirname(objectStore.resolveSafePath(`exports/${batch.id}/${batch.id}.zip`));

  const zip = new JSZip();
  const fixedDate = new Date('2026-01-01T00:00:00.000Z');
  const files: string[] = [];
  const manifestEntries: ExportedManifestEntry[] = [];

  for (let i = 0; i < exportable.length; i += 1) {
    const variant = exportable[i];
    if (!variant || !variant.renderAssetId) continue;
    const renderAsset = repo.getAsset(variant.renderAssetId);
    if (!renderAsset) continue;
    const diskPath = resolveAssetDiskPath(objectStore, renderAsset);
    if (!existsSync(diskPath)) {
      throw new OrchestratorError(
        'ASSET_MISSING',
        `Rendered PNG missing for variant "${variant.id}": ${diskPath}`,
      );
    }
    const pngBytes = await readFile(diskPath);
    const fileName = buildAttributionFileName(variant, i);
    zip.file(fileName, pngBytes, { date: fixedDate });
    files.push(fileName);
    manifestEntries.push({
      variantId: variant.id,
      fileName,
      templateId: variant.templateId,
      ratio: variant.ratio,
      locale: variant.locale,
      role: variant.role,
      status: variant.status,
      factorTags: variant.factorTags,
      p0Count: variant.p0Count,
      p1Count: variant.p1Count,
      p2Count: variant.p2Count,
      fontsFallback: variant.fontsFallback,
    });
  }

  if (files.length === 0) {
    throw new OrchestratorError(
      'EXPORT_EMPTY',
      `Batch "${batch.id}" has 0 valid rendered PNG files to export`,
    );
  }

  const manifestJson = {
    batchId: batch.id,
    mode: batch.mode,
    brandId: batch.brandId,
    subjectId: batch.subjectId,
    exportedAt: new Date().toISOString(),
    count: manifestEntries.length,
    variants: manifestEntries,
  };
  const manifestJsonText = `${JSON.stringify(manifestJson, null, 2)}\n`;

  const csvHeader = [
    'variantId',
    'fileName',
    'templateId',
    'ratio',
    'locale',
    'role',
    'status',
    'p0Count',
    'p1Count',
    'p2Count',
    'fontsFallback',
    'factorTags',
  ].join(',');
  const csvRows = manifestEntries.map((entry) =>
    [
      csvEscape(entry.variantId),
      csvEscape(entry.fileName),
      csvEscape(entry.templateId),
      csvEscape(entry.ratio),
      csvEscape(entry.locale),
      csvEscape(entry.role ?? ''),
      csvEscape(entry.status),
      String(entry.p0Count),
      String(entry.p1Count),
      String(entry.p2Count),
      String(entry.fontsFallback),
      csvEscape(JSON.stringify(entry.factorTags)),
    ].join(','),
  );
  const manifestCsvText = `${[csvHeader, ...csvRows].join('\n')}\n`;

  zip.file('manifest.json', manifestJsonText, { date: fixedDate });
  zip.file('manifest.csv', manifestCsvText, { date: fixedDate });

  const zipBuffer = await zip.generateAsync({
    type: 'nodebuffer',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  await mkdir(outDir, { recursive: true });
  const zipPath = path.join(outDir, `${batch.id}.zip`);
  const manifestJsonPath = path.join(outDir, 'manifest.json');
  const manifestCsvPath = path.join(outDir, 'manifest.csv');

  await writeFile(zipPath, zipBuffer);
  await writeFile(manifestJsonPath, manifestJsonText, 'utf8');
  await writeFile(manifestCsvPath, manifestCsvText, 'utf8');

  const stored = await objectStore.putContentAddressed('exports', 'zip', zipBuffer);
  if (!repo.getAssetBySha256(stored.sha256)) {
    repo.registerAsset({
      id: `asset-${randomUUID().slice(0, 12)}`,
      kind: 'export_zip',
      batchId: batch.id,
      relPath: stored.relPath,
      sha256: stored.sha256,
      mime: 'application/zip',
      bytes: stored.bytes,
    });
  }

  repo.updateBatchStatus(batch.id, 'Exported');

  return {
    batchId: batch.id,
    zipPath,
    manifestJsonPath,
    manifestCsvPath,
    files: [...files, 'manifest.json', 'manifest.csv'],
    count: manifestEntries.length,
  };
}
