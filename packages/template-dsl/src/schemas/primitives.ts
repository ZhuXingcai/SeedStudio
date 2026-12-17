import { z } from 'zod';

export const RATIO_IDS = ['1:1', '4:5', '9:16', '16:9'] as const;
export const RatioIdSchema = z.enum(RATIO_IDS);
export type RatioId = z.infer<typeof RatioIdSchema>;

export const RATIO_DIMENSIONS: Record<RatioId, { readonly width: number; readonly height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
  '16:9': { width: 1920, height: 1080 },
};

export const LOCALE_IDS = ['en', 'de', 'fr', 'es', 'ja', 'ko', 'zh'] as const;
export const LocaleIdSchema = z.enum(LOCALE_IDS);
export type LocaleId = z.infer<typeof LocaleIdSchema>;

export interface LocaleCurrencySpec {
  readonly defaultSymbol: string;
  readonly allowedTokens: readonly string[];
  readonly forbiddenTokens: readonly string[];
}

export const LOCALE_CURRENCY_MAP: Record<LocaleId, LocaleCurrencySpec> = {
  en: {
    defaultSymbol: '$',
    allowedTokens: ['$', 'USD', '£', 'GBP', '€', 'EUR'],
    forbiddenTokens: ['¥', '￥', 'RMB', 'CNY', '元', '円', '₩', '원', 'KRW', 'JPY'],
  },
  de: {
    defaultSymbol: '€',
    allowedTokens: ['€', 'EUR'],
    forbiddenTokens: ['$', 'USD', '£', 'GBP', '¥', '￥', 'RMB', 'CNY', '元', '円', '₩', '원', 'KRW', 'JPY'],
  },
  fr: {
    defaultSymbol: '€',
    allowedTokens: ['€', 'EUR'],
    forbiddenTokens: ['$', 'USD', '£', 'GBP', '¥', '￥', 'RMB', 'CNY', '元', '円', '₩', '원', 'KRW', 'JPY'],
  },
  es: {
    defaultSymbol: '€',
    allowedTokens: ['€', 'EUR'],
    forbiddenTokens: ['$', 'USD', '£', 'GBP', '¥', '￥', 'RMB', 'CNY', '元', '円', '₩', '원', 'KRW', 'JPY'],
  },
  ja: {
    defaultSymbol: '¥',
    allowedTokens: ['¥', '￥', '円', 'JPY'],
    forbiddenTokens: ['$', 'USD', '€', 'EUR', '£', 'GBP', '₩', '원', 'KRW', 'RMB', 'CNY', '元'],
  },
  ko: {
    defaultSymbol: '₩',
    allowedTokens: ['₩', '원', 'KRW'],
    forbiddenTokens: ['$', 'USD', '€', 'EUR', '£', 'GBP', '¥', '￥', '円', 'JPY', 'RMB', 'CNY', '元'],
  },
  zh: {
    defaultSymbol: '¥',
    allowedTokens: ['¥', '￥', '元', 'RMB', 'CNY'],
    forbiddenTokens: ['€', 'EUR', '£', 'GBP', '₩', '원', 'KRW', 'USD', 'JPY', '円'],
  },
};

export const SAFE_ZONE_IDS = ['tiktok', 'ig-reels', 'yt-shorts', 'none'] as const;
export const SafeZoneIdSchema = z.enum(SAFE_ZONE_IDS);
export type SafeZoneId = z.infer<typeof SafeZoneIdSchema>;

export interface SafeZoneInsetFraction {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

export const SAFE_ZONE_INSETS: Record<SafeZoneId, Record<'9:16' | '4:5', SafeZoneInsetFraction>> = {
  tiktok: {
    '9:16': { top: 150 / 1920, right: 140 / 1080, bottom: 380 / 1920, left: 40 / 1080 },
    '4:5': { top: 80 / 1350, right: 40 / 1080, bottom: 150 / 1350, left: 40 / 1080 },
  },
  'ig-reels': {
    '9:16': { top: 210 / 1920, right: 130 / 1080, bottom: 340 / 1920, left: 40 / 1080 },
    '4:5': { top: 80 / 1350, right: 40 / 1080, bottom: 150 / 1350, left: 40 / 1080 },
  },
  'yt-shorts': {
    '9:16': { top: 160 / 1920, right: 140 / 1080, bottom: 360 / 1920, left: 40 / 1080 },
    '4:5': { top: 80 / 1350, right: 40 / 1080, bottom: 150 / 1350, left: 40 / 1080 },
  },
  none: {
    '9:16': { top: 0, right: 0, bottom: 0, left: 0 },
    '4:5': { top: 0, right: 0, bottom: 0, left: 0 },
  },
};

export interface SafeZoneInsetPx {
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly left: number;
}

/** Resolve pixel keep-out margins for a given aspect ratio and platform safe zone. */
export function resolveSafeZoneInsetsPx(ratio: RatioId, safeZone: SafeZoneId): SafeZoneInsetPx {
  const { width, height } = RATIO_DIMENSIONS[ratio];
  if (safeZone === 'none' || (ratio !== '9:16' && ratio !== '4:5')) {
    return { top: 0, right: 0, bottom: 0, left: 0 };
  }
  const frac = SAFE_ZONE_INSETS[safeZone][ratio];
  return {
    top: Math.round(height * frac.top),
    right: Math.round(width * frac.right),
    bottom: Math.round(height * frac.bottom),
    left: Math.round(width * frac.left),
  };
}

export const SLOT_ROLES = [
  'headline',
  'subheadline',
  'body',
  'cta',
  'price',
  'badge',
  'disclaimer',
  'hero-image',
  'logo',
  'comparison',
  'spec',
  'decoration',
] as const;
export const SlotRoleSchema = z.enum(SLOT_ROLES);
export type SlotRole = z.infer<typeof SlotRoleSchema>;

export const SLOT_OVERFLOW_POLICIES = ['shrink', 'truncate', 'spill'] as const;
export const SlotOverflowPolicySchema = z.enum(SLOT_OVERFLOW_POLICIES);
export type SlotOverflowPolicy = z.infer<typeof SlotOverflowPolicySchema>;

export const HexColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
export type HexColor = z.infer<typeof HexColorSchema>;
