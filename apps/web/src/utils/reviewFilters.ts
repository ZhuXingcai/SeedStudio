import type {
  LocaleId,
  RatioId,
  ReviewVariantCard,
  SafeZoneId,
} from '@seedstudio/orchestrator/types';

export type AuditFilterStatus = 'all' | 'pass' | 'p1' | 'p0';
export type DecisionFilterValue = 'all' | 'kept' | 'rejected' | 'pending' | 'failed';

export interface ReviewFilterState {
  readonly template: string;
  readonly scene: string;
  readonly angle: string;
  readonly locale: string;
  readonly ratio: string;
  readonly auditStatus: AuditFilterStatus;
  readonly decision: DecisionFilterValue;
}

export const DEFAULT_FILTER_STATE: ReviewFilterState = {
  template: 'all',
  scene: 'all',
  angle: 'all',
  locale: 'all',
  ratio: 'all',
  auditStatus: 'all',
  decision: 'all',
};

export const STANDARD_LOCALES: readonly LocaleId[] = ['en', 'de', 'fr', 'es', 'ja', 'ko', 'zh'];
export const STANDARD_RATIOS: readonly RatioId[] = ['1:1', '4:5', '9:16', '16:9'];
export const DEFAULT_SLOT_NAMES: readonly string[] = [
  'headline',
  'subheadline',
  'body',
  'cta',
  'price',
  'badge',
  'disclaimer',
];

export const SAFE_AREA_MODES: readonly SafeZoneId[] = [
  'none',
  'tiktok',
  'ig-reels',
  'yt-shorts',
];

export const RATIO_DIMENSIONS: Readonly<
  Record<RatioId, { readonly width: number; readonly height: number }>
> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

export interface SafeAreaPercentBands {
  readonly topPct: number;
  readonly rightPct: number;
  readonly bottomPct: number;
  readonly leftPct: number;
  readonly hasOcclusion: boolean;
  readonly slideWidth: number;
  readonly slideHeight: number;
  readonly safeRect: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/** Extract scene asset handle from variant factorTags. */
export function getVariantSceneId(card: ReviewVariantCard): string {
  const value = card.factorTags.sceneAssetId;
  return typeof value === 'string' ? value : '';
}

/** Extract hook angle label from variant factorTags. */
export function getVariantAngle(card: ReviewVariantCard): string {
  const hookAngle = card.factorTags.hookAngle;
  if (typeof hookAngle === 'string' && hookAngle.length > 0) return hookAngle;
  const angle = card.factorTags.angle;
  return typeof angle === 'string' ? angle : '';
}

/** Classify variant audit health into pass, p1, or p0. */
export function getVariantAuditBucket(card: ReviewVariantCard): 'pass' | 'p1' | 'p0' {
  if (card.p0Count > 0 || card.status === 'failed') return 'p0';
  if (card.p1Count > 0) return 'p1';
  return 'pass';
}

/** Check whether a variant matches the selected decision filter. */
export function matchesDecisionFilter(
  card: ReviewVariantCard,
  decision: DecisionFilterValue,
): boolean {
  if (decision === 'all') return true;
  if (decision === 'kept') return card.status === 'kept';
  if (decision === 'rejected') return card.status === 'rejected';
  if (decision === 'failed') return card.status === 'failed';
  return card.status === 'ready' || card.status === 'queued' || card.status === 'running';
}

/** Filter variant cards across all 7 Review Board filter dimensions. */
export function filterVariants(
  variants: readonly ReviewVariantCard[],
  filters: ReviewFilterState,
): ReviewVariantCard[] {
  return variants.filter((card) => {
    if (filters.template !== 'all' && card.templateId !== filters.template) return false;
    if (filters.scene !== 'all' && getVariantSceneId(card) !== filters.scene) return false;
    if (filters.angle !== 'all' && getVariantAngle(card) !== filters.angle) return false;
    if (filters.locale !== 'all' && card.locale !== filters.locale) return false;
    if (filters.ratio !== 'all' && card.ratio !== filters.ratio) return false;
    if (
      filters.auditStatus !== 'all' &&
      getVariantAuditBucket(card) !== filters.auditStatus
    ) {
      return false;
    }
    if (!matchesDecisionFilter(card, filters.decision)) return false;
    return true;
  });
}

/** Convert pixel safe-area insets into percentage occlusion bands and inner safe rect. */
export function computeSafeAreaBands(
  card: Pick<ReviewVariantCard, 'ratio' | 'safeAreaInsets'>,
  mode: SafeZoneId,
): SafeAreaPercentBands {
  const dim = RATIO_DIMENSIONS[card.ratio];
  const insets = card.safeAreaInsets[mode];
  const topPct = (insets.top / dim.height) * 100;
  const rightPct = (insets.right / dim.width) * 100;
  const bottomPct = (insets.bottom / dim.height) * 100;
  const leftPct = (insets.left / dim.width) * 100;
  const hasOcclusion =
    insets.top > 0 || insets.right > 0 || insets.bottom > 0 || insets.left > 0;

  return {
    topPct,
    rightPct,
    bottomPct,
    leftPct,
    hasOcclusion,
    slideWidth: dim.width,
    slideHeight: dim.height,
    safeRect: {
      x: insets.left,
      y: insets.top,
      width: Math.max(0, dim.width - insets.left - insets.right),
      height: Math.max(0, dim.height - insets.top - insets.bottom),
    },
  };
}

/** Cycle safe-area overlay mode in documented order: none -> tiktok -> ig-reels -> yt-shorts -> none. */
export function nextSafeAreaMode(current: SafeZoneId): SafeZoneId {
  const index = SAFE_AREA_MODES.indexOf(current);
  if (index === -1) return 'tiktok';
  return SAFE_AREA_MODES[(index + 1) % SAFE_AREA_MODES.length] ?? 'none';
}

/** Resolve image sources inside SingleImageCanvasEditor, mapping asset handles to /api/assets/:id. */
export function resolveCanvasImageSrc(src: string): string {
  const trimmed = src.trim();
  if (!trimmed) return trimmed;
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('/api/')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('asset-')) {
    return `/api/assets/${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}

/** Merge dynamic batch options with standard fallback options while preserving uniqueness. */
export function mergeSelectOptions(
  dynamicValues: readonly string[],
  standardValues: readonly string[],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const val of dynamicValues) {
    if (val && !seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  }
  for (const val of standardValues) {
    if (val && !seen.has(val)) {
      seen.add(val);
      result.push(val);
    }
  }
  return result;
}

/** Build ordered human-readable attribution tags for a variant card. */
export function formatFactorTags(card: ReviewVariantCard): string[] {
  const tags: string[] = [card.templateId, card.ratio, card.locale];
  if (card.role) tags.push(`role:${card.role}`);
  const angle = getVariantAngle(card);
  if (angle) tags.push(`angle:${angle}`);
  const scene = getVariantSceneId(card);
  if (scene) tags.push(`scene:${scene}`);
  if (card.factorTags.cutoutOverlay === true) tags.push('cutout');
  return tags;
}

/** Format human-readable platform label for safe-area overlays. */
export function formatSafeAreaLabel(mode: SafeZoneId): string {
  if (mode === 'tiktok') return 'TikTok Safe Zone';
  if (mode === 'ig-reels') return 'IG Reels Safe Zone';
  if (mode === 'yt-shorts') return 'YT Shorts Safe Zone';
  return 'None';
}
