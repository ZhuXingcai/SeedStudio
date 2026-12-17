import type { TemplateBlueprint } from '../schemas/template.js';
import { makeBlueprint, makeSlot, wrapFrameworkHtml } from './shared.js';

const dtcHeroBanner = makeBlueprint(
  {
    id: 'dtc-hero-banner',
    name: 'DTC Storefront Hero Banner',
    mode: 'matrix',
    category: 'dtc-storefront',
    description:
      'Aesop/Rhode/Fellow-style Shopify homepage hero banner with full-bleed photography, directional side vignette, and editorial serif typography.',
    styles: ['dtc-hero', 'full-bleed', 'editorial-luxury'],
  },
  wrapFrameworkHtml(
    'DTC Storefront Hero Banner',
    `
    .stage {
      padding: 0;
      background: #1a1816;
      position: relative;
      overflow: hidden;
    }
    .dh-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .dh-scrim {
      position: absolute;
      inset: 0;
      z-index: 1;
      background: linear-gradient(
        95deg,
        rgba(18, 16, 14, 0.80) 0%,
        rgba(18, 16, 14, 0.56) 46%,
        rgba(18, 16, 14, 0.12) 72%,
        rgba(18, 16, 14, 0.18) 100%
      );
    }
    .dh-inner {
      position: relative;
      z-index: 2;
      width: 100%;
      height: 100%;
      padding: var(--sz-top, 52px) var(--sz-right, 56px) var(--sz-bottom, 48px) var(--sz-left, 56px);
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 24px;
    }
    .dh-nav {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 18px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.24);
      flex-shrink: 0;
    }
    .dh-brand {
      font-size: 20px;
      font-weight: 700;
      letter-spacing: 0.22em;
      text-transform: uppercase;
      color: #ffffff;
    }
    .dh-pill {
      padding: 8px 18px;
      border-radius: 999px;
      border: 1px solid rgba(255, 255, 255, 0.36);
      background: rgba(255, 255, 255, 0.14);
      color: #ffffff;
      font-size: 16px;
      font-weight: 600;
      letter-spacing: 0.08em;
    }
    .dh-body {
      flex: 1;
      min-height: 0;
      display: grid;
      grid-template-columns: 1.08fr 0.92fr;
      gap: 36px;
      align-items: center;
    }
    .dh-copy {
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .dh-product {
      height: 100%;
      min-height: 180px;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .dh-bottle {
      max-width: 86%;
      max-height: 92%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 28px 36px rgba(14, 10, 6, 0.42));
    }
    .dh-headline {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 74px;
      font-weight: 700;
      line-height: 1.06;
      letter-spacing: -0.02em;
      color: #ffffff;
    }
    .dh-sub {
      font-size: 25px;
      line-height: 1.44;
      color: rgba(255, 255, 255, 0.90);
    }
    .cta-btn {
      margin-top: 8px;
      border-radius: 999px;
      padding: 18px 42px;
      font-size: 23px;
      background: #ffffff;
      color: #141517;
    }
    .dh-trust {
      padding-top: 16px;
      border-top: 1px solid rgba(255, 255, 255, 0.24);
      font-size: 18px;
      letter-spacing: 0.06em;
      color: rgba(255, 255, 255, 0.86);
      flex-shrink: 0;
    }
    body[data-ratio="4:5"] .dh-scrim,
    body[data-ratio="9:16"] .dh-scrim {
      background: linear-gradient(
        180deg,
        rgba(18, 16, 14, 0.52) 0%,
        rgba(18, 16, 14, 0.08) 38%,
        rgba(18, 16, 14, 0.84) 72%,
        rgba(18, 16, 14, 0.92) 100%
      );
    }
    body[data-ratio="4:5"] .dh-body,
    body[data-ratio="9:16"] .dh-body {
      grid-template-columns: 1fr;
      grid-template-rows: 1.12fr auto;
      gap: 20px;
    }
    body[data-ratio="4:5"] .dh-product,
    body[data-ratio="9:16"] .dh-product {
      order: -1;
      max-height: 100%;
    }
    body[data-ratio="4:5"] .dh-headline { font-size: 58px; }
    body[data-ratio="9:16"] .dh-headline { font-size: 64px; }
    @media (aspect-ratio: 4/5), (aspect-ratio: 9/16) {
      .dh-scrim {
        background: linear-gradient(180deg, rgba(18, 16, 14, 0.52) 0%, rgba(18, 16, 14, 0.08) 38%, rgba(18, 16, 14, 0.84) 72%, rgba(18, 16, 14, 0.92) 100%);
      }
      .dh-body { grid-template-columns: 1fr; grid-template-rows: 1.12fr auto; gap: 20px; }
      .dh-product { order: -1; }
    }
    `,
    `<div class="stage">
      <img class="dh-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image","required":true}' alt="Storefront hero scene" />
      <div class="dh-scrim" data-decoration="true"></div>
      <div class="dh-inner">
        <div class="dh-nav">
          <div class="dh-brand" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>LUMINA ATELIER</div>
          <div class="dh-pill" data-slot="badge" data-slot-extras='{"role":"badge"}'>NEW COLLECTION</div>
        </div>
        <div class="dh-body">
          <div class="dh-copy">
            <h1 class="dh-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":36}'>Skin Rituals, Reimagined.</h1>
            <p class="dh-sub" data-slot="subheadline" data-slot-extras='{"role":"subheadline","required":true}'>Botanical actives formulated for calm, luminous daily skin.</p>
            <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Explore Collection</div>
          </div>
          <div class="dh-product">
            <img class="dh-bottle" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Featured product" />
          </div>
        </div>
        <div class="dh-trust" data-slot="callout_1" data-slot-extras='{"role":"body"}'>Free Shipping Over $50 · 30-Day Guarantee · Clean Formulations</div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image', { required: true }),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'LUMINA ATELIER' }),
    makeSlot('badge', 'badge', 'badge', { defaultValue: 'NEW COLLECTION' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Skin Rituals, Reimagined.' }),
    makeSlot('subheadline', 'text', 'subheadline', { required: true, sampleText: 'Botanical actives formulated for calm, luminous daily skin.' }),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Explore Collection' }),
    makeSlot('callout_1', 'text', 'body', { defaultValue: 'Free Shipping Over $50 · 30-Day Guarantee' }),
  ],
);

const dtcEditorialSplit = makeBlueprint(
  {
    id: 'dtc-editorial-split',
    name: 'DTC Editorial Split Lookbook',
    mode: 'matrix',
    category: 'dtc-storefront',
    description:
      'Glossier/Aesop/Kinfolk 50/50 split lookbook combining edge-to-edge photography with warm cream editorial typography.',
    styles: ['editorial-split', 'lookbook', 'minimalist'],
  },
  wrapFrameworkHtml(
    'DTC Editorial Split Lookbook',
    `
    .stage {
      padding: 0;
      background: #f6f1e9;
    }
    .es-grid {
      width: 100%;
      height: 100%;
      display: grid;
      grid-template-columns: 1fr 1fr;
    }
    .es-media {
      position: relative;
      overflow: hidden;
      background: radial-gradient(circle at 50% 48%, #f2ece2 0%, #e5ddd0 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 40px;
    }
    .es-media .es-bg {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .es-media .es-fg {
      position: relative;
      z-index: 1;
      max-width: 82%;
      max-height: 88%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 26px 32px rgba(24, 18, 12, 0.30));
    }
    .es-panel {
      padding: var(--sz-top, 60px) var(--sz-right, 56px) var(--sz-bottom, 60px) 56px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 20px;
      background: #f6f1e9;
    }
    .es-eyebrow {
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.2em;
      text-transform: uppercase;
      color: var(--brand-primary, #245a46);
    }
    .es-headline {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 56px;
      font-weight: 700;
      line-height: 1.08;
      letter-spacing: -0.02em;
      color: var(--brand-text, #141517);
      margin-bottom: 14px;
    }
    .es-sub {
      font-size: 23px;
      line-height: 1.48;
      color: var(--brand-muted, #57534e);
    }
    .es-notes {
      display: flex;
      flex-direction: column;
      border-top: 1px solid rgba(20, 21, 23, 0.14);
    }
    .es-note {
      padding: 14px 0;
      border-bottom: 1px solid rgba(20, 21, 23, 0.14);
      font-size: 21px;
      font-weight: 500;
      color: var(--brand-text, #1c1d20);
    }
    .cta-btn {
      border-radius: 999px;
      padding: 17px 38px;
      font-size: 22px;
      background: var(--brand-text, #141517);
      color: #ffffff;
    }
    body[data-ratio="4:5"] .es-grid,
    body[data-ratio="9:16"] .es-grid {
      grid-template-columns: 1fr;
      grid-template-rows: 1.05fr 0.95fr;
    }
    body[data-ratio="4:5"] .es-panel,
    body[data-ratio="9:16"] .es-panel {
      padding: 36px var(--sz-right, 48px) var(--sz-bottom, 48px) var(--sz-left, 48px);
    }
    body[data-ratio="4:5"] .es-headline { font-size: 52px; }
    @media (aspect-ratio: 4/5), (aspect-ratio: 9/16) {
      .es-grid { grid-template-columns: 1fr; grid-template-rows: 1.05fr 0.95fr; }
      .es-panel { padding: 36px var(--sz-right, 48px) var(--sz-bottom, 48px) var(--sz-left, 48px); }
    }
    `,
    `<div class="stage">
      <div class="es-grid">
        <div class="es-media">
          <img class="es-bg" data-slot="scene_bg" data-slot-extras='{"role":"hero-image"}' alt="Editorial backdrop" />
          <img class="es-fg" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Editorial product lookbook" />
        </div>
        <div class="es-panel">
          <div class="es-eyebrow" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>EDITION 01 · BOTANICAL LAB</div>
          <div>
            <h1 class="es-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":34}'>Quiet Luxury for Daily Skin</h1>
            <p class="es-sub" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Cold-pressed barrier hydration crafted without synthetic fragrance.</p>
          </div>
          <div class="es-notes">
            <div class="es-note" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>Cold-pressed active botanicals</div>
            <div class="es-note" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>Featherlight velvet finish</div>
            <div class="es-note" data-slot="callout_3" data-ratio-rule="hide:4:5" data-slot-extras='{"role":"body"}'>Recyclable amber glass vessel</div>
          </div>
          <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Discover the Formula</div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'EDITION 01 · BOTANICAL LAB' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Quiet Luxury for Daily Skin' }),
    makeSlot('subheadline', 'text', 'subheadline', { defaultValue: 'Cold-pressed barrier hydration crafted without synthetic fragrance.' }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: 'Cold-pressed active botanicals' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: 'Featherlight velvet finish' }),
    makeSlot('callout_3', 'text', 'body', { supportedRatios: ['1:1', '9:16', '16:9'] }),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Discover the Formula' }),
  ],
);

const dtcBentoGrid = makeBlueprint(
  {
    id: 'dtc-bento-grid',
    name: 'DTC Bento Feature Grid',
    mode: 'matrix',
    category: 'dtc-storefront',
    description:
      'Apple/Anker/Ridge architectural Bento Grid mixing a dominant hero photo tile, dark metric tile, editorial CTA tile, and social proof tile.',
    styles: ['bento-grid', 'architectural', 'high-impact'],
  },
  wrapFrameworkHtml(
    'DTC Bento Feature Grid',
    `
    .stage {
      background: #e9e5dc;
      padding: var(--sz-top, 36px) var(--sz-right, 36px) var(--sz-bottom, 36px) var(--sz-left, 36px);
    }
    .bg-grid {
      width: 100%;
      height: 100%;
      display: grid;
      grid-template-columns: 1.24fr 0.76fr;
      grid-template-rows: 1fr 0.72fr;
      gap: 18px;
    }
    .bg-tile {
      border-radius: 24px;
      overflow: hidden;
      padding: 28px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      position: relative;
    }
    .bg-hero {
      grid-column: 1;
      grid-row: 1 / span 2;
      padding: 0;
      background: radial-gradient(circle at 50% 48%, #f2ece2 0%, #dcd5c7 100%);
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .bg-hero .bg-scene {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: cover;
      z-index: 0;
    }
    .bg-hero .bg-bottle {
      position: relative;
      z-index: 1;
      max-width: 80%;
      max-height: 86%;
      width: auto;
      height: auto;
      object-fit: contain;
      filter: drop-shadow(0 24px 30px rgba(24, 18, 12, 0.30));
    }
    .bg-hero-pill {
      position: absolute;
      top: 24px;
      left: 24px;
      z-index: 2;
      padding: 9px 18px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.92);
      color: #141517;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: 0.12em;
      text-transform: uppercase;
    }
    .bg-title-tile {
      background: #ffffff;
      color: #141517;
      gap: 20px;
      justify-content: center;
    }
    .bg-title-copy {
      display: flex;
      flex-direction: column;
      gap: 14px;
      padding-bottom: 22px;
      border-bottom: 1px solid rgba(20, 21, 23, 0.12);
    }
    .bg-headline {
      font-family: Georgia, 'Noto Serif SC', 'Songti SC', serif;
      font-size: 52px;
      font-weight: 700;
      line-height: 1.06;
      letter-spacing: -0.02em;
      color: var(--brand-text, #141517);
    }
    .bg-sub {
      font-size: 22px;
      line-height: 1.44;
      color: var(--brand-muted, #57534e);
    }
    .cta-btn {
      border-radius: 999px;
      padding: 15px 34px;
      font-size: 20px;
      background: var(--brand-accent, #c84b24);
      color: #ffffff;
    }
    .bg-bottom-stack {
      display: grid;
      grid-template-columns: 1fr;
      grid-template-rows: 1fr 1fr;
      gap: 16px;
    }
    .bg-dark-tile {
      background: #141517;
      color: #ffffff;
      gap: 8px;
    }
    .bg-stat {
      font-family: var(--font-display, 'Playfair Display', Georgia, serif);
      font-size: 62px;
      font-weight: 700;
      line-height: 0.96;
      color: #ffffff;
    }
    .bg-stat-lbl {
      font-size: 19px;
      color: #d4d4d8;
      line-height: 1.3;
    }
    .bg-sand-tile {
      background: #dfd7c8;
      color: #141517;
      gap: 8px;
    }
    .bg-rating {
      font-size: 22px;
      font-weight: 700;
      color: #141517;
    }
    .bg-point {
      font-size: 19px;
      color: #3f3b36;
      line-height: 1.32;
    }
    body[data-ratio="4:5"] .bg-grid,
    body[data-ratio="9:16"] .bg-grid {
      grid-template-columns: 1fr 1fr;
      grid-template-rows: 1.18fr 0.82fr;
    }
    body[data-ratio="4:5"] .bg-hero,
    body[data-ratio="9:16"] .bg-hero {
      grid-column: 1 / span 2;
      grid-row: 1;
    }
    body[data-ratio="4:5"] .bg-headline { font-size: 40px; }
    body[data-ratio="4:5"] .bg-stat { font-size: 48px; }
    body[data-ratio="4:5"] .bg-tile { padding: 24px; }
    body[data-ratio="4:5"] .bg-tile.bg-hero { padding: 0; }
    @media (aspect-ratio: 4/5), (aspect-ratio: 9/16) {
      .bg-grid { grid-template-columns: 1fr 1fr; grid-template-rows: 1.18fr 0.82fr; }
      .bg-hero { grid-column: 1 / span 2; grid-row: 1; }
      .bg-headline { font-size: 40px; }
      .bg-stat { font-size: 48px; }
      .bg-tile { padding: 24px; }
      .bg-tile.bg-hero { padding: 0; }
    }
    `,
    `<div class="stage">
      <div class="bg-grid">
        <div class="bg-tile bg-hero">
          <img class="bg-scene" data-slot="scene_bg" data-slot-extras='{"role":"hero-image"}' alt="Bento backdrop" />
          <img class="bg-bottle" data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true,"contactShadow":true}' alt="Bento hero product" />
          <div class="bg-hero-pill" data-slot="eyebrow" data-slot-extras='{"role":"badge"}'>FLAGSHIP SERIES</div>
        </div>
        <div class="bg-tile bg-title-tile">
          <div class="bg-title-copy">
            <h1 class="bg-headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true,"maxChars":34}'>Built for Daily Glow</h1>
            <p class="bg-sub" data-slot="subheadline" data-slot-extras='{"role":"subheadline"}'>Clean botanicals with zero sticky finish.</p>
          </div>
          <div class="cta-btn" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Shop Now</div>
        </div>
        <div class="bg-bottom-stack">
          <div class="bg-tile bg-dark-tile">
            <div class="bg-stat" data-slot="stat_number" data-slot-extras='{"role":"spec","required":true}'>3.2x</div>
            <div class="bg-stat-lbl" data-slot="callout_1" data-slot-extras='{"role":"body","required":true}'>Faster hydration absorption</div>
          </div>
          <div class="bg-tile bg-sand-tile">
            <div class="bg-rating" data-slot="rating" data-slot-extras='{"role":"body"}'>4.9 ★ (1,200+ reviews)</div>
            <div class="bg-point" data-slot="callout_2" data-slot-extras='{"role":"body","required":true}'>30-day risk-free guarantee</div>
          </div>
        </div>
      </div>
    </div>`,
  ),
  [
    makeSlot('scene_bg', 'image', 'hero-image'),
    makeSlot('hero_image', 'image', 'hero-image', { required: true, preserveCutout: true, contactShadow: true }),
    makeSlot('eyebrow', 'text', 'badge', { defaultValue: 'FLAGSHIP SERIES' }),
    makeSlot('headline', 'text', 'headline', { required: true, sampleText: 'Built for Daily Glow' }),
    makeSlot('subheadline', 'text', 'subheadline', { defaultValue: 'Clean botanicals with zero sticky finish.' }),
    makeSlot('cta', 'text', 'cta', { required: true, defaultValue: 'Shop Now' }),
    makeSlot('stat_number', 'text', 'spec', { required: true, defaultValue: '3.2x' }),
    makeSlot('callout_1', 'text', 'body', { required: true, sampleText: 'Faster hydration absorption' }),
    makeSlot('rating', 'text', 'body', { defaultValue: '4.9 ★ (1,200+ reviews)' }),
    makeSlot('callout_2', 'text', 'body', { required: true, sampleText: '30-day risk-free guarantee' }),
  ],
);

export const DTC_FRAMEWORKS: readonly TemplateBlueprint[] = [
  dtcHeroBanner,
  dtcEditorialSplit,
  dtcBentoGrid,
];
