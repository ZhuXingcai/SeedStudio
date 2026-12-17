import {
  getBuiltinFramework,
  type BrandKit,
  type CompileAssetInput,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
  type Subject,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';

export type GoldenEvalCategory =
  | 'matrix-cutout'
  | 'series-set'
  | 'general-marketing'
  | 'multilingual-stress'
  | 'reference-html';

export interface GoldenEvalFixture {
  readonly id: string;
  readonly category: GoldenEvalCategory;
  readonly blueprint: TemplateBlueprint;
  readonly brandKit: BrandKit;
  readonly subject?: Subject | undefined;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly safeZone: SafeZoneId;
  readonly slots: Readonly<Record<string, string>>;
  readonly assets: Readonly<Record<string, CompileAssetInput>>;
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

function makeProductSvg(primary: string, accent: string, label: string): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">` +
      `<rect x="140" y="100" width="520" height="600" rx="56" fill="${primary}" />` +
      `<rect x="200" y="180" width="400" height="180" rx="24" fill="${accent}" />` +
      `<circle cx="400" cy="510" r="95" fill="#ffffff" opacity="0.92" />` +
      `<text x="400" y="525" text-anchor="middle" font-family="sans-serif" font-size="38" font-weight="bold" fill="${primary}">${label}</text>` +
      `</svg>`,
  );
}

function makeSceneSvg(bg1: string, bg2: string): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg1}" /><stop offset="100%" stop-color="${bg2}" /></linearGradient></defs>` +
      `<rect width="1080" height="1080" fill="url(#g)" />` +
      `<circle cx="820" cy="260" r="240" fill="#ffffff" opacity="0.12" />` +
      `<circle cx="240" cy="820" r="300" fill="#ffffff" opacity="0.08" />` +
      `</svg>`,
  );
}

const DEFAULT_ASSETS: Readonly<Record<string, CompileAssetInput>> = {
  hero_image: { src: makeProductSvg('#1d4ed8', '#38bdf8', 'PRO'), width: 800, height: 800 },
  us_image: { src: makeProductSvg('#0f766e', '#5eead4', 'OURS'), width: 800, height: 800 },
  them_image: { src: makeProductSvg('#64748b', '#cbd5e1', 'OLD'), width: 800, height: 800 },
  before_image: { src: makeSceneSvg('#475569', '#1e293b'), width: 1080, height: 1080 },
  after_image: { src: makeSceneSvg('#0284c7', '#1e40af'), width: 1080, height: 1080 },
  scene_bg: { src: makeSceneSvg('#0f172a', '#1e3a8a'), width: 1080, height: 1080 },
  step_1_image: { src: makeSceneSvg('#0f766e', '#115e59'), width: 800, height: 600 },
  step_2_image: { src: makeSceneSvg('#2563eb', '#1d4ed8'), width: 800, height: 600 },
  step_3_image: { src: makeSceneSvg('#4f46e5', '#3730a3'), width: 800, height: 600 },
  box_img_1: { src: makeProductSvg('#0f172a', '#38bdf8', 'UNIT'), width: 600, height: 600 },
  box_img_2: { src: makeProductSvg('#1e293b', '#f97316', 'CASE'), width: 600, height: 600 },
  box_img_3: { src: makeProductSvg('#334155', '#22c55e', 'PACK'), width: 600, height: 600 },
  box_img_4: { src: makeProductSvg('#0f172a', '#a855f7', 'USB-C'), width: 600, height: 600 },
};

function makeBrandKit(overrides: Partial<BrandKit> = {}): BrandKit {
  return {
    id: overrides.id ?? 'brand-seedstudio-default',
    name: overrides.name ?? 'Lumina Labs',
    palette: overrides.palette ?? {
      primary: '#2563eb',
      secondary: '#0f172a',
      accent: '#c2410c',
      background: '#ffffff',
      surface: '#f8fafc',
      text: '#0f172a',
      muted: '#475569',
    },
    typography: overrides.typography ?? {
      headingFont: 'Archivo Black, Noto Sans SC, sans-serif',
      bodyFont: 'Noto Sans SC, system-ui, sans-serif',
    },
    defaultLocale: overrides.defaultLocale ?? 'en',
    defaultCurrency: overrides.defaultCurrency ?? '$',
    forbiddenWords: overrides.forbiddenWords ?? ['miracle', 'guaranteed cure'],
    defaultDisclaimers: overrides.defaultDisclaimers ?? [],
    approvedColourPairs: overrides.approvedColourPairs ?? [],
    updatedAt: '2026-12-06T00:00:00.000Z',
  };
}

function mustFramework(id: string): TemplateBlueprint {
  const fw = getBuiltinFramework(id);
  if (!fw) throw new Error(`Missing built-in framework: ${id}`);
  return fw;
}

function makeRefBlueprint(id: string, name: string, accent: string, bg: string): TemplateBlueprint {
  return {
    id,
    name,
    mode: 'matrix',
    category: 'reference-replication',
    description: 'Reference HTML replication fixture with multi-ratio reflow and data-slot attributes.',
    styles: ['reference-replication'],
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
    html, body { width: 100%; height: 100%; overflow: hidden; background: ${bg}; font-family: var(--font-body, 'Noto Sans SC', system-ui, sans-serif); }
    .stage { width: 100%; height: 100%; padding: var(--sz-top, 48px) var(--sz-right, 48px) var(--sz-bottom, 48px) var(--sz-left, 48px); display: flex; flex-direction: column; justify-content: space-between; gap: 24px; }
    .header { display: flex; flex-direction: column; gap: 16px; }
    .tag { display: inline-block; padding: 10px 20px; border-radius: 999px; background: ${accent}; color: #ffffff; font-size: 22px; font-weight: 700; width: fit-content; }
    .headline { font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif); font-size: 52px; line-height: 1.2; color: #0f172a; }
    .sub { font-size: 24px; line-height: 1.35; color: #334155; }
    .hero { flex: 1; min-height: 160px; display: flex; align-items: center; justify-content: center; }
    .hero img { width: 100%; height: 100%; object-fit: contain; }
    .cta { display: inline-block; padding: 18px 34px; border-radius: 14px; background: #0f172a; color: #ffffff; font-size: 26px; font-weight: 700; width: fit-content; }
    body[data-ratio="16:9"] .stage { display: grid; grid-template-columns: 1.1fr 0.9fr; align-items: center; }
    body[data-ratio="16:9"] .sub { display: none; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div class="header">
      <div class="tag" data-slot="badge" data-slot-extras='{"role":"badge"}'>FEATURED</div>
      <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true}'>Reference Layout</h1>
      <div class="sub" data-slot="subheadline" data-ratio-rule="hide:16:9" data-slot-extras='{"role":"subheadline"}'>Clean responsive grid</div>
    </div>
    <div class="hero">
      <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Hero" />
    </div>
    <div class="cta" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Shop Now</div>
  </div>
</body>
</html>`,
    slots: [
      { id: 'badge', kind: 'badge', role: 'badge', required: false },
      { id: 'headline', kind: 'text', role: 'headline', required: true },
      { id: 'subheadline', kind: 'text', role: 'subheadline', required: false, supportedRatios: ['1:1', '4:5', '9:16'] },
      { id: 'hero_image', kind: 'image', role: 'hero-image', required: true },
      { id: 'cta', kind: 'text', role: 'cta', required: true },
    ],
  };
}

const brandEn = makeBrandKit();
const brandDe = makeBrandKit({ id: 'brand-de', defaultLocale: 'de', defaultCurrency: '€' });
const brandFr = makeBrandKit({ id: 'brand-fr', defaultLocale: 'fr', defaultCurrency: '€' });
const brandEs = makeBrandKit({ id: 'brand-es', defaultLocale: 'es', defaultCurrency: '€' });
const brandJa = makeBrandKit({ id: 'brand-ja', defaultLocale: 'ja', defaultCurrency: '¥' });
const brandZh = makeBrandKit({ id: 'brand-zh', defaultLocale: 'zh', defaultCurrency: '¥' });

const MATRIX_CUTOUT_SUBJECT: Subject = {
  id: 'sub-matrix-cutout',
  name: 'SeedStudio Demo Product',
  category: 'consumer-goods',
  rawAssetId: 'hero_image',
  cutoutAssetId: 'hero_image',
  cutoutBounds: {
    width: 800,
    height: 800,
    alphaBounds: { x: 140, y: 100, width: 520, height: 600 },
  },
  productFacts: {},
  sellingPoints: [],
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
};

const CLEAN_HERO_CUTOUT_IMG = svgDataUri(
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">` +
    `<rect x="20" y="20" width="760" height="760" rx="56" fill="#1d4ed8" />` +
    `<circle cx="400" cy="400" r="180" fill="#38bdf8" />` +
    `</svg>`,
);

const CLEAN_HERO_SUBJECT: Subject = {
  id: 'sub-clean-hero',
  name: 'Clean Hero Product',
  category: 'marketplace',
  rawAssetId: 'hero_image',
  cutoutAssetId: 'hero_image',
  cutoutBounds: {
    width: 800,
    height: 800,
    alphaBounds: { x: 20, y: 20, width: 760, height: 760 },
  },
  productFacts: {},
  sellingPoints: [],
  createdAt: '2026-12-06T00:00:00.000Z',
  updatedAt: '2026-12-06T00:00:00.000Z',
};

export const GOLDEN_EVAL_FIXTURES: readonly GoldenEvalFixture[] = [
  {
    id: 'matrix-01-skincare-us-vs-them',
    category: 'matrix-cutout',
    blueprint: mustFramework('us-vs-them'),
    brandKit: brandEn,
    subject: { ...MATRIX_CUTOUT_SUBJECT, cutoutAssetId: 'us_image' },
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      headline: 'Why Dermatologists Choose Pure Barrier',
      us_label: 'Lumina Serum',
      them_label: 'Standard Cream',
      us_point_1: '15% clinical niacinamide',
      us_point_2: 'Fragrance-free formula',
      us_point_3: 'Absorbs in 12 seconds',
      them_point_1: 'Watered-down active mix',
      them_point_2: 'Heavy synthetic scent',
      them_point_3: 'Leaves oily residue',
      cta: 'Try Risk-Free',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-02-earbuds-feature-callout',
    category: 'matrix-cutout',
    blueprint: mustFramework('feature-callout'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '4:5',
    locale: 'en',
    safeZone: 'ig-reels',
    slots: {
      headline: 'Studio Silence Anywhere',
      callout_1: '48dB active noise canceling',
      callout_2: '36-hour charging case',
      callout_3: 'IPX5 sweat protection',
      callout_4: 'Dual-device multipoint',
      cta: 'Shop Buds Pro',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-03-grinder-bold-hook',
    category: 'matrix-cutout',
    blueprint: mustFramework('bold-hook-hero'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '9:16',
    locale: 'en',
    safeZone: 'tiktok',
    slots: {
      badge: 'BARISTA GRADE',
      headline: 'Consistent Grind in 15 Seconds',
      subheadline: '38 stepped steel burr clicks for pour-over or espresso',
      cta: 'Order Grinder',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-04-posture-before-after',
    category: 'matrix-cutout',
    blueprint: mustFramework('before-after'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      headline: 'Align Your Desk Posture Fast',
      before_label: 'SLOUCHED',
      after_label: 'ALIGNED',
      cta: 'Upgrade Your Desk',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-05-pet-brush-price-anchor',
    category: 'matrix-cutout',
    blueprint: mustFramework('price-anchor'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '4:5',
    locale: 'en',
    safeZone: 'ig-reels',
    slots: {
      badge: 'SPRING SALE',
      headline: 'Self-Cleaning Steam Pet Brush',
      original_price: '$59',
      promo_price: '$34',
      discount_badge: 'SAVE 42%',
      cta: 'Claim Offer',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-06-desk-lamp-bundle',
    category: 'matrix-cutout',
    blueprint: mustFramework('bundle-value'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'CREATOR BUNDLE',
      headline: 'Complete Desk Lighting Kit',
      item_1: 'LED Light Bar Pro',
      item_2: 'Wireless Dimmer Dial',
      item_3: 'Weighted Desk Clamp',
      bundle_price: '$89',
      compare_value: '$139 Value',
      cta: 'Get the Kit',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-07-protein-stat-shock',
    category: 'matrix-cutout',
    blueprint: mustFramework('stat-shock'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '9:16',
    locale: 'en',
    safeZone: 'yt-shorts',
    slots: {
      stat_number: '28g',
      stat_label: 'Clean Grass-Fed Isolate Per Scoop',
      headline: 'Zero artificial sweeteners or chalky aftertaste',
      cta: 'Shop Vanilla Bean',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'matrix-08-backpack-checklist',
    category: 'matrix-cutout',
    blueprint: mustFramework('checklist-reasons'),
    brandKit: brandEn,
    subject: MATRIX_CUTOUT_SUBJECT,
    ratio: '4:5',
    locale: 'en',
    safeZone: 'tiktok',
    slots: {
      headline: '4 Reasons Travelers Carry AeroPack',
      subheadline: 'Fits under every major airline seat',
      reason_1: '✓ Clamshell 180-degree opening',
      reason_2: '✓ Padded 16-inch laptop vault',
      reason_3: '✓ Weatherproof ballistic nylon',
      reason_4: '✓ Hidden passport pocket',
      cta: 'Pack Smarter',
    },
    assets: DEFAULT_ASSETS,
  },

  {
    id: 'series-01-clean-hero',
    category: 'series-set',
    blueprint: mustFramework('clean-hero'),
    brandKit: brandEn,
    subject: CLEAN_HERO_SUBJECT,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {},
    assets: {
      ...DEFAULT_ASSETS,
      hero_image: { src: CLEAN_HERO_CUTOUT_IMG, width: 800, height: 800 },
    },
  },
  {
    id: 'series-02-lifestyle-banner',
    category: 'series-set',
    blueprint: mustFramework('lifestyle-banner'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'SERIES 02',
      headline: 'Brew Cafe Espresso at Home',
      subheadline: '9-bar rotary pump in a compact matte steel chassis',
      cta: 'View Full Specs',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'series-03-spec-table',
    category: 'series-set',
    blueprint: mustFramework('spec-table'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      headline: 'Precision Hardware Specs',
      subheadline: 'Tested for 10,000+ extraction cycles',
      spec_1_label: 'Boiler Pressure',
      spec_1_value: '9 Bar PID Controlled',
      spec_2_label: 'Body Material',
      spec_2_value: '304 Brushed Steel',
      spec_3_label: 'Water Tank',
      spec_3_value: '1.8L Removable',
      spec_4_label: 'Warmup Time',
      spec_4_value: '45 Seconds',
      spec_5_label: 'Warranty',
      spec_5_value: '2 Years Direct',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'series-04-how-to-steps',
    category: 'series-set',
    blueprint: mustFramework('how-to-steps'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      headline: 'Pull a Shot in 3 Steps',
      subheadline: 'Designed for effortless weekday mornings',
      step_1_title: 'Tamp Fresh Grounds',
      step_1_desc: 'Dose 18g into the 58mm portafilter basket.',
      step_2_title: 'Lock & Brew',
      step_2_desc: 'Press brew to hold steady 93C extraction.',
      step_3_title: 'Steam & Pour',
      step_3_desc: 'Texture microfoam in 15 seconds flat.',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'series-05-whats-in-box',
    category: 'series-set',
    blueprint: mustFramework('whats-in-box'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      headline: 'Included in the Box',
      count_badge: '4 ESSENTIALS',
      box_label_1: 'Espresso Unit',
      box_qty_1: 'x1',
      box_label_2: '58mm Portafilter',
      box_qty_2: 'x1',
      box_label_3: 'Steel Tamper',
      box_qty_3: 'x1',
      box_label_4: 'Cleaning Kit',
      box_qty_4: 'x1',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'series-06-trust-guarantee',
    category: 'series-set',
    blueprint: mustFramework('trust-guarantee'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      guarantee_badge: 'BUYER PROTECTION',
      headline: 'Protected for 2 Full Years',
      subheadline: 'Zero-risk home trial with fast support',
      pillar_1_title: '30-Day Home Trial',
      pillar_1_desc: 'Return free if it does not fit your routine.',
      pillar_2_title: '24-Hour Support',
      pillar_2_desc: 'Real technicians respond within one business day.',
      pillar_3_title: 'UL & CE Certified',
      pillar_3_desc: 'Certified thermal protection and food-safe seals.',
    },
    assets: DEFAULT_ASSETS,
  },

  {
    id: 'gen-01-b2b-saas-banner',
    category: 'general-marketing',
    blueprint: mustFramework('lifestyle-banner'),
    brandKit: brandEn,
    ratio: '16:9',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'CLOUD ANALYTICS',
      headline: 'Ship Financial Reports 5x Faster',
      subheadline: 'Automated cohort dashboards for modern finance teams',
      cta: 'Book Live Demo',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'gen-02-dev-conf-poster',
    category: 'general-marketing',
    blueprint: mustFramework('bold-hook-hero'),
    brandKit: brandEn,
    ratio: '4:5',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'OCT 18 · SAN FRANCISCO',
      headline: 'Build Reliable AI Agents in Production',
      subheadline: 'Two days of hands-on workshops and architecture clinics',
      cta: 'Reserve Seat',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'gen-03-linkedin-stat-card',
    category: 'general-marketing',
    blueprint: mustFramework('stat-shock'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      stat_number: '3.4x',
      stat_label: 'Faster Creative Turnaround Across Global Teams',
      headline: '2026 Static Ad Operations Benchmark Report',
      cta: 'Download PDF',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'gen-04-agency-social-proof',
    category: 'general-marketing',
    blueprint: mustFramework('social-proof'),
    brandKit: brandEn,
    ratio: '4:5',
    locale: 'en',
    safeZone: 'none',
    slots: {
      verified_badge: 'AGENCY PARTNER',
      quote: '"We launched 40 localized variants before lunch."',
      author: 'Daniel K. — Growth Lead',
      cta: 'Read Case Study',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'gen-05-workshop-checklist',
    category: 'general-marketing',
    blueprint: mustFramework('checklist-reasons'),
    brandKit: brandEn,
    ratio: '9:16',
    locale: 'en',
    safeZone: 'ig-reels',
    slots: {
      headline: 'Inside the Design Systems Sprint',
      subheadline: 'Live cohort starting next Monday',
      reason_1: '✓ Audit existing tokens in 1 hour',
      reason_2: '✓ Build multi-ratio templates',
      reason_3: '✓ Automate QA checks before launch',
      reason_4: '✓ Weekly office hours included',
      cta: 'Join Cohort',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'gen-06-creator-course-ugc',
    category: 'general-marketing',
    blueprint: mustFramework('ugc-note'),
    brandKit: brandEn,
    ratio: '9:16',
    locale: 'en',
    safeZone: 'tiktok',
    slots: {
      note_tag: 'FOUNDER NOTE',
      headline: 'What changed our weekly ad testing cadence',
      body: 'Switching to structured factor tags helped us isolate winning hooks without guessing.',
      cta: 'Read Playbook',
    },
    assets: DEFAULT_ASSETS,
  },

  {
    id: 'i18n-01-de-price-anchor',
    category: 'multilingual-stress',
    blueprint: mustFramework('price-anchor'),
    brandKit: brandDe,
    ratio: '4:5',
    locale: 'de',
    safeZone: 'ig-reels',
    slots: {
      badge: 'FRÜHLINGSANGEBOT',
      headline: 'Hochgeschwindigkeits-Kaffeemühle',
      original_price: '129 €',
      promo_price: '79 €',
      discount_badge: '38% SPAREN',
      cta: 'Jetzt sichern',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'i18n-02-fr-social-proof',
    category: 'multilingual-stress',
    blueprint: mustFramework('social-proof'),
    brandKit: brandFr,
    ratio: '1:1',
    locale: 'fr',
    safeZone: 'none',
    slots: {
      verified_badge: 'AVIS VÉRIFIÉ',
      quote: '«\u00a0Un café d’exception chaque matin\u00a0!\u00a0»',
      author: 'Camille L. — Lyon · 79 €',
      cta: 'Découvrir l’offre',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'i18n-03-es-bold-hook',
    category: 'multilingual-stress',
    blueprint: mustFramework('bold-hook-hero'),
    brandKit: brandEs,
    ratio: '9:16',
    locale: 'es',
    safeZone: 'tiktok',
    slots: {
      badge: 'OFERTA EXCLUSIVA',
      headline: '¿Listo para mejorar tu rutina?',
      subheadline: 'Envío gratis en 24 horas desde 49 € en toda España',
      cta: 'Comprar ahora',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'i18n-04-ja-price-anchor',
    category: 'multilingual-stress',
    blueprint: mustFramework('price-anchor'),
    brandKit: brandJa,
    ratio: '1:1',
    locale: 'ja',
    safeZone: 'none',
    slots: {
      badge: '期間限定',
      headline: '毎朝の一杯を極上の体験に',
      original_price: '¥14,800',
      promo_price: '¥9,800',
      discount_badge: '33% OFF',
      cta: '今すぐ購入',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'i18n-05-zh-spec-table',
    category: 'multilingual-stress',
    blueprint: mustFramework('spec-table'),
    brandKit: brandZh,
    ratio: '4:5',
    locale: 'zh',
    safeZone: 'none',
    slots: {
      headline: '旗舰级声学工程参数',
      subheadline: '专为长时间专注办公与通勤打造',
      spec_1_label: '主动降噪深度',
      spec_1_value: '48dB 宽频降噪',
      spec_2_label: '综合续航',
      spec_2_value: '36 小时快充',
      spec_3_label: '官方售价',
      spec_3_value: '¥599',
      spec_4_label: '防水等级',
      spec_4_value: 'IPX5 级防汗',
      spec_5_label: '质保服务',
      spec_5_value: '2 年官方质保',
    },
    assets: DEFAULT_ASSETS,
  },

  {
    id: 'ref-01-minimal-square',
    category: 'reference-html',
    blueprint: makeRefBlueprint('ref-minimal-square', 'Ref Minimal Square', '#2563eb', '#ffffff'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'NEW ARRIVAL',
      headline: 'Crafted Titanium Tumbler',
      subheadline: 'Zero metallic taste for hot or iced brew',
      cta: 'Shop Collection',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'ref-02-portrait-feed',
    category: 'reference-html',
    blueprint: makeRefBlueprint('ref-portrait-feed', 'Ref Portrait Feed', '#0f766e', '#f0fdfa'),
    brandKit: brandEn,
    ratio: '4:5',
    locale: 'en',
    safeZone: 'ig-reels',
    slots: {
      badge: 'ECO SERIES',
      headline: 'Refill Once, Save Forever',
      subheadline: 'Compostable botanical pods for daily care',
      cta: 'Start Refill Plan',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'ref-03-vertical-story',
    category: 'reference-html',
    blueprint: makeRefBlueprint('ref-vertical-story', 'Ref Vertical Story', '#dc2626', '#fff1f2'),
    brandKit: brandEn,
    ratio: '9:16',
    locale: 'en',
    safeZone: 'tiktok',
    slots: {
      badge: 'FLASH DROP',
      headline: 'Limited Matte Crimson Edition',
      subheadline: 'Only 250 numbered units released this week',
      cta: 'Grab Yours',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'ref-04-wide-banner',
    category: 'reference-html',
    blueprint: makeRefBlueprint('ref-wide-banner', 'Ref Wide Banner', '#4f46e5', '#eef2ff'),
    brandKit: brandEn,
    ratio: '16:9',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'WORKSPACE 2.0',
      headline: 'Modular Aluminum Monitor Stand',
      cta: 'Configure Yours',
    },
    assets: DEFAULT_ASSETS,
  },
  {
    id: 'ref-05-warm-editorial',
    category: 'reference-html',
    blueprint: makeRefBlueprint('ref-warm-editorial', 'Ref Warm Editorial', '#d97706', '#fffbeb'),
    brandKit: brandEn,
    ratio: '1:1',
    locale: 'en',
    safeZone: 'none',
    slots: {
      badge: 'EDITOR PICK',
      headline: 'Warm Amber Ambient Lamp',
      subheadline: 'Flicker-free 2700K evening glow',
      cta: 'View Gallery',
    },
    assets: DEFAULT_ASSETS,
  },
];
