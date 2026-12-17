import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, test } from 'vitest';
import { FREEFORM_DOCUMENT_VERSION, walkScene } from '@seedstudio/canvas-engine';
import { closeSharedBrowser } from '@seedstudio/canvas-engine/render-node';
import {
  BUILTIN_FRAMEWORKS,
  RATIO_DIMENSIONS,
  RATIO_IDS,
  compileTemplateVariant,
  getBuiltinFramework,
  inspectHtmlTemplate,
  type BrandKit,
  type CompileAssetInput,
  type Subject,
  type TemplateBlueprint,
} from '../index.js';

afterAll(async () => {
  await closeSharedBrowser();
});

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

const TEST_BRAND_KIT: BrandKit = {
  id: 'bk-render-test',
  name: 'SeedStudio Test Brand',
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

const PRODUCT_IMG = svgDataUri(
  '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">' +
    '<rect x="120" y="100" width="560" height="600" rx="48" fill="#1d4ed8" />' +
    '<circle cx="400" cy="400" r="140" fill="#38bdf8" />' +
    '</svg>',
);

const SCENE_IMG = svgDataUri(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">' +
    '<rect width="1080" height="1080" fill="#0f172a" />' +
    '<circle cx="780" cy="300" r="240" fill="#1e40af" />' +
    '</svg>',
);

const ASSETS: Readonly<Record<string, CompileAssetInput>> = {
  hero_image: { src: PRODUCT_IMG },
  us_image: { src: PRODUCT_IMG },
  them_image: { src: PRODUCT_IMG },
  before_image: { src: SCENE_IMG },
  after_image: { src: SCENE_IMG },
  scene_bg: { src: SCENE_IMG },
  step_1_image: { src: SCENE_IMG },
  step_2_image: { src: SCENE_IMG },
  step_3_image: { src: SCENE_IMG },
  box_img_1: { src: PRODUCT_IMG },
  box_img_2: { src: PRODUCT_IMG },
  box_img_3: { src: PRODUCT_IMG },
  box_img_4: { src: PRODUCT_IMG },
};

const DEFAULT_SLOTS: Readonly<Record<string, string>> = {
  badge: 'BEST SELLER',
  verified_badge: 'VERIFIED REVIEW',
  note_tag: 'CREATOR NOTE',
  guarantee_badge: '2-YEAR WARRANTY',
  count_badge: '4 ITEMS',
  discount_badge: 'SAVE 38%',
  headline: 'Pure Acoustic Clarity Anywhere',
  subheadline: 'Engineered for all-day focus and comfort',
  quote: '"Best daily upgrade I made all year."',
  author: 'Alex M. — Portland',
  body: 'Compact aluminum build that lasts 36 hours on a single charge.',
  us_label: 'Lumina Pro',
  them_label: 'Standard',
  us_point_1: '36-hour battery',
  us_point_2: 'IPX7 waterproof',
  us_point_3: '2-year warranty',
  them_point_1: '8-hour battery',
  them_point_2: 'Splash prone',
  them_point_3: '90-day coverage',
  before_label: 'BEFORE',
  after_label: 'AFTER',
  callout_1: 'Featherlight 180g',
  callout_2: 'Fast USB-C charge',
  callout_3: 'Waterproof seal',
  callout_4: '2-year support',
  original_price: '$129',
  promo_price: '$79',
  item_1: 'Main Unit',
  item_2: 'Travel Case',
  item_3: 'Filter Pack',
  item_4: 'USB-C Cable',
  bundle_price: '$89',
  compare_value: '$139 Value',
  reason_1: '✓ Sets up in 30 seconds',
  reason_2: '✓ Crisp daylight LED',
  reason_3: '✓ Packs flat anywhere',
  reason_4: '✓ Silent aluminum body',
  stat_number: '94%',
  stat_label: 'Users noticed deeper comfort in 7 days',
  spec_1_label: 'Dimensions',
  spec_1_value: '142 x 68 x 22 mm',
  spec_2_label: 'Weight',
  spec_2_value: '185 g',
  spec_3_label: 'Battery',
  spec_3_value: '36 Hours USB-C',
  spec_4_label: 'Protection',
  spec_4_value: 'IPX7 Rated',
  spec_5_label: 'Warranty',
  spec_5_value: '2 Years Included',
  step_1_title: 'Fill & Seal',
  step_1_desc: 'Add cold water to the inner line.',
  step_2_title: 'Press Start',
  step_2_desc: 'Hold for 2 seconds to begin.',
  step_3_title: 'Pour & Enjoy',
  step_3_desc: 'Rinse the filter in seconds.',
  box_label_1: 'Main Unit',
  box_qty_1: 'x1',
  box_label_2: 'Hard Case',
  box_qty_2: 'x1',
  box_label_3: 'Filters',
  box_qty_3: 'x2',
  box_label_4: 'USB-C Cable',
  box_qty_4: 'x1',
  pillar_1_title: '30-Day Trial',
  pillar_1_desc: 'Free return shipping guaranteed.',
  pillar_2_title: '2-Year Warranty',
  pillar_2_desc: 'Instant unit replacement.',
  pillar_3_title: 'Lab Certified',
  pillar_3_desc: 'Tested for food-grade safety.',
  cta: 'Shop Now',
};

const ENGINE_P0_KINDS = new Set([
  'text-overflow',
  'text-overlap',
  'covered-text',
  'off-page',
  'sample-text',
  'empty-text',
  'image-failed',
  'data-clipped',
]);

describe('Chromium multi-ratio compiler & all 64 framework combinations', () => {
  for (const fw of BUILTIN_FRAMEWORKS) {
    test(`compiles & reflows ${fw.id} cleanly across all 4 ratios (1:1, 4:5, 9:16, 16:9)`, async () => {
      for (const ratio of RATIO_IDS) {
        const result = await compileTemplateVariant({
          blueprint: fw,
          ratio,
          locale: 'en',
          brandKit: TEST_BRAND_KIT,
          slots: DEFAULT_SLOTS,
          assets: ASSETS,
          autoFix: true,
        });

        expect(result.documentV44.documentVersion).toBe(FREEFORM_DOCUMENT_VERSION);
        const slide = result.documentV44.slides[0];
        expect(slide).toBeDefined();
        expect(slide?.width).toBe(RATIO_DIMENSIONS[ratio].width);
        expect(slide?.height).toBe(RATIO_DIMENSIONS[ratio].height);
        expect(result.dropped).toEqual([]);

        const p0EngineIssues = result.checkResult.issues.filter((issue) =>
          ENGINE_P0_KINDS.has(issue.kind),
        );
        expect(
          p0EngineIssues,
          `${fw.id} @ ${ratio} had P0 engine issues: ${JSON.stringify(p0EngineIssues)}`,
        ).toEqual([]);
      }
    }, 120_000);
  }

  test('scopes subject cutout fallback strictly to hero_image/us_image and never leaks into them_image', async () => {
    const usVsThem = getBuiltinFramework('us-vs-them')!;
    const subject: Subject = {
      id: 'sub-cutout-scope',
      title: 'Lumina Serum',
      rawAssetIds: ['raw-1'],
      cutoutAssetIds: ['us_cutout_ref'],
      createdAt: 1733500000000,
      updatedAt: 1733500000000,
    };

    const result = await compileTemplateVariant({
      blueprint: usVsThem,
      ratio: '1:1',
      locale: 'en',
      brandKit: TEST_BRAND_KIT,
      subject,
      slots: DEFAULT_SLOTS,
      assets: { us_cutout_ref: { src: PRODUCT_IMG } },
      autoFix: true,
    });

    const imageNodes: Array<{ name: string; src: string; hidden: boolean }> = [];
    for (const slide of result.documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (node.type === 'image') {
          imageNodes.push({ name: node.name, src: node.src, hidden: node.hidden });
        }
      });
    }
    const usNode = imageNodes.find((n) => n.name === 'us_image');
    const themNode = imageNodes.find((n) => n.name === 'them_image');
    expect(usNode).toBeDefined();
    expect(usNode?.src).toBe(PRODUCT_IMG);
    expect(themNode?.hidden ?? true).toBe(true);
  }, 60_000);

  test('detects omitted required text slots as sample-text without false positives on matching caller copy', async () => {
    const usVsThem = getBuiltinFramework('us-vs-them')!;
    const { headline: _omitted, ...slotsWithoutHeadline } = DEFAULT_SLOTS;

    const omittedResult = await compileTemplateVariant({
      blueprint: usVsThem,
      ratio: '1:1',
      locale: 'en',
      brandKit: TEST_BRAND_KIT,
      slots: slotsWithoutHeadline,
      assets: ASSETS,
      autoFix: false,
    });
    expect(
      omittedResult.checkResult.issues.some(
        (issue) => issue.kind === 'sample-text' && issue.node === 'headline',
      ),
    ).toBe(true);

    const explicitCopyResult = await compileTemplateVariant({
      blueprint: usVsThem,
      ratio: '1:1',
      locale: 'en',
      brandKit: TEST_BRAND_KIT,
      slots: { ...DEFAULT_SLOTS, headline: 'Why Switch Today' },
      assets: ASSETS,
      autoFix: false,
    });
    expect(
      explicitCopyResult.checkResult.issues.some((issue) => issue.kind === 'sample-text'),
    ).toBe(false);
  }, 60_000);

  test('normalizes space and pipe delimiters in data-ratio-rule before Chromium slotPrePass', async () => {
    const customBp: TemplateBlueprint = {
      id: 'ratio-rule-normalize-test',
      name: 'Ratio Rule Normalize',
      mode: 'matrix',
      category: 'custom',
      description: 'Test ratio rule normalization',
      styles: [],
      supportedRatios: ['1:1', '4:5', '9:16', '16:9'],
      safeZoneDefault: 'none',
      strictHeroRatio: false,
      approvedColourPairs: [],
      decorationNames: [],
      templateNodeNames: [],
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
      html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #ffffff; font-family: sans-serif; }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 24px; }
    .box { font-size: 40px; color: #0f172a; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div class="box" data-slot="always_on" data-slot-extras='{"role":"headline","required":true}'>Main</div>
    <div class="box" data-slot="space_only" data-ratio-rule="only:1:1 4:5" data-slot-extras='{"role":"body"}'>UNREPLACED_SPACE</div>
    <div class="box" data-slot="pipe_exclude" data-ratio-rule="exclude:9:16|16:9" data-slot-extras='{"role":"body"}'>UNREPLACED_PIPE</div>
  </div>
</body>
</html>`,
      slots: [
        { id: 'always_on', kind: 'text', role: 'headline', required: true },
        { id: 'space_only', kind: 'text', role: 'body', required: false },
        { id: 'pipe_exclude', kind: 'text', role: 'body', required: false },
      ],
    };

    const result = await compileTemplateVariant({
      blueprint: customBp,
      ratio: '9:16',
      locale: 'en',
      brandKit: TEST_BRAND_KIT,
      slots: {
        always_on: 'Main Title',
        space_only: 'Caller Copy',
        pipe_exclude: 'Excluded Copy',
      },
      assets: {},
      autoFix: true,
    });

    const allTexts: string[] = [];
    for (const slide of result.documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (node.type === 'text' && !node.hidden) {
          allTexts.push(node.text);
        }
      });
    }
    expect(allTexts).toEqual(['Main Title']);
    expect(result.notes.some((n) => n.message.includes('非法比例'))).toBe(false);

    const skillPath = path.resolve(
      path.dirname(fileURLToPath(import.meta.url)),
      '../../SKILL.md',
    );
    const skillMd = readFileSync(skillPath, 'utf8');
    expect(skillMd).toContain('only:9:16,4:5');
    expect(skillMd).toContain('#c2410c');
    expect(skillMd).not.toContain('#f97316');
  }, 60_000);

  test('sanitizes schema-invalid data-slot-extras fields and warns in notes without NaN/false drops', async () => {
    const customBp: TemplateBlueprint = {
      id: 'invalid-extras-sanitize-test',
      name: 'Invalid Extras Sanitize',
      mode: 'matrix',
      category: 'custom',
      description: 'Test slot extras sanitization against SlotExtrasSchema',
      styles: [],
      supportedRatios: ['1:1'],
      safeZoneDefault: 'none',
      strictHeroRatio: false,
      approvedColourPairs: [],
      decorationNames: [],
      templateNodeNames: [],
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
      html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #ffffff; font-family: sans-serif; }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 28px; }
    .line { width: 700px; height: 100px; font-size: 36px; line-height: 1.3; color: #0f172a; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div class="line" data-slot="bad_types" data-slot-extras='{"minFontScale":"oops","maxLines":"two","overflow":"bogus"}'>Placeholder 1</div>
    <div class="line" data-slot="zero_lines" data-slot-extras='{"maxLines":0}'>Placeholder 2</div>
  </div>
</body>
</html>`,
      slots: [
        { id: 'bad_types', kind: 'text', role: 'headline', required: true },
        { id: 'zero_lines', kind: 'text', role: 'subheadline', required: true },
      ],
    };

    const result = await compileTemplateVariant({
      blueprint: customBp,
      ratio: '1:1',
      locale: 'en',
      brandKit: TEST_BRAND_KIT,
      slots: {
        bad_types: 'Short Valid Copy',
        zero_lines: 'Short Headline',
      },
      assets: {},
      autoFix: true,
    });

    expect(result.dropped).toEqual([]);
    const textNodes: Array<{ name: string; fontSize: number; text: string }> = [];
    for (const slide of result.documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (node.type === 'text' && !node.hidden) {
          textNodes.push({ name: node.name, fontSize: node.fontSize, text: node.text });
        }
      });
    }
    const badTypesNode = textNodes.find((n) => n.name === 'bad_types');
    const zeroLinesNode = textNodes.find((n) => n.name === 'zero_lines');
    expect(badTypesNode?.text).toBe('Short Valid Copy');
    expect(Number.isFinite(badTypesNode?.fontSize)).toBe(true);
    expect(badTypesNode?.fontSize).toBeGreaterThanOrEqual(30);
    expect(badTypesNode?.fontSize).toBeLessThanOrEqual(36);
    expect(zeroLinesNode?.text).toBe('Short Headline');
    expect(Number.isFinite(zeroLinesNode?.fontSize)).toBe(true);
    expect(zeroLinesNode?.fontSize).toBeGreaterThanOrEqual(30);
    expect(zeroLinesNode?.fontSize).toBeLessThanOrEqual(36);
    expect(result.slotBindings.bad_types?.extras).toEqual({});
    expect(result.slotBindings.zero_lines?.extras).toEqual({});
    expect(
      result.notes.some((n) => n.target === 'bad_types' && n.message.includes('minFontScale')),
    ).toBe(true);
    expect(
      result.notes.some((n) => n.target === 'bad_types' && n.message.includes('maxLines')),
    ).toBe(true);
    expect(
      result.notes.some((n) => n.target === 'bad_types' && n.message.includes('overflow')),
    ).toBe(true);
    expect(
      result.notes.some((n) => n.target === 'zero_lines' && n.message.includes('maxLines')),
    ).toBe(true);
  }, 60_000);

  test('preserves built-in inline data:image/svg+xml src on required img slots when no asset override is provided', async () => {
    const svgRefBp: TemplateBlueprint = {
      id: 'svg-ref-preserve-test',
      name: 'SVG Ref Preserve',
      mode: 'matrix',
      category: 'custom',
      description: 'Preserve inline SVG data URI on required img when no asset override is passed',
      styles: [],
      supportedRatios: ['1:1'],
      safeZoneDefault: 'none',
      strictHeroRatio: false,
      approvedColourPairs: [],
      decorationNames: [],
      templateNodeNames: [],
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
      html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #ffffff; }
    .stage { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
    img { width: 400px; height: 400px; object-fit: contain; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true}' width="400" height="400" alt="Inline SVG" src="${PRODUCT_IMG}" />
  </div>
</body>
</html>`,
      slots: [{ id: 'hero_image', kind: 'image', role: 'hero-image', required: true }],
    };

    const result = await compileTemplateVariant({
      blueprint: svgRefBp,
      ratio: '1:1',
      locale: 'en',
      brandKit: TEST_BRAND_KIT,
      slots: {},
      assets: {},
      autoFix: true,
    });

    const heroNodes: string[] = [];
    for (const slide of result.documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (node.type === 'image' && node.name === 'hero_image') {
          heroNodes.push(node.src);
        }
      });
    }
    expect(heroNodes).toEqual([PRODUCT_IMG]);
  }, 60_000);

  test('inspectHtmlTemplate preserves kind=image for empty-src img badge slot with data-ratio-rule', async () => {
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #0f172a; color: #f8fafc; font-family: sans-serif; }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 24px; }
    img { width: 120px; height: 120px; object-fit: contain; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <h1 data-slot="headline" data-slot-extras='{"role":"headline","required":true}'>Headline</h1>
    <img data-slot="ratio_only_1_1_img" data-ratio-rule="only:1:1" data-slot-extras='{"role":"badge","required":true}' src="" />
    <p data-slot="ratio_only_1_1_txt" data-ratio-rule="only:1:1" data-slot-extras='{"role":"body","required":true}'>Square Note</p>
  </div>
</body>
</html>`;

    const inspected = await inspectHtmlTemplate(html, ['1:1', '9:16']);
    const imgSlot = inspected.slots.find((s) => s.id === 'ratio_only_1_1_img');
    expect(imgSlot).toBeDefined();
    expect(imgSlot?.kind).toBe('image');
    expect(imgSlot?.role).toBe('badge');
    expect(imgSlot?.required).toBe(true);
    expect(imgSlot?.supportedRatios).toEqual(['1:1']);

    const txtSlot = inspected.slots.find((s) => s.id === 'ratio_only_1_1_txt');
    expect(txtSlot).toBeDefined();
    expect(txtSlot?.kind).toBe('text');
    expect(txtSlot?.supportedRatios).toEqual(['1:1']);
  }, 60_000);

  test('inspectHtmlTemplate classifies non-img text elements with image/img in slot id as kind=text and role=body', async () => {
    const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #0f172a; color: #f8fafc; font-family: sans-serif; }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 24px; }
    .cap { font-size: 28px; color: #f8fafc; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div class="cap" data-slot="image_caption" data-slot-extras='{"role":"body","required":true}'>Product shot above</div>
    <div class="cap" data-slot="img_note">Side note</div>
  </div>
</body>
</html>`;

    const inspected = await inspectHtmlTemplate(html, ['1:1']);
    const captionSlot = inspected.slots.find((s) => s.id === 'image_caption');
    expect(captionSlot?.kind).toBe('text');
    expect(captionSlot?.role).toBe('body');
    expect(captionSlot?.required).toBe(true);

    const noteSlot = inspected.slots.find((s) => s.id === 'img_note');
    expect(noteSlot?.kind).toBe('text');
    expect(noteSlot?.role).toBe('body');
  }, 60_000);

  test('Tier 5 hardening: blocks CSS/HTML font injection, prototype keys, toString slot crash, title="a > b", and inspectHtmlTemplate ratio/extras edge cases', async () => {
    const evilBrand: BrandKit = {
      ...TEST_BRAND_KIT,
      typography: {
        headingFont: 'EvilFont</style><div data-slot="injected">HACKED</div><style> $& $$',
        bodyFont: 'Noto Sans SC; } body { display: none',
      },
    };

    const adversarialBp: TemplateBlueprint = {
      id: 'tier5-adversarial-bp',
      name: 'Tier 5 Adversarial',
      mode: 'matrix',
      category: 'custom',
      description: 'Tier 5 compiler adversarial test',
      styles: [],
      supportedRatios: ['1:1'],
      safeZoneDefault: 'none',
      strictHeroRatio: false,
      approvedColourPairs: [],
      decorationNames: [],
      templateNodeNames: [],
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
      html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #ffffff; font-family: sans-serif; }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 24px; }
    .line { font-size: 32px; color: #0f172a; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div class="line" data-slot="toString">Fallback</div>
    <div class="line" title="a > b" data-slot="gt_slot" data-slot-extras='{"role":"body","constructor":{"polluted":1},"prototype":{"polluted":2}}'>OLD_SAMPLE</div>
  </div>
</body>
</html>`,
      slots: [
        { id: 'toString', kind: 'text', role: 'body', required: false },
        { id: 'gt_slot', kind: 'text', role: 'body', required: true },
      ],
    };

    const compiled = await compileTemplateVariant({
      blueprint: adversarialBp,
      ratio: '1:1',
      locale: 'en',
      brandKit: evilBrand,
      slots: { gt_slot: 'NEW_REPLACED' },
      assets: {},
      autoFix: true,
    });

    const nodeNames: string[] = [];
    const textsByName = new Map<string, string>();
    for (const slide of compiled.documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        nodeNames.push(node.name);
        if (node.type === 'text') {
          textsByName.set(node.name, node.text);
        }
      });
    }
    expect(nodeNames).not.toContain('injected');
    expect(textsByName.get('toString')).toBe('Fallback');
    expect(textsByName.get('gt_slot')).toBe('NEW_REPLACED');
    const gtExtras = compiled.slotBindings.gt_slot?.extras ?? {};
    expect(Object.prototype.hasOwnProperty.call(gtExtras, 'constructor')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(gtExtras, 'prototype')).toBe(false);

    const inspectHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #ffffff; font-family: sans-serif; }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 20px; }
    img { width: 120px; height: 120px; object-fit: contain; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div data-slot="multi_only_11_916" data-ratio-rule="ONLY:1:1|9:16">Dual ratio</div>
    <div data-slot="mixed_extras_dup" data-ratio-rule="only:9:16">Mixed div</div>
    <img data-slot="mixed_extras_dup" data-ratio-rule="only:1:1" data-slot-extras='{"role":"badge","required":true}' src="" />
  </div>
</body>
</html>`;

    const inspectedPartial = await inspectHtmlTemplate(inspectHtml, ['9:16', '4:5']);
    expect(
      inspectedPartial.notes.some((n) => n.message.includes('未知的 data-ratio-rule')),
    ).toBe(false);
    const multiSlot = inspectedPartial.slots.find((s) => s.id === 'multi_only_11_916');
    expect(multiSlot?.supportedRatios).toEqual(['1:1', '9:16']);

    const mixedSlot = inspectedPartial.slots.find((s) => s.id === 'mixed_extras_dup');
    expect(mixedSlot?.kind).toBe('image');
    expect(mixedSlot?.role).toBe('badge');
    expect(mixedSlot?.required).toBe(true);
    expect(mixedSlot?.supportedRatios).toEqual(['1:1', '9:16']);
  }, 60_000);

  test('Tier 5 iteration 2: preserves $1/$& in img alt/src, populates nested data-slots, ignores commented slots, and sanitizes /* and unbalanced quotes in font stacks', async () => {
    const bp: TemplateBlueprint = {
      id: 'tier5-iter2-compiler-bp',
      name: 'Tier 5 Iter2 Compiler',
      mode: 'matrix',
      category: 'custom',
      description: 'Test upsertAttr $1/$&, nested data-slots, commented data-slots, and CSS comment sanitization',
      styles: [],
      supportedRatios: ['1:1'],
      safeZoneDefault: 'none',
      strictHeroRatio: false,
      approvedColourPairs: [],
      decorationNames: [],
      templateNodeNames: [],
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: '2026-12-06T00:00:00.000Z',
      updatedAt: '2026-12-06T00:00:00.000Z',
      html: `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; background: #ffffff; font-family: var(--font-body, sans-serif); }
    .stage { width: 100%; height: 100%; padding: 48px; display: flex; flex-direction: column; gap: 20px; }
    .line { font-size: 32px; color: #0f172a; }
    img { width: 240px; height: 240px; object-fit: contain; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <!-- <div class="line" data-slot="headline">SHOULD_NOT_APPEAR</div> -->
    <div data-slot="outer_group"><h1 class="line" data-slot="headline">OLD_HEADLINE</h1></div>
    <img data-slot="hero_image" alt="Clean Hero" src="" />
  </div>
</body>
</html>`,
      slots: [
        { id: 'outer_group', kind: 'group', role: 'decoration', required: false },
        { id: 'headline', kind: 'text', role: 'headline', required: true },
        { id: 'hero_image', kind: 'image', role: 'hero-image', required: true },
      ],
    };

    const compiled = await compileTemplateVariant({
      blueprint: bp,
      ratio: '1:1',
      locale: 'en',
      brandKit: {
        ...TEST_BRAND_KIT,
        typography: {
          headingFont: 'Inter /* unclosed',
          bodyFont: "'Noto Sans SC",
        },
      },
      slots: { headline: 'NEW_NESTED_HEADLINE' },
      assets: {
        hero_image: {
          src: PRODUCT_IMG,
          alt: 'Save $100 with $&',
        },
      },
      autoFix: true,
    });

    const texts: string[] = [];
    const alts: string[] = [];
    const srcs: string[] = [];
    for (const slide of compiled.documentV44.slides) {
      walkScene(slide.nodes, (node) => {
        if (node.type === 'text') texts.push(node.text);
        if (node.type === 'image') {
          alts.push(node.alt);
          srcs.push(node.src);
        }
      });
    }
    expect(texts).toContain('NEW_NESTED_HEADLINE');
    expect(texts).not.toContain('OLD_HEADLINE');
    expect(texts).not.toContain('SHOULD_NOT_APPEAR');
    expect(alts).toEqual(['Save $100 with $&']);
    expect(srcs).toEqual([PRODUCT_IMG]);
  }, 60_000);
});
