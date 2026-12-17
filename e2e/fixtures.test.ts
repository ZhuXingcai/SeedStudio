import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  listFixturePngs,
  listFixtureTemplates,
  loadGoldenEvalManifest,
  parseFeatureMap,
  parseStatechart,
  readPngMetadata,
  readTemplateHtml,
  type GoldenEvalCategory,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
} from './helpers/fixturesLoader.js';
import { getRepoRoot } from './helpers/liveGate.js';

const REPO_ROOT = getRepoRoot();
const VALID_RATIOS = new Set<RatioId>(['1:1', '4:5', '9:16', '16:9']);
const VALID_LOCALES = new Set<LocaleId>(['en', 'de', 'fr', 'es', 'ja', 'ko', 'zh']);
const VALID_SAFE_ZONES = new Set<SafeZoneId>(['tiktok', 'ig-reels', 'yt-shorts', 'none']);

describe('Golden Eval 30 fixtures & documentation contracts', () => {
  it('golden-eval-30 exposes valid thresholds and 30 unique items', () => {
    const manifest = loadGoldenEvalManifest();
    expect(manifest.version).toBe(1);
    expect(manifest.thresholds.p0PassRate).toBeGreaterThanOrEqual(0.9);
    expect(manifest.thresholds.silentDropCount).toBe(0);
    expect(manifest.thresholds.multiRatioReflowRate).toBeGreaterThanOrEqual(0.85);
    expect(manifest.thresholds.cutoutTextPreservedRate).toBe(1.0);
    expect(manifest.thresholds.maxDurationMs).toBeLessThanOrEqual(90_000);

    expect(manifest.items).toHaveLength(30);
    const ids = new Set(manifest.items.map((item) => item.id));
    expect(ids.size).toBe(30);
  });

  it('golden-eval-30 enforces exact 8/6/6/5/5 category mix', () => {
    const manifest = loadGoldenEvalManifest();
    const counts: Record<GoldenEvalCategory, number> = {
      matrix: 0,
      series: 0,
      general: 0,
      multilingual: 0,
      'ref-replication': 0,
    };
    for (const item of manifest.items) {
      counts[item.category] += 1;
    }
    expect(counts).toEqual({
      matrix: 8,
      series: 6,
      general: 6,
      multilingual: 5,
      'ref-replication': 5,
    });
  });

  it('golden-eval-30 items specify valid ratios, locales, safe zones, currencies, and slots', () => {
    const manifest = loadGoldenEvalManifest();
    const seenLocales = new Set<LocaleId>();
    const seenCurrencies = new Set<string>();

    for (const item of manifest.items) {
      expect(item.ratios.length).toBeGreaterThan(0);
      for (const ratio of item.ratios) {
        expect(VALID_RATIOS.has(ratio)).toBe(true);
      }
      expect(VALID_LOCALES.has(item.locale)).toBe(true);
      seenLocales.add(item.locale);
      for (const extra of item.additionalLocales ?? []) {
        expect(VALID_LOCALES.has(extra)).toBe(true);
        seenLocales.add(extra);
      }
      expect(VALID_SAFE_ZONES.has(item.safeZone)).toBe(true);
      if (item.expectedCurrency !== null) {
        seenCurrencies.add(item.expectedCurrency);
      }
      expect(item.brandKit.primaryColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(item.brandKit.accentColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(item.brandKit.fontFamily.trim().length).toBeGreaterThan(0);
      expect(Object.keys(item.slots).length).toBeGreaterThan(0);
    }

    expect(seenLocales.has('en')).toBe(true);
    expect(seenLocales.has('de')).toBe(true);
    expect(seenLocales.has('fr')).toBe(true);
    expect(seenLocales.has('es')).toBe(true);
    expect(seenLocales.has('ja')).toBe(true);
    expect(seenLocales.has('ko')).toBe(true);
    expect(seenLocales.has('zh')).toBe(true);
    expect(seenCurrencies.has('EUR')).toBe(true);
    expect(seenCurrencies.has('JPY')).toBe(true);
    expect(seenCurrencies.has('CNY')).toBe(true);
  });

  it('all 21 PNG fixture files exist with valid PNG signatures and >= 1080px dimensions', () => {
    const pngPaths = listFixturePngs();
    expect(pngPaths).toHaveLength(21);

    for (const fullPath of pngPaths) {
      const meta = readPngMetadata(fullPath);
      expect(meta.signatureOk).toBe(true);
      expect(meta.width).toBeGreaterThanOrEqual(1080);
      expect(meta.height).toBeGreaterThanOrEqual(1080);
      expect(meta.bytes).toBeGreaterThan(1000);
    }

    const manifest = loadGoldenEvalManifest();
    for (const item of manifest.items) {
      for (const rel of [item.assets.subjectImage, item.assets.sceneImage, item.assets.referenceImage]) {
        if (!rel) continue;
        const resolved = path.resolve(REPO_ROOT, rel);
        expect(existsSync(resolved)).toBe(true);
        const meta = readPngMetadata(resolved);
        expect(meta.signatureOk).toBe(true);
      }
    }
  });

  it('all 14 HTML template fixtures exist with data-slot attributes and match golden-eval-30', () => {
    const templatePaths = listFixtureTemplates();
    expect(templatePaths).toHaveLength(14);

    const manifest = loadGoldenEvalManifest();
    for (const item of manifest.items) {
      const resolved = path.resolve(REPO_ROOT, item.templateHtmlPath);
      expect(existsSync(resolved)).toBe(true);
      const html = readTemplateHtml(item.templateHtmlPath);
      expect(html).toContain('data-slot=');
    }
  });

  it('docs/feature-map.md and docs/statechart.md document all required UI/CLI/MCP/lifecycle contracts', () => {
    const featureMap = parseFeatureMap();
    const requiredTestIds = [
      'review-board-header',
      'batch-status-badge',
      'batch-progress-counts',
      'export-zip-btn',
      'filter-panel',
      'filter-template',
      'filter-scene',
      'filter-angle',
      'filter-locale',
      'filter-ratio',
      'filter-audit-status',
      'filter-decision',
      'filter-reset-btn',
      'safe-area-toggle-none',
      'safe-area-toggle-tiktok',
      'safe-area-toggle-ig-reels',
      'safe-area-toggle-yt-shorts',
      'bulk-selection-bar',
      'bulk-select-all',
      'bulk-keep-btn',
      'bulk-reject-btn',
      'bulk-slot-rewrite-open',
      'bulk-slot-name-select',
      'bulk-slot-value-input',
      'bulk-brand-color-input',
      'bulk-slot-apply-btn',
      'variant-grid',
      'variant-card',
      'variant-thumbnail',
      'variant-safe-area-overlay',
      'variant-factor-tags',
      'variant-audit-badges',
      'variant-decision-keep',
      'variant-decision-reject',
      'variant-open-canvas-btn',
      'canvas-modal',
      'canvas-editor-root',
      'canvas-save-btn',
      'canvas-cancel-btn',
    ];
    for (const testId of requiredTestIds) {
      expect(featureMap.testIds).toContain(testId);
    }

    expect(featureMap.cliCommands).toHaveLength(18);
    expect(featureMap.cliCommands).toEqual(
      expect.arrayContaining([
        'seedstudio brand upsert',
        'seedstudio subject register',
        'seedstudio template archive',
        'seedstudio template delete',
        'seedstudio batch generate-scenes',
        'seedstudio batch attribution',
        'seedstudio batch status',
        'seedstudio batch mutate',
        'seedstudio batch iterate',
      ]),
    );
    expect(featureMap.mcpTools).toEqual(
      expect.arrayContaining([
        'get_guide',
        'upsert_brand_kit',
        'register_subject',
        'list_templates',
        'register_template_from_html',
        'manage_template',
        'plan_batch',
        'attach_assets',
        'submit_batch',
        'get_batch_status',
        'mutate_variants',
        'audit_batch',
        'open_review_board',
        'export_batch',
        'iterate_winner',
      ]),
    );
    expect(featureMap.mcpTools).toHaveLength(15);

    const statechart = parseStatechart();
    expect(statechart.batchStates).toEqual(
      expect.arrayContaining([
        'Planned',
        'AssetsReady',
        'Running',
        'Auditing',
        'Ready',
        'PartialFailed',
        'Reviewing',
        'Exported',
      ]),
    );
    expect(statechart.variantStates).toEqual(
      expect.arrayContaining(['queued', 'running', 'ready', 'failed', 'kept', 'rejected']),
    );
  });
});
