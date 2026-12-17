import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  generateContactSheets,
  readImageArtifactBase64,
  type ContactSheetItem,
  type EncodedImagePayload,
} from '@seedstudio/creative-audit';
import type { DiskObjectStore, StorageRepository } from '@seedstudio/storage';
import type { AuditReport } from '@seedstudio/template-dsl';
import { resolveAssetDiskPath } from './adapters.js';
import { readVariantAuditSidecarPayload } from './queueWorker.js';
import {
  OrchestratorError,
  type AuditBatchInput,
  type AuditBatchResult,
  type CompactAuditIssueDto,
  type ContactSheetSummaryDto,
} from './types.js';

export interface AuditBatchOptions {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly input: AuditBatchInput;
  readonly renderDistDir?: string | undefined;
}

/**
 * Aggregate persisted variant audit reports (including failed P0 sidecars)
 * and generate 1-2 numbered Contact Sheets via creative-audit.
 */
export async function auditBatchSummary(options: AuditBatchOptions): Promise<AuditBatchResult> {
  const { repo, objectStore, input, renderDistDir } = options;
  const batch = repo.getBatch(input.batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
  }

  const variants = repo.listVariants(batch.id);
  let p0Count = 0;
  let p1Count = 0;
  let p2Count = 0;
  let silentDropCount = 0;
  let autoFixedCount = 0;
  const fallbackFamilies = new Set<string>();
  const fallbackNotes = new Set<string>();
  let anyFallbackFlag = false;
  const compactIssues: CompactAuditIssueDto[] = [];
  const sheetItems: ContactSheetItem[] = [];

  for (const variant of variants) {
    const sidecar = await readVariantAuditSidecarPayload(objectStore, batch.id, variant.id);
    const report: AuditReport | null =
      variant.status === 'failed'
        ? (sidecar?.report ?? null)
        : ((variant.auditReport as unknown as AuditReport | null) ?? sidecar?.report ?? null);

    if (report) {
      p0Count += report.p0Count;
      p1Count += report.p1Count;
      p2Count += report.p2Count;
      autoFixedCount += report.autoFixedCount;
      for (const dropped of report.dropped) {
        if (!report.summary.includes(dropped.slotId)) {
          silentDropCount += 1;
        }
      }
      if (report.fontsFallback) {
        anyFallbackFlag = true;
        for (const fam of report.fontsFallback.families) {
          fallbackFamilies.add(fam);
        }
        if (report.fontsFallback.note.trim().length > 0) {
          fallbackNotes.add(report.fontsFallback.note);
        }
      }
      for (const issue of report.issues) {
        compactIssues.push({
          variantId: variant.id,
          ruleId: issue.ruleId,
          severity: issue.severity,
          slotId: issue.slotId,
          message: issue.message,
        });
      }
    } else {
      p0Count += variant.p0Count;
      p1Count += variant.p1Count;
      p2Count += variant.p2Count;
      if (variant.fontsFallback) {
        anyFallbackFlag = true;
      }
      if (variant.status === 'failed' && variant.errorMessage) {
        p0Count += 1;
        compactIssues.push({
          variantId: variant.id,
          ruleId: 'render-error',
          severity: 'P0',
          slotId: null,
          message: variant.errorMessage,
        });
      }
    }

    const imgAssetId =
      variant.thumbnailAssetId ??
      variant.renderAssetId ??
      sidecar?.thumbnailAssetId ??
      sidecar?.renderAssetId ??
      null;
    if (imgAssetId) {
      const asset = repo.getAsset(imgAssetId);
      if (asset) {
        const diskPath = resolveAssetDiskPath(objectStore, asset);
        if (existsSync(diskPath)) {
          sheetItems.push({
            variantId: variant.id,
            imageSrc: diskPath,
            ratio: variant.ratio,
            locale: variant.locale,
            p0Count:
              report?.p0Count ??
              (variant.status === 'failed' ? Math.max(1, variant.p0Count) : variant.p0Count),
            p1Count: report?.p1Count ?? variant.p1Count,
          });
        }
      }
    }
  }

  const format = input.format ?? 'jpeg';
  const ext = format === 'png' ? 'png' : 'jpg';
  const contactSheets: ContactSheetSummaryDto[] = [];
  let omittedCount = 0;

  if (sheetItems.length > 0) {
    const tmpDir = path.join(os.tmpdir(), `seedstudio-sheets-${randomUUID().slice(0, 8)}`);
    await mkdir(tmpDir, { recursive: true });
    try {
      const generated = await generateContactSheets({
        items: sheetItems,
        outputDir: tmpDir,
        baseName: `${batch.id}-sheet`,
        format,
        maxSheets: 2,
        maxTilesPerSheet: 16,
        ...(renderDistDir !== undefined ? { renderDistDir } : {}),
      });
      omittedCount = generated.omittedCount;
      for (const sheet of generated.sheets) {
        const bytes = await readFile(sheet.path);
        const stored = await objectStore.putContentAddressed('renders', ext, bytes);
        const persistedPath = objectStore.resolveSafePath(stored.relPath);
        if (!repo.getAssetBySha256(stored.sha256)) {
          repo.registerAsset({
            id: `asset-${randomUUID().slice(0, 12)}`,
            kind: 'contact_sheet',
            batchId: batch.id,
            relPath: stored.relPath,
            sha256: stored.sha256,
            mime: sheet.mimeType,
            bytes: stored.bytes,
            width: sheet.width,
            height: sheet.height,
          });
        }
        contactSheets.push({
          index: sheet.index,
          path: persistedPath,
          mimeType: sheet.mimeType,
          width: sheet.width,
          height: sheet.height,
          bytes: stored.bytes,
          tileCount: sheet.tileCount,
          variantIds: sheet.variantIds,
        });
      }
    } finally {
      await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  const fontsFallback = anyFallbackFlag
    ? {
        families: [...fallbackFamilies].sort(),
        note:
          fallbackNotes.size > 0
            ? [...fallbackNotes].join(' | ')
            : 'Webfont fallback triggered during batch rendering.',
      }
    : null;

  const summaryParts = [
    `variants:${variants.length}`,
    `P0:${p0Count}`,
    `P1:${p1Count}`,
    `P2:${p2Count}`,
    `fixed:${autoFixedCount}`,
    `silentDrops:${silentDropCount}`,
  ];
  if (fontsFallback) {
    summaryParts.push(`fontsFallback:[${fontsFallback.families.join(',')}]`);
  }

  return {
    batchId: batch.id,
    status: batch.status,
    p0Count,
    p1Count,
    p2Count,
    silentDropCount,
    autoFixedCount,
    fontsFallback,
    issues: compactIssues,
    summary: summaryParts.join(' | '),
    contactSheets,
    omittedCount,
  };
}

/** Load rendered Contact Sheet image buffers encoded for MCP image content blocks. */
export async function loadContactSheetImagePayloads(
  sheets: readonly ContactSheetSummaryDto[],
): Promise<readonly EncodedImagePayload[]> {
  const limited = sheets.slice(0, 2);
  const payloads: EncodedImagePayload[] = [];
  for (const sheet of limited) {
    if (!existsSync(sheet.path)) continue;
    payloads.push(await readImageArtifactBase64(sheet.path));
  }
  return payloads;
}
