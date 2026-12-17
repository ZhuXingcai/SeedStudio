import { describe, expect, test } from 'vitest';
import { LAYOUT_ISSUE_KINDS } from '@seedstudio/canvas-engine';
import {
  AuditReportSchema,
  BATCH_MODES,
  BATCH_STATUSES,
  BatchSchema,
  BrandKitSchema,
  CREATIVE_AUDIT_CUSTOM_RULE_IDS,
  CREATIVE_AUDIT_RULE_IDS,
  FactorTagsSchema,
  LOCALE_CURRENCY_MAP,
  LOCALE_IDS,
  RATIO_DIMENSIONS,
  RATIO_IDS,
  SAFE_ZONE_IDS,
  SAFE_ZONE_INSETS,
  SubjectSchema,
  TEMPLATE_MODES,
  TemplateBlueprintSchema,
  VARIANT_STATUSES,
  VariantSchema,
  getBuiltinFramework,
  resolveSafeZoneInsetsPx,
  resolveSubjectCutoutAssetId,
  resolveSubjectRawAssetIds,
  resolveSubjectTitle,
  toTemplateSummaryCard,
} from '../index.js';

describe('template-dsl SSoT schemas & primitives', () => {
  test('exports exact ratio dimensions, locales, and safe zones', () => {
    expect(RATIO_IDS).toEqual(['1:1', '4:5', '9:16', '16:9']);
    expect(RATIO_DIMENSIONS['1:1']).toEqual({ width: 1080, height: 1080 });
    expect(RATIO_DIMENSIONS['4:5']).toEqual({ width: 1080, height: 1350 });
    expect(RATIO_DIMENSIONS['9:16']).toEqual({ width: 1080, height: 1920 });
    expect(RATIO_DIMENSIONS['16:9']).toEqual({ width: 1920, height: 1080 });

    expect(LOCALE_IDS).toEqual(['en', 'de', 'fr', 'es', 'ja', 'ko', 'zh']);
    for (const locale of LOCALE_IDS) {
      expect(LOCALE_CURRENCY_MAP[locale].allowedTokens.length).toBeGreaterThan(0);
    }

    expect(SAFE_ZONE_IDS).toEqual(['tiktok', 'ig-reels', 'yt-shorts', 'none']);
    expect(SAFE_ZONE_INSETS.tiktok['9:16'].bottom).toBeGreaterThan(0.15);
    expect(resolveSafeZoneInsetsPx('1:1', 'tiktok')).toEqual({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
    expect(resolveSafeZoneInsetsPx('9:16', 'tiktok').bottom).toBe(380);
  });

  test('exports 29 creative audit rule IDs combining 22 engine + 7 custom rules', () => {
    expect(LAYOUT_ISSUE_KINDS).toHaveLength(22);
    expect(CREATIVE_AUDIT_CUSTOM_RULE_IDS).toHaveLength(7);
    expect(CREATIVE_AUDIT_RULE_IDS).toHaveLength(29);
    expect(new Set(CREATIVE_AUDIT_RULE_IDS).size).toBe(29);
  });

  test('validates BrandKit, Subject, FactorTags, Batch, Variant, and AuditReport schemas', () => {
    const brand = BrandKitSchema.parse({
      id: 'bk-1',
      name: 'Acme',
      palette: {
        primary: '#2563eb',
        secondary: '#0f172a',
        accent: '#f97316',
        background: '#ffffff',
        surface: '#f8fafc',
        text: '#0f172a',
        muted: '#475569',
      },
      typography: {
        headingFont: 'Archivo Black',
        bodyFont: 'Noto Sans SC',
        localeOverrides: {
          ja: { bodyFont: 'Noto Sans JP' },
        },
      },
      defaultLocale: 'de',
      defaultCurrency: '€',
      forbiddenWords: ['miracle'],
      defaultDisclaimers: ['Results may vary.'],
      approvedColourPairs: [['#ffffff', '#0f172a']],
      updatedAt: '2026-12-06T00:00:00.000Z',
    });
    expect(brand.defaultLocale).toBe('de');

    const subject = SubjectSchema.parse({
      id: 'sub-1',
      name: 'AeroBottle',
      category: 'drinkware',
      rawAssetId: 'asset-raw-1',
      cutoutAssetId: 'asset-cutout-1',
      cutoutBounds: {
        width: 1000,
        height: 1000,
        alphaBounds: { x: 100, y: 50, width: 800, height: 900 },
      },
      productFacts: { capacity: '750ml' },
      sellingPoints: ['36h cold'],
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    });
    expect(subject.cutoutBounds?.alphaBounds.height).toBe(900);

    const tags = FactorTagsSchema.parse({
      templateId: 'price-anchor',
      locale: 'fr',
      ratio: '4:5',
      hookAngle: 'discount',
    });
    expect(tags.ratio).toBe('4:5');

    const report = AuditReportSchema.parse({
      passedP0: true,
      p0Count: 0,
      p1Count: 1,
      p2Count: 0,
      issues: [
        {
          ruleId: 'missing-disclaimer',
          severity: 'P1',
          page: 1,
          slideId: 'slide-1',
          nodeId: null,
          nodeName: null,
          slotId: 'disclaimer',
          message: 'Disclaimer missing',
          autoFixed: false,
        },
      ],
      dropped: [],
      fontsFallback: { families: ['Inter'], note: 'Substituted Inter with system sans' },
      autoFixedCount: 0,
      summary: 'P0:0 | P1:1 | P2:0',
      auditedAt: '2026-12-06T00:00:00.000Z',
    });
    expect(report.fontsFallback?.families).toEqual(['Inter']);

    expect(VARIANT_STATUSES).toEqual(['queued', 'running', 'ready', 'failed', 'kept', 'rejected']);
    const variant = VariantSchema.parse({
      id: 'var-1',
      batchId: 'batch-1',
      status: 'ready',
      templateId: 'price-anchor',
      ratio: '4:5',
      locale: 'fr',
      factorTags: tags,
      slotValues: { headline: 'Offre Spéciale' },
      assetBindings: { hero_image: 'asset-cutout-1' },
      auditReport: report,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    });
    expect(variant.safeZone).toBe('none');

    expect(BATCH_MODES).toEqual(['matrix', 'series']);
    expect(TEMPLATE_MODES).toEqual(['matrix', 'series', 'both']);
    expect(BATCH_STATUSES).toEqual([
      'Planned',
      'AssetsReady',
      'Running',
      'Auditing',
      'Ready',
      'PartialFailed',
      'Reviewing',
      'Exported',
    ]);

    const storageSubject = SubjectSchema.parse({
      id: 'sub-storage-1',
      brandId: 'bk-1',
      title: 'Storage AeroBottle',
      sku: 'AB-750',
      sourceUrl: null,
      locale: 'en',
      priceInfo: { amount: 49 },
      claims: ['36h cold'],
      rawAssetIds: ['asset-raw-1', 'asset-raw-2'],
      cutoutAssetIds: ['asset-cutout-1'],
      createdAt: 1733500000000,
      updatedAt: 1733500000000,
    });
    expect(resolveSubjectTitle(storageSubject)).toBe('Storage AeroBottle');
    expect(resolveSubjectRawAssetIds(storageSubject)).toEqual(['asset-raw-1', 'asset-raw-2']);
    expect(resolveSubjectCutoutAssetId(storageSubject)).toBe('asset-cutout-1');
    expect(resolveSubjectTitle(subject)).toBe('AeroBottle');

    const batch = BatchSchema.parse({
      id: 'batch-1',
      name: 'Q4 Matrix',
      mode: 'matrix',
      brandKitId: 'bk-1',
      subjectId: 'sub-1',
      status: 'Planned',
      variantIds: ['var-1'],
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    });
    expect(batch.samplingStrategy).toBe('cartesian');
  });

  test('projects TemplateBlueprint to compact TemplateSummaryCard', () => {
    const fw = getBuiltinFramework('clean-hero');
    expect(fw).toBeDefined();
    if (!fw) throw new Error('missing clean-hero');
    TemplateBlueprintSchema.parse(fw);
    const summary = toTemplateSummaryCard(fw);
    expect(summary.id).toBe('clean-hero');
    expect(summary.seriesRole).toBe('clean-hero');
    expect(summary.slotIds).toContain('hero_image');
    expect('html' in summary).toBe(false);
  });
});
