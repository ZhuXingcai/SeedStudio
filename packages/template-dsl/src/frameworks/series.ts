import type { TemplateBlueprint } from '../schemas/template.js';
import { makeBlueprint, makeSlot, wrapFrameworkHtml } from './shared.js';

const cleanHero = makeBlueprint(
  {
    id: 'clean-hero',
    name: 'Clean Marketplace Hero',
    mode: 'series',
    category: 'marketplace-series',
    seriesRole: 'clean-hero',
    strictHeroRatio: true,
    description: 'Marketplace-compliant pure white stage keeping hero product cutout >= 85% coverage.',
    styles: ['marketplace-clean', 'minimal-hero'],
  },
  wrapFrameworkHtml(
    'Clean Hero',
    `
    html, body { background: #ffffff; }
    .clean-stage {
      width: 100%;
      height: 100%;
      padding: 40px;
      background: #ffffff;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
    }
    .clean-stage img[data-slot="hero_image"] {
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    `,
    `<div class="clean-stage">
      <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"minCoverageRatio":0.85}' alt="Product hero cutout" />
    </div>`,
  ),
  [
    makeSlot('hero_image', 'image', 'hero-image', {
      required: true,
      preserveCutout: true,
      minCoverageRatio: 0.85,
    }),
  ],
);

const lifestyleBanner = makeBlueprint(
  {
    id: 'lifestyle-banner',
    name: 'Lifestyle Hero Banner',
    mode: 'series',
    category: 'marketplace-series',
    seriesRole: 'lifestyle-banner',
    description: 'Full-bleed lifestyle scene with contrast scrim, brand badge, headline, and optional cutout overlay.',
    styles: ['lifestyle-editorial', 'storefront-banner'],
  },
  wrapFrameworkHtml(
    'Lifestyle Banner',
    `
    .stage { background: #0f172a; color: #ffffff; }
    .scene-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .scrim {
      position: absolute;
      inset: 0;
      background: rgba(15, 23, 42, 0.72);
      z-index: 1;
    }
    .inner {
      position: relative;
      z-index: 2;
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 28px;
      align-items: center;
    }
    .copy-col { display: flex; flex-direction: column; gap: 18px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 58px;
      line-height: 1.12;
      color: #ffffff;
    }
    .subheadline { font-size: 26px; line-height: 1.35; color: #e2e8f0; }
    .hero-wrap {
      height: 100%;
      min-height: 180px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hero-wrap img { width: 100%; height: 100%; object-fit: contain; }
    body[data-ratio="9:16"] .inner,
    body[data-ratio="4:5"] .inner {
      grid-template-columns: 1fr;
      grid-template-rows: auto 1fr;
    }
    @media (max-aspect-ratio: 4/5) {
      .inner { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
    }
    `,
    `<div class="stage">
      <img class="scene-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image","required":true}' alt="Lifestyle scene" />
      <div class="scrim"></div>
      <div class="inner">
        <div class="copy-col">
          <div class="badge-pill" data-slot="badge" data-slot-extras='{"role":"badge"}'>CRAFTED FOR HOME</div>
          <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":38}'>Quiet Mornings, Elevated</h1>
          <div class="subheadline" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Precision-milled stainless steel built to last decades</div>
          <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>Explore Collection</div>
        </div>
        <div class="hero-wrap">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","preserveCutout":true}' alt="Product overlay" />
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image', { required: true }),
    makeSlot('badge', 'badge', 'badge', { defaultValue: 'FEATURED' }),
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Quiet Mornings, Elevated',
      placeholderMarkers: ['[Lifestyle Headline]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline'),
    makeSlot('hero_image', 'image', 'hero-image', { preserveCutout: true }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Learn More' }),
  ],
);

const specTable = makeBlueprint(
  {
    id: 'spec-table',
    name: 'Technical Spec Grid',
    mode: 'series',
    category: 'marketplace-series',
    seriesRole: 'spec-table',
    description: 'Alternating CSS Flex specification rows preventing multilingual text truncation across ratios.',
    styles: ['technical-spec', 'clean-grid'],
  },
  wrapFrameworkHtml(
    'Spec Table',
    `
    .stage { background: var(--brand-bg, #ffffff); }
    .top { display: flex; flex-direction: column; gap: 8px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 50px;
      line-height: 1.15;
      color: var(--brand-text, #0f172a);
    }
    .subheadline { font-size: 24px; color: var(--brand-muted, #475569); }
    .spec-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 0.75fr 1.25fr;
      gap: 24px;
      align-items: center;
    }
    .hero-wrap {
      height: 100%;
      min-height: 160px;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #f8fafc;
      border-radius: 20px;
      padding: 20px;
    }
    .hero-wrap img { width: 100%; height: 100%; object-fit: contain; }
    .rows { display: flex; flex-direction: column; gap: 12px; }
    .spec-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding: 16px 22px;
      border-radius: 14px;
      background: #f1f5f9;
    }
    .spec-row:nth-child(even) { background: #e2e8f0; }
    .spec-label { font-size: 22px; font-weight: 700; color: #334155; }
    .spec-val { font-size: 22px; font-weight: 600; color: #0f172a; text-align: right; }
    body[data-ratio="9:16"] .spec-grid,
    body[data-ratio="4:5"] .spec-grid {
      grid-template-columns: 1fr;
      grid-template-rows: 0.7fr auto;
    }
    body[data-ratio="16:9"] .row-5 { display: none; }
    @media (max-aspect-ratio: 4/5) {
      .spec-grid { grid-template-columns: 1fr; grid-template-rows: 0.7fr auto; }
    }
    @media (min-aspect-ratio: 16/9) {
      .row-5 { display: none; }
    }
    `,
    `<div class="stage">
      <div class="top">
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":34}'>Technical Specifications</h1>
        <div class="subheadline" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Precision dimensions and materials</div>
      </div>
      <div class="spec-grid">
        <div class="hero-wrap">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","preserveCutout":true}' alt="Product spec view" />
        </div>
        <div class="rows">
          <div class="spec-row">
            <div class="spec-label" data-slot="spec_1_label" data-slot-extras='{"role":"spec","required":true}'>Dimensions</div>
            <div class="spec-val" data-slot="spec_1_value" data-slot-extras='{"role":"spec","required":true}'>142 x 68 x 22 mm</div>
          </div>
          <div class="spec-row">
            <div class="spec-label" data-slot="spec_2_label" data-slot-extras='{"role":"spec","required":true}'>Weight</div>
            <div class="spec-val" data-slot="spec_2_value" data-slot-extras='{"role":"spec","required":true}'>185 g</div>
          </div>
          <div class="spec-row">
            <div class="spec-label" data-slot="spec_3_label" data-slot-extras='{"role":"spec","required":true}'>Battery</div>
            <div class="spec-val" data-slot="spec_3_value" data-slot-extras='{"role":"spec","required":true}'>36 Hours USB-C</div>
          </div>
          <div class="spec-row">
            <div class="spec-label" data-slot="spec_4_label" data-slot-extras='{"role":"spec"}'>Protection</div>
            <div class="spec-val" data-slot="spec_4_value" data-slot-extras='{"role":"spec"}'>IPX7 Waterproof</div>
          </div>
          <div class="spec-row row-5">
            <div class="spec-label" data-slot="spec_5_label" data-ratio-rule="hide:16:9" data-slot-extras='{"role":"spec"}'>Warranty</div>
            <div class="spec-val" data-slot="spec_5_value" data-ratio-rule="hide:16:9" data-slot-extras='{"role":"spec"}'>2 Years Included</div>
          </div>
        </div>
      </div>
      <div class="disclaimer-line" data-slot="disclaimer" data-slot-extras='{"role":"disclaimer"}'></div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Technical Specifications',
      placeholderMarkers: ['[Specifications]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline'),
    makeSlot('hero_image', 'image', 'hero-image', { preserveCutout: true }),
    makeSlot('spec_1_label', 'text', 'spec', { required: true, sampleText: 'Dimensions' }),
    makeSlot('spec_1_value', 'text', 'spec', { required: true, sampleText: '142 x 68 x 22 mm' }),
    makeSlot('spec_2_label', 'text', 'spec', { required: true, sampleText: 'Weight' }),
    makeSlot('spec_2_value', 'text', 'spec', { required: true, sampleText: '185 g' }),
    makeSlot('spec_3_label', 'text', 'spec', { required: true, sampleText: 'Battery' }),
    makeSlot('spec_3_value', 'text', 'spec', { required: true, sampleText: '36 Hours USB-C' }),
    makeSlot('spec_4_label', 'text', 'spec'),
    makeSlot('spec_4_value', 'text', 'spec'),
    makeSlot('spec_5_label', 'text', 'spec', { supportedRatios: ['1:1', '4:5', '9:16'] }),
    makeSlot('spec_5_value', 'text', 'spec', { supportedRatios: ['1:1', '4:5', '9:16'] }),
    makeSlot('disclaimer', 'text', 'disclaimer'),
  ],
);

const howToSteps = makeBlueprint(
  {
    id: 'how-to-steps',
    name: '3-Step Usage Guide',
    mode: 'series',
    category: 'marketplace-series',
    seriesRole: 'how-to-steps',
    description: 'Clean 3-step visual tutorial with numbered badges that adapts between horizontal and stacked grids.',
    styles: ['instructional', 'clean-cards'],
  },
  wrapFrameworkHtml(
    'How-To Steps',
    `
    .stage { background: var(--brand-surface, #f8fafc); }
    .top { display: flex; flex-direction: column; gap: 8px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 52px;
      line-height: 1.15;
      color: var(--brand-text, #0f172a);
    }
    .subheadline { font-size: 24px; color: var(--brand-muted, #475569); }
    .steps {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      grid-template-rows: 1fr;
      gap: 20px;
    }
    .step-card {
      background: #ffffff;
      border: 2px solid #cbd5e1;
      border-radius: 22px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 12px;
      min-height: 0;
      overflow: hidden;
    }
    .step-num {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 38px;
      line-height: 1.1;
      color: var(--brand-primary, #2563eb);
    }
    .step-img {
      flex: 1;
      min-height: 100px;
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 12px;
    }
    .step-title { font-size: 26px; font-weight: 700; color: #0f172a; line-height: 1.2; }
    .step-desc { font-size: 20px; color: #334155; line-height: 1.32; }
    body[data-ratio="9:16"] .steps {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr 1fr 1fr;
    }
    body[data-ratio="9:16"] .step-img { min-height: 120px; max-height: 200px; }
    @media (aspect-ratio: 9/16) {
      .steps { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr 1fr; }
      .step-img { min-height: 120px; max-height: 200px; }
    }
    `,
    `<div class="stage">
      <div class="top">
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":34}'>Ready in Three Steps</h1>
        <div class="subheadline" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>No tools or setup calibration required</div>
      </div>
      <div class="steps">
        <div class="step-card">
          <div class="step-num" data-slot="step_1_num" data-slot-extras='{"role":"decoration"}'>01</div>
          <img class="step-img" data-slot="step_1_image" data-slot-extras='{"role":"hero-image"}' alt="Step 1" />
          <div class="step-title" data-slot="step_1_title" data-slot-extras='{"role":"subheadline","required":true}'>Fill & Seal</div>
          <div class="step-desc" data-slot="step_1_desc" data-slot-extras='{"role":"body","required":true}'>Add cold water up to the inner mark and twist shut.</div>
        </div>
        <div class="step-card">
          <div class="step-num" data-slot="step_2_num" data-slot-extras='{"role":"decoration"}'>02</div>
          <img class="step-img" data-slot="step_2_image" data-slot-extras='{"role":"hero-image"}' alt="Step 2" />
          <div class="step-title" data-slot="step_2_title" data-slot-extras='{"role":"subheadline","required":true}'>Press One Button</div>
          <div class="step-desc" data-slot="step_2_desc" data-slot-extras='{"role":"body","required":true}'>Hold for 2 seconds to start precision extraction.</div>
        </div>
        <div class="step-card">
          <div class="step-num" data-slot="step_3_num" data-slot-extras='{"role":"decoration"}'>03</div>
          <img class="step-img" data-slot="step_3_image" data-slot-extras='{"role":"hero-image"}' alt="Step 3" />
          <div class="step-title" data-slot="step_3_title" data-slot-extras='{"role":"subheadline","required":true}'>Pour & Enjoy</div>
          <div class="step-desc" data-slot="step_3_desc" data-slot-extras='{"role":"body","required":true}'>Rinse the removable filter under tap water in seconds.</div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Ready in Three Steps',
      placeholderMarkers: ['[How-To Headline]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline'),
    makeSlot('step_1_num', 'badge', 'decoration', { defaultValue: '01' }),
    makeSlot('step_1_image', 'image', 'hero-image'),
    makeSlot('step_1_title', 'text', 'subheadline', { required: true, sampleText: 'Fill & Seal' }),
    makeSlot('step_1_desc', 'text', 'body', {
      required: true,
      sampleText: 'Add cold water up to the inner mark and twist shut.',
    }),
    makeSlot('step_2_num', 'badge', 'decoration', { defaultValue: '02' }),
    makeSlot('step_2_image', 'image', 'hero-image'),
    makeSlot('step_2_title', 'text', 'subheadline', { required: true, sampleText: 'Press One Button' }),
    makeSlot('step_2_desc', 'text', 'body', {
      required: true,
      sampleText: 'Hold for 2 seconds to start precision extraction.',
    }),
    makeSlot('step_3_num', 'badge', 'decoration', { defaultValue: '03' }),
    makeSlot('step_3_image', 'image', 'hero-image'),
    makeSlot('step_3_title', 'text', 'subheadline', { required: true, sampleText: 'Pour & Enjoy' }),
    makeSlot('step_3_desc', 'text', 'body', {
      required: true,
      sampleText: 'Rinse the removable filter under tap water in seconds.',
    }),
  ],
);

const whatsInBox = makeBlueprint(
  {
    id: 'whats-in-box',
    name: "What's in the Box",
    mode: 'series',
    category: 'marketplace-series',
    seriesRole: 'whats-in-box',
    description: 'Modular 2x2 unboxing grid showcasing every included item and quantity.',
    styles: ['unboxing-grid', 'clean-cards'],
  },
  wrapFrameworkHtml(
    "What's in the Box",
    `
    .stage { background: var(--brand-bg, #ffffff); }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 50px;
      line-height: 1.15;
      color: var(--brand-text, #0f172a);
    }
    .box-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      grid-template-rows: 1fr 1fr;
      gap: 20px;
    }
    .box-card {
      background: #f8fafc;
      border: 2px solid #cbd5e1;
      border-radius: 20px;
      padding: 20px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 12px;
      min-height: 0;
    }
    .box-card img {
      flex: 1;
      min-height: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
    .box-meta {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .box-label { font-size: 24px; font-weight: 700; color: #0f172a; }
    .box-qty {
      font-size: 20px;
      font-weight: 700;
      padding: 6px 14px;
      border-radius: 999px;
      background: #0f172a;
      color: #ffffff;
    }
    body[data-ratio="16:9"] .box-grid {
      grid-template-columns: repeat(4, 1fr);
      grid-template-rows: 1fr;
    }
    @media (min-aspect-ratio: 16/9) {
      .box-grid { grid-template-columns: repeat(4, 1fr); grid-template-rows: 1fr; }
    }
    `,
    `<div class="stage">
      <div class="header">
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":30}'>What's Inside</h1>
        <div class="badge-pill" data-slot="count_badge" data-slot-extras='{"role":"badge"}'>4 ITEMS INCLUDED</div>
      </div>
      <div class="box-grid">
        <div class="box-card">
          <img data-slot="box_img_1" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Item 1" />
          <div class="box-meta">
            <div class="box-label" data-slot="box_label_1" data-slot-extras='{"role":"spec","required":true}'>Main Unit</div>
            <div class="box-qty" data-slot="box_qty_1" data-slot-extras='{"role":"badge"}'>x1</div>
          </div>
        </div>
        <div class="box-card">
          <img data-slot="box_img_2" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Item 2" />
          <div class="box-meta">
            <div class="box-label" data-slot="box_label_2" data-slot-extras='{"role":"spec","required":true}'>Travel Case</div>
            <div class="box-qty" data-slot="box_qty_2" data-slot-extras='{"role":"badge"}'>x1</div>
          </div>
        </div>
        <div class="box-card">
          <img data-slot="box_img_3" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Item 3" />
          <div class="box-meta">
            <div class="box-label" data-slot="box_label_3" data-slot-extras='{"role":"spec","required":true}'>Filter Pack</div>
            <div class="box-qty" data-slot="box_qty_3" data-slot-extras='{"role":"badge"}'>x2</div>
          </div>
        </div>
        <div class="box-card">
          <img data-slot="box_img_4" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Item 4" />
          <div class="box-meta">
            <div class="box-label" data-slot="box_label_4" data-slot-extras='{"role":"spec","required":true}'>USB-C Cable</div>
            <div class="box-qty" data-slot="box_qty_4" data-slot-extras='{"role":"badge"}'>x1</div>
          </div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: "What's Inside",
      placeholderMarkers: ['[Unboxing Title]'],
    }),
    makeSlot('count_badge', 'badge', 'badge', { defaultValue: '4 ITEMS' }),
    makeSlot('box_img_1', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('box_label_1', 'text', 'spec', { required: true, sampleText: 'Main Unit' }),
    makeSlot('box_qty_1', 'badge', 'badge', { defaultValue: 'x1' }),
    makeSlot('box_img_2', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('box_label_2', 'text', 'spec', { required: true, sampleText: 'Travel Case' }),
    makeSlot('box_qty_2', 'badge', 'badge', { defaultValue: 'x1' }),
    makeSlot('box_img_3', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('box_label_3', 'text', 'spec', { required: true, sampleText: 'Filter Pack' }),
    makeSlot('box_qty_3', 'badge', 'badge', { defaultValue: 'x2' }),
    makeSlot('box_img_4', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('box_label_4', 'text', 'spec', { required: true, sampleText: 'USB-C Cable' }),
    makeSlot('box_qty_4', 'badge', 'badge', { defaultValue: 'x1' }),
  ],
);

const trustGuarantee = makeBlueprint(
  {
    id: 'trust-guarantee',
    name: 'Trust & Warranty Guarantee',
    mode: 'series',
    category: 'marketplace-series',
    seriesRole: 'trust-guarantee',
    description: 'Endorsement slide featuring warranty, shipping, and certification pillars with disclaimer.',
    styles: ['trust-authority', 'clean-cards'],
  },
  wrapFrameworkHtml(
    'Trust Guarantee',
    `
    .stage { background: #0f172a; color: #ffffff; }
    .top { display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 54px;
      line-height: 1.15;
      color: #ffffff;
    }
    .subheadline { font-size: 24px; color: #cbd5e1; }
    .pillars {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr 1fr;
      gap: 20px;
    }
    .pillar {
      background: #1e293b;
      border-radius: 22px;
      padding: 28px;
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 14px;
    }
    .pillar-title {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 30px;
      color: #ffffff;
      line-height: 1.2;
    }
    .pillar-desc { font-size: 22px; color: #cbd5e1; line-height: 1.35; }
    .disclaimer-line { color: #cbd5e1; }
    body[data-ratio="9:16"] .pillars,
    body[data-ratio="4:5"] .pillars,
    body[data-ratio="1:1"] .pillars {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr 1fr 1fr;
    }
    body[data-ratio="16:9"] .pillars {
      grid-template-columns: 1fr 1fr 1fr;
      grid-template-rows: 1fr;
    }
    @media (max-aspect-ratio: 1/1) {
      .pillars { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr 1fr; }
    }
    @media (min-aspect-ratio: 16/9) {
      .pillars { grid-template-columns: 1fr 1fr 1fr; grid-template-rows: 1fr; }
    }
    `,
    `<div class="stage">
      <div class="top">
        <div class="badge-pill" data-slot="guarantee_badge" data-slot-extras='{"role":"badge"}'>CERTIFIED QUALITY</div>
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Backed by Our 2-Year Guarantee</h1>
        <div class="subheadline" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Direct support from our engineering team</div>
      </div>
      <div class="pillars">
        <div class="pillar">
          <div class="pillar-title" data-slot="pillar_1_title" data-slot-extras='{"role":"subheadline","required":true}'>30-Day Trial</div>
          <div class="pillar-desc" data-slot="pillar_1_desc" data-slot-extras='{"role":"body","required":true}'>Test daily at home with free return shipping.</div>
        </div>
        <div class="pillar">
          <div class="pillar-title" data-slot="pillar_2_title" data-slot-extras='{"role":"subheadline","required":true}'>2-Year Warranty</div>
          <div class="pillar-desc" data-slot="pillar_2_desc" data-slot-extras='{"role":"body","required":true}'>Instant unit replacement for any manufacturing issue.</div>
        </div>
        <div class="pillar">
          <div class="pillar-title" data-slot="pillar_3_title" data-slot-extras='{"role":"subheadline","required":true}'>Lab Certified</div>
          <div class="pillar-desc" data-slot="pillar_3_desc" data-slot-extras='{"role":"body","required":true}'>Independently tested for safety and food-grade purity.</div>
        </div>
      </div>
      <div class="disclaimer-line" data-slot="disclaimer" data-slot-extras='{"role":"disclaimer"}'></div>
    </div>`,
  ),
  [
    makeSlot('guarantee_badge', 'badge', 'badge', { defaultValue: 'TRUSTED GUARANTEE' }),
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Backed by Our 2-Year Guarantee',
      placeholderMarkers: ['[Guarantee Headline]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline'),
    makeSlot('pillar_1_title', 'text', 'subheadline', { required: true, sampleText: '30-Day Trial' }),
    makeSlot('pillar_1_desc', 'text', 'body', {
      required: true,
      sampleText: 'Test daily at home with free return shipping.',
    }),
    makeSlot('pillar_2_title', 'text', 'subheadline', { required: true, sampleText: '2-Year Warranty' }),
    makeSlot('pillar_2_desc', 'text', 'body', {
      required: true,
      sampleText: 'Instant unit replacement for any manufacturing issue.',
    }),
    makeSlot('pillar_3_title', 'text', 'subheadline', { required: true, sampleText: 'Lab Certified' }),
    makeSlot('pillar_3_desc', 'text', 'body', {
      required: true,
      sampleText: 'Independently tested for safety and food-grade purity.',
    }),
    makeSlot('disclaimer', 'text', 'disclaimer'),
  ],
);

export const SERIES_FRAMEWORKS: readonly TemplateBlueprint[] = [
  cleanHero,
  lifestyleBanner,
  specTable,
  howToSteps,
  whatsInBox,
  trustGuarantee,
];
