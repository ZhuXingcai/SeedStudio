import {
  CREATIVE_AUDIT_RULE_IDS,
  RULE_SEVERITY_MAP,
  type CreativeAuditRuleId,
} from '@seedstudio/creative-audit';
import {
  FREEFORM_DOCUMENT_VERSION,
  FREEFORM_NODE_TYPES,
  type FreeformSceneNode,
} from '@seedstudio/template-dsl';

type FreeformNodeType = FreeformSceneNode['type'];

export const DOCUMENTED_NODE_TYPES = [
  'text',
  'image',
  'shape',
  'line',
  'path',
  'qrcode',
  'chart',
  'table',
  'timeline',
  'progress',
  'group',
] as const satisfies readonly FreeformNodeType[];

type MissingNodeType = Exclude<(typeof FREEFORM_NODE_TYPES)[number], (typeof DOCUMENTED_NODE_TYPES)[number]>;
const assertNoMissingNodeType: MissingNodeType extends never ? true : ['missing', MissingNodeType] = true;
void assertNoMissingNodeType;

const NODE_TYPE_DESCRIPTIONS: Record<FreeformNodeType, string> = {
  text: 'Rich text box with fontSize, fontFamily, textFill, align, spans, and multilingual fitText',
  image: 'Raster/SVG image layer with src, alt, fit (cover|contain), framing, and cornerRadius',
  shape: 'Vector shape (rect|ellipse|triangle|star|hexagon|diamond|pentagon|heart|bubble) with fill/stroke',
  line: 'Line or arrow connector with stroke, strokeWidth, dash, and endpoint caps',
  path: 'Custom SVG path with viewBox, d, fill, stroke, and fillRule',
  qrcode: 'Scannable QR code with payload, dark/light colors, ecl, and quietZone',
  chart: 'Data chart (bar|ring|line|radar) with labels and series',
  table: 'Grid table (2-12 rows x 1-6 cols) with cells, colWidths, and striped styling',
  timeline: 'Step or milestone timeline (2-8 items) with accent and horizontal option',
  progress: 'Progress bar or ring (0-100) with optional label and trackFill',
  group: 'Recursive node container with x, y, rotation, scale, and children[]',
};

const AUDIT_RULE_DESCRIPTIONS: Record<CreativeAuditRuleId, string> = {
  'text-overflow': 'Text overflows its bounding box (auto-fixed by shrinking fontSize when possible)',
  'text-overlap': 'Two visible text elements overlap by >24px^2',
  'covered-text': 'Text is occluded >30% by an opaque element layered above it',
  'off-page': 'Text bounding box extends outside the slide canvas bounds',
  'low-contrast': 'Text/element foreground contrast falls below WCAG AA ratio against backdrop',
  'sample-text': 'Unreplaced template placeholder or sampleText remains in a required slot',
  'empty-text': 'Non-hidden text element contains empty/whitespace-only copy',
  'image-failed': 'Image source failed to decode or load in Chromium render stage',
  'path-overflow': 'Vector path geometry overflows its declared viewBox',
  'empty-path': 'Path element has transparent fill and zero strokeWidth',
  'tiny-qrcode': 'QR code dimension is smaller than 120px minimum scannable size',
  'low-contrast-qrcode': 'QR code dark/light module contrast ratio is below 3:1',
  'progress-label-overflow': 'Progress indicator label exceeds element width',
  'data-clipped': 'Table cell or timeline item text was truncated with ellipsis',
  misalignment: 'Adjacent elements are within 4-10px of alignment (auto-snapped when fix=true)',
  'edge-margin': 'Non-bleed element sits 3-13px from page edge',
  'tiny-text': 'Body/data text is smaller than 18px readability floor',
  'too-many-fonts': 'Slide uses more than 3 distinct font families',
  'too-many-colors': 'Slide text uses more than 6 distinct colors',
  'weak-heading': 'Largest heading size is less than 1.25x median body font size',
  'empty-band': 'Unfilled vertical band exceeds 25% of slide height',
  'empty-frame': 'Large solid shape (>5% area) appears empty with <15% coverage above',
  'safe-area-violation': 'Important content intrudes into TikTok/IG Reels/YT Shorts UI occlusion zone',
  'currency-locale-mismatch': 'Currency symbol or code conflicts with variant locale (e.g. $ in de)',
  'forbidden-word': 'Copy contains a BrandKit forbidden term',
  'missing-disclaimer': 'Required BrandKit/template/subject disclaimer is missing',
  'hero-ratio-violation': 'Hero product subject coverage is below template minCoverageRatio',
  'missing-slot-image': 'Required image slot has empty or placeholder source',
  'ad-policy-risk': 'Ad copy or before-after body/skin framing risks Meta/TikTok policy rejection',
};

export interface GuideSection {
  readonly id: GuideTopicId;
  readonly title: string;
  readonly summary: string;
  readonly text: string;
}

export const GUIDE_TOPIC_IDS = [
  'slot-html',
  'matrix',
  'series',
  'audit',
  'actions',
  'naming',
] as const;

export type GuideTopicId = (typeof GUIDE_TOPIC_IDS)[number];

export const GUIDE_SECTIONS: readonly GuideSection[] = [
  {
    id: 'slot-html',
    title: 'Responsive Slot HTML & Multi-Ratio Reflow',
    summary: 'data-slot, data-slot-extras, data-ratio-rule, and CSS tokens across 1:1/4:5/9:16/16:9',
    text: [
      '# Responsive Slot HTML Guide',
      '- Annotate dynamic elements with `data-slot="<slotId>"`.',
      '- Optional `data-slot-extras` JSON keys: `role` (`headline|subheadline|body|cta|price|badge|disclaimer|hero-image|logo|comparison|spec|decoration`), `required`, `maxChars`, `maxLines`, `minFontScale`, `overflow` (`shrink|truncate|spill`), `preserveCutout`, `contactShadow`, `safeZone`, `minCoverageRatio`.',
      '- Conditional ratio visibility via `data-ratio-rule="only:9:16"` or `data-ratio-rule="hide:16:9"`.',
      '- Responsive CSS hooks: `body[data-ratio="1:1|4:5|9:16|16:9"]` and `@media (aspect-ratio: ...)`.',
      '- Injected CSS variables: `--brand-primary`, `--brand-secondary`, `--brand-accent`, `--brand-bg`, `--brand-surface`, `--brand-text`, `--brand-muted`, `--font-display`, `--font-body`, `--sz-top`, `--sz-right`, `--sz-bottom`, `--sz-left`.',
      '- Supported ratios: `1:1` (1080x1080), `4:5` (1080x1350), `9:16` (1080x1920), `16:9` (1920x1080).',
    ].join('\n'),
  },
  {
    id: 'matrix',
    title: 'Matrix Mode, Orthogonal Sampling & BYO-Agent Briefs',
    summary: 'Controlled Cartesian/orthogonal ad testing, factorTags, cutoutOverlay, and assetBriefs',
    text: [
      '# Matrix Mode & BYO-Agent Orchestration',
      '- `plan_batch({ mode: "matrix", ... })` expands `templates x sceneAssets x angles x locales x ratios` without invoking Chromium.',
      '- When Cartesian size exceeds `maxVariants` (default 24), orthogonal balanced sampling guarantees every template, ratio, locale, and angle appears before repeating pairs.',
      '- Every planned variant carries `factorTags` (`templateId`, `sceneAssetId`, `hookAngle`, `locale`, `ratio`) for ad attribution.',
      '- `plan_batch` emits 3-5 `assetBriefs` with safe-area whitespace instructions for your host Agent to generate base images and feed back via `attach_assets`.',
      '- Set `cutoutOverlay: true` with a `subjectId` (from `register_subject`) to composite high-res cutouts with contact shadows without text hallucination.',
    ].join('\n'),
  },
  {
    id: 'series',
    title: 'Series Mode (Locked BrandKit Ordered Sets)',
    summary: 'Consistent BrandKit palette/typography across ordered series roles',
    text: [
      '# Series Mode Guide',
      '- `plan_batch({ mode: "series", brandId, roles: [...], ratios })` locks a single BrandKit palette, typography, and style across ordered `role` pages.',
      '- Built-in series roles: `clean-hero`, `lifestyle-banner`, `spec-table`, `how-to-steps`, `whats-in-box`, `trust-guarantee`.',
      '- Each variant receives deterministic `sequenceIndex` and `factorTags.seriesRole` / `factorTags.orderIndex`.',
    ].join('\n'),
  },
  {
    id: 'audit',
    title: '29-Rule Creative Audit (22 Layout + 7 Marketing)',
    summary: 'P0/P1/P2 rules, autoFix, fontsFallback, and numbered Contact Sheets',
    text: [
      `# SeedStudio 29-Rule Creative Audit (${CREATIVE_AUDIT_RULE_IDS.length} rules)`,
      ...CREATIVE_AUDIT_RULE_IDS.map(
        (ruleId) => `- \`${ruleId}\` [${RULE_SEVERITY_MAP[ruleId]}]: ${AUDIT_RULE_DESCRIPTIONS[ruleId]}`,
      ),
      '- `submit_batch` runs `checkDocument(fix: true)` + marketing rules; unrecoverable P0s mark only the offending variant `failed` (`PartialFailed`) so `mutate_variants` + `submit_batch({ retryFailedOnly: true })` recovers without touching healthy variants.',
      '- `audit_batch` returns compact counts, `silentDropCount`, `fontsFallback`, and <=2 numbered Contact Sheet image blocks.',
    ].join('\n'),
  },
  {
    id: 'actions',
    title: 'v44 Scene Tree & FreeformAction Mutations',
    summary: `v${FREEFORM_DOCUMENT_VERSION} schema, 11 node types, and mutate_variants actions`,
    text: [
      `# FreeformDocument v${FREEFORM_DOCUMENT_VERSION} & FreeformActions`,
      `- Canonical documentVersion: ${FREEFORM_DOCUMENT_VERSION}`,
      `- Node types (${DOCUMENTED_NODE_TYPES.length}): ${DOCUMENTED_NODE_TYPES.join(', ')}`,
      ...DOCUMENTED_NODE_TYPES.map((t) => `  - \`${t}\`: ${NODE_TYPE_DESCRIPTIONS[t]}`),
      '- `mutate_variants` supports two modes:',
      '  1. Batch slot/color rewrite: `{ batchId, variantIds?, slotPatch?, brandColor? }` re-compiles and re-renders targeted variants.',
      '  2. Single-variant `FreeformAction[]`: `{ batchId, variantIds: [id], actions: [...] }` replays path-based `node/update-content`, `node/update-style`, `node/update-geometry`, `document/find-replace`, or `document/restyle` directly on the v44 scene tree.',
    ].join('\n'),
  },
  {
    id: 'naming',
    title: 'Attribution Naming, Export & Winner Iteration',
    summary: 'Deterministic ZIP export, manifest.csv/json, and iterate_winner',
    text: [
      '# Attribution Naming & Export Guide',
      '- `export_batch({ batchId, outDir? })` exports `kept` variants (or passing `ready` variants when none are marked `kept`) into `<batchId>.zip` plus `manifest.json` and `manifest.csv`.',
      '- Export filename convention: `<seq>_<template>_<scene>_<angle>_<locale>_<ratio>_<variantId8>.png`.',
      '- Rejects with `EXPORT_EMPTY` if 0 exportable variants exist (never writes an empty/corrupt ZIP).',
      '- `iterate_winner({ variantId, lockFactors? })` freezes winning factors (e.g. `["template", "locale"]`) and plans a child batch (`parentBatchId`) exploring adjacent variations.',
    ].join('\n'),
  },
];

export const GUIDE_SECTION_MAP = new Map<GuideTopicId, GuideSection>(
  GUIDE_SECTIONS.map((section) => [section.id, section]),
);

export const GUIDE_TOPICS_SUMMARY = GUIDE_SECTIONS.map((s) => s.id).join(', ');

export function buildV44SchemaResourceText(): string {
  return [
    `# SeedStudio FreeformDocument v${FREEFORM_DOCUMENT_VERSION}`,
    `documentVersion: ${FREEFORM_DOCUMENT_VERSION}`,
    `nodeTypes (${DOCUMENTED_NODE_TYPES.length}):`,
    ...DOCUMENTED_NODE_TYPES.map((t) => `- ${t}: ${NODE_TYPE_DESCRIPTIONS[t]}`),
  ].join('\n');
}

export function buildDslSchemaResourceText(): string {
  return [
    '# SeedStudio Template DSL & Unified Data Model',
    '- Ratios: 1:1 (1080x1080), 4:5 (1080x1350), 9:16 (1080x1920), 16:9 (1920x1080)',
    '- Locales: en, de, fr, es, ja, ko, zh',
    '- SafeZones: tiktok, ig-reels, yt-shorts, none',
    '- Entities: BrandKit, Subject, TemplateBlueprint, Batch, Variant, BatchAssetBrief, AuditReport',
    '- HTML Hooks: data-slot, data-slot-extras, data-ratio-rule',
  ].join('\n');
}

export function buildAuditRulesResourceText(): string {
  return [
    `# SeedStudio Creative Audit Rules (${CREATIVE_AUDIT_RULE_IDS.length} total: 22 layout + 6 marketing)`,
    ...CREATIVE_AUDIT_RULE_IDS.map(
      (id) => `- ${id} (${RULE_SEVERITY_MAP[id]}): ${AUDIT_RULE_DESCRIPTIONS[id]}`,
    ),
  ].join('\n');
}
