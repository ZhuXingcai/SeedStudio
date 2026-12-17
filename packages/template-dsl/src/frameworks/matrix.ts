import type { TemplateBlueprint } from '../schemas/template.js';
import { makeBlueprint, makeSlot, wrapFrameworkHtml } from './shared.js';

const usVsThem = makeBlueprint(
  {
    id: 'us-vs-them',
    name: 'Us vs Them Comparison',
    mode: 'matrix',
    category: 'comparison-ad',
    description: 'High-contrast two-column comparison split highlighting product superiority over generic alternatives.',
    styles: ['clean-comparison', 'conversion-ad'],
  },
  wrapFrameworkHtml(
    'Us vs Them',
    `
    .stage { background: var(--brand-surface, #f8fafc); }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 56px;
      line-height: 1.15;
      color: var(--brand-text, #0f172a);
      text-align: center;
    }
    .grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      position: relative;
    }
    .col {
      border-radius: 24px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 12px;
      min-height: 0;
      overflow: hidden;
    }
    .col-us {
      background: linear-gradient(165deg, #16213e 0%, #0f172a 100%);
      color: #ffffff;
      box-shadow: 0 18px 36px rgba(15, 23, 42, 0.22);
    }
    .col-them {
      background: #eceff4;
      color: #1e293b;
      border: 1.5px solid #cbd5e1;
    }
    .col-label {
      font-size: 28px;
      font-weight: 700;
      line-height: 1.2;
      text-align: center;
    }
    .col-img-wrap {
      flex: 1;
      min-height: 60px;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .col-img-wrap img {
      width: 100%;
      height: 100%;
      max-height: 200px;
      object-fit: contain;
    }
    .points {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .point {
      font-size: 22px;
      line-height: 1.28;
      padding: 10px 14px;
      border-radius: 12px;
    }
    .col-us .point { background: #1e293b; color: #f8fafc; }
    .col-them .point { background: #cbd5e1; color: #0f172a; }
    .footer-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-shrink: 0;
    }
    .vs-pill {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 28px;
      font-weight: 700;
      padding: 10px 20px;
      border-radius: 999px;
      background: var(--brand-primary, #2563eb);
      color: #ffffff;
    }
    body[data-ratio="9:16"] .grid {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr 1fr;
    }
    body[data-ratio="9:16"] .col { padding: 18px; gap: 8px; }
    body[data-ratio="9:16"] .col-img-wrap img { max-height: 160px; }
    body[data-ratio="9:16"] .headline { font-size: 54px; }
    body[data-ratio="16:9"] .headline { font-size: 48px; }
    body[data-ratio="16:9"] .col-img-wrap img { max-height: 160px; }
    @media (max-aspect-ratio: 4/5) {
      .grid { grid-template-columns: 1fr; }
    }
    @media (aspect-ratio: 9/16) {
      .grid { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr; }
      .col { padding: 18px; gap: 8px; }
      .col-img-wrap img { max-height: 160px; }
      .headline { font-size: 54px; }
    }
    @media (min-aspect-ratio: 16/9) {
      .headline { font-size: 48px; }
      .col-img-wrap img { max-height: 160px; }
    }
    `,
    `<div class="stage">
      <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":40}'>Why Switch Today</h1>
      <div class="grid">
        <div class="col col-us">
          <div class="col-label" data-slot="us_label" data-slot-extras='{"role":"subheadline","required":true}'>Our Brand</div>
          <div class="col-img-wrap">
            <img data-slot="us_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Our product" />
          </div>
          <div class="points">
            <div class="point" data-slot="us_point_1" data-slot-extras='{"role":"body","required":true}'>Pure active formula</div>
            <div class="point" data-slot="us_point_2" data-slot-extras='{"role":"body","required":true}'>48-hour hydration lock</div>
            <div class="point" data-slot="us_point_3" data-slot-extras='{"role":"body","required":true}'>Zero harsh fillers</div>
          </div>
        </div>
        <div class="col col-them">
          <div class="col-label" data-slot="them_label" data-slot-extras='{"role":"subheadline","required":true}'>Generic Option</div>
          <div class="col-img-wrap">
            <img data-slot="them_image" data-slot-extras='{"role":"hero-image"}' alt="Generic alternative" />
          </div>
          <div class="points">
            <div class="point" data-slot="them_point_1" data-slot-extras='{"role":"body","required":true}'>Diluted ingredients</div>
            <div class="point" data-slot="them_point_2" data-slot-extras='{"role":"body","required":true}'>Fades after 2 hours</div>
            <div class="point" data-slot="them_point_3" data-slot-extras='{"role":"body","required":true}'>Synthetic fragrances</div>
          </div>
        </div>
      </div>
      <div class="footer-row">
        <div class="vs-pill" data-slot="vs_badge" data-slot-extras='{"role":"decoration"}'>VS</div>
        <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>Upgrade Now</div>
      </div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Why Switch Today',
      placeholderMarkers: ['[Headline: Why Switch]'],
      maxChars: 40,
    }),
    makeSlot('us_label', 'text', 'subheadline', { required: true, defaultValue: 'Ours' }),
    makeSlot('them_label', 'text', 'subheadline', { required: true, defaultValue: 'Theirs' }),
    makeSlot('us_image', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('them_image', 'image', 'hero-image'),
    makeSlot('us_point_1', 'text', 'body', { required: true, sampleText: 'Pure active formula' }),
    makeSlot('us_point_2', 'text', 'body', { required: true, sampleText: '48-hour hydration lock' }),
    makeSlot('us_point_3', 'text', 'body', { required: true, sampleText: 'Zero harsh fillers' }),
    makeSlot('them_point_1', 'text', 'body', { required: true, sampleText: 'Diluted ingredients' }),
    makeSlot('them_point_2', 'text', 'body', { required: true, sampleText: 'Fades after 2 hours' }),
    makeSlot('them_point_3', 'text', 'body', { required: true, sampleText: 'Synthetic fragrances' }),
    makeSlot('vs_badge', 'badge', 'decoration', { defaultValue: 'VS' }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Shop Now' }),
  ],
);

const beforeAfter = makeBlueprint(
  {
    id: 'before-after',
    name: 'Before & After Transformation',
    mode: 'matrix',
    category: 'transformation-ad',
    description: 'Split visual transformation layout comparing before and after states with crisp labels.',
    styles: ['split-visual', 'proof-ad'],
  },
  wrapFrameworkHtml(
    'Before & After',
    `
    .stage { background: #0f172a; color: #ffffff; }
    .header { display: flex; flex-direction: column; gap: 10px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 56px;
      line-height: 1.12;
      color: #ffffff;
    }
    .subheadline { font-size: 24px; color: #cbd5e1; line-height: 1.3; }
    .split {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 20px;
    }
    .panel {
      display: flex;
      flex-direction: column;
      gap: 12px;
      background: #1e293b;
      border-radius: 20px;
      padding: 16px;
      min-height: 0;
    }
    .panel img {
      flex: 1;
      min-height: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      border-radius: 14px;
    }
    .panel-label {
      font-size: 24px;
      font-weight: 700;
      text-align: center;
      padding: 10px 18px;
      border-radius: 999px;
      background: #334155;
      color: #ffffff;
    }
    .panel-after .panel-label {
      background: var(--brand-primary, #2563eb);
    }
    body[data-ratio="9:16"] .split,
    body[data-ratio="4:5"] .split {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr 1fr;
    }
    body[data-ratio="1:1"] .subheadline { display: none; }
    @media (max-aspect-ratio: 4/5) {
      .split { grid-template-columns: 1fr; grid-template-rows: 1fr 1fr; }
    }
    @media (aspect-ratio: 1/1) {
      .subheadline { display: none; }
    }
    `,
    `<div class="stage">
      <div class="header">
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":38}'>Visible Results in 14 Days</h1>
        <div class="subheadline" data-slot="subheadline" data-ratio-rule="hide:1:1" data-slot-extras='{"role":"subheadline"}'>Real transformation without complicated steps</div>
      </div>
      <div class="split">
        <div class="panel panel-before">
          <div class="panel-label" data-slot="before_label" data-slot-extras='{"role":"badge","required":true}'>BEFORE</div>
          <img data-slot="before_image" data-slot-extras='{"role":"hero-image","required":true}' alt="Before" />
        </div>
        <div class="panel panel-after">
          <div class="panel-label" data-slot="after_label" data-slot-extras='{"role":"badge","required":true}'>AFTER</div>
          <img data-slot="after_image" data-slot-extras='{"role":"hero-image","required":true}' alt="After" />
        </div>
      </div>
      <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>See How It Works</div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Visible Results in 14 Days',
      placeholderMarkers: ['[Headline: Before & After]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline', { supportedRatios: ['4:5', '9:16', '16:9'] }),
    makeSlot('before_label', 'badge', 'badge', { required: true, defaultValue: 'BEFORE' }),
    makeSlot('after_label', 'badge', 'badge', { required: true, defaultValue: 'AFTER' }),
    makeSlot('before_image', 'image', 'hero-image', { required: true }),
    makeSlot('after_image', 'image', 'hero-image', { required: true }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Try Risk-Free' }),
  ],
);

const featureCallout = makeBlueprint(
  {
    id: 'feature-callout',
    name: 'Feature Callout Hero',
    mode: 'matrix',
    category: 'feature-ad',
    description: 'Centered product cutout surrounded by 3–4 concise benefit callout cards.',
    styles: ['product-focus', 'clean-cards'],
  },
  wrapFrameworkHtml(
    'Feature Callout',
    `
    .stage {
      background: linear-gradient(155deg, #f7f4ee 0%, #efe9de 100%);
      gap: 28px;
    }
    .fc-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 0.96fr 1.04fr;
      gap: 40px;
      align-items: stretch;
    }
    .fc-copy {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 20px;
      min-width: 0;
    }
    .headline {
      font-family: var(--font-display, 'Playfair Display', 'Noto Serif SC', Georgia, serif);
      font-size: 62px;
      font-weight: 700;
      line-height: 1.06;
      letter-spacing: -0.025em;
      color: var(--brand-text, #141517);
      text-align: left;
    }
    .callout-list {
      display: flex;
      flex-direction: column;
      border-top: 1px solid rgba(20, 21, 23, 0.16);
    }
    .callout-item {
      display: grid;
      grid-template-columns: 40px 1fr;
      align-items: baseline;
      gap: 14px;
      padding: 18px 0;
      border-bottom: 1px solid rgba(20, 21, 23, 0.14);
    }
    .callout-idx {
      font-family: ui-monospace, monospace;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: var(--brand-primary, #245a46);
    }
    .callout-text {
      font-size: 24px;
      font-weight: 500;
      line-height: 1.32;
      color: var(--brand-text, #1c1d20);
    }
    .cta-row {
      display: flex;
      align-items: center;
      justify-content: flex-start;
      flex-shrink: 0;
    }
    .cta-btn {
      border-radius: 999px;
      padding: 18px 40px;
      font-size: 24px;
      background: var(--brand-text, #141517);
      color: #ffffff;
      letter-spacing: 0.02em;
    }
    .hero-box {
      height: 100%;
      min-height: 260px;
      border-radius: 24px;
      overflow: hidden;
      background: #e7e0d3;
      display: flex;
      align-items: center;
      justify-content: center;
      position: relative;
      box-shadow: 0 24px 48px -18px rgba(20, 21, 23, 0.22);
    }
    .hero-box img {
      width: 100%;
      height: 100%;
      object-fit: cover;
    }
    body[data-ratio="1:1"] .headline { font-size: 54px; }
    body[data-ratio="1:1"] .callout-item { padding: 13px 0; }
    body[data-ratio="1:1"] .callout-text { font-size: 22px; }
    body[data-ratio="9:16"] .fc-grid {
      grid-template-columns: 1fr;
      grid-template-rows: 1.05fr 0.95fr;
      gap: 28px;
    }
    body[data-ratio="9:16"] .hero-box { order: -1; }
    body[data-ratio="9:16"] .headline { font-size: 62px; }
    body[data-ratio="16:9"] .fc-grid {
      grid-template-columns: 1.02fr 0.98fr;
      gap: 56px;
    }
    body[data-ratio="16:9"] .headline { font-size: 64px; }
    @media (aspect-ratio: 9/16) {
      .fc-grid { grid-template-columns: 1fr; grid-template-rows: 1.05fr 0.95fr; gap: 28px; }
      .hero-box { order: -1; }
    }
    `,
    `<div class="stage">
      <div class="fc-grid">
        <div class="fc-copy">
          <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Engineered for Everyday Performance</h1>
          <div class="callout-list">
            <div class="callout-item">
              <span class="callout-idx">01</span>
              <div class="callout-text" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>Featherlight 180g frame</div>
            </div>
            <div class="callout-item">
              <span class="callout-idx">02</span>
              <div class="callout-text" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>Fast USB-C 20-min charge</div>
            </div>
            <div class="callout-item">
              <span class="callout-idx">03</span>
              <div class="callout-text" data-slot="callout_3" data-slot-extras='{"role":"body","required":true}'>IPX7 waterproof seal</div>
            </div>
            <div class="callout-item" data-ratio-rule="hide:9:16">
              <span class="callout-idx">04</span>
              <div class="callout-text" data-slot="callout_4" data-ratio-rule="hide:9:16" data-slot-extras='{"role":"body"}'>2-year replacement warranty</div>
            </div>
          </div>
          <div class="cta-row">
            <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>Explore Specs</div>
          </div>
        </div>
        <div class="hero-box">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Product hero" />
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Engineered for Everyday Performance',
      placeholderMarkers: ['[Headline: Key Features]'],
    }),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: 'Featherlight 180g frame' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: 'Fast USB-C 20-min charge' }),
    makeSlot('callout_3', 'text', 'body', { required: true, sampleText: 'IPX7 waterproof seal' }),
    makeSlot('callout_4', 'text', 'body', { supportedRatios: ['1:1', '4:5', '16:9'] }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Shop Now' }),
  ],
);

const socialProof = makeBlueprint(
  {
    id: 'social-proof',
    name: 'Social Proof Review Card',
    mode: 'matrix',
    category: 'social-proof-ad',
    description: 'Customer testimonial card paired with star rating badge and lifestyle scene.',
    styles: ['editorial-review', 'trust-ad'],
  },
  wrapFrameworkHtml(
    'Social Proof',
    `
    .stage { background: #0f172a; }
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
      background: linear-gradient(
        180deg,
        rgba(15, 23, 42, 0.56) 0%,
        rgba(15, 23, 42, 0.16) 46%,
        rgba(15, 23, 42, 0.66) 100%
      );
      z-index: 1;
    }
    .content {
      position: relative;
      z-index: 2;
      flex: 1;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 20px;
    }
    .review-card {
      background: #fffdf9;
      color: #0f172a;
      border-radius: 24px;
      padding: 36px;
      border-top: 6px solid var(--brand-primary, #2563eb);
      box-shadow: 0 22px 48px rgba(15, 23, 42, 0.26);
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .stars {
      font-size: 36px;
      color: #a16207;
      letter-spacing: 4px;
    }
    .quote {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 44px;
      line-height: 1.22;
      color: #0f172a;
    }
    .author { font-size: 24px; font-weight: 700; color: #334155; }
    .bottom-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 20px;
    }
    body[data-ratio="16:9"] .content {
      flex-direction: row;
      align-items: center;
    }
    body[data-ratio="16:9"] .review-card { flex: 1.4; }
    @media (min-aspect-ratio: 16/9) {
      .content { flex-direction: row; align-items: center; }
      .review-card { flex: 1.4; }
    }
    `,
    `<div class="stage">
      <img class="scene-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image","required":true}' alt="Lifestyle backdrop" />
      <div class="scrim"></div>
      <div class="content">
        <div class="badge-pill" data-slot="verified_badge" data-slot-extras='{"role":"badge"}'>VERIFIED BUYER</div>
        <div class="review-card">
          <div class="stars" data-slot="stars" data-slot-extras='{"role":"decoration"}'>★★★★★</div>
          <h1 class="quote" data-slot="quote" data-slot-extras='{"role":"headline","required":true,"maxChars":90}'>"Replaced three products in my morning routine."</h1>
          <div class="author" data-slot="author" data-slot-extras='{"role":"subheadline","required":true}'>Maya T. — Seattle</div>
        </div>
        <div class="bottom-bar">
          <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>Read 2,400+ Reviews</div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image', { required: true }),
    makeSlot('verified_badge', 'badge', 'badge', { defaultValue: 'VERIFIED BUYER' }),
    makeSlot('stars', 'badge', 'decoration', { defaultValue: '★★★★★' }),
    makeSlot('quote', 'text', 'headline', {
      required: true,
      sampleText: '"Replaced three products in my morning routine."',
      placeholderMarkers: ['[Customer Quote]'],
    }),
    makeSlot('author', 'text', 'subheadline', {
      required: true,
      sampleText: 'Maya T. — Seattle',
      placeholderMarkers: ['[Customer Name]'],
    }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Shop Best Seller' }),
  ],
);

const ugcNote = makeBlueprint(
  {
    id: 'ugc-note',
    name: 'UGC Native Note Card',
    mode: 'matrix',
    category: 'ugc-ad',
    description: 'Native sticky-note / creator memo aesthetic layered over a full-bleed background scene.',
    styles: ['ugc-native', 'organic-social'],
  },
  wrapFrameworkHtml(
    'UGC Note',
    `
    .stage { background: #1e293b; justify-content: center; }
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
      background: linear-gradient(
        180deg,
        rgba(15, 23, 42, 0.54) 0%,
        rgba(15, 23, 42, 0.22) 48%,
        rgba(15, 23, 42, 0.62) 100%
      );
      z-index: 1;
    }
    .note-wrap {
      position: relative;
      z-index: 2;
      background: #fefce8;
      color: #1c1917;
      border-radius: 26px;
      padding: 40px;
      box-shadow: 0 22px 48px rgba(15, 23, 42, 0.30);
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .note-tag {
      display: inline-block;
      font-size: 22px;
      font-weight: 700;
      color: #ffffff;
      background: #0f172a;
      padding: 10px 20px;
      border-radius: 999px;
      width: fit-content;
    }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 48px;
      line-height: 1.18;
      color: #0f172a;
    }
    .body-copy { font-size: 28px; line-height: 1.4; color: #292524; }
    .footer {
      position: relative;
      z-index: 2;
      display: flex;
      justify-content: flex-start;
    }
    `,
    `<div class="stage">
      <img class="scene-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image","required":true}' alt="Background scene" />
      <div class="scrim"></div>
      <div class="note-wrap">
        <div class="note-tag" data-slot="note_tag" data-slot-extras='{"role":"badge"}'>QUICK NOTE</div>
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":48}'>Why I stopped buying single-use pods</h1>
        <p class="body-copy" data-slot="body" data-slot-extras='{"role":"body","required":true,"maxChars":120}'>Refillable steel capsules cut my weekly waste to zero and pull richer crema every morning.</p>
      </div>
      <div class="footer">
        <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>See the Starter Kit</div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image', { required: true }),
    makeSlot('note_tag', 'badge', 'badge', { defaultValue: 'CREATOR NOTE' }),
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Why I stopped buying single-use pods',
      placeholderMarkers: ['[Note Hook]'],
    }),
    makeSlot('body', 'text', 'body', {
      required: true,
      sampleText: 'Refillable steel capsules cut my weekly waste to zero and pull richer crema every morning.',
      placeholderMarkers: ['[Note Story]'],
    }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Learn More' }),
  ],
);

const boldHookHero = makeBlueprint(
  {
    id: 'bold-hook-hero',
    name: 'Bold Hook Hero',
    mode: 'matrix',
    category: 'hook-ad',
    description: 'High-impact top hook headline with centered product cutout over a full-bleed background and CTA.',
    styles: ['bold-hook', 'high-contrast'],
  },
  wrapFrameworkHtml(
    'Bold Hook Hero',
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
      background: linear-gradient(
        180deg,
        rgba(15, 23, 42, 0.84) 0%,
        rgba(15, 23, 42, 0.62) 28%,
        rgba(15, 23, 42, 0.06) 54%,
        rgba(15, 23, 42, 0.10) 76%,
        rgba(15, 23, 42, 0.80) 100%
      );
      z-index: 1;
    }
    .inner {
      position: relative;
      z-index: 2;
      flex: 1;
      min-height: 0;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 20px;
    }
    .top-stack { display: flex; flex-direction: column; gap: 14px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 68px;
      line-height: 1.06;
      letter-spacing: -0.02em;
      color: #ffffff;
    }
    .subheadline { font-size: 28px; line-height: 1.32; color: #f1f5f9; }
    .hero-wrap {
      flex: 1;
      min-height: 180px;
      display: flex;
      align-items: flex-end;
      justify-content: center;
      padding-bottom: 10px;
    }
    .hero-wrap img {
      width: 100%;
      height: 100%;
      object-fit: contain;
      object-position: center bottom;
      filter: drop-shadow(0 20px 26px rgba(15, 23, 42, 0.28));
    }
    .cta-btn {
      border-radius: 999px;
      padding: 20px 44px;
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.28);
    }
    .bottom-stack { display: flex; flex-direction: column; gap: 12px; }
    .disclaimer-line { color: #e2e8f0; }
    body[data-ratio="16:9"] .scrim {
      background: linear-gradient(
        90deg,
        rgba(15, 23, 42, 0.86) 0%,
        rgba(15, 23, 42, 0.64) 44%,
        rgba(15, 23, 42, 0.08) 72%,
        rgba(15, 23, 42, 0.04) 100%
      );
    }
    body[data-ratio="16:9"] .inner {
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      grid-template-rows: 1fr auto;
      align-items: center;
    }
    body[data-ratio="16:9"] .hero-wrap { grid-column: 2; grid-row: 1 / span 2; height: 100%; }
    body[data-ratio="16:9"] .bottom-stack { grid-column: 1; grid-row: 2; }
    @media (min-aspect-ratio: 16/9) {
      .inner { display: grid; grid-template-columns: 1.15fr 0.85fr; grid-template-rows: 1fr auto; align-items: center; }
      .hero-wrap { grid-column: 2; grid-row: 1 / span 2; height: 100%; }
      .bottom-stack { grid-column: 1; grid-row: 2; }
    }
    `,
    `<div class="stage">
      <img class="scene-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image","required":true}' alt="Scene background" />
      <div class="scrim"></div>
      <div class="inner">
        <div class="top-stack">
          <div class="badge-pill" data-slot="badge" data-slot-extras='{"role":"badge"}'>BEST SELLER</div>
          <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Zero Spill. Pure Focus.</h1>
          <div class="subheadline" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Triple-wall vacuum insulation keeps drinks icy for 36 hours</div>
        </div>
        <div class="hero-wrap">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Featured product" />
        </div>
        <div class="bottom-stack">
          <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Claim Offer</div>
          <div class="disclaimer-line" data-slot="disclaimer" data-slot-extras='{"role":"disclaimer"}'></div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image', { required: true }),
    makeSlot('badge', 'badge', 'badge', { defaultValue: 'NEW DROP' }),
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Zero Spill. Pure Focus.',
      placeholderMarkers: ['[Bold Hook Headline]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Shop Now' }),
    makeSlot('disclaimer', 'text', 'disclaimer'),
  ],
);

const priceAnchor = makeBlueprint(
  {
    id: 'price-anchor',
    name: 'Price Anchor Offer',
    mode: 'matrix',
    category: 'offer-ad',
    description: 'Promotional price comparison card pairing strikethrough anchor price, promo price, and discount badge.',
    styles: ['promo-offer', 'conversion-ad'],
  },
  wrapFrameworkHtml(
    'Price Anchor',
    `
    .stage {
      background: linear-gradient(160deg, #f6f1e8 0%, #ebe3d5 100%);
      gap: 24px;
    }
    .pa-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 18px;
      border-bottom: 1px solid rgba(20, 21, 23, 0.14);
    }
    .eyebrow-badge {
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.16em;
      text-transform: uppercase;
      color: var(--brand-primary, #245a46);
    }
    .discount-stamp {
      padding: 8px 18px;
      border-radius: 999px;
      background: var(--brand-accent, #c84b24);
      color: #ffffff;
      font-size: 18px;
      font-weight: 700;
      letter-spacing: 0.08em;
    }
    .pa-main {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1.08fr 0.92fr;
      gap: 36px;
      align-items: stretch;
    }
    .hero-wrap {
      position: relative;
      height: 100%;
      min-height: 220px;
      border-radius: 22px;
      overflow: hidden;
      background: radial-gradient(circle at 50% 48%, #f4efe6 0%, #e5ddd0 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 28px;
      box-shadow: 0 22px 44px -18px rgba(20, 21, 23, 0.24);
    }
    .hero-wrap .hero-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .hero-wrap .hero-fg {
      position: relative;
      z-index: 1;
      max-width: 82%;
      max-height: 88%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 22px 28px rgba(24, 18, 12, 0.30));
    }
    .pa-editorial {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 20px;
      padding: 8px 0;
    }
    .headline {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 58px;
      font-weight: 700;
      line-height: 1.08;
      letter-spacing: -0.02em;
      color: var(--brand-text, #141517);
    }
    .price-lockup {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 24px 0;
      border-top: 1px solid rgba(20, 21, 23, 0.14);
      border-bottom: 1px solid rgba(20, 21, 23, 0.14);
    }
    .prices {
      display: flex;
      align-items: baseline;
      gap: 18px;
    }
    .promo-price {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 86px;
      font-weight: 700;
      line-height: 0.96;
      letter-spacing: -0.025em;
      color: var(--brand-text, #141517);
    }
    .orig-price {
      font-size: 32px;
      font-weight: 500;
      text-decoration: line-through;
      color: var(--brand-muted, #78716c);
    }
    .bottom {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 12px;
    }
    .cta-btn {
      border-radius: 999px;
      padding: 18px 42px;
      font-size: 24px;
      background: var(--brand-text, #141517);
      color: #ffffff;
    }
    body[data-ratio="4:5"] .pa-main,
    body[data-ratio="9:16"] .pa-main {
      grid-template-columns: 1fr;
      grid-template-rows: 1.15fr auto;
      gap: 24px;
    }
    body[data-ratio="4:5"] .headline { font-size: 54px; }
    body[data-ratio="4:5"] .promo-price { font-size: 76px; }
    body[data-ratio="4:5"] .pa-editorial { gap: 16px; }
    body[data-ratio="4:5"] .price-lockup {
      flex-direction: row;
      align-items: center;
      justify-content: space-between;
      padding: 18px 0;
    }
    body[data-ratio="9:16"] .headline { font-size: 60px; }
    body[data-ratio="16:9"] .headline { font-size: 62px; }
    @media (aspect-ratio: 4/5) {
      .pa-main { grid-template-columns: 1fr; grid-template-rows: 1.15fr auto; gap: 24px; }
      .price-lockup { flex-direction: row; align-items: center; justify-content: space-between; padding: 18px 0; }
    }
    @media (aspect-ratio: 9/16) {
      .pa-main { grid-template-columns: 1fr; grid-template-rows: 1.15fr auto; gap: 24px; }
    }
    `,
    `<div class="stage">
      <div class="pa-top">
        <div class="eyebrow-badge" data-slot="badge" data-slot-extras='{"role":"badge"}'>LIMITED OFFER</div>
        <div class="discount-stamp" data-slot="discount_badge" data-slot-extras='{"role":"badge","required":true}'>SAVE 38%</div>
      </div>
      <div class="pa-main">
        <div class="hero-wrap">
          <img class="hero-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image"}' alt="Offer backdrop" />
          <img class="hero-fg" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Offer product" />
        </div>
        <div class="pa-editorial">
          <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":34}'>Studio Desk Lamp Pro</h1>
          <div class="price-lockup">
            <div class="prices">
              <div class="promo-price" data-slot="promo_price" data-slot-extras='{"role":"price","required":true}'>$79</div>
              <div class="orig-price" data-slot="original_price" data-slot-extras='{"role":"price","required":true}'>$129</div>
            </div>
            <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Get Deal</div>
          </div>
          <div class="bottom">
            <div class="disclaimer-line" data-slot="disclaimer" data-slot-extras='{"role":"disclaimer"}'></div>
          </div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('badge', 'badge', 'badge', { defaultValue: 'LIMITED OFFER' }),
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Studio Desk Lamp Pro',
      placeholderMarkers: ['[Offer Headline]'],
    }),
    makeSlot('scene_bg', 'image', 'hero-image'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('original_price', 'text', 'price', { required: true, sampleText: '$129' }),
    makeSlot('promo_price', 'text', 'price', { required: true, sampleText: '$79' }),
    makeSlot('discount_badge', 'badge', 'badge', { required: true, defaultValue: 'SAVE 40%' }),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Claim Discount' }),
    makeSlot('disclaimer', 'text', 'disclaimer'),
  ],
);

const bundleValue = makeBlueprint(
  {
    id: 'bundle-value',
    name: 'Bundle Value Stack',
    mode: 'matrix',
    category: 'bundle-ad',
    description: 'Kit breakdown highlighting itemized inclusions against a single bundle price.',
    styles: ['value-stack', 'offer-ad'],
  },
  wrapFrameworkHtml(
    'Bundle Value',
    `
    .stage { background: var(--brand-surface, #f8fafc); }
    .top { display: flex; flex-direction: column; gap: 10px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 52px;
      line-height: 1.15;
      color: var(--brand-text, #0f172a);
    }
    .grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 24px;
      align-items: center;
    }
    .hero-wrap {
      height: 100%;
      min-height: 180px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hero-wrap img { width: 100%; height: 100%; object-fit: contain; }
    .stack-card {
      background: #ffffff;
      border: 2px solid #cbd5e1;
      border-radius: 22px;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .item-row {
      font-size: 24px;
      font-weight: 600;
      color: #0f172a;
      padding: 12px 16px;
      background: #f1f5f9;
      border-radius: 12px;
    }
    .bundle-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      background: #0f172a;
      color: #ffffff;
      padding: 20px 28px;
      border-radius: 18px;
    }
    .price-group { display: flex; align-items: baseline; gap: 16px; }
    .bundle-price {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 46px;
      color: #ffffff;
    }
    .compare-value { font-size: 24px; text-decoration: line-through; color: #cbd5e1; }
    body[data-ratio="9:16"] .grid,
    body[data-ratio="4:5"] .grid {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr auto;
    }
    body[data-ratio="1:1"] .item-4 { display: none; }
    @media (max-aspect-ratio: 4/5) {
      .grid { grid-template-columns: 1fr; grid-template-rows: 1fr auto; }
    }
    @media (aspect-ratio: 1/1) {
      .item-4 { display: none; }
    }
    `,
    `<div class="stage">
      <div class="top">
        <div class="badge-pill" data-slot="badge" data-slot-extras='{"role":"badge"}'>COMPLETE BUNDLE</div>
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Everything You Need in One Box</h1>
      </div>
      <div class="grid">
        <div class="hero-wrap">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Bundle product" />
        </div>
        <div class="stack-card">
          <div class="item-row" data-slot="item_1" data-slot-extras='{"role":"spec","required":true}'>Main Device + Base</div>
          <div class="item-row" data-slot="item_2" data-slot-extras='{"role":"spec","required":true}'>2x Replacement Heads</div>
          <div class="item-row" data-slot="item_3" data-slot-extras='{"role":"spec","required":true}'>Travel Hard Case</div>
          <div class="item-row item-4" data-slot="item_4" data-ratio-rule="hide:1:1" data-slot-extras='{"role":"spec"}'>Quick-Charge Cable</div>
        </div>
      </div>
      <div class="bundle-bar">
        <div class="price-group">
          <div class="bundle-price" data-slot="bundle_price" data-slot-extras='{"role":"price","required":true}'>$89</div>
          <div class="compare-value" data-slot="compare_value" data-slot-extras='{"role":"price"}'>$145 Value</div>
        </div>
        <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Shop Bundle</div>
      </div>
    </div>`,
  ),
  [
    makeSlot('badge', 'badge', 'badge', { defaultValue: 'VALUE BUNDLE' }),
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: 'Everything You Need in One Box',
      placeholderMarkers: ['[Bundle Headline]'],
    }),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('item_1', 'text', 'spec', { required: true, sampleText: 'Main Device + Base' }),
    makeSlot('item_2', 'text', 'spec', { required: true, sampleText: '2x Replacement Heads' }),
    makeSlot('item_3', 'text', 'spec', { required: true, sampleText: 'Travel Hard Case' }),
    makeSlot('item_4', 'text', 'spec', { supportedRatios: ['4:5', '9:16', '16:9'] }),
    makeSlot('bundle_price', 'text', 'price', { required: true, sampleText: '$89' }),
    makeSlot('compare_value', 'text', 'price'),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Get Bundle' }),
  ],
);

const checklistReasons = makeBlueprint(
  {
    id: 'checklist-reasons',
    name: 'Checklist Reasons Why',
    mode: 'matrix',
    category: 'benefit-ad',
    description: 'Benefit list pairing 3–4 scannable checkmark rows with product hero and clear CTA.',
    styles: ['benefit-list', 'clean-modern'],
  },
  wrapFrameworkHtml(
    'Checklist Reasons',
    `
    .stage { background: var(--brand-bg, #ffffff); }
    .top { display: flex; flex-direction: column; gap: 10px; }
    .headline {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 54px;
      line-height: 1.15;
      color: var(--brand-text, #0f172a);
    }
    .subheadline { font-size: 24px; color: var(--brand-muted, #475569); }
    .main {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1.15fr 0.85fr;
      gap: 24px;
      align-items: center;
    }
    .reasons { display: flex; flex-direction: column; gap: 16px; }
    .reason {
      background: #f1f5f9;
      color: #0f172a;
      border-radius: 16px;
      padding: 18px 22px;
      font-size: 24px;
      font-weight: 600;
      line-height: 1.3;
    }
    .hero-wrap {
      height: 100%;
      min-height: 180px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hero-wrap img { width: 100%; height: 100%; object-fit: contain; }
    body[data-ratio="9:16"] .main,
    body[data-ratio="4:5"] .main {
      grid-template-columns: 1fr;
      grid-template-rows: 1fr auto;
    }
    body[data-ratio="9:16"] .hero-wrap { order: -1; }
    body[data-ratio="16:9"] .reason-4 { display: none; }
    @media (max-aspect-ratio: 4/5) {
      .main { grid-template-columns: 1fr; grid-template-rows: 1fr auto; }
    }
    @media (aspect-ratio: 9/16) {
      .hero-wrap { order: -1; }
    }
    @media (min-aspect-ratio: 16/9) {
      .reason-4 { display: none; }
    }
    `,
    `<div class="stage">
      <div class="top">
        <h1 class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":38}'>3 Reasons Creators Switch</h1>
        <div class="subheadline" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Designed for zero-hassle daily shoots</div>
      </div>
      <div class="main">
        <div class="reasons">
          <div class="reason" data-slot="reason_1" data-slot-extras='{"role":"body","required":true}'>✓ Sets up in under 30 seconds</div>
          <div class="reason" data-slot="reason_2" data-slot-extras='{"role":"body","required":true}'>✓ True-to-life CRI 97+ daylight</div>
          <div class="reason" data-slot="reason_3" data-slot-extras='{"role":"body","required":true}'>✓ Packs flat in any carry-on</div>
          <div class="reason reason-4" data-slot="reason_4" data-ratio-rule="hide:16:9" data-slot-extras='{"role":"body"}'>✓ Silent fanless aluminum chassis</div>
        </div>
        <div class="hero-wrap">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Product" />
        </div>
      </div>
      <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Shop Now</div>
    </div>`,
  ),
  [
    makeSlot('headline', 'text', 'headline', {
      required: true,
      sampleText: '3 Reasons Creators Switch',
      placeholderMarkers: ['[Checklist Headline]'],
    }),
    makeSlot('subheadline', 'text', 'subheadline'),
    makeSlot('reason_1', 'text', 'body', { required: true, sampleText: '✓ Sets up in under 30 seconds' }),
    makeSlot('reason_2', 'text', 'body', { required: true, sampleText: '✓ True-to-life CRI 97+ daylight' }),
    makeSlot('reason_3', 'text', 'body', { required: true, sampleText: '✓ Packs flat in any carry-on' }),
    makeSlot('reason_4', 'text', 'body', { supportedRatios: ['1:1', '4:5', '9:16'] }),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Try It Today' }),
  ],
);

const statShock = makeBlueprint(
  {
    id: 'stat-shock',
    name: 'Stat Shock Authority',
    mode: 'matrix',
    category: 'stat-ad',
    description: 'Oversized hero statistic paired with supporting claim, cutout visual, and source disclaimer.',
    styles: ['bold-stat', 'editorial-data'],
  },
  wrapFrameworkHtml(
    'Stat Shock',
    `
    .stage {
      background: radial-gradient(circle at 22% 24%, #1e293b 0%, #0f172a 60%, #090e1a 100%);
      color: #ffffff;
    }
    .hero-grid {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1.1fr 0.9fr;
      gap: 28px;
      align-items: stretch;
    }
    .stat-col {
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 24px 0;
      gap: 24px;
    }
    .stat-num {
      font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
      font-size: 120px;
      line-height: 1.05;
      color: var(--brand-accent, #f97316);
    }
    .stat-label {
      font-size: 38px;
      font-weight: 700;
      line-height: 1.2;
      color: #ffffff;
    }
    .sub-claim { font-size: 24px; line-height: 1.35; color: #cbd5e1; }
    .hero-wrap {
      height: 100%;
      min-height: 180px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .hero-wrap img { width: 100%; height: 100%; object-fit: contain; }
    .footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
    }
    .disclaimer-line { color: #cbd5e1; }
    body[data-ratio="9:16"] .hero-grid,
    body[data-ratio="4:5"] .hero-grid {
      grid-template-columns: 1fr;
      grid-template-rows: auto 1fr;
    }
    body[data-ratio="9:16"] .stat-num { font-size: 112px; }
    @media (max-aspect-ratio: 4/5) {
      .hero-grid { grid-template-columns: 1fr; grid-template-rows: auto 1fr; }
    }
    @media (aspect-ratio: 9/16) {
      .stat-num { font-size: 112px; }
    }
    `,
    `<div class="stage">
      <div class="hero-grid">
        <div class="stat-col">
          <div class="stat-num" data-slot="stat_number" data-slot-extras='{"role":"headline","required":true,"maxChars":10}'>94%</div>
          <h1 class="stat-label" data-slot="stat_label" data-slot-extras='{"role":"subheadline","required":true,"maxChars":48}'>Reported deeper sleep within 7 nights</h1>
          <div class="sub-claim" data-slot="headline" data-slot-extras='{"role":"body"}'>Ergonomic contour foam aligns neck and spine</div>
        </div>
        <div class="hero-wrap">
          <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Featured product" />
        </div>
      </div>
      <div class="footer">
        <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta"}'>See the Study</div>
        <div class="disclaimer-line" data-slot="disclaimer" data-slot-extras='{"role":"disclaimer"}'></div>
      </div>
    </div>`,
  ),
  [
    makeSlot('stat_number', 'text', 'headline', {
      required: true,
      sampleText: '94%',
      placeholderMarkers: ['99%'],
    }),
    makeSlot('stat_label', 'text', 'subheadline', {
      required: true,
      sampleText: 'Reported deeper sleep within 7 nights',
      placeholderMarkers: ['[Stat Claim]'],
    }),
    makeSlot('headline', 'text', 'body'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true }),
    makeSlot('cta', 'text', 'cta', { defaultValue: 'Shop Now' }),
    makeSlot('disclaimer', 'text', 'disclaimer'),
  ],
);

export const MATRIX_FRAMEWORKS: readonly TemplateBlueprint[] = [
  usVsThem,
  beforeAfter,
  featureCallout,
  socialProof,
  ugcNote,
  boldHookHero,
  priceAnchor,
  bundleValue,
  checklistReasons,
  statShock,
];
