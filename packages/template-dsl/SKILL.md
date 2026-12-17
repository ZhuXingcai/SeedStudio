# Reference-Image Reverse Engineering & Template Authoring Guide

Use this guide when converting a reference marketing image (or visual brief) into a responsive, multi-ratio SeedStudio HTML/CSS `TemplateBlueprint` and registering it via `register_template_from_html`.

---

## 1. Visual Decomposition Checklist

Before writing HTML/CSS, inspect the reference creative along four axes:

1. **Layout Grid & Regions**:
   - Identify structural bands (Header / Badge / Headline, Center Hero / Comparison / Grid, Proof / Offer Strip, Bottom CTA / Disclaimer).
   - Map how the grid should reflow across all four SeedStudio aspect ratios:
     - `1:1` (`1080x1080`): Balanced square split or 2x2 grid.
     - `4:5` (`1080x1350`): Portrait feed stack with moderate bottom clearance.
     - `9:16` (`1080x1920`): Vertical story/reels stack respecting platform UI safe zones.
     - `16:9` (`1920x1080`): Horizontal two-column or 3–4 column row layout.
2. **Color Palette -> BrandKit CSS Variables**:
   - Extract surface/backdrop, accent/CTA, primary highlight, and high-contrast text colors and bind them to CSS custom properties injected at compile time:
     - `--brand-bg`, `--brand-surface`, `--brand-primary`, `--brand-secondary`, `--brand-accent`, `--brand-text`, `--brand-muted`
   - Ensure text-to-background contrast is `>= 4.5:1` for body copy and `>= 3.0:1` for large headlines (`>= 48px`, or bold `>= 40px`). On photo backgrounds, add an explicit scrim (`rgba(15, 23, 42, 0.72)`) or place copy inside a solid high-contrast card.
3. **Typography Hierarchy**:
   - Bind display headlines to `var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif)` and body copy to `var(--font-body, 'Noto Sans SC', system-ui, sans-serif)`.
   - Maintain a minimum font size of `>= 18px` across every visible text node (including disclaimers) and keep the primary headline `>= 1.35x` the median body font size so `weak-heading` never fires.
4. **Dynamic Slots vs Fixed Chrome**:
   - Separate variable content (`headline`, `hero_image`, `promo_price`, `cta`, `disclaimer`) from fixed decorative marks (`VS`, `01`, `★★★★★`).

---

## 2. Responsive Multi-Ratio Authoring Rules

- **Single `<body>` canvas**: Do NOT wrap slides in `<section>` tags; `htmlImport` converts `<body>` directly into a single `v44` slide (`FREEFORM_DOCUMENT_VERSION = 44`) sized to the exact target viewport (`1080x1080`, `1080x1350`, `1080x1920`, or `1920x1080`).
- **Deterministic `[data-ratio]` selectors + `@media` fallback**:
  - `applySlotPrePass` sets `data-ratio="1:1" | "4:5" | "9:16" | "16:9"` on `<body>`.
  - Write explicit `body[data-ratio="9:16"] ...` and `body[data-ratio="16:9"] ...` rules (paired with `@media (aspect-ratio ...)` fallback).
- **Safe-Zone CSS Variables**:
  - The compiler injects `--sz-top`, `--sz-right`, `--sz-bottom`, `--sz-left` in pixels based on `safeZone` (`tiktok`, `ig-reels`, `yt-shorts`, `none`) and `ratio`.
  - Apply `padding: var(--sz-top, 48px) var(--sz-right, 48px) var(--sz-bottom, 48px) var(--sz-left, 48px);` on `.stage` so text, prices, and CTAs never enter platform UI keep-out regions.

### Platform Safe-Zone Reference (`9:16` & `4:5`)

| Platform (`safeZone`) | `9:16` (`1080x1920`) Top / Right / Bottom / Left | `4:5` (`1080x1350`) Top / Right / Bottom / Left |
|---|---|---|
| `tiktok` | `150px` / `140px` / `380px` / `40px` | `80px` / `40px` / `150px` / `40px` |
| `ig-reels` | `210px` / `130px` / `340px` / `40px` | `80px` / `40px` / `150px` / `40px` |
| `yt-shorts` | `160px` / `140px` / `360px` / `40px` | `80px` / `40px` / `150px` / `40px` |
| `none` | `44px` minimum outer margin | `44px` minimum outer margin |

---

## 3. Slot Attributes (`data-slot`, `data-slot-extras`, `data-ratio-rule`)

1. **`data-slot="<slotId>"`**:
   - Must live on a **standalone block/flex/grid element** (`<div>`, `<h1>`, `<p>`) or `<img>`.
   - **NEVER** put `data-slot` on an inline `<span>` inside `<p>` (`htmlImport` merges inline spans into the parent paragraph and emits an unbound-slot drop note).
2. **`data-slot-extras='<json>'`**:
   - Supported roles: `"headline" | "subheadline" | "body" | "cta" | "price" | "badge" | "disclaimer" | "hero-image" | "logo" | "comparison" | "spec" | "decoration"`.
   - Supported flags: `"required": true`, `"maxChars": 40`, `"maxLines": 2`, `"minFontScale": 0.72`, `"overflow": "shrink" | "truncate" | "spill"`, `"preserveCutout": true`, `"contactShadow": true`, `"minCoverageRatio": 0.85`.
   - Tag static decorative marks (`"VS"`, `"01"`, `"★★★★★"`) with `{"role":"decoration"}` so `templateDecorations` exempts them from `tiny-text` / `weak-heading` / `sample-text` audit checks.
3. **`data-ratio-rule`**:
   - Hide optional elements on constrained ratios using comma-separated syntax: `data-ratio-rule="hide:1:1,16:9"` or `data-ratio-rule="only:9:16,4:5"`.
   - Elements excluded by `data-ratio-rule` receive `display: none !important` before `htmlImport` and are NOT reported as missing/dropped.

---

## 4. `htmlImport` & `layoutIssues` Engine Guardrails

- **Document Target**: Compiled output targets `v44` (`FREEFORM_DOCUMENT_VERSION = 44`) across the 11 `FREEFORM_NODE_TYPES` (`text`, `image`, `shape`, `line`, `path`, `qrcode`, `chart`, `table`, `timeline`, `progress`, `group`).
- **Avoid HTML `<table>` for long multilingual copy**: `htmlImport` truncates `<th>`/`<td>` cells beyond `24` characters and falls back on mixed cell fills. Use CSS Grid/Flex `.spec-row` / `.col` containers instead.
- **Outer Margin Floor (`EDGE_NEAR = 14px`)**: Keep all non-bleed content `>= 36px` from slide edges (`--sz-*` ensures `>= 44px`). Full-bleed backgrounds must span `100%` (`distance = 0`).
- **No Empty Vertical Bands (`EMPTY_BAND = 0.25`)**: On non-image backgrounds, use `display: flex; flex-direction: column; justify-content: space-between;` and `flex: 1;` on the central visual/grid block so no vertical gap exceeds `25%` of slide height.
- **No Empty Frames (`EMPTY_FRAME`)**: Never draw standalone opaque cards (`5%–60%` of slide area) without content inside them.
- **Clean Hero Coverage**: For `clean-hero` marketplace main images, keep `padding: 40px` (`~3.7%`) and `object-fit: contain` on a `#ffffff` stage so subject coverage stays `>= 85%` (`hero-ratio-violation` compliant).

---

## 5. `register_template_from_html` Verification Loop

1. Author the HTML skeleton (template below) with all dynamic `data-slot`, `data-slot-extras`, and `data-ratio-rule` attributes.
2. Call `register_template_from_html({ id, name, mode, html, slots, supportedRatios })`.
3. Compile test renders across `1:1`, `4:5`, `9:16`, and `16:9` via `compileTemplateVariant` and inspect:
   - `dropped`: must be `[]` (zero unbound inline slots or table-cell truncations).
   - `slotBindings`: verify every required slot mapped to a `v44` node ID.
   - `auditCreative({ fix: true })`: confirm `p0Count === 0`.

### Minimal Starter Skeleton

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body { width: 100%; height: 100%; overflow: hidden; background: var(--brand-bg, #ffffff); font-family: var(--font-body, 'Noto Sans SC', system-ui, sans-serif); }
    .stage { width: 100%; height: 100%; padding: var(--sz-top, 48px) var(--sz-right, 48px) var(--sz-bottom, 48px) var(--sz-left, 48px); display: flex; flex-direction: column; justify-content: space-between; gap: 24px; }
    .headline { font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif); font-size: 56px; line-height: 1.15; color: var(--brand-text, #0f172a); }
    .hero-wrap { flex: 1; min-height: 180px; display: flex; align-items: center; justify-content: center; }
    .hero-wrap img { width: 100%; height: 100%; object-fit: contain; }
    .cta { display: inline-flex; padding: 18px 36px; border-radius: 16px; background: var(--brand-accent, #c2410c); color: #ffffff; font-size: 28px; font-weight: 700; width: fit-content; }
    body[data-ratio="16:9"] .stage { display: grid; grid-template-columns: 1.1fr 0.9fr; align-items: center; }
  </style>
</head>
<body data-ratio="1:1">
  <div class="stage">
    <div class="headline" data-slot="headline" data-slot-extras='{"role":"headline","required":true}'>Your Headline</div>
    <div class="hero-wrap">
      <img data-slot="hero_image" data-slot-extras='{"role":"hero-image","required":true,"preserveCutout":true}' alt="Hero" />
    </div>
    <div class="cta" data-slot="cta" data-slot-extras='{"role":"cta","required":true}'>Shop Now</div>
  </div>
</body>
</html>
```
