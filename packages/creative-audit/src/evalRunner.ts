import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { walkScene, type FreeformDocument } from '@seedstudio/canvas-engine';
import { renderPreviews, type SlotBindingMap } from '@seedstudio/canvas-engine/render-node';
import {
  compileTemplateVariant,
  extractDeclaredSlotRatioRules,
  getOwn,
  isHiddenForRatioRule,
  type AuditIssue,
  type DroppedContentItem,
  type LocaleId,
  type RatioId,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import { auditCreative } from './auditor.js';
import { GOLDEN_EVAL_FIXTURES, type GoldenEvalCategory, type GoldenEvalFixture } from './evalFixtures.js';

export interface RunGoldenEvalInput {
  readonly fixtures?: readonly GoldenEvalFixture[] | undefined;
  readonly outputDir: string;
  readonly concurrency?: number | undefined;
  readonly renderDistDir?: string | undefined;
}

export interface GoldenEvalItemReport {
  readonly id: string;
  readonly category: GoldenEvalCategory;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
  readonly reflowHealthy: boolean;
  readonly dropped: readonly DroppedContentItem[];
  readonly silentDropCount: number;
  readonly fontsFallback: { readonly families: readonly string[]; readonly note: string } | null;
  readonly issues: readonly AuditIssue[];
}

export interface GoldenEvalReport {
  readonly generatedAt: string;
  readonly totalItems: number;
  readonly durationMs: number;
  readonly p0PassRate: number;
  readonly silentDropCount: number;
  readonly multiRatioReflowRate: number;
  readonly totalP0: number;
  readonly totalP1: number;
  readonly totalP2: number;
  readonly items: readonly GoldenEvalItemReport[];
}

export interface RunGoldenEvalResult {
  readonly report: GoldenEvalReport;
  readonly reportPath: string;
  readonly sheetPath: string;
}

interface InternalEvalRow {
  readonly item: GoldenEvalItemReport;
  readonly thumbs: readonly string[];
}

const REFLOW_DEFECT_RULES = new Set(['empty-band', 'off-page', 'text-overflow']);

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildSheetHtml(report: GoldenEvalReport, rows: readonly InternalEvalRow[]): string {
  const tiles = rows
    .map(({ item, thumbs }) => {
      const badgeClass =
        item.p0Count > 0 ? 'fail' : item.p1Count > 0 ? 'warn' : 'pass';
      const imgs = thumbs
        .map(
          (src, idx) =>
            `<img src="${src}" alt="${escapeHtml(item.id)} slide ${idx + 1}" />`,
        )
        .join('');
      const dropText =
        item.dropped.length > 0
          ? ` · dropped ${item.dropped.length} (${escapeHtml(item.dropped.map((d) => d.slotId).join(', '))})`
          : '';
      const fallbackText = item.fontsFallback
        ? ` · fontFallback: ${escapeHtml(item.fontsFallback.families.join(', '))}`
        : '';
      return `<figure class="tile ${badgeClass}">
        <div class="pages">${imgs}</div>
        <figcaption>
          <div><strong>${escapeHtml(item.id)}</strong> <span class="meta-tag">${escapeHtml(item.ratio)} · ${escapeHtml(item.locale)} · ${escapeHtml(item.category)}</span></div>
          <div class="counts">P0:${item.p0Count} P1:${item.p1Count} P2:${item.p2Count}${dropText}${fallbackText}</div>
        </figcaption>
      </figure>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>SeedStudio Golden Eval Sheet</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; margin: 24px; background: #f8fafc; color: #0f172a; }
    h1 { font-size: 22px; margin-bottom: 6px; }
    .summary { color: #475569; margin-bottom: 20px; font-size: 14px; }
    .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(360px, 1fr)); gap: 16px; }
    .tile { margin: 0; background: #ffffff; border-radius: 12px; padding: 12px; border: 2px solid #cbd5e1; }
    .tile.pass { border-color: #16a34a; }
    .tile.warn { border-color: #d97706; }
    .tile.fail { border-color: #dc2626; }
    .pages { display: flex; gap: 8px; overflow-x: auto; }
    .pages img { height: 220px; width: auto; border-radius: 8px; display: block; }
    figcaption { margin-top: 8px; font-size: 12px; display: flex; flex-direction: column; gap: 4px; }
    .meta-tag { color: #64748b; }
    .counts { color: #334155; }
  </style>
</head>
<body>
  <h1>SeedStudio Golden Eval Sheet</h1>
  <p class="summary">${report.totalItems} items · P0 pass rate ${(report.p0PassRate * 100).toFixed(1)}% · Multi-ratio reflow rate ${(report.multiRatioReflowRate * 100).toFixed(1)}% · Silent drops ${report.silentDropCount} · Duration ${Math.round(report.durationMs)}ms</p>
  <div class="grid">${tiles}</div>
</body>
</html>\n`;
}

function compactForContainment(text: string): string {
  return text.replace(/\u00ad/g, '').replace(/[\s\u00a0\u202f]+/g, '');
}

function collectVisibleDocumentText(doc: FreeformDocument): string {
  const parts: string[] = [];
  for (const slide of doc.slides) {
    walkScene(slide.nodes, (node) => {
      if (node.hidden) return;
      if (node.type === 'text') {
        parts.push(node.text);
      } else if (node.type === 'table') {
        parts.push(...node.cells);
      } else if (node.type === 'timeline') {
        for (const item of node.items) {
          if (item.label) parts.push(item.label);
          if (item.text) parts.push(item.text);
        }
      } else if (node.type === 'progress' && node.label !== undefined) {
        parts.push(node.label);
      }
    });
  }
  return parts.join('\n');
}

function isSlotExcludedForRatio(
  slotId: string,
  blueprint: TemplateBlueprint,
  ratio: RatioId,
  slotBindings: SlotBindingMap,
  declaredRatioRules: ReadonlyMap<string, readonly (string | null)[]>,
): boolean {
  const slotDef = blueprint.slots.find((s) => s.id === slotId);
  if (slotDef?.supportedRatios && !slotDef.supportedRatios.includes(ratio)) {
    return true;
  }
  const bindingRule = getOwn(slotBindings, slotId)?.ratioRule;
  if (isHiddenForRatioRule(bindingRule, ratio)) {
    return true;
  }
  const htmlRules = declaredRatioRules.get(slotId);
  return htmlRules !== undefined && htmlRules.length > 0
    ? htmlRules.every((rule) => rule !== null && isHiddenForRatioRule(rule, ratio))
    : false;
}

function countSilentDrops(
  fixture: GoldenEvalFixture,
  slotBindings: SlotBindingMap,
  compiledDropped: readonly DroppedContentItem[],
  autoFixedDoc: FreeformDocument,
  reportedDropped: readonly DroppedContentItem[],
  summary: string,
): number {
  let silent = 0;

  for (const item of compiledDropped) {
    const inDropped = reportedDropped.some(
      (reported) => reported.slotId === item.slotId && reported.source === item.source,
    );
    const inSummary = summary.includes(item.slotId);
    if (!inDropped || !inSummary) {
      silent += 1;
    }
  }

  const declaredRatioRules = extractDeclaredSlotRatioRules(fixture.blueprint.html);
  const docCompact = compactForContainment(collectVisibleDocumentText(autoFixedDoc));
  for (const [slotId, rawValue] of Object.entries(fixture.slots)) {
    const trimmed = rawValue.trim();
    if (trimmed.length === 0) continue;
    const slotDef = fixture.blueprint.slots.find((s) => s.id === slotId);
    if (
      slotDef?.kind === 'image' ||
      slotDef?.role === 'hero-image' ||
      slotDef?.role === 'logo' ||
      slotDef?.role === 'decoration' ||
      (slotDef === undefined && Object.prototype.hasOwnProperty.call(fixture.assets, slotId))
    ) {
      continue;
    }
    if (
      isSlotExcludedForRatio(
        slotId,
        fixture.blueprint,
        fixture.ratio,
        slotBindings,
        declaredRatioRules,
      )
    ) {
      continue;
    }
    const expectedCompact = compactForContainment(trimmed);
    if (expectedCompact.length === 0 || docCompact.includes(expectedCompact)) {
      continue;
    }
    const explicitlyDropped = reportedDropped.some((entry) => entry.slotId === slotId);
    const mentionedInSummary = summary.includes(slotId);
    if (!explicitlyDropped || !mentionedInSummary) {
      silent += 1;
    }
  }

  return silent;
}

async function evaluateFixture(
  fixture: GoldenEvalFixture,
  renderDistDir?: string,
): Promise<InternalEvalRow> {
  const compiled = await compileTemplateVariant({
    blueprint: fixture.blueprint,
    ratio: fixture.ratio,
    locale: fixture.locale,
    brandKit: fixture.brandKit,
    ...(fixture.subject !== undefined ? { subject: fixture.subject } : {}),
    slots: fixture.slots,
    assets: fixture.assets,
    safeZone: fixture.safeZone,
    skipCheck: true,
    ...(renderDistDir !== undefined ? { renderDistDir } : {}),
  });

  const audited = await auditCreative({
    documentV44: compiled.documentV44,
    blueprint: fixture.blueprint,
    brandKit: fixture.brandKit,
    locale: fixture.locale,
    ratio: fixture.ratio,
    safeZone: fixture.safeZone,
    ...(fixture.subject !== undefined ? { subject: fixture.subject } : {}),
    slotBindings: compiled.slotBindings,
    slots: fixture.slots,
    dropped: compiled.dropped,
    fontsFallback: compiled.fontsFallback,
    fix: true,
    ...(renderDistDir !== undefined ? { renderDistDir } : {}),
  });

  const previews = await renderPreviews(
    audited.autoFixedDoc,
    renderDistDir !== undefined ? { renderDistDir } : {},
  );

  const reflowHealthy = !audited.issues.some((issue) => REFLOW_DEFECT_RULES.has(issue.ruleId));
  const silentDrops = countSilentDrops(
    fixture,
    compiled.slotBindings,
    compiled.dropped,
    audited.autoFixedDoc,
    audited.report.dropped,
    audited.summary,
  );

  return {
    item: {
      id: fixture.id,
      category: fixture.category,
      templateId: fixture.blueprint.id,
      ratio: fixture.ratio,
      locale: fixture.locale,
      p0Count: audited.p0Count,
      p1Count: audited.p1Count,
      p2Count: audited.p2Count,
      reflowHealthy,
      dropped: audited.report.dropped,
      silentDropCount: silentDrops,
      fontsFallback: audited.fontsFallback,
      issues: audited.issues,
    },
    thumbs: previews.map((preview) => preview.dataUrl),
  };
}

/**
 * Execute the automated Golden Eval suite across synthesized fixtures at bounded
 * Chromium concurrency and write report.json + sheet.html to outputDir.
 */
export async function runGoldenEval(input: RunGoldenEvalInput): Promise<RunGoldenEvalResult> {
  const startMs = performance.now();
  const fixtures = input.fixtures ?? GOLDEN_EVAL_FIXTURES;
  const concurrency = Math.min(4, Math.max(1, input.concurrency ?? 2));
  const outDir = path.resolve(input.outputDir);
  await mkdir(outDir, { recursive: true });

  const results: InternalEvalRow[] = new Array(fixtures.length);
  let cursor = 0;

  const worker = async () => {
    for (;;) {
      const idx = cursor;
      cursor += 1;
      const fixture = fixtures[idx];
      if (!fixture) return;
      results[idx] = await evaluateFixture(fixture, input.renderDistDir);
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, fixtures.length) }, () => worker()),
  );

  const durationMs = Math.round(performance.now() - startMs);
  const items = results.map((row) => row.item);
  const totalItems = items.length;
  const p0Passed = items.filter((item) => item.p0Count === 0).length;
  const reflowPassed = items.filter((item) => item.reflowHealthy).length;
  const silentDropCount = items.reduce((sum, item) => sum + item.silentDropCount, 0);
  const totalP0 = items.reduce((sum, item) => sum + item.p0Count, 0);
  const totalP1 = items.reduce((sum, item) => sum + item.p1Count, 0);
  const totalP2 = items.reduce((sum, item) => sum + item.p2Count, 0);

  const report: GoldenEvalReport = {
    generatedAt: new Date().toISOString(),
    totalItems,
    durationMs,
    p0PassRate: totalItems === 0 ? 1 : p0Passed / totalItems,
    silentDropCount,
    multiRatioReflowRate: totalItems === 0 ? 1 : reflowPassed / totalItems,
    totalP0,
    totalP1,
    totalP2,
    items,
  };

  const reportPath = path.join(outDir, 'report.json');
  const sheetPath = path.join(outDir, 'sheet.html');

  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(sheetPath, buildSheetHtml(report, results), 'utf8');

  return { report, reportPath, sheetPath };
}
