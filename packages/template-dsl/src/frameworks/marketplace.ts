import type { TemplateBlueprint } from '../schemas/template.js';
import { makeBlueprint, makeSlot, wrapFrameworkHtml } from './shared.js';

const marketplaceMainHero = makeBlueprint(
  {
    id: 'marketplace-main-hero',
    name: 'Marketplace Flagship Main Hero',
    mode: 'matrix',
    category: 'marketplace',
    description:
      'High-CTR Amazon/Tmall/Shopee main image pairing a dominant product cutout with minimal architectural spec callouts.',
    styles: ['marketplace-main', 'editorial-clean', 'high-ctr'],
  },
  wrapFrameworkHtml(
    'Marketplace Flagship Main Hero',
    `
    .stage {
      background:
        radial-gradient(circle at 46% 54%, #ffffff 0%, #f6f2eb 58%, #e9e2d5 100%);
      gap: 20px;
    }
    .mh-top {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 20px;
    }
    .mh-titles {
      display: flex;
      flex-direction: column;
      gap: 10px;
      max-width: 72%;
    }
    .mh-eyebrow {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--brand-primary, #245a46);
    }
    .mh-headline {
      font-family: var(--font-display, 'Playfair Display', 'Noto Serif SC', Georgia, serif);
      font-size: 62px;
      font-weight: 700;
      line-height: 1.06;
      letter-spacing: -0.025em;
      color: var(--brand-text, #141517);
    }
    .mh-badge {
      padding: 10px 20px;
      border-radius: 999px;
      background: var(--brand-text, #141517);
      color: #ffffff;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.08em;
      flex-shrink: 0;
    }
    .mh-body {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1.24fr 0.76fr;
      gap: 24px;
      align-items: stretch;
    }
    .mh-visual {
      position: relative;
      height: 100%;
      min-height: 260px;
      border-radius: 24px;
      overflow: hidden;
      background: radial-gradient(circle at 50% 48%, #f4efe6 0%, #e5ddd0 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px;
      box-shadow: 0 24px 48px -20px rgba(20, 21, 23, 0.24);
    }
    .mh-visual .mh-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .mh-visual .mh-fg {
      position: relative;
      z-index: 1;
      max-width: 82%;
      max-height: 88%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 22px 26px rgba(24, 18, 12, 0.28));
    }
    .mh-specs {
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 16px;
    }
    .mh-spec-card {
      flex: 1;
      padding: 22px 24px;
      border-radius: 20px;
      background: rgba(255, 255, 255, 0.92);
      border: 1px solid rgba(20, 21, 23, 0.10);
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: 8px;
    }
    .mh-spec-num {
      font-family: ui-monospace, monospace;
      font-size: 15px;
      font-weight: 700;
      color: var(--brand-accent, #c84b24);
      letter-spacing: 0.08em;
    }
    .mh-spec-val {
      font-size: 24px;
      font-weight: 700;
      line-height: 1.25;
      color: var(--brand-text, #141517);
    }
    .mh-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-top: 16px;
      border-top: 1px solid rgba(20, 21, 23, 0.14);
    }
    .mh-sub {
      font-size: 22px;
      font-weight: 500;
      color: var(--brand-muted, #57534e);
    }
    .cta-btn {
      border-radius: 999px;
      padding: 16px 38px;
      font-size: 22px;
      background: var(--brand-accent, #c84b24);
      color: #ffffff;
    }
    body[data-ratio="9:16"] .mh-body {
      grid-template-columns: 1fr;
      grid-template-rows: 1.25fr auto;
      gap: 20px;
    }
    body[data-ratio="9:16"] .mh-specs {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 12px;
    }
    body[data-ratio="9:16"] .mh-spec-card { padding: 14px; }
    body[data-ratio="9:16"] .mh-spec-val { font-size: 20px; }
    body[data-ratio="16:9"] .mh-headline { font-size: 56px; }
    @media (aspect-ratio: 9/16) {
      .mh-body { grid-template-columns: 1fr; grid-template-rows: 1.25fr auto; gap: 20px; }
      .mh-specs { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
    }
    `,
    `<div class="stage">
      <div class="mh-top">
        <div class="mh-titles">
          <div class="mh-eyebrow" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>FLAGSHIP BESTSELLER</div>
          <h1 class="mh-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Pure Barrier Glow Serum</h1>
        </div>
        <div class="mh-badge" data-slot="badge" data-slot-extras='{"role":"badge"}'>TOP RATED</div>
      </div>
      <div class="mh-body">
        <div class="mh-visual">
          <img class="mh-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image"}' alt="Flagship backdrop" />
          <img class="mh-fg" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Flagship product" />
        </div>
        <div class="mh-specs">
          <div class="mh-spec-card">
            <span class="mh-spec-num">01</span>
            <div class="mh-spec-val" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>15% Pure Niacinamide</div>
          </div>
          <div class="mh-spec-card">
            <span class="mh-spec-num">02</span>
            <div class="mh-spec-val" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>24H Barrier Lock</div>
          </div>
          <div class="mh-spec-card">
            <span class="mh-spec-num">03</span>
            <div class="mh-spec-val" data-slot="callout_3" data-slot-extras='{"role":"body","required":true}'>Zero Sticky Finish</div>
          </div>
        </div>
      </div>
      <div class="mh-footer">
        <div class="mh-sub" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Dermatologist tested for daily radiance</div>
        <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>Shop Flagship</div>
      </div>
    </div>`,
  ),
  [
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'FLAGSHIP BESTSELLER' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Pure Barrier Glow Serum' }),
    makeSlot('badge', 'badge', 'badge', { defaultValue: 'TOP RATED' }),
    makeSlot('scene_bg', 'image', 'hero-image'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: '15% Pure Niacinamide' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: '24H Barrier Lock' }),
    makeSlot('callout_3', 'text', 'body', { required: true, sampleText: 'Zero Sticky Finish' }),
    makeSlot('subheadline', 'text', 'subheadline', { defaultValue: 'Dermatologist tested for daily radiance' }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Shop Flagship' }),
  ],
);

const marketplaceSkuMatrix = makeBlueprint(
  {
    id: 'marketplace-sku-matrix',
    name: 'Marketplace SKU Tier Matrix',
    mode: 'matrix',
    category: 'marketplace',
    description:
      'Anker/Stanley-inspired 3-tier SKU size/bundle comparison card with highlighted flagship pick.',
    styles: ['sku-matrix', 'swiss-grid', 'conversion'],
  },
  wrapFrameworkHtml(
    'Marketplace SKU Tier Matrix',
    `
    .stage {
      background: #f5f2ec;
      gap: 24px;
    }
    .sku-head {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 20px;
      padding-bottom: 18px;
      border-bottom: 1px solid rgba(20, 21, 23, 0.14);
    }
    .sku-eyebrow {
      font-size: 17px;
      font-weight: 700;
      letter-spacing: 0.15em;
      text-transform: uppercase;
      color: var(--brand-primary, #245a46);
      margin-bottom: 8px;
    }
    .sku-headline {
      font-family: var(--font-display, 'Playfair Display', 'Noto Serif SC', Georgia, serif);
      font-size: 56px;
      font-weight: 700;
      line-height: 1.06;
      color: var(--brand-text, #141517);
    }
    .sku-layout {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 0.92fr 1.08fr;
      gap: 32px;
      align-items: stretch;
    }
    .sku-hero {
      border-radius: 22px;
      overflow: hidden;
      background: #e8e1d5;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .sku-hero img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    .sku-tiers {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 14px;
    }
    .sku-tier {
      flex: 1;
      padding: 20px 24px;
      border-radius: 18px;
      background: #ffffff;
      border: 1px solid rgba(20, 21, 23, 0.12);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .sku-tier.is-featured {
      background: #141517;
      border-color: #141517;
      color: #ffffff;
    }
    .sku-tier-info {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .sku-tier-tag {
      font-size: 14px;
      font-weight: 700;
      letter-spacing: 0.1em;
      text-transform: uppercase;
      color: var(--brand-accent, #c84b24);
    }
    .sku-tier.is-featured .sku-tier-tag {
      color: #fbbf24;
    }
    .sku-tier-name {
      font-size: 26px;
      font-weight: 700;
      line-height: 1.2;
    }
    .sku-tier-spec {
      font-size: 19px;
      color: var(--brand-muted, #57534e);
    }
    .sku-tier.is-featured .sku-tier-spec {
      color: #d4d4d8;
    }
    .sku-tier-price {
      font-family: var(--font-display, 'Playfair Display', Georgia, serif);
      font-size: 38px;
      font-weight: 700;
      white-space: nowrap;
    }
    body[data-ratio="9:16"] .sku-layout {
      grid-template-columns: 1fr;
      grid-template-rows: 0.9fr 1.1fr;
      gap: 20px;
    }
    @media (aspect-ratio: 9/16) {
      .sku-layout { grid-template-columns: 1fr; grid-template-rows: 0.9fr 1.1fr; gap: 20px; }
    }
    `,
    `<div class="stage">
      <div class="sku-head">
        <div>
          <div class="sku-eyebrow" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>CHOOSE YOUR EDITION</div>
          <h1 class="sku-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":34}'>Compare Sizes &amp; Value</h1>
        </div>
      </div>
      <div class="sku-layout">
        <div class="sku-hero">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="SKU hero" />
        </div>
        <div class="sku-tiers">
          <div class="sku-tier">
            <div class="sku-tier-info">
              <span class="sku-tier-tag">STARTER · 15ML</span>
              <div class="sku-tier-name" data-slot="sku_1_title" data-slot-extras='{"role":"body","required":true}'>Travel Edition</div>
              <div class="sku-tier-spec" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>2-week trial supply · Carry-on ready</div>
            </div>
            <div class="sku-tier-price" data-slot="sku_1_price" data-slot-extras='{"role":"price"}'>15ml</div>
          </div>
          <div class="sku-tier is-featured">
            <div class="sku-tier-info">
              <div class="sku-tier-tag" data-slot="discount_badge" data-slot-extras='{"role":"badge"}'>BEST VALUE</div>
              <div class="sku-tier-name" data-slot="sku_2_title" data-slot-extras='{"role":"body","required":true}'>Full Size 30ml</div>
              <div class="sku-tier-spec" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>60-day daily routine · Most popular</div>
            </div>
            <div class="sku-tier-price" data-slot="promo_price" data-slot-extras='{"role":"price","required":true}'>$38</div>
          </div>
          <div class="sku-tier">
            <div class="sku-tier-info">
              <span class="sku-tier-tag">DUO SET · 2×30ML</span>
              <div class="sku-tier-name" data-slot="sku_3_title" data-slot-extras='{"role":"body","required":true}'>Value Duo Bundle</div>
              <div class="sku-tier-spec" data-slot="callout_3" data-slot-extras='{"role":"body","required":true}'>4-month supply · Free gift box</div>
            </div>
            <div class="sku-tier-price" data-slot="original_price" data-slot-extras='{"role":"price"}'>$64</div>
          </div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'CHOOSE YOUR EDITION' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Compare Sizes & Value' }),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('sku_1_title', 'text', 'body', { required: true, defaultValue: 'Travel Edition' }),
    makeSlot('sku_1_price', 'text', 'price', { defaultValue: '15ml' }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: '2-week trial supply' }),
    makeSlot('discount_badge', 'badge', 'badge', { defaultValue: 'BEST VALUE' }),
    makeSlot('sku_2_title', 'text', 'body', { required: true, defaultValue: 'Full Size 30ml' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: '60-day daily routine' }),
    makeSlot('promo_price', 'text', 'price', { required: true, sampleText: '$38' }),
    makeSlot('sku_3_title', 'text', 'body', { required: true, defaultValue: 'Value Duo Bundle' }),
    makeSlot('callout_3', 'text', 'body', { required: true, sampleText: '4-month supply' }),
    makeSlot('original_price', 'text', 'price', { defaultValue: '$64' }),
  ],
);

const pdpIngredientAnatomy = makeBlueprint(
  {
    id: 'pdp-ingredient-anatomy',
    name: 'PDP Ingredient & Tech Anatomy',
    mode: 'matrix',
    category: 'pdp-detail',
    description:
      'Dyson/The Ordinary clinical-luxury anatomy breakdown with oversized KPI numerals and Swiss pointer lines.',
    styles: ['anatomy-infographic', 'clinical-luxury', 'swiss-pointer'],
  },
  wrapFrameworkHtml(
    'PDP Ingredient & Tech Anatomy',
    `
    .stage {
      background: radial-gradient(circle at 50% 52%, #fbf9f5 0%, #efeae0 75%, #e5ded1 100%);
      gap: 20px;
    }
    .an-head {
      text-align: center;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .an-eyebrow {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--brand-primary, #245a46);
    }
    .an-headline {
      font-family: var(--font-display, 'Playfair Display', 'Noto Serif SC', Georgia, serif);
      font-size: 54px;
      font-weight: 700;
      line-height: 1.08;
      color: var(--brand-text, #141517);
    }
    .an-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 0.92fr 1.16fr 0.92fr;
      gap: 28px;
      align-items: center;
    }
    .an-col {
      display: flex;
      flex-direction: column;
      gap: 36px;
    }
    .an-node {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding-top: 14px;
      border-top: 1.5px solid rgba(20, 21, 23, 0.28);
    }
    .an-col-left .an-node {
      text-align: left;
    }
    .an-col-right .an-node {
      text-align: right;
    }
    .an-num {
      font-family: var(--font-display, 'Playfair Display', Georgia, serif);
      font-size: 52px;
      font-weight: 700;
      line-height: 1;
      color: var(--brand-text, #141517);
    }
    .an-label {
      font-size: 21px;
      font-weight: 500;
      line-height: 1.3;
      color: var(--brand-muted, #57534e);
    }
    .an-center {
      position: relative;
      height: 100%;
      min-height: 240px;
      border-radius: 26px;
      overflow: hidden;
      background: radial-gradient(circle at 50% 48%, #f4efe6 0%, #e5ddd0 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px;
      box-shadow: 0 24px 48px -20px rgba(20, 21, 23, 0.24);
    }
    .an-center .an-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .an-center .an-fg {
      position: relative;
      z-index: 1;
      max-width: 80%;
      max-height: 88%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 22px 28px rgba(24, 18, 12, 0.30));
    }
    body[data-ratio="4:5"] .an-grid,
    body[data-ratio="9:16"] .an-grid {
      grid-template-columns: 1fr 1fr;
      grid-template-rows: 1.25fr auto;
      gap: 20px 24px;
    }
    body[data-ratio="4:5"] .an-center,
    body[data-ratio="9:16"] .an-center {
      grid-column: 1 / span 2;
      grid-row: 1;
    }
    body[data-ratio="4:5"] .an-col,
    body[data-ratio="9:16"] .an-col {
      gap: 18px;
    }
    body[data-ratio="4:5"] .an-col-right .an-node,
    body[data-ratio="9:16"] .an-col-right .an-node {
      text-align: left;
    }
    body[data-ratio="4:5"] .an-num { font-size: 44px; }
    @media (aspect-ratio: 4/5), (aspect-ratio: 9/16) {
      .an-grid { grid-template-columns: 1fr 1fr; grid-template-rows: 1.25fr auto; gap: 20px 24px; }
      .an-center { grid-column: 1 / span 2; grid-row: 1; }
      .an-col { gap: 18px; }
      .an-col-right .an-node { text-align: left; }
    }
    `,
    `<div class="stage">
      <div class="an-head">
        <div class="an-eyebrow" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>FORMULA ARCHITECTURE</div>
        <h1 class="an-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Inside Every Single Drop</h1>
      </div>
      <div class="an-grid">
        <div class="an-col an-col-left">
          <div class="an-node">
            <div class="an-num" data-slot="metric_1" data-slot-extras='{"role":"spec","required":true}'>15%</div>
            <div class="an-label" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>High-purity brightening complex</div>
          </div>
          <div class="an-node">
            <div class="an-num" data-slot="metric_2" data-slot-extras='{"role":"spec"}'>24H</div>
            <div class="an-label" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>Continuous moisture barrier</div>
          </div>
        </div>
        <div class="an-center">
          <img class="an-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image"}' alt="Anatomy backdrop" />
          <img class="an-fg" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Product anatomy" />
        </div>
        <div class="an-col an-col-right">
          <div class="an-node">
            <div class="an-num" data-slot="metric_3" data-slot-extras='{"role":"spec"}'>pH 5.5</div>
            <div class="an-label" data-slot="callout_3" data-slot-extras='{"role":"body","required":true}'>Balanced for daily comfort</div>
          </div>
          <div class="an-node">
            <div class="an-num" data-slot="metric_4" data-slot-extras='{"role":"spec"}'>0%</div>
            <div class="an-label" data-slot="callout_4" data-slot-extras='{"role":"body"}'>Alcohol &amp; synthetic dye free</div>
          </div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'FORMULA ARCHITECTURE' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Inside Every Single Drop' }),
    makeSlot('scene_bg', 'image', 'hero-image'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('metric_1', 'text', 'spec', { required: true, defaultValue: '15%' }),
    makeSlot('metric_2', 'text', 'spec', { defaultValue: '24H' }),
    makeSlot('metric_3', 'text', 'spec', { defaultValue: 'pH 5.5' }),
    makeSlot('metric_4', 'text', 'spec', { defaultValue: '0%' }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: 'High-purity brightening complex' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: 'Continuous moisture barrier' }),
    makeSlot('callout_3', 'text', 'body', { required: true, sampleText: 'Balanced for daily comfort' }),
    makeSlot('callout_4', 'text', 'body', { defaultValue: 'Alcohol & synthetic dye free' }),
  ],
);

const pdpLongStory = makeBlueprint(
  {
    id: 'pdp-long-story',
    name: 'PDP Vertical Detail Story Module',
    mode: 'matrix',
    category: 'pdp-detail',
    description:
      'Tmall Flagship & Amazon Premium A+ vertical storytelling block with atmospheric hero, serif narrative, and 3-column lab proof metrics.',
    styles: ['pdp-long-scroll', 'storytelling', 'lab-proof'],
  },
  wrapFrameworkHtml(
    'PDP Vertical Detail Story Module',
    `
    .stage {
      padding: 0;
      background: #f5f0e7;
    }
    .ps-wrap {
      width: 100%;
      height: 100%;
      display: grid;
      grid-template-rows: 1.24fr 0.76fr;
    }
    .ps-hero {
      position: relative;
      overflow: hidden;
      background: radial-gradient(circle at 50% 48%, #f3ede3 0%, #e4dccd 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 64px 48px 44px;
    }
    .ps-hero .ps-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .ps-hero .ps-fg {
      position: relative;
      z-index: 1;
      max-width: 76%;
      max-height: 86%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 26px 32px rgba(24, 18, 12, 0.30));
    }
    .ps-eyebrow-float {
      position: absolute;
      top: 40px;
      left: 48px;
      z-index: 2;
      padding: 9px 20px;
      border-radius: 999px;
      background: rgba(20, 21, 23, 0.76);
      color: #ffffff;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.14em;
      text-transform: uppercase;
    }
    .ps-body {
      padding: 48px var(--sz-right, 52px) var(--sz-bottom, 52px) var(--sz-left, 52px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 28px;
    }
    .ps-headline {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 62px;
      font-weight: 700;
      line-height: 1.08;
      letter-spacing: -0.02em;
      color: var(--brand-text, #141517);
      margin-bottom: 14px;
    }
    .ps-sub {
      font-size: 25px;
      line-height: 1.48;
      color: var(--brand-muted, #57534e);
    }
    .ps-metrics {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      border-top: 1px solid rgba(20, 21, 23, 0.18);
      border-bottom: 1px solid rgba(20, 21, 23, 0.18);
    }
    .ps-metric {
      padding: 26px 18px;
      display: flex;
      flex-direction: column;
      gap: 8px;
      border-right: 1px solid rgba(20, 21, 23, 0.14);
    }
    .ps-metric:first-child { padding-left: 0; }
    .ps-metric:last-child { border-right: 0; padding-right: 0; }
    .ps-val {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 56px;
      font-weight: 700;
      color: var(--brand-primary, #245a46);
      line-height: 1;
    }
    .ps-lbl {
      font-size: 18px;
      color: var(--brand-text, #1c1d20);
      line-height: 1.3;
    }
    .ps-foot {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .ps-rating {
      font-size: 20px;
      font-weight: 600;
      color: var(--brand-text, #141517);
    }
    .cta-btn {
      border-radius: 999px;
      padding: 15px 34px;
      font-size: 21px;
      background: var(--brand-text, #141517);
      color: #ffffff;
    }
    body[data-ratio="16:9"] .ps-wrap {
      grid-template-rows: 1fr;
      grid-template-columns: 0.95fr 1.05fr;
    }
    body[data-ratio="16:9"] .ps-body {
      padding: 48px 56px;
    }
    body[data-ratio="1:1"] .ps-headline { font-size: 46px; }
    body[data-ratio="1:1"] .ps-val { font-size: 40px; }
    body[data-ratio="1:1"] .ps-body { padding: 28px 44px 36px; gap: 14px; }
    @media (aspect-ratio: 16/9) {
      .ps-wrap { grid-template-rows: 1fr; grid-template-columns: 0.95fr 1.05fr; }
    }
    `,
    `<div class="stage">
      <div class="ps-wrap">
        <div class="ps-hero">
          <img class="ps-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image"}' alt="Detail story backdrop" />
          <img class="ps-fg" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Detail story visual" />
          <div class="ps-eyebrow-float" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>CONSUMER TESTED</div>
        </div>
        <div class="ps-body">
          <div>
            <h1 class="ps-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Visible Calm From Day One</h1>
            <p class="ps-sub" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Designed for effortless layering under morning sunscreen or evening care.</p>
          </div>
          <div class="ps-metrics">
            <div class="ps-metric">
              <div class="ps-val" data-slot="metric_1" data-slot-extras='{"role":"spec","required":true}'>96%</div>
              <div class="ps-lbl" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>Felt lighter finish</div>
            </div>
            <div class="ps-metric">
              <div class="ps-val" data-slot="metric_2" data-slot-extras='{"role":"spec"}'>14D</div>
              <div class="ps-lbl" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>Brighter tone look</div>
            </div>
            <div class="ps-metric">
              <div class="ps-val" data-slot="metric_3" data-slot-extras='{"role":"spec"}'>30s</div>
              <div class="ps-lbl" data-slot="callout_3" data-slot-extras='{"role":"body","required":true}'>Fast velvet absorb</div>
            </div>
          </div>
          <div class="ps-foot">
            <div class="ps-rating" data-slot="rating" data-slot-extras='{"role":"body"}'>4.9 ★ (1,200+ reviews)</div>
            <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>Learn More</div>
          </div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'CONSUMER TESTED' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Visible Calm From Day One' }),
    makeSlot('subheadline', 'text', 'subheadline', { defaultValue: 'Designed for effortless layering under morning care.' }),
    makeSlot('metric_1', 'text', 'spec', { required: true, defaultValue: '96%' }),
    makeSlot('metric_2', 'text', 'spec', { defaultValue: '14D' }),
    makeSlot('metric_3', 'text', 'spec', { defaultValue: '30s' }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: 'Felt lighter finish' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: 'Brighter tone look' }),
    makeSlot('callout_3', 'text', 'body', { required: true, sampleText: 'Fast velvet absorb' }),
    makeSlot('rating', 'text', 'body', { defaultValue: '4.9 ★ (1,200+ reviews)' }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Learn More' }),
  ],
);

export const MARKETPLACE_FRAMEWORKS: readonly TemplateBlueprint[] = [
  marketplaceMainHero,
  marketplaceSkuMatrix,
  pdpIngredientAnatomy,
  pdpLongStory,
];
