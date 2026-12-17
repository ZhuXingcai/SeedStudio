import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, test } from 'vitest';
import { checkDocument, closeSharedBrowser } from '@seedstudio/canvas-engine/render-node';
import {
  compileTemplateVariant,
  fitText,
  getBuiltinFramework,
  type BrandKit,
} from '@seedstudio/template-dsl';
import {
  GOLDEN_EVAL_FIXTURES,
  auditCreative,
  generateContactSheets,
  runGoldenEval,
  type GoldenEvalFixture,
} from '../index.js';

const tmpDirs: string[] = [];

afterAll(async () => {
  await closeSharedBrowser();
  for (const dir of tmpDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

const TEST_BRAND: BrandKit = {
  id: 'bk-audit-render',
  name: 'Audit Test Brand',
  palette: {
    primary: '#2563eb',
    secondary: '#0f172a',
    accent: '#c2410c',
    background: '#ffffff',
    surface: '#f8fafc',
    text: '#0f172a',
    muted: '#475569',
  },
  typography: {
    headingFont: 'Archivo Black, Noto Sans SC, sans-serif',
    bodyFont: 'Noto Sans SC, system-ui, sans-serif',
  },
  defaultLocale: 'en',
  defaultCurrency: '$',
  forbiddenWords: [],
  defaultDisclaimers: [],
  approvedColourPairs: [],
  updatedAt: '2026-12-06T00:00:00.000Z',
};

describe('creative-audit Chromium integration (auditCreative, Contact Sheet, 30-item Golden Eval)', () => {
  test('auditCreative merges fontsFallback and passes clean compiled creative', async () => {
    const fw = getBuiltinFramework('clean-hero')!;
    const heroImg = svgDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">' +
        '<rect x="50" y="50" width="700" height="700" rx="40" fill="#1d4ed8" />' +
        '</svg>',
    );
    const compiled = await compileTemplateVariant({
      blueprint: fw,
      ratio: '1:1',
      locale: 'en',
      brandKit: TEST_BRAND,
      slots: {},
      assets: { hero_image: { src: heroImg } },
      autoFix: true,
    });

    const audited = await auditCreative({
      documentV44: compiled.documentV44,
      blueprint: fw,
      brandKit: TEST_BRAND,
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
      slotBindings: compiled.slotBindings,
      dropped: compiled.dropped,
      fontsFallback: { families: ['CustomTestFont'], note: 'Fallback applied at compile' },
      fix: true,
    });

    expect(audited.p0Count).toBe(0);
    expect(audited.fontsFallback?.families).toContain('CustomTestFont');
    expect(audited.report.passedP0).toBe(true);
  }, 60_000);

  test('generateContactSheets writes 1-2 valid PNG/JPEG sheets to disk', async () => {
    const outDir = mkdtempSync(path.join(tmpdir(), 'seedstudio-cs-'));
    tmpDirs.push(outDir);

    const thumb = svgDataUri(
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">' +
        '<rect width="320" height="320" fill="#2563eb" />' +
        '<circle cx="160" cy="160" r="80" fill="#ffffff" />' +
        '</svg>',
    );

    const items = Array.from({ length: 18 }, (_, i) => ({
      variantId: `var-${String(i + 1).padStart(2, '0')}`,
      imageSrc: thumb,
      ratio: i === 0 ? ('16:9' as const) : ('1:1' as const),
      locale: 'en' as const,
      p0Count: i === 0 ? 1 : 0,
      p1Count: i === 1 ? 2 : 0,
    }));

    const badgeFit = fitText({
      text: '#01 16:9',
      width: 116,
      height: 24,
      fontSize: 16,
      fontWeight: 'bold',
      padding: 0,
      minScale: 1,
      locale: 'en',
    });
    expect(badgeFit.lines).toEqual(['#01 16:9']);
    expect(badgeFit.overflowChars).toBe(0);

    const result = await generateContactSheets({
      items,
      outputDir: outDir,
      baseName: 'audit-sheet',
      format: 'png',
    });

    expect(result.sheets).toHaveLength(2);
    expect(result.omittedCount).toBe(0);
    for (const sheet of result.sheets) {
      expect(existsSync(sheet.path)).toBe(true);
      expect(statSync(sheet.path).size).toBeGreaterThan(1000);
      expect(sheet.mimeType).toBe('image/png');
    }

    const badgeCheckDoc = {
      documentVersion: 44 as const,
      activeSlideId: 'cs-badge-check',
      slides: [
        {
          id: 'cs-badge-check',
          name: 'Badge Check',
          width: 1600,
          height: 1920,
          background: { type: 'solid' as const, color: '#f1f5f9' },
          nodes: [
            {
              id: 'num-bg',
              name: 'num-pill',
              locked: false,
              hidden: false,
              type: 'shape' as const,
              shape: 'rect' as const,
              x: 40,
              y: 40,
              width: 124,
              height: 32,
              rotation: 0,
              scale: 1,
              fill: { type: 'solid' as const, color: '#0f172a' },
              stroke: '#0f172a',
              strokeWidth: 0,
              cornerRadius: 8,
            },
            {
              id: 'num-text',
              name: 'num-text',
              locked: false,
              hidden: false,
              type: 'text' as const,
              x: 44,
              y: 44,
              width: 116,
              height: 24,
              rotation: 0,
              scale: 1,
              text: '#01 16:9',
              fontSize: 16,
              fontFamily: 'Noto Sans SC, system-ui, sans-serif',
              textFill: { type: 'solid' as const, color: '#ffffff' },
              align: 'center' as const,
              fontWeight: 'bold' as const,
            },
          ],
        },
      ],
    };
    const badgeCheckResult = await checkDocument(badgeCheckDoc, { fix: false });
    expect(badgeCheckResult.ok).toBe(true);
    if (badgeCheckResult.ok) {
      expect(badgeCheckResult.issues.some((i) => i.kind === 'text-overflow')).toBe(false);
    }
  }, 60_000);

  test('runGoldenEval attaches subjects to matrix-cutout fixtures and verifies non-tautological drop tracking', async () => {
    const matrixCutouts = GOLDEN_EVAL_FIXTURES.filter((f) => f.category === 'matrix-cutout');
    expect(matrixCutouts.every((f) => f.subject?.cutoutBounds !== undefined)).toBe(true);

    const outDir = mkdtempSync(path.join(tmpdir(), 'seedstudio-eval-drop-'));
    tmpDirs.push(outDir);
    const boldHook = getBuiltinFramework('bold-hook-hero')!;
    const truncatedBp = {
      ...boldHook,
      id: 'truncated-eval-check',
      html: boldHook.html.replace(
        'data-slot="subheadline"',
        'data-slot="subheadline" style="height: 34px; font-size: 24px;"',
      ),
      slots: boldHook.slots.map((s) =>
        s.id === 'subheadline'
          ? {
              ...s,
              extras: {
                ...s.extras,
                maxLines: 1,
                minFontScale: 1,
                overflow: 'truncate' as const,
              },
            }
          : s,
      ),
    };
    const baseFixture = matrixCutouts[2];
    expect(baseFixture).toBeDefined();
    if (!baseFixture) return;

    const customFixture: GoldenEvalFixture = {
      ...baseFixture,
      id: 'truncate-check-1',
      blueprint: truncatedBp,
      slots: {
        ...baseFixture.slots,
        subheadline:
          'Extremely long subheadline copy engineered to exceed one single line inside a fixed height box for explicit truncate testing',
      },
    };
    const { report } = await runGoldenEval({
      fixtures: [customFixture],
      outputDir: outDir,
      concurrency: 1,
    });
    expect(report.silentDropCount).toBe(0);
    expect(report.items[0]?.dropped.length).toBeGreaterThan(0);
  }, 60_000);

  test('runGoldenEval runs 30-item fixture suite and writes report.json + sheet.html', async () => {
    expect(GOLDEN_EVAL_FIXTURES).toHaveLength(30);
    const outDir = mkdtempSync(path.join(tmpdir(), 'seedstudio-eval-'));
    tmpDirs.push(outDir);

    const { report, reportPath, sheetPath } = await runGoldenEval({
      outputDir: outDir,
      concurrency: 2,
    });

    expect(report.totalItems).toBe(30);
    expect(existsSync(reportPath)).toBe(true);
    expect(existsSync(sheetPath)).toBe(true);

    const parsedReport = JSON.parse(readFileSync(reportPath, 'utf8')) as typeof report;
    const sheetHtml = readFileSync(sheetPath, 'utf8');

    expect(parsedReport.totalItems).toBe(30);
    expect(parsedReport.silentDropCount).toBe(0);
    expect(parsedReport.p0PassRate).toBeGreaterThanOrEqual(0.9);
    expect(parsedReport.multiRatioReflowRate).toBeGreaterThanOrEqual(0.85);
    expect(parsedReport.durationMs).toBeLessThanOrEqual(90_000);
    expect(sheetHtml).toContain('SeedStudio Golden Eval Sheet');
    expect(sheetHtml).toContain('matrix-01-skincare-us-vs-them');
  }, 180_000);

  test('auditCreative falls back to blueprint.slots role/required when slotBindings omits DOM extras', async () => {
    const fw = getBuiltinFramework('bold-hook-hero')!;
    const ctaSlot = fw.slots.find((s) => s.id === 'cta')!;
    const bpWithRequiredCta = {
      ...fw,
      slots: fw.slots.map((s) => (s.id === 'cta' ? { ...ctaSlot, required: true } : s)),
    };
    const doc = {
      documentVersion: 44 as const,
      activeSlideId: 's1',
      slides: [
        {
          id: 's1',
          name: 'Slide 1',
          width: 1080,
          height: 1080,
          background: { type: 'solid' as const, color: '#ffffff' },
          nodes: [
            {
              id: 'n-bg',
              name: 'scene_bg',
              locked: false,
              hidden: false,
              type: 'image' as const,
              x: 800,
              y: 60,
              width: 200,
              height: 200,
              rotation: 0,
              scale: 1,
              src: svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"><rect width="200" height="200" fill="#ffffff"/></svg>'),
              alt: 'bg',
              fit: 'cover' as const,
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
            {
              id: 'n-hero',
              name: 'hero_image',
              locked: false,
              hidden: false,
              type: 'image' as const,
              x: 200,
              y: 200,
              width: 400,
              height: 400,
              rotation: 0,
              scale: 1,
              src: svgDataUri('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="#0f172a"/></svg>'),
              alt: 'hero',
              fit: 'contain' as const,
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
            {
              id: 'n-head',
              name: 'headline',
              locked: false,
              hidden: false,
              type: 'text' as const,
              x: 60,
              y: 60,
              width: 900,
              height: 100,
              rotation: 0,
              scale: 1,
              text: 'Valid Headline',
              fontSize: 48,
              fontFamily: 'Archivo Black',
              textFill: { type: 'solid' as const, color: '#0f172a' },
              align: 'left' as const,
              fontWeight: 'bold' as const,
            },
            {
              id: 'n-cta-low',
              name: 'custom-cta-layer',
              locked: false,
              hidden: false,
              type: 'text' as const,
              x: 60,
              y: 800,
              width: 400,
              height: 80,
              rotation: 0,
              scale: 1,
              text: 'Buy Now',
              fontSize: 32,
              fontFamily: 'Archivo Black',
              textFill: { type: 'solid' as const, color: '#f8fafc' },
              align: 'center' as const,
              fontWeight: 'bold' as const,
            },
          ],
        },
      ],
    };

    const audited = await auditCreative({
      documentV44: doc,
      blueprint: bpWithRequiredCta,
      brandKit: TEST_BRAND,
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
      slotBindings: {
        cta: {
          slot: 'cta',
          nodeIds: ['n-cta-low'],
          paths: [['n-cta-low']],
          primaryNodeId: 'n-cta-low',
          primaryPath: ['n-cta-low'],
          slideIndex: 0,
          slideId: 's1',
        },
      },
      fix: false,
    });
    const ctaLowContrast = audited.issues.find(
      (i) => i.ruleId === 'low-contrast' && i.nodeId === 'n-cta-low',
    );
    expect(ctaLowContrast).toBeDefined();
    expect(ctaLowContrast?.slotId).toBe('cta');
    expect(ctaLowContrast?.severity).toBe('P0');
  }, 60_000);
});
