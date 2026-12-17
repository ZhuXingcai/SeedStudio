import { describe, expect, test } from 'vitest';
import {
  FREEFORM_DOCUMENT_VERSION,
  type FreeformDocument,
  type SlotBindingMap,
} from '@seedstudio/canvas-engine';
import { getBuiltinFramework, type BrandKit, type Subject } from '@seedstudio/template-dsl';
import { evaluateMarketingRules } from '../marketingRules.js';

function makeBrandKit(overrides: Partial<BrandKit> = {}): BrandKit {
  return {
    id: 'bk-test',
    name: 'Test Brand',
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
      headingFont: 'Archivo Black',
      bodyFont: 'Noto Sans SC',
    },
    defaultLocale: 'en',
    defaultCurrency: '$',
    forbiddenWords: ['miracle', 'instant cure', '顶级奇迹'],
    defaultDisclaimers: ['Individual results may vary.'],
    approvedColourPairs: [],
    updatedAt: '2026-12-06T00:00:00.000Z',
    ...overrides,
  };
}

function makeDoc(nodes: FreeformDocument['slides'][number]['nodes'], width = 1080, height = 1920): FreeformDocument {
  return {
    documentVersion: FREEFORM_DOCUMENT_VERSION,
    activeSlideId: 's1',
    slides: [
      {
        id: 's1',
        name: 'Page 1',
        width,
        height,
        background: { type: 'solid', color: '#ffffff' },
        nodes,
      },
    ],
  };
}

describe('6 creative-audit marketing & compliance rules', () => {
  test('flags safe-area-violation on 9:16 TikTok bottom/right overlay zones', () => {
    const bp = getBuiltinFramework('bold-hook-hero')!;
    const doc = makeDoc([
      {
        id: 'n-cta',
        name: 'cta',
        locked: false,
        hidden: false,
        type: 'text',
        x: 60,
        y: 1700,
        width: 400,
        height: 80,
        rotation: 0,
        scale: 1,
        text: 'Shop Now',
        fontSize: 32,
        fontFamily: 'Archivo Black',
        textFill: { type: 'solid', color: '#ffffff' },
        align: 'center',
        fontWeight: 'bold',
      },
    ]);

    const issues = evaluateMarketingRules({
      documentV44: doc,
      blueprint: bp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '9:16',
      safeZone: 'tiktok',
    });
    expect(issues.some((i) => i.ruleId === 'safe-area-violation' && i.severity === 'P0')).toBe(true);
  });

  test('flags currency-locale-mismatch across de, ja, zh, and en', () => {
    const bp = getBuiltinFramework('price-anchor')!;
    const doc = makeDoc(
      [
        {
          id: 'n-price',
          name: 'promo_price',
          locked: false,
          hidden: false,
          type: 'text',
          x: 100,
          y: 200,
          width: 300,
          height: 80,
          rotation: 0,
          scale: 1,
          text: '$49.99 Only',
          fontSize: 40,
          fontFamily: 'Archivo Black',
          textFill: { type: 'solid', color: '#0f172a' },
          align: 'left',
          fontWeight: 'bold',
        },
      ],
      1080,
      1080,
    );

    const deIssues = evaluateMarketingRules({
      documentV44: doc,
      blueprint: bp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'de',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(deIssues.some((i) => i.ruleId === 'currency-locale-mismatch')).toBe(true);

    const enIssues = evaluateMarketingRules({
      documentV44: doc,
      blueprint: bp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(enIssues.some((i) => i.ruleId === 'currency-locale-mismatch')).toBe(false);
  });

  test('flags forbidden-word and missing-disclaimer', () => {
    const bp = getBuiltinFramework('bold-hook-hero')!;
    const doc = makeDoc(
      [
        {
          id: 'n-head',
          name: 'headline',
          locked: false,
          hidden: false,
          type: 'text',
          x: 80,
          y: 120,
          width: 800,
          height: 100,
          rotation: 0,
          scale: 1,
          text: 'A true Miracle serum for skin',
          fontSize: 48,
          fontFamily: 'Archivo Black',
          textFill: { type: 'solid', color: '#0f172a' },
          align: 'left',
          fontWeight: 'bold',
        },
      ],
      1080,
      1080,
    );

    const issues = evaluateMarketingRules({
      documentV44: doc,
      blueprint: bp,
      brandKit: makeBrandKit(),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(issues.some((i) => i.ruleId === 'forbidden-word' && i.severity === 'P0')).toBe(true);
    expect(issues.some((i) => i.ruleId === 'missing-disclaimer' && i.severity === 'P1')).toBe(true);
  });

  test('flags hero-ratio-violation on clean-hero when coverage < 85% and missing-slot-image', () => {
    const cleanHero = getBuiltinFramework('clean-hero')!;
    const subject: Subject = {
      id: 'sub-1',
      name: 'Bottle',
      category: 'goods',
      rawAssetId: 'raw-1',
      cutoutAssetId: 'cut-1',
      cutoutBounds: {
        width: 1000,
        height: 1000,
        alphaBounds: { x: 150, y: 150, width: 700, height: 700 },
      },
      productFacts: {},
      sellingPoints: [],
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
    };

    const doc = makeDoc(
      [
        {
          id: 'n-hero',
          name: 'hero_image',
          locked: false,
          hidden: false,
          type: 'image',
          x: 100,
          y: 100,
          width: 880,
          height: 880,
          rotation: 0,
          scale: 1,
          src: 'data:image/png;base64,iVBORw0KGgo=',
          alt: 'hero',
          fit: 'contain',
          framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
        },
      ],
      1080,
      1080,
    );

    const bindings: SlotBindingMap = {
      hero_image: {
        slot: 'hero_image',
        nodeIds: ['n-hero'],
        paths: [['n-hero']],
        primaryNodeId: 'n-hero',
        primaryPath: ['n-hero'],
        slideIndex: 0,
        slideId: 's1',
      },
    };

    const ratioIssues = evaluateMarketingRules({
      documentV44: doc,
      blueprint: cleanHero,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
      subject,
      slotBindings: bindings,
    });
    expect(ratioIssues.some((i) => i.ruleId === 'hero-ratio-violation' && i.severity === 'P0')).toBe(
      true,
    );

    const missingDoc = makeDoc([], 1080, 1080);
    const missingIssues = evaluateMarketingRules({
      documentV44: missingDoc,
      blueprint: cleanHero,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(missingIssues.some((i) => i.ruleId === 'missing-slot-image' && i.severity === 'P0')).toBe(
      true,
    );
  });

  test('detects suffix currency symbols, prefix ISO codes, and lowercase currency codes', () => {
    const bp = getBuiltinFramework('price-anchor')!;
    const checkCurrency = (text: string, locale: 'en' | 'de' | 'fr' | 'es' | 'ja' | 'ko' | 'zh') =>
      evaluateMarketingRules({
        documentV44: makeDoc(
          [
            {
              id: 'n-price',
              name: 'promo_price',
              locked: false,
              hidden: false,
              type: 'text',
              x: 100,
              y: 200,
              width: 360,
              height: 80,
              rotation: 0,
              scale: 1,
              text,
              fontSize: 40,
              fontFamily: 'Archivo Black',
              textFill: { type: 'solid', color: '#0f172a' },
              align: 'left',
              fontWeight: 'bold',
            },
          ],
          1080,
          1080,
        ),
        blueprint: bp,
        brandKit: makeBrandKit({ defaultDisclaimers: [] }),
        locale,
        ratio: '1:1',
        safeZone: 'none',
      }).filter((i) => i.ruleId === 'currency-locale-mismatch');

    expect(checkCurrency('19,99 $', 'de')).toHaveLength(1);
    expect(checkCurrency('19 €', 'ja')).toHaveLength(1);
    expect(checkCurrency('19€', 'ko')).toHaveLength(1);
    expect(checkCurrency('USD 19.99', 'de')).toHaveLength(1);
    expect(checkCurrency('19.99 usd', 'de')).toHaveLength(1);
    expect(checkCurrency('USD 48', 'de')).toHaveLength(1);
    expect(checkCurrency('79 €', 'de')).toHaveLength(0);
    expect(checkCurrency('USD 48', 'en')).toHaveLength(0);
  });

  test('ignores hyphenated Latin compounds for forbidden-word while catching mixed digit/Latin+CJK terms', () => {
    const bp = getBuiltinFramework('bold-hook-hero')!;
    const checkForbidden = (text: string, forbiddenWords: string[]) =>
      evaluateMarketingRules({
        documentV44: makeDoc(
          [
            {
              id: 'n-head',
              name: 'headline',
              locked: false,
              hidden: false,
              type: 'text',
              x: 80,
              y: 120,
              width: 800,
              height: 100,
              rotation: 0,
              scale: 1,
              text,
              fontSize: 48,
              fontFamily: 'Noto Sans SC',
              textFill: { type: 'solid', color: '#0f172a' },
              align: 'left',
              fontWeight: 'bold',
            },
          ],
          1080,
          1080,
        ),
        blueprint: bp,
        brandKit: makeBrandKit({ forbiddenWords, defaultDisclaimers: [] }),
        locale: 'zh',
        ratio: '1:1',
        safeZone: 'none',
      }).filter((i) => i.ruleId === 'forbidden-word');

    expect(checkForbidden('Clean Caffeine-Free Formula', ['free'])).toHaveLength(0);
    expect(checkForbidden('Get Free Shipping Today', ['free'])).toHaveLength(1);
    expect(checkForbidden('保证100%有效产品', ['100%有效'])).toHaveLength(1);
    expect(checkForbidden('保证100%有效', ['100%'])).toHaveLength(1);
    expect(checkForbidden('这是No.1产品', ['No.1'])).toHaveLength(1);
    expect(checkForbidden('Model No.10 Series', ['No.1'])).toHaveLength(0);
  });

  test('computes fit:contain per-axis alpha coverage for hero-ratio-violation without axis mixing', () => {
    const cleanHero = getBuiltinFramework('clean-hero')!;
    const checkHero = (
      slideW: number,
      slideH: number,
      ratio: '1:1' | '9:16',
      nodeW: number,
      nodeH: number,
      alphaW: number,
      alphaH: number,
    ) =>
      evaluateMarketingRules({
        documentV44: makeDoc(
          [
            {
              id: 'n-hero',
              name: 'hero_image',
              locked: false,
              hidden: false,
              type: 'image',
              x: 0,
              y: 0,
              width: nodeW,
              height: nodeH,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'hero',
              fit: 'contain',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
          ],
          slideW,
          slideH,
        ),
        blueprint: cleanHero,
        brandKit: makeBrandKit({ defaultDisclaimers: [] }),
        locale: 'en',
        ratio,
        safeZone: 'none',
        subject: {
          id: 'sub-axis',
          name: 'Slim',
          category: 'goods',
          rawAssetId: 'raw-1',
          cutoutBounds: {
            width: 1000,
            height: 1000,
            alphaBounds: { x: 0, y: 0, width: alphaW, height: alphaH },
          },
          productFacts: {},
          sellingPoints: [],
          createdAt: '2026-12-06T00:00:00.000Z',
          updatedAt: '2026-12-06T00:00:00.000Z',
        },
      }).filter((i) => i.ruleId === 'hero-ratio-violation' && i.severity === 'P0');

    expect(checkHero(1080, 1920, '9:16', 1080, 1080, 100, 950)).toHaveLength(1);
    expect(checkHero(1080, 1080, '1:1', 1080, 400, 900, 900)).toHaveLength(1);
    expect(checkHero(1080, 1080, '1:1', 1000, 1000, 920, 920)).toHaveLength(0);
  });

  test('flags missing or empty required text slots as P0 empty-text and scopes multi-slide bindings to owning slide', () => {
    const bp = getBuiltinFramework('us-vs-them')!;
    const emptyTextIssues = evaluateMarketingRules({
      documentV44: makeDoc(
        [
          {
            id: 'n-head',
            name: 'headline',
            locked: false,
            hidden: false,
            type: 'text',
            x: 80,
            y: 80,
            width: 800,
            height: 80,
            rotation: 0,
            scale: 1,
            text: '   ',
            fontSize: 40,
            fontFamily: 'Noto Sans SC',
            textFill: { type: 'solid', color: '#0f172a' },
            align: 'left',
            fontWeight: 'bold',
          },
        ],
        1080,
        1080,
      ),
      blueprint: bp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(
      emptyTextIssues.some(
        (i) => i.ruleId === 'empty-text' && i.severity === 'P0' && i.slotId === 'headline',
      ),
    ).toBe(true);

    const seriesBp = getBuiltinFramework('clean-hero')!;
    const multiSlideDoc: FreeformDocument = {
      documentVersion: FREEFORM_DOCUMENT_VERSION,
      activeSlideId: 's1',
      slides: [
        {
          id: 's1',
          name: 'Slide 1',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-hero',
              name: 'hero_image',
              locked: false,
              hidden: false,
              type: 'image',
              x: 40,
              y: 40,
              width: 1000,
              height: 1000,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'hero',
              fit: 'contain',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
          ],
        },
        {
          id: 's2',
          name: 'Slide 2',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [],
        },
      ],
    };
    const multiSlideBindings: SlotBindingMap = {
      hero_image: {
        slot: 'hero_image',
        nodeIds: ['n-hero'],
        paths: [['n-hero']],
        primaryNodeId: 'n-hero',
        primaryPath: ['n-hero'],
        slideIndex: 0,
        slideId: 's1',
      },
    };
    const multiSlideIssues = evaluateMarketingRules({
      documentV44: multiSlideDoc,
      blueprint: seriesBp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
      slotBindings: multiSlideBindings,
    });
    expect(multiSlideIssues.some((i) => i.ruleId === 'missing-slot-image')).toBe(false);
  });

  test('skips data-ratio-rule-excluded required text and image slots when supportedRatios is unset, while enforcing them on active ratios', () => {
    const bp = {
      ...getBuiltinFramework('bold-hook-hero')!,
      id: 'ratio-rule-test-bp',
      supportedRatios: ['1:1', '9:16'] as ('1:1' | '9:16')[],
      html: `<!doctype html><html><body>
        <div data-slot="headline" data-slot-extras='{"role":"headline","required":true}'>Headline</div>
        <div data-slot="ratio_only_1_1" data-ratio-rule="only:1:1" data-slot-extras='{"role":"body","required":true}'>Only 1:1</div>
        <img data-slot="ratio_only_1_1_img" data-ratio-rule='only:1:1' data-slot-extras='{"role":"hero-image","required":true}' />
        <div data-slot='hide_9_16_note' data-ratio-rule='hide:9:16' data-slot-extras='{"role":"body","required":true}'>Hidden 9:16</div>
        <img data-slot="hide_9_16_img" data-ratio-rule="hide:9:16" data-slot-extras='{"role":"logo","required":true}' />
        <div data-slot="bad_rule_note" data-ratio-rule="foo:1:1" data-slot-extras='{"role":"body","required":true}'>Bad Rule</div>
      </body></html>`,
      slots: [
        { id: 'headline', kind: 'text' as const, role: 'headline' as const, required: true },
        { id: 'ratio_only_1_1', kind: 'text' as const, role: 'body' as const, required: true },
        { id: 'ratio_only_1_1_img', kind: 'image' as const, role: 'hero-image' as const, required: true },
        { id: 'hide_9_16_note', kind: 'text' as const, role: 'body' as const, required: true },
        { id: 'hide_9_16_img', kind: 'image' as const, role: 'logo' as const, required: true },
        { id: 'bad_rule_note', kind: 'text' as const, role: 'body' as const, required: true },
      ],
    };

    const docWithHeadlineOnly = (width: number, height: number) =>
      makeDoc(
        [
          {
            id: 'n-head',
            name: 'headline',
            locked: false,
            hidden: false,
            type: 'text',
            x: 80,
            y: 80,
            width: 800,
            height: 100,
            rotation: 0,
            scale: 1,
            text: 'Active Headline',
            fontSize: 48,
            fontFamily: 'Archivo Black',
            textFill: { type: 'solid', color: '#0f172a' },
            align: 'left',
            fontWeight: 'bold',
          },
        ],
        width,
        height,
      );

    const issues916 = evaluateMarketingRules({
      documentV44: docWithHeadlineOnly(1080, 1920),
      blueprint: bp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '9:16',
      safeZone: 'none',
    });

    const excludedSlotIds = new Set([
      'ratio_only_1_1',
      'ratio_only_1_1_img',
      'hide_9_16_note',
      'hide_9_16_img',
    ]);
    expect(
      issues916.filter(
        (i) =>
          (i.ruleId === 'empty-text' || i.ruleId === 'missing-slot-image') &&
          i.slotId !== null &&
          excludedSlotIds.has(i.slotId),
      ),
    ).toEqual([]);
    expect(
      issues916.some(
        (i) => i.ruleId === 'empty-text' && i.severity === 'P0' && i.slotId === 'bad_rule_note',
      ),
    ).toBe(true);

    const issues11 = evaluateMarketingRules({
      documentV44: docWithHeadlineOnly(1080, 1080),
      blueprint: bp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(
      issues11.some(
        (i) => i.ruleId === 'empty-text' && i.severity === 'P0' && i.slotId === 'ratio_only_1_1',
      ),
    ).toBe(true);
    expect(
      issues11.some(
        (i) =>
          i.ruleId === 'missing-slot-image' &&
          i.severity === 'P0' &&
          i.slotId === 'ratio_only_1_1_img',
      ),
    ).toBe(true);
    expect(
      issues11.some(
        (i) => i.ruleId === 'empty-text' && i.severity === 'P0' && i.slotId === 'hide_9_16_note',
      ),
    ).toBe(true);
    expect(
      issues11.some(
        (i) =>
          i.ruleId === 'missing-slot-image' &&
          i.severity === 'P0' &&
          i.slotId === 'hide_9_16_img',
      ),
    ).toBe(true);
  });

  test('Tier 5 hardening: multi-slide hero/disclaimer scoping, logo_text non-image guard, and fit:cover cutout math', () => {
    const cleanHero = getBuiltinFramework('clean-hero')!;
    const multiSlideHeroDoc: FreeformDocument = {
      documentVersion: FREEFORM_DOCUMENT_VERSION,
      activeSlideId: 's1',
      slides: [
        {
          id: 's1',
          name: 'Slide 1',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-hero',
              name: 'hero_image',
              locked: false,
              hidden: false,
              type: 'image',
              x: 40,
              y: 40,
              width: 1000,
              height: 1000,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'hero',
              fit: 'contain',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
          ],
        },
        {
          id: 's2',
          name: 'Slide 2',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-logo',
              name: 'brand_logo',
              locked: false,
              hidden: false,
              type: 'image',
              x: 40,
              y: 40,
              width: 120,
              height: 120,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'logo',
              fit: 'contain',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
          ],
        },
      ],
    };
    const heroSlideBindings: SlotBindingMap = {
      hero_image: {
        slot: 'hero_image',
        nodeIds: ['n-hero'],
        paths: [['n-hero']],
        primaryNodeId: 'n-hero',
        primaryPath: ['n-hero'],
        slideIndex: 0,
        slideId: 's1',
      },
    };
    const multiHeroIssues = evaluateMarketingRules({
      documentV44: multiSlideHeroDoc,
      blueprint: cleanHero,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
      slotBindings: heroSlideBindings,
    });
    expect(multiHeroIssues.some((i) => i.ruleId === 'hero-ratio-violation')).toBe(false);

    const logoTextBp = {
      ...getBuiltinFramework('bold-hook-hero')!,
      slots: [
        ...getBuiltinFramework('bold-hook-hero')!.slots,
        { id: 'logo_text', kind: 'text' as const, role: 'logo' as const, required: true },
        { id: 'disclaimer', kind: 'text' as const, role: 'disclaimer' as const, required: true },
      ],
    };
    const multiDisclaimerDoc: FreeformDocument = {
      documentVersion: FREEFORM_DOCUMENT_VERSION,
      activeSlideId: 's1',
      slides: [
        {
          id: 's1',
          name: 'Slide 1',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-logo-txt',
              name: 'logo_text',
              locked: false,
              hidden: false,
              type: 'text',
              x: 60,
              y: 60,
              width: 300,
              height: 60,
              rotation: 0,
              scale: 1,
              text: 'SEED STUDIO',
              fontSize: 32,
              fontFamily: 'Archivo Black',
              textFill: { type: 'solid', color: '#0f172a' },
              align: 'left',
              fontWeight: 'bold',
            },
          ],
        },
        {
          id: 's2',
          name: 'Slide 2',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-disc',
              name: 'disclaimer',
              locked: false,
              hidden: false,
              type: 'text',
              x: 60,
              y: 960,
              width: 800,
              height: 60,
              rotation: 0,
              scale: 1,
              text: 'Individual results may vary.',
              fontSize: 18,
              fontFamily: 'Noto Sans SC',
              textFill: { type: 'solid', color: '#475569' },
              align: 'left',
              fontWeight: 'normal',
            },
          ],
        },
      ],
    };
    const disclaimerAndLogoIssues = evaluateMarketingRules({
      documentV44: multiDisclaimerDoc,
      blueprint: logoTextBp,
      brandKit: makeBrandKit({ defaultDisclaimers: ['Individual results may vary.'] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
      slotBindings: {
        logo_text: {
          slot: 'logo_text',
          nodeIds: ['n-logo-txt'],
          paths: [['n-logo-txt']],
          primaryNodeId: 'n-logo-txt',
          primaryPath: ['n-logo-txt'],
          slideIndex: 0,
          slideId: 's1',
        },
        disclaimer: {
          slot: 'disclaimer',
          nodeIds: ['n-disc'],
          paths: [['n-disc']],
          primaryNodeId: 'n-disc',
          primaryPath: ['n-disc'],
          slideIndex: 1,
          slideId: 's2',
        },
      },
    });
    expect(
      disclaimerAndLogoIssues.some(
        (i) => i.ruleId === 'missing-slot-image' && i.slotId === 'logo_text',
      ),
    ).toBe(false);
    expect(
      disclaimerAndLogoIssues.some((i) => i.ruleId === 'missing-disclaimer'),
    ).toBe(false);

    const coverDoc = makeDoc(
      [
        {
          id: 'n-hero',
          name: 'hero_image',
          locked: false,
          hidden: false,
          type: 'image',
          x: 400,
          y: 60,
          width: 1000,
          height: 960,
          rotation: 0,
          scale: 1,
          src: 'data:image/png;base64,iVBORw0KGgo=',
          alt: 'hero',
          fit: 'cover',
          framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
        },
      ],
      1920,
      1080,
    );
    const coverIssues = evaluateMarketingRules({
      documentV44: coverDoc,
      blueprint: cleanHero,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '16:9',
      safeZone: 'none',
      subject: {
        id: 'sub-cover',
        name: 'Tall',
        category: 'goods',
        rawAssetId: 'raw-1',
        cutoutBounds: {
          width: 1000,
          height: 2000,
          alphaBounds: { x: 100, y: 200, width: 800, height: 1600 },
        },
        productFacts: {},
        sellingPoints: [],
        createdAt: '2026-12-06T00:00:00.000Z',
        updatedAt: '2026-12-06T00:00:00.000Z',
      },
    });
    expect(coverIssues.some((i) => i.ruleId === 'hero-ratio-violation')).toBe(false);
  });

  test('Tier 5 iteration 2: multi-slide document without slotBindings checks required image & text slots across all slides without false positives', () => {
    const cleanHero = getBuiltinFramework('clean-hero')!;
    const multiSlideCleanHero: FreeformDocument = {
      documentVersion: FREEFORM_DOCUMENT_VERSION,
      activeSlideId: 's1',
      slides: [
        {
          id: 's1',
          name: 'Slide 1',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-hero',
              name: '__slot:hero_image',
              locked: false,
              hidden: false,
              type: 'image',
              x: 40,
              y: 40,
              width: 1000,
              height: 1000,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'hero',
              fit: 'contain',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
          ],
        },
        {
          id: 's2',
          name: 'Slide 2',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [],
        },
      ],
    };

    const cleanHeroIssues = evaluateMarketingRules({
      documentV44: multiSlideCleanHero,
      blueprint: cleanHero,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(cleanHeroIssues.some((i) => i.ruleId === 'missing-slot-image')).toBe(false);

    const boldBp = getBuiltinFramework('bold-hook-hero')!;
    const multiSlideBold: FreeformDocument = {
      documentVersion: FREEFORM_DOCUMENT_VERSION,
      activeSlideId: 's1',
      slides: [
        {
          id: 's1',
          name: 'Slide 1',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-bg',
              name: 'scene_bg',
              locked: false,
              hidden: false,
              type: 'image',
              x: 0,
              y: 0,
              width: 1080,
              height: 1080,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'bg',
              fit: 'cover',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
            {
              id: 'n-hero',
              name: 'hero_image',
              locked: false,
              hidden: false,
              type: 'image',
              x: 100,
              y: 100,
              width: 400,
              height: 400,
              rotation: 0,
              scale: 1,
              src: 'data:image/png;base64,iVBORw0KGgo=',
              alt: 'hero',
              fit: 'contain',
              framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
            },
            {
              id: 'n-head',
              name: '__slot:headline',
              locked: false,
              hidden: false,
              type: 'text',
              x: 60,
              y: 60,
              width: 900,
              height: 100,
              rotation: 0,
              scale: 1,
              text: 'Strong Hook Headline',
              fontSize: 48,
              fontFamily: 'Archivo Black',
              textFill: { type: 'solid', color: '#0f172a' },
              align: 'left',
              fontWeight: 'bold',
            },
          ],
        },
        {
          id: 's2',
          name: 'Slide 2',
          width: 1080,
          height: 1080,
          background: { type: 'solid', color: '#ffffff' },
          nodes: [
            {
              id: 'n-cta',
              name: 'cta',
              locked: false,
              hidden: false,
              type: 'text',
              x: 60,
              y: 800,
              width: 400,
              height: 80,
              rotation: 0,
              scale: 1,
              text: 'Shop Now',
              fontSize: 32,
              fontFamily: 'Archivo Black',
              textFill: { type: 'solid', color: '#0f172a' },
              align: 'center',
              fontWeight: 'bold',
            },
          ],
        },
      ],
    };

    const boldIssues = evaluateMarketingRules({
      documentV44: multiSlideBold,
      blueprint: boldBp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    });
    expect(boldIssues.some((i) => i.ruleId === 'missing-slot-image')).toBe(false);
    expect(boldIssues.some((i) => i.ruleId === 'empty-text')).toBe(false);
  });

  test('flags ad-policy-risk P1 on before-after skin/health framing and absolute medical claims', () => {
    const beforeAfterBp = getBuiltinFramework('before-after')!;
    const boldBp = getBuiltinFramework('bold-hook-hero')!;

    const skinBeforeAfterIssues = evaluateMarketingRules({
      documentV44: makeDoc(
        [
          {
            id: 'n-h',
            name: 'headline',
            locked: false,
            hidden: false,
            type: 'text',
            x: 80,
            y: 80,
            width: 800,
            height: 100,
            rotation: 0,
            scale: 1,
            text: 'Clear Acne & Smooth Skin in 7 Days',
            fontSize: 48,
            fontFamily: 'Archivo Black',
            textFill: { type: 'solid', color: '#0f172a' },
            align: 'left',
            fontWeight: 'bold',
          },
        ],
        1080,
        1080,
      ),
      blueprint: beforeAfterBp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    }).filter((i) => i.ruleId === 'ad-policy-risk');
    expect(skinBeforeAfterIssues).toHaveLength(1);
    expect(skinBeforeAfterIssues[0]?.severity).toBe('P1');

    const safePostureIssues = evaluateMarketingRules({
      documentV44: makeDoc(
        [
          {
            id: 'n-h',
            name: 'headline',
            locked: false,
            hidden: false,
            type: 'text',
            x: 80,
            y: 80,
            width: 800,
            height: 100,
            rotation: 0,
            scale: 1,
            text: 'Align Your Desk Posture Fast',
            fontSize: 48,
            fontFamily: 'Archivo Black',
            textFill: { type: 'solid', color: '#0f172a' },
            align: 'left',
            fontWeight: 'bold',
          },
        ],
        1080,
        1080,
      ),
      blueprint: beforeAfterBp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'en',
      ratio: '1:1',
      safeZone: 'none',
    }).filter((i) => i.ruleId === 'ad-policy-risk');
    expect(safePostureIssues).toHaveLength(0);

    const claimIssues = evaluateMarketingRules({
      documentV44: makeDoc(
        [
          {
            id: 'n-claim',
            name: 'headline',
            locked: false,
            hidden: false,
            type: 'text',
            x: 80,
            y: 80,
            width: 800,
            height: 100,
            rotation: 0,
            scale: 1,
            text: '7 天根治暗沉 · 100% guaranteed results',
            fontSize: 48,
            fontFamily: 'Archivo Black',
            textFill: { type: 'solid', color: '#0f172a' },
            align: 'left',
            fontWeight: 'bold',
          },
        ],
        1080,
        1080,
      ),
      blueprint: boldBp,
      brandKit: makeBrandKit({ defaultDisclaimers: [] }),
      locale: 'zh',
      ratio: '1:1',
      safeZone: 'none',
    }).filter((i) => i.ruleId === 'ad-policy-risk');
    expect(claimIssues).toHaveLength(1);
    expect(claimIssues[0]?.severity).toBe('P1');
  });
});
