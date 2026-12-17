import { z } from 'zod';
import { HexColorSchema, LocaleIdSchema } from './primitives.js';

export const SAFE_FONT_STACK_RE = /^(?!.*(?:\/\*|\*\/))[^<>{};\r\n\\]+$/;

export function hasBalancedQuotes(value: string): boolean {
  let quote: "'" | '"' | null = null;
  for (const ch of value) {
    if (quote === null) {
      if (ch === "'" || ch === '"') {
        quote = ch;
      }
    } else if (ch === quote) {
      quote = null;
    }
  }
  return quote === null;
}

export function isSafeFontStack(value: string): boolean {
  return value.length > 0 && SAFE_FONT_STACK_RE.test(value) && hasBalancedQuotes(value);
}

const SafeFontStackSchema = z
  .string()
  .min(1)
  .regex(SAFE_FONT_STACK_RE, 'Font stack contains forbidden CSS/HTML characters')
  .refine(hasBalancedQuotes, 'Font stack contains unbalanced quotes');

export const LocaleFontOverrideSchema = z.object({
  headingFont: SafeFontStackSchema.optional(),
  bodyFont: SafeFontStackSchema.optional(),
});
export type LocaleFontOverride = z.infer<typeof LocaleFontOverrideSchema>;

export const BrandPaletteSchema = z.object({
  primary: HexColorSchema,
  secondary: HexColorSchema,
  accent: HexColorSchema,
  background: HexColorSchema,
  surface: HexColorSchema,
  text: HexColorSchema,
  muted: HexColorSchema,
});
export type BrandPalette = z.infer<typeof BrandPaletteSchema>;

export const BrandTypographySchema = z.object({
  headingFont: SafeFontStackSchema,
  bodyFont: SafeFontStackSchema,
  localeOverrides: z.partialRecord(LocaleIdSchema, LocaleFontOverrideSchema).optional(),
});
export type BrandTypography = z.infer<typeof BrandTypographySchema>;

export const BrandKitSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  palette: BrandPaletteSchema,
  typography: BrandTypographySchema,
  logoAssetId: z.string().optional(),
  defaultLocale: LocaleIdSchema.default('en'),
  defaultCurrency: z.string().min(1).default('$'),
  forbiddenWords: z.array(z.string().min(1)).default([]),
  defaultDisclaimers: z.array(z.string().min(1)).default([]),
  approvedColourPairs: z.array(z.tuple([HexColorSchema, HexColorSchema])).default([]),
  updatedAt: z.string(),
});
export type BrandKit = z.infer<typeof BrandKitSchema>;
