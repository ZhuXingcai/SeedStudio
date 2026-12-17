import {
  RATIO_IDS,
  type RatioId,
  type SafeZoneId,
  type SlotRole,
} from '../schemas/primitives.js';
import type { SeriesRole, SlotDefinition, TemplateBlueprint, TemplateMode } from '../schemas/template.js';

export interface FrameworkMeta {
  readonly id: string;
  readonly name: string;
  readonly mode: TemplateMode;
  readonly category: string;
  readonly description: string;
  readonly styles: readonly string[];
  readonly supportedRatios?: readonly RatioId[];
  readonly seriesRole?: SeriesRole;
  readonly safeZoneDefault?: SafeZoneId;
  readonly strictHeroRatio?: boolean;
  readonly requiredDisclaimer?: string;
  readonly decorationNames?: readonly string[];
  readonly approvedColourPairs?: readonly [string, string][];
}

const BASE_TIMESTAMP = '2026-12-06T00:00:00.000Z';

export const SHARED_RESET_CSS = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100%;
    height: 100%;
    margin: 0;
    padding: 0;
    overflow: hidden;
    font-family: var(--font-body, 'Noto Sans SC', system-ui, sans-serif);
    background: var(--brand-bg, #ffffff);
    color: var(--brand-text, #0f172a);
  }
  .stage {
    width: 100%;
    height: 100%;
    padding: var(--sz-top, 48px) var(--sz-right, 48px) var(--sz-bottom, 48px) var(--sz-left, 48px);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 24px;
    position: relative;
  }
  .cta-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    padding: 18px 36px;
    border-radius: 16px;
    background: var(--brand-accent, #c2410c);
    color: #ffffff;
    font-family: var(--font-display, 'Archivo Black', 'Noto Sans SC', sans-serif);
    font-size: 28px;
    font-weight: 700;
    line-height: 1.2;
    width: fit-content;
    max-width: 100%;
  }
  .badge-pill {
    display: inline-flex;
    align-items: center;
    padding: 10px 22px;
    border-radius: 999px;
    background: var(--brand-primary, #2563eb);
    color: #ffffff;
    font-size: 22px;
    font-weight: 700;
    line-height: 1.2;
    width: fit-content;
    max-width: 100%;
  }
  .disclaimer-line {
    font-size: 20px;
    line-height: 1.3;
    color: var(--brand-muted, #475569);
  }
  img {
    display: block;
  }
`;

/** Wrap framework styles and body markup into a complete responsive HTML document. */
export function wrapFrameworkHtml(title: string, extraCss: string, bodyHtml: string): string {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${title}</title>
  <style>${SHARED_RESET_CSS}\n${extraCss}</style>
</head>
<body data-ratio="1:1">
${bodyHtml}
</body>
</html>`;
}

/** Construct a SlotDefinition with sensible defaults. */
export function makeSlot(
  id: string,
  kind: SlotDefinition['kind'],
  role: SlotRole,
  options: {
    readonly required?: boolean;
    readonly defaultValue?: string;
    readonly sampleText?: string;
    readonly placeholderMarkers?: readonly string[];
    readonly description?: string;
    readonly maxChars?: number;
    readonly maxLines?: number;
    readonly minFontScale?: number;
    readonly preserveCutout?: boolean;
    readonly contactShadow?: boolean;
    readonly minCoverageRatio?: number;
    readonly supportedRatios?: readonly RatioId[];
  } = {},
): SlotDefinition {
  const extras: Record<string, unknown> = { role };
  if (options.required !== undefined) extras.required = options.required;
  if (options.maxChars !== undefined) extras.maxChars = options.maxChars;
  if (options.maxLines !== undefined) extras.maxLines = options.maxLines;
  if (options.minFontScale !== undefined) extras.minFontScale = options.minFontScale;
  if (options.preserveCutout !== undefined) extras.preserveCutout = options.preserveCutout;
  if (options.contactShadow !== undefined) extras.contactShadow = options.contactShadow;
  if (options.minCoverageRatio !== undefined) extras.minCoverageRatio = options.minCoverageRatio;

  return {
    id,
    kind,
    role,
    required: options.required ?? false,
    ...(options.defaultValue !== undefined ? { defaultValue: options.defaultValue } : {}),
    ...(options.sampleText !== undefined ? { sampleText: options.sampleText } : {}),
    ...(options.placeholderMarkers !== undefined
      ? { placeholderMarkers: [...options.placeholderMarkers] }
      : {}),
    ...(options.description !== undefined ? { description: options.description } : {}),
    ...(options.supportedRatios !== undefined
      ? { supportedRatios: [...options.supportedRatios] }
      : {}),
    extras,
  };
}

/** Construct a validated TemplateBlueprint definition for built-in starter frameworks. */
export function makeBlueprint(
  meta: FrameworkMeta,
  html: string,
  slots: readonly SlotDefinition[],
): TemplateBlueprint {
  return {
    id: meta.id,
    name: meta.name,
    mode: meta.mode,
    category: meta.category,
    description: meta.description,
    styles: [...meta.styles],
    supportedRatios: [...(meta.supportedRatios ?? RATIO_IDS)],
    ...(meta.seriesRole !== undefined ? { seriesRole: meta.seriesRole } : {}),
    html,
    slots: [...slots],
    safeZoneDefault: meta.safeZoneDefault ?? 'none',
    ...(meta.requiredDisclaimer !== undefined
      ? { requiredDisclaimer: meta.requiredDisclaimer }
      : {}),
    strictHeroRatio: meta.strictHeroRatio ?? false,
    approvedColourPairs: [...(meta.approvedColourPairs ?? [])],
    decorationNames: [...(meta.decorationNames ?? [])],
    templateNodeNames: [],
    source: 'builtin',
    archived: false,
    version: 1,
    createdAt: BASE_TIMESTAMP,
    updatedAt: BASE_TIMESTAMP,
  };
}
