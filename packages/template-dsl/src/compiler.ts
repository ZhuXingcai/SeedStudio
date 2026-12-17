import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  findNodeAtPath,
  reduceFreeformDocument,
  type FreeformDocument,
  type FreeformTextElement,
} from '@seedstudio/canvas-engine';
import {
  checkDocument,
  importHtml,
  type CheckSuccess,
  type FontFallback,
  type HtmlImportNote,
  type SlotBindingMap,
  type SlotExtras,
} from '@seedstudio/canvas-engine/render-node';
import { buildTemplateAuditContext } from './auditContext.js';
import {
  isHiddenForRatioRule,
  normalizeRatioRuleAttributes,
  readHtmlAttr,
} from './ratioRule.js';
import { getOwn, UNSAFE_OBJECT_KEYS } from './safeRecord.js';
import type { DroppedContentItem } from './schemas/audit.js';
import { hasBalancedQuotes, type BrandKit } from './schemas/brand.js';
import {
  RATIO_DIMENSIONS,
  resolveSafeZoneInsetsPx,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
} from './schemas/primitives.js';
import { resolveSubjectCutoutAssetId, type Subject } from './schemas/subject.js';
import { SlotExtrasSchema, type SlotDefinition, type TemplateBlueprint } from './schemas/template.js';
import { fitText } from './textFit.js';

export interface CompileAssetInput {
  readonly src: string;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly alt?: string | undefined;
}

export interface CompileTemplateVariantInput {
  readonly blueprint: TemplateBlueprint;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly brandKit: BrandKit;
  readonly subject?: Subject | undefined;
  readonly slots: Readonly<Record<string, string>>;
  readonly assets: Readonly<Record<string, CompileAssetInput>>;
  readonly safeZone?: SafeZoneId | undefined;
  readonly renderDistDir?: string | undefined;
  readonly autoFix?: boolean | undefined;
  readonly skipCheck?: boolean | undefined;
}

export interface CompileTemplateVariantResult {
  readonly documentV44: FreeformDocument;
  readonly slotBindings: SlotBindingMap;
  readonly dropped: DroppedContentItem[];
  readonly notes: HtmlImportNote[];
  readonly fontsFallback: FontFallback | null;
  readonly checkResult: CheckSuccess;
}

const MIME_BY_EXT: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
};

const KNOWN_SYSTEM_OR_BUNDLED_FONTS = new Set([
  'system-ui',
  'sans-serif',
  'serif',
  'monospace',
  'arial',
  'helvetica',
  'noto sans sc',
  'noto serif sc',
  'archivo black',
  'playfair display',
  'pingfang sc',
  'lxgw wenkai tc',
  'zcool xiaowei',
  'zcool qingke huangyou',
  'ma shan zheng',
  'great vibes',
]);

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeAttr(text: string): string {
  return escapeHtml(text);
}

/** Resolve an image path or URI into an iframe-safe URL or data URI. */
export function resolveIframeAssetSrc(src: string): string {
  const trimmed = src.trim();
  if (trimmed.length === 0) return '';
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('missing://')
  ) {
    return trimmed;
  }
  const resolved = path.resolve(trimmed);
  if (!existsSync(resolved)) {
    return trimmed;
  }
  const ext = path.extname(resolved).toLowerCase();
  const mime = MIME_BY_EXT[ext] ?? 'image/png';
  const base64 = readFileSync(resolved).toString('base64');
  return `data:${mime};base64,${base64}`;
}

const PRIMARY_SUBJECT_CUTOUT_SLOTS = new Set(['hero_image', 'us_image']);

function sanitizeCssFontStack(raw: string, fallback = 'sans-serif'): string {
  let cleaned = raw.replace(/[<>{};\r\n\\]/g, ' ');
  while (/\/\*|\*\//.test(cleaned)) {
    cleaned = cleaned.replace(/\/\*|\*\//g, ' ');
  }
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  if (!hasBalancedQuotes(cleaned)) {
    cleaned = cleaned.replace(/['"]/g, '').replace(/\s+/g, ' ').trim();
  }
  return cleaned.length > 0 ? cleaned : fallback;
}

function readAttr(tagSource: string, attrName: string): string | undefined {
  const openMatch = /^<[a-zA-Z0-9:-]+\b([\s\S]*?)\/?\s*>$/.exec(tagSource);
  if (!openMatch) return undefined;
  return readHtmlAttr(openMatch[1] ?? '', attrName);
}

function upsertAttr(tagSource: string, attrName: string, value: string): string {
  const escaped = escapeAttr(value);
  const openMatch = /^<([a-zA-Z0-9:-]+)\b/.exec(tagSource);
  if (openMatch) {
    const target = attrName.toLowerCase();
    const tokenRe = /\s*([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
    tokenRe.lastIndex = openMatch[0].length;
    for (;;) {
      const match = tokenRe.exec(tagSource);
      if (!match) break;
      if (match[1]?.toLowerCase() === target) {
        const leadingWsLen = match[0].length - match[0].trimStart().length;
        const start = match.index + leadingWsLen;
        const end = match.index + match[0].length;
        return `${tagSource.slice(0, start)}${attrName}="${escaped}"${tagSource.slice(end)}`;
      }
    }
  }
  const selfClosing = tagSource.endsWith('/>');
  const suffix = selfClosing ? '/>' : '>';
  const head = tagSource.slice(0, tagSource.length - suffix.length);
  return `${head} ${attrName}="${escaped}"${suffix}`;
}

function appendInlineStyle(tagSource: string, cssRule: string): string {
  const existing = readAttr(tagSource, 'style');
  const combined =
    existing !== undefined && existing.trim().length > 0
      ? `${existing.trim().replace(/;$/, '')}; ${cssRule}`
      : cssRule;
  return upsertAttr(tagSource, 'style', combined);
}

function findMatchingCloseTag(
  html: string,
  tagName: string,
  contentStart: number,
): { readonly closeStart: number; readonly closeEnd: number } | null {
  const tagRe = new RegExp(
    `<(\\/)?${tagName}(?=[\\s/>])(?:[^>"']|"[^"]*"|'[^']*')*>`,
    'gi',
  );
  tagRe.lastIndex = contentStart;
  let depth = 1;
  for (;;) {
    const match = tagRe.exec(html);
    if (!match) return null;
    const isClosing = match[1] === '/';
    const isSelfClosing = match[0].endsWith('/>');
    if (isClosing) {
      depth -= 1;
      if (depth === 0) {
        return { closeStart: match.index, closeEnd: match.index + match[0].length };
      }
    } else if (!isSelfClosing) {
      depth += 1;
    }
  }
}

function resolveBrandFonts(brandKit: BrandKit, locale: LocaleId): {
  readonly headingFont: string;
  readonly bodyFont: string;
  readonly googleFontLinks: string;
} {
  const override = brandKit.typography.localeOverrides?.[locale];
  const headingFont = sanitizeCssFontStack(
    override?.headingFont ?? brandKit.typography.headingFont,
    'Archivo Black, Noto Sans SC, sans-serif',
  );
  const bodyFont = sanitizeCssFontStack(
    override?.bodyFont ?? brandKit.typography.bodyFont,
    'Noto Sans SC, system-ui, sans-serif',
  );

  const links: string[] = [];
  for (const stack of [headingFont, bodyFont]) {
    const primary = stack.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '');
    if (!primary) continue;
    if (KNOWN_SYSTEM_OR_BUNDLED_FONTS.has(primary.toLowerCase())) continue;
    const encoded = encodeURIComponent(primary).replace(/%20/g, '+');
    links.push(
      `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${encoded}:wght@400;600;700&display=swap" />`,
    );
  }
  return {
    headingFont,
    bodyFont,
    googleFontLinks: [...new Set(links)].join('\n'),
  };
}

function buildBrandCssBlock(
  brandKit: BrandKit,
  locale: LocaleId,
  ratio: RatioId,
  safeZone: SafeZoneId,
): { readonly styleTag: string; readonly googleFontLinks: string; readonly cssVars: Record<string, string> } {
  const { headingFont, bodyFont, googleFontLinks } = resolveBrandFonts(brandKit, locale);
  const { width, height } = RATIO_DIMENSIONS[ratio];
  const insets = resolveSafeZoneInsetsPx(ratio, safeZone);
  const cushion = safeZone === 'none' ? 0 : 24;
  const padTop = Math.max(44, insets.top + cushion);
  const padBottom = Math.max(44, insets.bottom + cushion);
  const padLeft = Math.max(44, insets.left + (safeZone === 'none' ? 0 : 16));
  const padRight = Math.max(44, insets.right + (safeZone === 'none' ? 0 : 16));

  const cssVars: Record<string, string> = {
    '--brand-primary': brandKit.palette.primary,
    '--brand-secondary': brandKit.palette.secondary,
    '--brand-accent': brandKit.palette.accent,
    '--brand-bg': brandKit.palette.background,
    '--brand-surface': brandKit.palette.surface,
    '--brand-text': brandKit.palette.text,
    '--brand-muted': brandKit.palette.muted,
    '--font-display': headingFont,
    '--font-body': bodyFont,
    '--canvas-width': `${width}px`,
    '--canvas-height': `${height}px`,
    '--sz-top': `${padTop}px`,
    '--sz-bottom': `${padBottom}px`,
    '--sz-left': `${padLeft}px`,
    '--sz-right': `${padRight}px`,
  };

  const declarations = Object.entries(cssVars)
    .map(([key, val]) => `${key}: ${val};`)
    .join(' ');
  const styleTag = `<style data-seedstudio-tokens="1">:root { ${declarations} }</style>`;
  return { styleTag, googleFontLinks, cssVars };
}

function resolveImageForSlot(
  slot: SlotDefinition | undefined,
  slotId: string,
  input: CompileTemplateVariantInput,
): CompileAssetInput | undefined {
  const slotRefKey = getOwn(input.slots, slotId) ?? '';
  const direct = getOwn(input.assets, slotId) ?? (slotRefKey ? getOwn(input.assets, slotRefKey) : undefined);
  if (direct && direct.src.trim().length > 0) return direct;

  if (slot?.role === 'logo' && input.brandKit.logoAssetId) {
    const byLogoId = getOwn(input.assets, input.brandKit.logoAssetId);
    if (byLogoId) return byLogoId;
    return { src: input.brandKit.logoAssetId };
  }

  const cutoutAssetId = resolveSubjectCutoutAssetId(input.subject);
  if (
    slot?.role === 'hero-image' &&
    PRIMARY_SUBJECT_CUTOUT_SLOTS.has(slotId) &&
    cutoutAssetId
  ) {
    const bySubjectId = getOwn(input.assets, cutoutAssetId);
    if (bySubjectId) return bySubjectId;
    return { src: cutoutAssetId };
  }

  const slotUrlValue = getOwn(input.slots, slotId);
  if (
    slotUrlValue &&
    (slotUrlValue.startsWith('data:') ||
      slotUrlValue.startsWith('http://') ||
      slotUrlValue.startsWith('https://'))
  ) {
    return { src: slotUrlValue };
  }

  return undefined;
}

function populateHtmlSlots(
  input: CompileTemplateVariantInput,
  safeZone: SafeZoneId,
): string {
  const slotById = new Map<string, SlotDefinition>(
    input.blueprint.slots.map((slot) => [slot.id, slot]),
  );
  const { styleTag, googleFontLinks } = buildBrandCssBlock(
    input.brandKit,
    input.locale,
    input.ratio,
    safeZone,
  );

  let html = normalizeRatioRuleAttributes(input.blueprint.html);
  if (/<html\b[^>]*>/i.test(html)) {
    html = html.replace(/<html\b([^>]*)>/i, (_full, attrs: string) => {
      const cleaned = attrs.replace(/\blang\s*=\s*(?:"[^"]*"|'[^']*')/i, '').trim();
      return `<html lang="${escapeAttr(input.locale)}"${cleaned ? ` ${cleaned}` : ''}>`;
    });
  }
  if (/<body\b[^>]*>/i.test(html)) {
    html = html.replace(/<body\b([^>]*)>/i, (_full, attrs: string) => {
      const cleaned = attrs.replace(/\bdata-ratio\s*=\s*(?:"[^"]*"|'[^']*')/i, '').trim();
      return `<body data-ratio="${escapeAttr(input.ratio)}"${cleaned ? ` ${cleaned}` : ''}>`;
    });
  }
  if (/<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, () => `${googleFontLinks}\n${styleTag}\n</head>`);
  } else {
    html = `${googleFontLinks}\n${styleTag}\n${html}`;
  }

  const slotTagRe =
    /(<!--[\s\S]*?-->)|(<(style|script)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\3>)|<([a-zA-Z0-9:-]+)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let output = '';
  let cursor = 0;

  for (;;) {
    slotTagRe.lastIndex = cursor;
    const match = slotTagRe.exec(html);
    if (!match) {
      output += html.slice(cursor);
      break;
    }

    const openStart = match.index;
    const openTag = match[0];
    const openEnd = openStart + openTag.length;
    if (match[1] !== undefined || match[2] !== undefined) {
      output += html.slice(cursor, openEnd);
      cursor = openEnd;
      continue;
    }
    const tagName = match[4]?.toLowerCase() ?? 'div';
    const attrs = match[5] ?? '';
    const slotId = readHtmlAttr(attrs, 'data-slot')?.trim();
    if (!slotId) {
      output += html.slice(cursor, openEnd);
      cursor = openEnd;
      continue;
    }
    const slotDef = slotById.get(slotId);
    const ratioRule = readAttr(openTag, 'data-ratio-rule');

    output += html.slice(cursor, openStart);

    if (isHiddenForRatioRule(ratioRule, input.ratio)) {
      output += openTag;
      cursor = openEnd;
      continue;
    }

    const isImg = tagName === 'img';
    const isVoid = isImg || openTag.endsWith('/>') || tagName === 'br' || tagName === 'hr';

    if (isImg) {
      const asset = resolveImageForSlot(slotDef, slotId, input);
      if (asset) {
        const resolvedSrc = resolveIframeAssetSrc(asset.src);
        let updatedTag = upsertAttr(openTag, 'src', resolvedSrc);
        if (asset.alt) {
          updatedTag = upsertAttr(updatedTag, 'alt', asset.alt);
        }
        output += updatedTag;
      } else if (slotDef?.required) {
        const existingSrc = readAttr(openTag, 'src')?.trim() ?? '';
        const hasValidInlineSvg =
          existingSrc.toLowerCase().startsWith('data:image/svg+xml');
        if (hasValidInlineSvg) {
          output += openTag;
        } else {
          const updatedTag = upsertAttr(openTag, 'src', '');
          output += updatedTag;
        }
      } else {
        output += appendInlineStyle(openTag, 'display: none !important;');
      }
      cursor = openEnd;
      continue;
    }

    if (isVoid) {
      output += openTag;
      cursor = openEnd;
      continue;
    }

    const closeMatch = findMatchingCloseTag(html, tagName, openEnd);
    if (!closeMatch) {
      output += openTag;
      cursor = openEnd;
      continue;
    }

    const innerOriginal = html.slice(openEnd, closeMatch.closeStart);
    const provided = getOwn(input.slots, slotId);
    const resolvedText = provided ?? slotDef?.defaultValue;

    if (slotDef?.role === 'decoration') {
      if (resolvedText === undefined && /\bdata-slot\s*=/i.test(innerOriginal)) {
        output += openTag;
        cursor = openEnd;
      } else {
        const textVal = resolvedText !== undefined ? resolvedText : innerOriginal;
        output += `${openTag}${resolvedText !== undefined ? escapeHtml(textVal) : textVal}${html.slice(closeMatch.closeStart, closeMatch.closeEnd)}`;
        cursor = closeMatch.closeEnd;
      }
      continue;
    }

    if (resolvedText === undefined) {
      if (slotDef && !slotDef.required && innerOriginal.trim().length === 0) {
        output += `${appendInlineStyle(openTag, 'display: none !important;')}${innerOriginal}${html.slice(closeMatch.closeStart, closeMatch.closeEnd)}`;
        cursor = closeMatch.closeEnd;
      } else if (/\bdata-slot\s*=/i.test(innerOriginal)) {
        output += openTag;
        cursor = openEnd;
      } else {
        output += `${openTag}${innerOriginal}${html.slice(closeMatch.closeStart, closeMatch.closeEnd)}`;
        cursor = closeMatch.closeEnd;
      }
      continue;
    }

    if (resolvedText.trim().length === 0) {
      if (slotDef && !slotDef.required) {
        output += `${appendInlineStyle(openTag, 'display: none !important;')}${html.slice(closeMatch.closeStart, closeMatch.closeEnd)}`;
      } else {
        output += `${openTag}${html.slice(closeMatch.closeStart, closeMatch.closeEnd)}`;
      }
      cursor = closeMatch.closeEnd;
      continue;
    }

    const formatted = escapeHtml(resolvedText).replaceAll('\n', '<br />');
    output += `${openTag}${formatted}${html.slice(closeMatch.closeStart, closeMatch.closeEnd)}`;
    cursor = closeMatch.closeEnd;
  }

  return output;
}

function mergeFontFallbacks(
  first?: FontFallback | null,
  second?: FontFallback | null,
): FontFallback | null {
  if (!first && !second) return null;
  const families = new Set<string>([
    ...(first?.families ?? []),
    ...(second?.families ?? []),
  ]);
  const notes = [...new Set([first?.note, second?.note].filter((n): n is string => Boolean(n && n.trim())))];
  return {
    families: [...families].sort(),
    note: notes.join(' | '),
  };
}

function sanitizeSlotExtras(
  rawExtras: SlotExtras | undefined,
  slotId: string,
  page: number,
  notes: HtmlImportNote[],
): SlotExtras | undefined {
  if (!rawExtras || typeof rawExtras !== 'object' || Array.isArray(rawExtras)) {
    return undefined;
  }
  const sanitized: SlotExtras = {};
  const shape = SlotExtrasSchema.shape;
  for (const [key, value] of Object.entries(rawExtras)) {
    if (
      UNSAFE_OBJECT_KEYS.has(key) ||
      !Object.prototype.hasOwnProperty.call(rawExtras, key) ||
      value === undefined
    ) {
      continue;
    }
    if (Object.prototype.hasOwnProperty.call(shape, key)) {
      const schema: z.ZodType<unknown> = shape[key as keyof typeof shape];
      const parsed = schema.safeParse(value);
      if (!parsed.success) {
        const reason = parsed.error.issues[0]?.message ?? 'invalid value';
        notes.push({
          page,
          target: slotId,
          message: `data-slot-extras.${key} 无效（已忽略并回退默认值）：${reason}`,
        });
        continue;
      }
      if (parsed.data !== undefined) {
        sanitized[key] = parsed.data;
      }
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function collectImportDrops(
  notes: readonly HtmlImportNote[],
  blueprint: TemplateBlueprint,
  ratio: RatioId,
): DroppedContentItem[] {
  const slotById = new Map(blueprint.slots.map((slot) => [slot.id, slot]));
  const drops: DroppedContentItem[] = [];
  for (const note of notes) {
    if (note.message.includes('未绑定到任何导出图层')) {
      const slot = slotById.get(note.target);
      if (slot?.supportedRatios && !slot.supportedRatios.includes(ratio)) {
        continue;
      }
      drops.push({
        slotId: note.target || 'unknown',
        source: 'html-import',
        originalLength: 1,
        keptLength: 0,
        droppedText: note.target,
        reason: note.message,
      });
    } else if (
      note.message.includes('表格') &&
      (note.message.includes('超过 24 字') || note.message.includes('截'))
    ) {
      drops.push({
        slotId: note.target || 'table',
        source: 'table-cell',
        originalLength: 25,
        keptLength: 24,
        droppedText: note.message,
        reason: note.message,
      });
    }
  }
  return drops;
}

function buildPreScript(cssVars: Readonly<Record<string, string>>, locale: LocaleId): string {
  const entries = JSON.stringify(cssVars);
  return `
    const vars = ${entries};
    for (const [k, v] of Object.entries(vars)) {
      doc.documentElement.style.setProperty(k, v);
    }
    doc.documentElement.setAttribute('lang', ${JSON.stringify(locale)});
    doc.documentElement.setAttribute('data-locale', ${JSON.stringify(locale)});
  `;
}

export interface ResolvedVariantHtmlResult {
  readonly html: string;
  readonly width: number;
  readonly height: number;
  readonly safeZone: SafeZoneId;
  readonly fontStacks: readonly string[];
}

/** Populate slots and BrandKit CSS tokens into a standalone HTML document for native Chromium rendering. */
export function buildResolvedVariantHtml(
  input: CompileTemplateVariantInput,
): ResolvedVariantHtmlResult {
  const safeZone: SafeZoneId = input.safeZone ?? input.blueprint.safeZoneDefault ?? 'none';
  const { width, height } = RATIO_DIMENSIONS[input.ratio];
  const { cssVars } = buildBrandCssBlock(
    input.brandKit,
    input.locale,
    input.ratio,
    safeZone,
  );
  const populatedHtml = populateHtmlSlots(input, safeZone);
  const varsCss = Object.entries(cssVars)
    .map(([k, v]) => `${k}: ${v};`)
    .join('\n');
  const injectedStyle = `<style>:root { ${varsCss} } html, body { margin: 0; padding: 0; width: ${width}px; height: ${height}px; overflow: hidden; }</style>`;
  const html = /<\/head>/i.test(populatedHtml)
    ? populatedHtml.replace(/<\/head>/i, `${injectedStyle}</head>`)
    : `<!doctype html><html lang="${escapeAttr(input.locale)}" data-locale="${escapeAttr(input.locale)}"><head><meta charset="utf-8" />${injectedStyle}</head><body>${populatedHtml}</body></html>`;
  const fontStacks = [cssVars['--font-display'], cssVars['--font-body']].filter(
    (v): v is string => typeof v === 'string' && v.length > 0,
  );
  return {
    html,
    width,
    height,
    safeZone,
    fontStacks,
  };
}

/**
 * Compile a TemplateBlueprint + BrandKit + Locale + Ratio + Slots + Assets into
 * an audited FreeformDocument (v44) using real Chromium layout reflow and multilingual textFit.
 */
export async function compileTemplateVariant(
  input: CompileTemplateVariantInput,
): Promise<CompileTemplateVariantResult> {
  const safeZone: SafeZoneId = input.safeZone ?? input.blueprint.safeZoneDefault ?? 'none';
  const { width, height } = RATIO_DIMENSIONS[input.ratio];
  const { cssVars } = buildBrandCssBlock(input.brandKit, input.locale, input.ratio, safeZone);
  const populatedHtml = populateHtmlSlots(input, safeZone);

  const imported = await importHtml(populatedHtml, {
    width,
    height,
    ratio: input.ratio,
    preScript: buildPreScript(cssVars, input.locale),
    stripSlotPrefix: true,
    ...(input.renderDistDir !== undefined ? { renderDistDir: input.renderDistDir } : {}),
  });

  if (!imported.ok) {
    throw new Error(`Template HTML import failed for ${input.blueprint.id} (${input.ratio}): ${imported.error}`);
  }

  let doc = imported.document;
  const notes: HtmlImportNote[] = [...imported.notes];
  const slotBindings: SlotBindingMap = {};
  for (const [slotId, binding] of Object.entries(imported.slotBindings)) {
    if (UNSAFE_OBJECT_KEYS.has(slotId)) continue;
    const sanitizedExtras = sanitizeSlotExtras(
      binding.extras,
      slotId,
      binding.slideIndex + 1,
      notes,
    );
    slotBindings[slotId] =
      sanitizedExtras !== undefined ? { ...binding, extras: sanitizedExtras } : binding;
  }

  const dropped: DroppedContentItem[] = collectImportDrops(
    notes,
    input.blueprint,
    input.ratio,
  );

  const slotById = new Map(input.blueprint.slots.map((slot) => [slot.id, slot]));
  for (const [slotId, binding] of Object.entries(slotBindings)) {
    const slotDef = slotById.get(slotId);
    const effectiveRole = binding.extras?.role ?? slotDef?.role;
    if (effectiveRole === 'decoration') continue;
    const slide = doc.slides.find((s) => s.id === binding.slideId);
    if (!slide) continue;
    const node = findNodeAtPath(slide.nodes, binding.primaryPath);
    if (!node || node.type !== 'text') continue;
    const textNode: FreeformTextElement = node;
    const textValue = textNode.text;
    if (textValue.trim().length === 0) continue;

    const minScale = binding.extras?.minFontScale ?? slotDef?.extras?.minFontScale;
    const maxLines = binding.extras?.maxLines ?? slotDef?.extras?.maxLines;
    const overflow = binding.extras?.overflow ?? slotDef?.extras?.overflow;

    const fitResult = fitText({
      text: textValue,
      width: textNode.width,
      height: textNode.height,
      fontSize: textNode.fontSize,
      ...(textNode.lineHeight !== undefined ? { lineHeight: textNode.lineHeight } : {}),
      ...(textNode.letterSpacing !== undefined ? { letterSpacing: textNode.letterSpacing } : {}),
      fontWeight: textNode.fontWeight,
      ...(textNode.vertical !== undefined ? { vertical: textNode.vertical } : {}),
      locale: input.locale,
      ...(minScale !== undefined ? { minScale } : {}),
      ...(maxLines !== undefined ? { maxLines } : {}),
      ...(overflow !== undefined ? { overflow } : {}),
    });

    if (fitResult.fittedFontSize < textNode.fontSize) {
      doc = reduceFreeformDocument(doc, {
        type: 'node/update-style',
        slideId: binding.slideId,
        updates: [{ path: binding.primaryPath, patch: { fontSize: fitResult.fittedFontSize } }],
      });
    }

    if (fitResult.dropped.length > 0) {
      const nextText = fitResult.lines.join('\n');
      doc = reduceFreeformDocument(doc, {
        type: 'node/update-content',
        slideId: binding.slideId,
        updates: [{ path: binding.primaryPath, patch: { text: nextText } }],
      });
      const droppedText = fitResult.dropped.join(' ');
      dropped.push({
        slotId,
        source: 'text-fit',
        originalLength: textValue.length,
        keptLength: nextText.length,
        droppedText,
        reason: `Truncated ${fitResult.dropped.length} overflowing line(s) for locale=${input.locale}`,
      });
    } else if (fitResult.overflowChars > 0) {
      dropped.push({
        slotId,
        source: 'text-fit',
        originalLength: textValue.length,
        keptLength: Math.max(0, textValue.length - fitResult.overflowChars),
        droppedText: '',
        reason: `Text overflowed box by ${fitResult.overflowChars} char(s) at minScale`,
      });
    }
  }

  if (input.skipCheck) {
    const checkResult: CheckSuccess = {
      ok: true,
      issues: [],
      summary: {
        slideCount: doc.slides.length,
        issueCount: 0,
        byKind: {},
      },
      document: doc,
      ...(imported.fonts ? { fonts: imported.fonts } : {}),
    };
    return {
      documentV44: doc,
      slotBindings,
      dropped,
      notes,
      fontsFallback: imported.fonts ?? null,
      checkResult,
    };
  }

  const auditContext = buildTemplateAuditContext(
    input.blueprint,
    slotBindings,
    input.brandKit,
    doc,
    input.slots,
  );

  const checkResult = await checkDocument(doc, {
    fix: input.autoFix ?? true,
    auditContext,
    ...(input.renderDistDir !== undefined ? { renderDistDir: input.renderDistDir } : {}),
  });

  if (!checkResult.ok) {
    throw new Error(`checkDocument failed for ${input.blueprint.id} (${input.ratio}): ${checkResult.error}`);
  }

  const finalDoc = checkResult.document ?? doc;
  const fontsFallback = mergeFontFallbacks(imported.fonts ?? null, checkResult.fonts ?? null);

  return {
    documentV44: finalDoc,
    slotBindings,
    dropped,
    notes,
    fontsFallback,
    checkResult,
  };
}
