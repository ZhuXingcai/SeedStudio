import type { LocaleId, RatioId, SafeZoneId, SeriesRole } from '@seedstudio/template-dsl';
import { z } from 'zod';
import { OrchestratorError, type ReviewCreateBatchRequest } from './types.js';

export const MAX_IMAGE_UPLOAD_BODY_BYTES = 20 * 1024 * 1024;
const MAX_DECODED_IMAGE_BYTES = 14 * 1024 * 1024;

const DATA_URL_RE = /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\r\n]+)$/;

export const ReviewSubjectUploadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  dataUrl: z.string().trim().min(32),
  cutout: z.boolean().optional(),
});

const RatioEnum = z.enum(['1:1', '4:5', '9:16', '16:9']);
const LocaleEnum = z.enum(['en', 'zh', 'de', 'fr', 'es', 'ja', 'ko']);
const SafeZoneEnum = z.enum(['none', 'tiktok', 'ig-reels', 'yt-shorts']);

export const ReviewCreateBatchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  mode: z.enum(['matrix', 'series']),
  brandId: z.string().trim().min(1).max(80).optional(),
  subjectId: z.string().trim().min(1).max(80).optional(),
  templateIds: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
  ratios: z.array(RatioEnum).min(1).max(4),
  locales: z.array(LocaleEnum).min(1).max(7),
  safeZone: SafeZoneEnum.optional(),
  renderMode: z.enum(['v44', 'native-html']).optional(),
  brandName: z.string().trim().min(1).max(80).optional(),
  brandColor: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  headline: z.string().trim().min(1).max(120),
  subheadline: z.string().trim().max(220).optional(),
  cta: z.string().trim().max(60).optional(),
  callouts: z.array(z.string().trim().min(1).max(120)).max(8).optional(),
  sceneDataUrl: z.string().trim().min(32).optional(),
  autoGenerateScenes: z.boolean().optional(),
  sceneProvider: z.enum(['auto', 'openai', 'gemini', 'stub-local']).optional(),
  cutoutOverlay: z.boolean().optional(),
});

export const ReviewBrandKitUpsertSchema = z.object({
  id: z.string().trim().min(1).max(80).optional(),
  name: z.string().trim().min(1).max(80),
  primary: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  accent: z.string().trim().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  defaultLocale: LocaleEnum.optional(),
  forbiddenWords: z.array(z.string().trim().min(1).max(60)).max(40).optional(),
  defaultDisclaimers: z.array(z.string().trim().min(1).max(200)).max(10).optional(),
});

export const ReviewAttributionSchema = z.object({
  csvText: z.string().trim().min(5).max(2 * 1024 * 1024),
});

export const ReviewIterateBatchSchema = z.object({
  variantId: z.string().trim().min(1).max(80),
  lockFactors: z.array(z.string().trim().min(1).max(40)).max(6).optional(),
  maxVariants: z.number().int().min(1).max(24).optional(),
});

export const ReviewGenerateScenesSchema = z.object({
  provider: z.enum(['auto', 'openai', 'gemini', 'stub-local']).optional(),
  count: z.number().int().min(1).max(5).optional(),
  model: z.string().trim().min(1).max(80).optional(),
});

export interface DecodedDataUrlImage {
  readonly bytes: Buffer;
  readonly ext: 'png' | 'jpg' | 'webp';
}

/** Validate and decode a base64 image data URL into raw bytes for content-addressed storage. */
export function decodeImageDataUrl(dataUrl: string): DecodedDataUrlImage {
  const match = DATA_URL_RE.exec(dataUrl.trim());
  if (!match?.[1] || !match[2]) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      'Image upload must be a valid base64 PNG, JPEG, or WebP data URL',
    );
  }
  const mime = match[1];
  const ext: 'png' | 'jpg' | 'webp' =
    mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const bytes = Buffer.from(match[2], 'base64');
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_DECODED_IMAGE_BYTES) {
    throw new OrchestratorError(
      'PAYLOAD_TOO_LARGE',
      `Decoded image size must be between 1 byte and ${MAX_DECODED_IMAGE_BYTES} bytes`,
    );
  }
  return { bytes, ext };
}

/** Expand concise batch creator form fields into template-compatible slot values. */
export function buildCreatorSlotValues(
  req: Pick<
    ReviewCreateBatchRequest,
    'headline' | 'subheadline' | 'cta' | 'callouts' | 'brandName' | 'locales'
  >,
): Record<string, string> {
  const headline = req.headline.trim();
  const subheadline = (req.subheadline ?? '').trim();
  const cta = (req.cta ?? '').trim() || 'Shop Now';
  const brandName = (req.brandName ?? '').trim() || 'SeedStudio';
  const callouts = (req.callouts ?? []).map((item) => item.trim()).filter(Boolean);
  const primaryLocale = req.locales[0] ?? 'en';
  const pricePair: readonly [string, string] =
    primaryLocale === 'zh'
      ? ['¥268', '¥388']
      : primaryLocale === 'ja'
        ? ['¥5,400', '¥7,800']
        : primaryLocale === 'ko'
          ? ['₩48,000', '₩68,000']
          : primaryLocale === 'de' || primaryLocale === 'fr' || primaryLocale === 'es'
            ? ['€36', '€52']
            : ['$38', '$54'];

  const c1 = callouts[0] ?? 'Fast everyday routine';
  const c2 = callouts[1] ?? 'Clean studio-grade finish';
  const c3 = callouts[2] ?? 'Tested for daily reliability';
  const c4 = callouts[3] ?? '30-day risk-free guarantee';

  const slots: Record<string, string> = {
    headline,
    subheadline: subheadline || c1,
    cta,
    eyebrow: brandName.toUpperCase(),
    badge: brandName,
    callout_1: c1,
    callout_2: c2,
    callout_3: c3,
    callout_4: c4,
    reason_1: c1,
    reason_2: c2,
    reason_3: c3,
    reason_4: c4,
    item_1: c1,
    item_2: c2,
    item_3: c3,
    item_4: c4,
    us_point_1: c1,
    us_point_2: c2,
    us_point_3: c3,
    them_point_1: 'Slow manual workflow',
    them_point_2: 'Inconsistent visual quality',
    them_point_3: 'High agency cost',
    quote: subheadline || headline,
    body: subheadline || c1,
    author: `${brandName} Verified Buyer`,
    rating: '4.9 ★ (1,200+ reviews)',
    stat_number: '3.2x',
    stat_label: subheadline || headline,
    promo_price: pricePair[0],
    original_price: pricePair[1],
    discount_badge: 'SAVE 30%',
    spec_1_label: 'Highlight 1',
    spec_1_value: c1,
    spec_2_label: 'Highlight 2',
    spec_2_value: c2,
    spec_3_label: 'Highlight 3',
    spec_3_value: c3,
    spec_4_label: 'Highlight 4',
    spec_4_value: c4,
    step_1: c1,
    step_2: c2,
    step_3: c3,
  };
  return slots;
}

const KNOWN_SERIES_ROLES: ReadonlySet<SeriesRole> = new Set<SeriesRole>([
  'clean-hero',
  'lifestyle-banner',
  'spec-table',
  'how-to-steps',
  'whats-in-box',
  'trust-guarantee',
]);

/** Map selected series template IDs to SeriesRole tokens accepted by planBatch. */
export function resolveSeriesRolesFromTemplateIds(
  templateIds: readonly string[],
  lookupRole: (templateId: string) => SeriesRole | null,
): SeriesRole[] {
  const roles: SeriesRole[] = [];
  for (const id of templateIds) {
    const fromBp = lookupRole(id);
    if (fromBp) {
      roles.push(fromBp);
      continue;
    }
    const stripped = id.startsWith('series-') ? id.slice('series-'.length) : id;
    if (KNOWN_SERIES_ROLES.has(stripped as SeriesRole)) {
      roles.push(stripped as SeriesRole);
    }
  }
  return roles;
}

export type ParsedCreateBatchBody = z.infer<typeof ReviewCreateBatchSchema> & {
  readonly ratios: readonly RatioId[];
  readonly locales: readonly LocaleId[];
  readonly safeZone?: SafeZoneId | undefined;
};
