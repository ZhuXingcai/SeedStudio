import { randomUUID } from 'node:crypto';
import type {
  AssetKind as StorageAssetKind,
  AssetRefRecord,
  BrandKitRecord,
  DiskObjectStore,
  JsonRecord,
  StorageRepository,
  SubjectRecord,
  TemplateBlueprintRecord,
  UpsertBrandKitInput,
  UpsertTemplateInput,
} from '@seedstudio/storage';
import type { AssetKind as MediaAssetKind } from '@seedstudio/media-assets';
import {
  BUILTIN_FRAMEWORKS,
  isSafeFontStack,
  LOCALE_CURRENCY_MAP,
  RATIO_DIMENSIONS,
  SlotSchema,
  UNSAFE_OBJECT_KEYS,
  type BrandKit,
  type FreeformDocument,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
  type SeriesRole,
  type SlotDefinition,
  type Subject,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import { z } from 'zod';
import {
  OrchestratorError,
  type FlatOrNestedBrandKitInput,
} from './types.js';

const SlotArraySchema = z.array(SlotSchema);

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/** Validate an explicit user/caller identifier against empty strings and path-traversal tokens. */
export function assertSafeIdentifier(raw: string, label: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new OrchestratorError('INVALID_INPUT', `${label} cannot be empty`);
  }
  if (
    UNSAFE_OBJECT_KEYS.has(trimmed) ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('..') ||
    trimmed.includes('\0') ||
    trimmed.includes(':')
  ) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      `Invalid ${label} "${raw}": unsafe characters or traversal segments are forbidden`,
    );
  }
  return trimmed;
}

function assertSafeFontStack(value: string, label: string): string {
  if (!isSafeFontStack(value)) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      `Invalid ${label}: contains forbidden CSS/HTML characters or unbalanced quotes`,
    );
  }
  return value;
}

function validHex(value: unknown, fallback: string): string {
  if (typeof value === 'string' && HEX_COLOR_RE.test(value.trim())) {
    return value.trim().toLowerCase();
  }
  return fallback;
}

export function mapMediaKindToStorageKind(kind: MediaAssetKind): StorageAssetKind {
  switch (kind) {
    case 'subject-raw':
      return 'raw_subject';
    case 'subject-cutout':
      return 'cutout';
    case 'scene-background':
      return 'scene_bg';
    case 'composited-scene':
      return 'composited_scene';
    case 'generated':
      return 'scene_bg';
  }
}

export function resolveAssetDiskPath(
  objectStore: DiskObjectStore,
  asset: AssetRefRecord,
): string {
  return objectStore.resolveSafePath(asset.relPath);
}

/** Convert a TemplateBlueprint into a Storage UpsertTemplateInput. */
export function blueprintToUpsertInput(bp: TemplateBlueprint): UpsertTemplateInput {
  const slotSchema: JsonRecord = {
    version: bp.version,
    description: bp.description,
    styles: [...bp.styles],
    safeZoneDefault: bp.safeZoneDefault,
    strictHeroRatio: bp.strictHeroRatio,
    approvedColourPairs: bp.approvedColourPairs.map(([a, b]) => [a, b]),
    decorationNames: [...bp.decorationNames],
    templateNodeNames: [...bp.templateNodeNames],
    slots: bp.slots,
    ...(bp.seriesRole !== undefined ? { seriesRole: bp.seriesRole } : {}),
    ...(bp.requiredDisclaimer !== undefined ? { requiredDisclaimer: bp.requiredDisclaimer } : {}),
  };

  return {
    id: bp.id,
    name: bp.name,
    sourceKind: bp.source,
    mode: bp.mode,
    category: bp.category,
    tags: [...bp.styles],
    htmlSource: bp.html,
    supportedRatios: [...bp.supportedRatios],
    slotSchema,
    ...(bp.archived ? { archivedAt: Date.now() } : { archivedAt: null }),
  };
}

/** Hydrate a Storage TemplateBlueprintRecord back into a full TemplateBlueprint. */
export function recordToBlueprint(record: TemplateBlueprintRecord): TemplateBlueprint {
  const schema = record.slotSchema;
  const parsedSlots = SlotArraySchema.safeParse(schema.slots);
  const slots: SlotDefinition[] = parsedSlots.success && parsedSlots.data.length > 0
    ? parsedSlots.data
    : [{ id: 'content', kind: 'text', role: 'body', required: false }];

  const rawPairs = Array.isArray(schema.approvedColourPairs) ? schema.approvedColourPairs : [];
  const approvedColourPairs: Array<[string, string]> = [];
  for (const pair of rawPairs) {
    if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
      approvedColourPairs.push([pair[0], pair[1]]);
    }
  }

  const rawStyles = Array.isArray(schema.styles)
    ? schema.styles.filter((s): s is string => typeof s === 'string')
    : [...record.tags];

  const safeZoneRaw = schema.safeZoneDefault;
  const safeZoneDefault: SafeZoneId =
    safeZoneRaw === 'tiktok' || safeZoneRaw === 'ig-reels' || safeZoneRaw === 'yt-shorts'
      ? safeZoneRaw
      : 'none';

  const seriesRoleRaw = schema.seriesRole;
  const seriesRole: SeriesRole | undefined =
    seriesRoleRaw === 'clean-hero' ||
    seriesRoleRaw === 'lifestyle-banner' ||
    seriesRoleRaw === 'spec-table' ||
    seriesRoleRaw === 'how-to-steps' ||
    seriesRoleRaw === 'whats-in-box' ||
    seriesRoleRaw === 'trust-guarantee'
      ? seriesRoleRaw
      : undefined;

  return {
    id: record.id,
    name: record.name,
    mode: record.mode,
    category: record.category,
    description: typeof schema.description === 'string' ? schema.description : record.name,
    styles: rawStyles,
    supportedRatios: [...record.supportedRatios],
    ...(seriesRole !== undefined ? { seriesRole } : {}),
    html: record.htmlSource,
    slots,
    safeZoneDefault,
    ...(typeof schema.requiredDisclaimer === 'string' && schema.requiredDisclaimer.trim().length > 0
      ? { requiredDisclaimer: schema.requiredDisclaimer }
      : {}),
    strictHeroRatio: schema.strictHeroRatio === true,
    approvedColourPairs,
    decorationNames: Array.isArray(schema.decorationNames)
      ? schema.decorationNames.filter((x): x is string => typeof x === 'string')
      : [],
    templateNodeNames: Array.isArray(schema.templateNodeNames)
      ? schema.templateNodeNames.filter((x): x is string => typeof x === 'string')
      : [],
    source: record.sourceKind,
    archived: record.archivedAt !== null,
    version: typeof schema.version === 'number' && schema.version > 0 ? Math.trunc(schema.version) : 1,
    createdAt: new Date(record.createdAt).toISOString(),
    updatedAt: new Date(record.updatedAt).toISOString(),
  };
}

/** Idempotently seed and sync all built-in starter frameworks into SQLite. */
export function ensureBuiltinTemplates(repo: StorageRepository): void {
  for (const fw of BUILTIN_FRAMEWORKS) {
    const existing = repo.getTemplate(fw.id);
    const upsert = blueprintToUpsertInput(fw);
    if (
      !existing ||
      (existing.sourceKind === 'builtin' &&
        (existing.slotSchema.version !== fw.version || existing.htmlSource !== upsert.htmlSource))
    ) {
      repo.upsertTemplate(
        existing ? { ...upsert, archivedAt: existing.archivedAt } : upsert,
      );
    }
  }
}

function hexContrastRatio(a: string, b: string): number {
  const parse = (hex: string): [number, number, number] => [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
  ];
  const lum = (rgb: [number, number, number]): number => {
    const ch = rgb.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * (ch[0] ?? 0) + 0.7152 * (ch[1] ?? 0) + 0.0722 * (ch[2] ?? 0);
  };
  const l1 = lum(parse(a));
  const l2 = lum(parse(b));
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}

export function defaultBrandKit(id = 'brand-seedstudio-default'): BrandKit {
  return {
    id,
    name: 'SeedStudio Default',
    palette: {
      primary: '#2563eb',
      secondary: '#0f172a',
      accent: '#c2410c',
      background: '#ffffff',
      surface: '#f8fafc',
      text: '#0f172a',
      muted: '#475569',
    },
    typography: {
      headingFont: 'Archivo Black, Noto Sans SC, sans-serif',
      bodyFont: 'Noto Sans SC, system-ui, sans-serif',
    },
    defaultLocale: 'en',
    defaultCurrency: '$',
    forbiddenWords: [],
    defaultDisclaimers: [],
    approvedColourPairs: [],
    updatedAt: new Date().toISOString(),
  };
}

/** Normalize flat or nested BrandKit input into Storage UpsertBrandKitInput and DSL BrandKit. */
export function normalizeBrandKitInput(
  input: FlatOrNestedBrandKitInput,
): { readonly upsert: UpsertBrandKitInput; readonly dsl: BrandKit } {
  const trimmedName = input.name.trim();
  if (trimmedName.length === 0) {
    throw new OrchestratorError('INVALID_INPUT', 'BrandKit name cannot be empty');
  }
  const id =
    input.id !== undefined
      ? assertSafeIdentifier(input.id, 'BrandKit id')
      : `brand-${randomUUID().slice(0, 8)}`;
  const primary = validHex(input.palette?.primary ?? input.primaryColor, '#0f172a');
  const secondary = validHex(input.palette?.secondary ?? input.secondaryColor, '#1e293b');
  const accent = validHex(input.palette?.accent ?? input.accentColor, '#c2410c');
  const background = validHex(input.palette?.background ?? input.backgroundColor, '#ffffff');
  const surface = validHex(input.palette?.surface ?? input.surfaceColor, '#f8fafc');
  const text = validHex(input.palette?.text ?? input.textColor, '#0f172a');
  const muted = validHex(input.palette?.muted ?? input.mutedColor, '#475569');

  const headingFont = assertSafeFontStack(
    input.typography?.headingFont?.trim() ||
      input.headingFont?.trim() ||
      input.fontFamily?.trim() ||
      'Archivo Black, Noto Sans SC, sans-serif',
    'headingFont',
  );
  const bodyFont = assertSafeFontStack(
    input.typography?.bodyFont?.trim() ||
      input.bodyFont?.trim() ||
      input.fontFamily?.trim() ||
      'Noto Sans SC, system-ui, sans-serif',
    'bodyFont',
  );
  if (input.typography?.localeOverrides) {
    for (const [loc, overrideFonts] of Object.entries(input.typography.localeOverrides)) {
      if (overrideFonts?.headingFont) {
        assertSafeFontStack(overrideFonts.headingFont, `localeOverrides.${loc}.headingFont`);
      }
      if (overrideFonts?.bodyFont) {
        assertSafeFontStack(overrideFonts.bodyFont, `localeOverrides.${loc}.bodyFont`);
      }
    }
  }

  const defaultLocale: LocaleId = input.defaultLocale ?? 'en';
  const defaultCurrency =
    input.defaultCurrency?.trim() || LOCALE_CURRENCY_MAP[defaultLocale].defaultSymbol;

  const forbiddenWords = (input.forbiddenWords ?? [])
    .map((w) => w.trim())
    .filter((w) => w.length > 0);
  const disclaimers = [
    ...(input.defaultDisclaimers ?? []),
    ...(input.disclaimer !== undefined ? [input.disclaimer] : []),
  ]
    .map((d) => d.trim())
    .filter((d) => d.length > 0);

  const approvedColourPairs: Array<[string, string]> = (input.approvedColourPairs ?? []).map(
    ([a, b]) => [validHex(a, '#ffffff'), validHex(b, '#0f172a')],
  );
  const hasExplicitAccent = (input.palette?.accent ?? input.accentColor) !== undefined;
  if (
    input.approvedColourPairs === undefined &&
    hasExplicitAccent &&
    hexContrastRatio('#ffffff', accent) >= 2.0 &&
    hexContrastRatio('#ffffff', accent) < 4.5
  ) {
    approvedColourPairs.push(['#ffffff', accent]);
  }

  const palette: BrandKit['palette'] = {
    primary,
    secondary,
    accent,
    background,
    surface,
    text,
    muted,
  };

  const typography: BrandKit['typography'] = {
    headingFont,
    bodyFont,
    ...(input.typography?.localeOverrides
      ? {
          localeOverrides: input.typography.localeOverrides as BrandKit['typography']['localeOverrides'],
        }
      : {}),
  };

  const upsert: UpsertBrandKitInput = {
    id,
    name: trimmedName,
    logoAssetId: input.logoAssetId ?? null,
    palette,
    fonts: {
      headingFont,
      bodyFont,
      defaultLocale,
      defaultCurrency,
      approvedColourPairs,
      ...(input.typography?.localeOverrides
        ? { localeOverrides: input.typography.localeOverrides }
        : {}),
    },
    tone: input.tone ?? '',
    forbiddenWords,
    defaultDisclaimers: disclaimers,
  };

  const dsl: BrandKit = {
    id,
    name: trimmedName,
    palette,
    typography,
    ...(input.logoAssetId !== undefined ? { logoAssetId: input.logoAssetId } : {}),
    defaultLocale,
    defaultCurrency,
    forbiddenWords,
    defaultDisclaimers: disclaimers,
    approvedColourPairs,
    updatedAt: new Date().toISOString(),
  };

  return { upsert, dsl };
}

/** Hydrate a Storage BrandKitRecord into a DSL BrandKit with optional inline overrides. */
export function recordToBrandKit(
  record: BrandKitRecord | null,
  override?: FlatOrNestedBrandKitInput,
): BrandKit {
  if (!record && !override) {
    return defaultBrandKit();
  }
  if (!record && override) {
    return normalizeBrandKitInput(override).dsl;
  }
  const rec = record as BrandKitRecord;
  const p = rec.palette;
  const f = rec.fonts;
  const base: BrandKit = {
    id: rec.id,
    name: rec.name,
    palette: {
      primary: validHex(p.primary, '#0f172a'),
      secondary: validHex(p.secondary, '#1e293b'),
      accent: validHex(p.accent, '#c2410c'),
      background: validHex(p.background, '#ffffff'),
      surface: validHex(p.surface, '#f8fafc'),
      text: validHex(p.text, '#0f172a'),
      muted: validHex(p.muted, '#475569'),
    },
    typography: {
      headingFont:
        typeof f.headingFont === 'string' && f.headingFont.trim().length > 0
          ? f.headingFont
          : 'Archivo Black, Noto Sans SC, sans-serif',
      bodyFont:
        typeof f.bodyFont === 'string' && f.bodyFont.trim().length > 0
          ? f.bodyFont
          : 'Noto Sans SC, system-ui, sans-serif',
      ...(typeof f.localeOverrides === 'object' && f.localeOverrides !== null
        ? { localeOverrides: f.localeOverrides as BrandKit['typography']['localeOverrides'] }
        : {}),
    },
    ...(rec.logoAssetId !== null ? { logoAssetId: rec.logoAssetId } : {}),
    defaultLocale:
      f.defaultLocale === 'en' ||
      f.defaultLocale === 'de' ||
      f.defaultLocale === 'fr' ||
      f.defaultLocale === 'es' ||
      f.defaultLocale === 'ja' ||
      f.defaultLocale === 'ko' ||
      f.defaultLocale === 'zh'
        ? f.defaultLocale
        : 'en',
    defaultCurrency:
      typeof f.defaultCurrency === 'string' && f.defaultCurrency.trim().length > 0
        ? f.defaultCurrency
        : '$',
    forbiddenWords: [...rec.forbiddenWords],
    defaultDisclaimers: [...rec.defaultDisclaimers],
    approvedColourPairs: Array.isArray(f.approvedColourPairs)
      ? (f.approvedColourPairs as Array<[string, string]>)
      : [],
    updatedAt: new Date(rec.updatedAt).toISOString(),
  };

  if (!override) return base;
  const mergedHeadingFont =
    override.typography?.headingFont ??
    override.headingFont ??
    override.fontFamily ??
    base.typography.headingFont;
  const mergedBodyFont =
    override.typography?.bodyFont ??
    override.bodyFont ??
    override.fontFamily ??
    base.typography.bodyFont;
  const mergedLocaleOverrides =
    override.typography?.localeOverrides ?? base.typography.localeOverrides;
  const mergedLogoAssetId = override.logoAssetId ?? base.logoAssetId;

  const normalizedLocaleOverrides = mergedLocaleOverrides
    ? Object.fromEntries(
        Object.entries(mergedLocaleOverrides).filter(
          (entry): entry is [string, { readonly headingFont?: string | undefined; readonly bodyFont?: string | undefined }] =>
            entry[1] !== undefined,
        ),
      )
    : undefined;

  const merged = normalizeBrandKitInput({
    id: base.id,
    name: override.name || base.name,
    primaryColor: override.primaryColor ?? override.palette?.primary ?? base.palette.primary,
    secondaryColor: override.secondaryColor ?? override.palette?.secondary ?? base.palette.secondary,
    accentColor: override.accentColor ?? override.palette?.accent ?? base.palette.accent,
    backgroundColor:
      override.backgroundColor ?? override.palette?.background ?? base.palette.background,
    surfaceColor: override.surfaceColor ?? override.palette?.surface ?? base.palette.surface,
    textColor: override.textColor ?? override.palette?.text ?? base.palette.text,
    mutedColor: override.mutedColor ?? override.palette?.muted ?? base.palette.muted,
    typography: {
      headingFont: mergedHeadingFont,
      bodyFont: mergedBodyFont,
      ...(normalizedLocaleOverrides !== undefined
        ? { localeOverrides: normalizedLocaleOverrides }
        : {}),
    },
    ...(mergedLogoAssetId !== undefined ? { logoAssetId: mergedLogoAssetId } : {}),
    defaultLocale: override.defaultLocale ?? base.defaultLocale,
    defaultCurrency: override.defaultCurrency ?? base.defaultCurrency,
    forbiddenWords: override.forbiddenWords ?? base.forbiddenWords,
    defaultDisclaimers:
      override.defaultDisclaimers ??
      (override.disclaimer !== undefined ? [override.disclaimer] : base.defaultDisclaimers),
    approvedColourPairs: override.approvedColourPairs ?? base.approvedColourPairs,
  });
  return merged.dsl;
}

/** Hydrate a Storage SubjectRecord into a DSL Subject. */
export function recordToSubject(
  record: SubjectRecord,
  cutoutAsset?: AssetRefRecord | null,
): Subject {
  const cutoutBounds =
    cutoutAsset &&
    cutoutAsset.width !== null &&
    cutoutAsset.height !== null &&
    cutoutAsset.alphaBounds !== null
      ? {
          width: cutoutAsset.width,
          height: cutoutAsset.height,
          alphaBounds: cutoutAsset.alphaBounds,
        }
      : undefined;

  return {
    id: record.id,
    brandId: record.brandId,
    title: record.title,
    name: record.title,
    sku: record.sku,
    sourceUrl: record.sourceUrl,
    locale: record.locale,
    priceInfo: record.priceInfo,
    claims: [...record.claims],
    rawAssetIds: [...record.rawAssetIds],
    cutoutAssetIds: [...record.cutoutAssetIds],
    ...(record.cutoutAssetIds[0] !== undefined ? { cutoutAssetId: record.cutoutAssetIds[0] } : {}),
    ...(cutoutBounds !== undefined ? { cutoutBounds } : {}),
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * Synthesize Blueprint & BrandKit metadata for standalone `seedstudio check --file`
 * validation of a v44 document so all 22+6 audit rules execute cleanly.
 */
export function inferBlueprintAndBrandForStandaloneDoc(doc: FreeformDocument): {
  readonly blueprint: TemplateBlueprint;
  readonly brandKit: BrandKit;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly safeZone: SafeZoneId;
} {
  const firstSlide = doc.slides[0];
  const width = firstSlide?.width ?? 1080;
  const height = firstSlide?.height ?? 1080;
  const slideName = (firstSlide?.name ?? '').toLowerCase();

  let ratio: RatioId = '1:1';
  let bestDelta = Number.POSITIVE_INFINITY;
  for (const [ratioId, dims] of Object.entries(RATIO_DIMENSIONS) as Array<[RatioId, { width: number; height: number }]>) {
    const delta = Math.abs(dims.width - width) + Math.abs(dims.height - height);
    if (delta < bestDelta) {
      bestDelta = delta;
      ratio = ratioId;
    }
  }

  let safeZone: SafeZoneId = 'none';
  if (slideName.includes('tiktok')) safeZone = 'tiktok';
  else if (slideName.includes('ig-reels') || slideName.includes('reels')) safeZone = 'ig-reels';
  else if (slideName.includes('yt-shorts') || slideName.includes('shorts')) safeZone = 'yt-shorts';
  else if (ratio === '9:16') safeZone = 'tiktok';

  const strictHeroRatio = slideName.includes('clean-hero');
  const slots: SlotDefinition[] = [];
  const seenSlots = new Set<string>();

  for (const slide of doc.slides) {
    for (const node of slide.nodes) {
      const name = node.name;
      const slotId = name.startsWith('__slot:') ? name.slice(7) : name;
      if (!slotId || seenSlots.has(slotId)) continue;
      seenSlots.add(slotId);
      const isImage = node.type === 'image';
      const role =
        slotId.includes('hero')
          ? 'hero-image'
          : slotId.includes('cta')
            ? 'cta'
            : slotId.includes('price')
              ? 'price'
              : slotId.includes('headline')
                ? 'headline'
                : isImage
                  ? 'hero-image'
                  : 'body';
      slots.push({
        id: slotId,
        kind: isImage ? 'image' : 'text',
        role,
        required: false,
      });
    }
  }

  if (slots.length === 0) {
    slots.push({ id: 'content', kind: 'text', role: 'body', required: false });
  }

  const nowIso = new Date().toISOString();
  const blueprint: TemplateBlueprint = {
    id: strictHeroRatio ? 'clean-hero' : 'standalone-check',
    name: firstSlide?.name ?? 'Standalone Check',
    mode: 'matrix',
    category: 'check',
    description: 'Standalone v44 document check blueprint',
    styles: [],
    supportedRatios: [ratio],
    html: '<!doctype html><html><body></body></html>',
    slots,
    safeZoneDefault: safeZone,
    strictHeroRatio,
    approvedColourPairs: [],
    decorationNames: [],
    templateNodeNames: [],
    source: 'custom',
    archived: false,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  return {
    blueprint,
    brandKit: defaultBrandKit(),
    ratio,
    locale: 'en',
    safeZone,
  };
}
