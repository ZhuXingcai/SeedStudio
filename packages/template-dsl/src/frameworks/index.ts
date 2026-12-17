import type { SeriesRole, TemplateBlueprint, TemplateMode } from '../schemas/template.js';
import { DTC_FRAMEWORKS } from './dtc.js';
import { MARKETPLACE_FRAMEWORKS } from './marketplace.js';
import { MATRIX_FRAMEWORKS } from './matrix.js';
import { SERIES_FRAMEWORKS } from './series.js';

export const STARTER_TEMPLATE_IDS = [
  'us-vs-them',
  'before-after',
  'feature-callout',
  'social-proof',
  'ugc-note',
  'bold-hook-hero',
  'price-anchor',
  'bundle-value',
  'checklist-reasons',
  'stat-shock',
  'marketplace-main-hero',
  'marketplace-sku-matrix',
  'pdp-ingredient-anatomy',
  'pdp-long-story',
  'dtc-hero-banner',
  'dtc-editorial-split',
  'dtc-bento-grid',
  'clean-hero',
  'lifestyle-banner',
  'spec-table',
  'how-to-steps',
  'whats-in-box',
  'trust-guarantee',
] as const;

export type StarterTemplateId = (typeof STARTER_TEMPLATE_IDS)[number];

export const BUILTIN_FRAMEWORKS: readonly TemplateBlueprint[] = [
  ...MATRIX_FRAMEWORKS,
  ...MARKETPLACE_FRAMEWORKS,
  ...DTC_FRAMEWORKS,
  ...SERIES_FRAMEWORKS,
];

export const STARTER_TEMPLATES: readonly TemplateBlueprint[] = BUILTIN_FRAMEWORKS;

const FRAMEWORK_MAP = new Map<string, TemplateBlueprint>(
  BUILTIN_FRAMEWORKS.map((fw) => [fw.id, fw]),
);

/** Look up a built-in starter framework by its TemplateBlueprint ID. */
export function getBuiltinFramework(id: string): TemplateBlueprint | undefined {
  return FRAMEWORK_MAP.get(id);
}

/** Alias for getBuiltinFramework for downstream callers. */
export function getStarterTemplate(id: string): TemplateBlueprint | undefined {
  return FRAMEWORK_MAP.get(id);
}

export interface ListBuiltinFrameworksFilter {
  readonly mode?: TemplateMode | undefined;
  readonly category?: string | undefined;
  readonly seriesRole?: SeriesRole | undefined;
}

/** List built-in starter frameworks with optional mode, category, or seriesRole filters. */
export function listBuiltinFrameworks(
  filter: ListBuiltinFrameworksFilter = {},
): readonly TemplateBlueprint[] {
  return BUILTIN_FRAMEWORKS.filter((fw) => {
    if (filter.mode !== undefined && fw.mode !== filter.mode) return false;
    if (filter.category !== undefined && fw.category !== filter.category) return false;
    if (filter.seriesRole !== undefined && fw.seriesRole !== filter.seriesRole) return false;
    return true;
  });
}
