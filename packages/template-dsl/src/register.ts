import type { z } from 'zod';
import {
  findNodeAtPath,
  type FreeformDocument,
  type FreeformSceneNode,
} from '@seedstudio/canvas-engine';
import {
  importHtml,
  type HtmlImportNote,
  type SlotBindingMap,
} from '@seedstudio/canvas-engine/render-node';
import {
  normalizeRatioRuleAttributes,
  readHtmlAttr,
  resolveSupportedRatiosFromRules,
  stripHtmlCommentsAndNonContentTags,
} from './ratioRule.js';
import { UNSAFE_OBJECT_KEYS } from './safeRecord.js';
import {
  RATIO_DIMENSIONS,
  RATIO_IDS,
  RatioIdSchema,
  SLOT_ROLES,
  type RatioId,
  type SlotRole,
} from './schemas/primitives.js';
import { SlotExtrasSchema, type SlotDefinition, type SlotKind } from './schemas/template.js';

export interface InspectHtmlTemplateOptions {
  readonly renderDistDir?: string | undefined;
}

export interface InspectHtmlTemplateResult {
  readonly supportedRatios: RatioId[];
  readonly slots: SlotDefinition[];
  readonly slotBindings: SlotBindingMap;
  readonly notes: HtmlImportNote[];
  readonly templateNodeNames: string[];
  readonly decorationNames: string[];
  readonly documentsByRatio: Partial<Record<RatioId, FreeformDocument>>;
}

const VALID_SLOT_ROLE_SET = new Set<string>(SLOT_ROLES);

const NON_IMAGE_TEXT_ROLES = new Set<SlotRole>([
  'headline',
  'subheadline',
  'body',
  'cta',
  'price',
  'disclaimer',
  'spec',
  'comparison',
  'decoration',
]);
const UNSAFE_EXTRAS_KEYS = UNSAFE_OBJECT_KEYS;

function isBadgeLikeId(slotId: string): boolean {
  const lower = slotId.toLowerCase();
  return lower.includes('badge') || lower.includes('tag') || lower.includes('pill');
}

function sanitizeSlotExtrasObject(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  const shape = SlotExtrasSchema.shape;
  for (const [key, value] of Object.entries(raw)) {
    if (UNSAFE_EXTRAS_KEYS.has(key) || value === undefined) continue;
    if (Object.prototype.hasOwnProperty.call(shape, key)) {
      const schema: z.ZodType<unknown> = shape[key as keyof typeof shape];
      const parsed = schema.safeParse(value);
      if (!parsed.success) continue;
      if (parsed.data !== undefined) {
        clean[key] = parsed.data;
      }
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

function inferKindFromNode(
  node: FreeformSceneNode | null,
  slotId: string,
  role?: SlotRole,
  isImg?: boolean,
): SlotKind {
  if (node) {
    if (node.type === 'image') return 'image';
    if (node.type === 'table') return 'table';
    if (node.type === 'group') return 'group';
    if (node.type === 'text') {
      return role === 'badge' || isBadgeLikeId(slotId) ? 'badge' : 'text';
    }
  }
  const lower = slotId.toLowerCase();
  if (role === 'badge') return 'badge';
  if (role === 'hero-image' || role === 'logo') {
    if (isImg === false) {
      return isBadgeLikeId(slotId) ? 'badge' : lower.includes('table') ? 'table' : 'text';
    }
    return 'image';
  }
  if (role && NON_IMAGE_TEXT_ROLES.has(role)) {
    if (isBadgeLikeId(slotId)) return 'badge';
    if (lower.includes('table')) return 'table';
    return 'text';
  }
  if (
    isImg !== false &&
    (lower.includes('image') || lower.includes('img') || lower.includes('bg') || lower.includes('logo'))
  ) {
    return 'image';
  }
  if (isBadgeLikeId(slotId)) {
    return 'badge';
  }
  if (lower.includes('table')) return 'table';
  return 'text';
}

function inferRoleFromSlot(slotId: string, kind: SlotKind, rawRole?: unknown): SlotRole {
  if (typeof rawRole === 'string' && VALID_SLOT_ROLE_SET.has(rawRole)) {
    return rawRole as SlotRole;
  }
  const lower = slotId.toLowerCase();
  if (lower.includes('headline') && lower.includes('sub')) return 'subheadline';
  if (lower.includes('headline') || lower.includes('title')) return 'headline';
  if (lower.includes('cta') || lower.includes('button')) return 'cta';
  if (lower.includes('price')) return 'price';
  if (lower.includes('disclaimer') || lower.includes('legal')) return 'disclaimer';
  if (lower.includes('badge') || lower.includes('tag')) return 'badge';
  if (lower.includes('logo')) return 'logo';
  if (lower.includes('spec')) return 'spec';
  if (lower.includes('us_') || lower.includes('them_') || lower.includes('before') || lower.includes('after')) {
    return 'comparison';
  }
  if (kind === 'image') return 'hero-image';
  return 'body';
}

export interface DeclaredHtmlSlot {
  readonly id: string;
  readonly isImg: boolean;
  readonly ratioRules: Array<string | null>;
  readonly extras?: Record<string, unknown> | undefined;
}

export function resolveDeclaredSlotDefinition(declared: DeclaredHtmlSlot): SlotDefinition {
  const sanitizedExtras = declared.extras ? sanitizeSlotExtrasObject(declared.extras) : undefined;
  const rawRole = sanitizedExtras?.role;
  const rawRoleValid =
    typeof rawRole === 'string' && VALID_SLOT_ROLE_SET.has(rawRole)
      ? (rawRole as SlotRole)
      : undefined;
  const prelimKind: SlotKind = declared.isImg
    ? 'image'
    : inferKindFromNode(null, declared.id, rawRoleValid, false);
  const role = inferRoleFromSlot(declared.id, prelimKind, rawRole);
  const kind = declared.isImg ? 'image' : inferKindFromNode(null, declared.id, role, false);
  const required = sanitizedExtras?.required === true;
  const declaredSupportedRatios = resolveSupportedRatiosFromRules(declared.ratioRules);
  return {
    id: declared.id,
    kind,
    role,
    required,
    extras: sanitizedExtras ? { ...sanitizedExtras, role } : { role },
    ...(declaredSupportedRatios !== undefined
      ? { supportedRatios: declaredSupportedRatios }
      : {}),
  };
}

export function extractDeclaredHtmlSlots(html: string): DeclaredHtmlSlot[] {
  const cleaned = stripHtmlCommentsAndNonContentTags(html);
  interface MutableDeclaredHtmlSlot {
    readonly id: string;
    isImg: boolean;
    readonly ratioRules: Array<string | null>;
    extras?: Record<string, unknown> | undefined;
  }
  const found: MutableDeclaredHtmlSlot[] = [];
  const byId = new Map<string, MutableDeclaredHtmlSlot>();
  const re = /<([a-zA-Z0-9:-]+)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  for (;;) {
    const match = re.exec(cleaned);
    if (!match) break;
    const tagName = (match[1] ?? '').toLowerCase();
    const attrs = match[2] ?? '';
    const slotId = readHtmlAttr(attrs, 'data-slot')?.trim();
    if (!slotId || UNSAFE_EXTRAS_KEYS.has(slotId)) continue;

    const rawRatioRule = readHtmlAttr(attrs, 'data-ratio-rule')?.trim();
    const ruleEntry = rawRatioRule && rawRatioRule.length > 0 ? rawRatioRule : null;

    const rawExtras = readHtmlAttr(attrs, 'data-slot-extras');
    let parsedExtras: Record<string, unknown> | undefined;
    if (rawExtras !== undefined) {
      const decoded = rawExtras.replaceAll('&quot;', '"').replaceAll('&#39;', "'");
      try {
        const obj = JSON.parse(decoded) as unknown;
        if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
          parsedExtras = sanitizeSlotExtrasObject(obj as Record<string, unknown>);
        }
      } catch {
        parsedExtras = undefined;
      }
    }

    const existing = byId.get(slotId);
    if (existing) {
      existing.ratioRules.push(ruleEntry);
      existing.isImg = existing.isImg || tagName === 'img';
      if (parsedExtras !== undefined) {
        existing.extras = existing.extras
          ? { ...parsedExtras, ...existing.extras }
          : parsedExtras;
      }
      continue;
    }

    const entry: MutableDeclaredHtmlSlot = {
      id: slotId,
      isImg: tagName === 'img',
      ratioRules: [ruleEntry],
      ...(parsedExtras !== undefined ? { extras: parsedExtras } : {}),
    };
    byId.set(slotId, entry);
    found.push(entry);
  }
  return found;
}

/**
 * Inspect responsive HTML across target aspect ratios via Chromium htmlImport,
 * returning supported ratios, extracted SlotDefinitions, slot bindings, and import notes.
 */
export async function inspectHtmlTemplate(
  html: string,
  ratios: readonly RatioId[] = RATIO_IDS,
  options: InspectHtmlTemplateOptions = {},
): Promise<InspectHtmlTemplateResult> {
  if (!html || html.trim().length === 0) {
    throw new Error('Template HTML source cannot be empty');
  }
  const targetRatios = ratios.length > 0 ? ratios : RATIO_IDS;
  for (const ratio of targetRatios) {
    const parsed = RatioIdSchema.safeParse(ratio);
    if (!parsed.success) {
      throw new Error(`Unsupported aspect ratio "${String(ratio)}". Allowed: ${RATIO_IDS.join(', ')}`);
    }
  }

  const normalizedHtml = normalizeRatioRuleAttributes(html);
  const supportedRatios: RatioId[] = [];
  const allNotes: HtmlImportNote[] = [];
  const seenNoteKeys = new Set<string>();
  const mergedBindings: SlotBindingMap = {};
  const slotRatios = new Map<string, Set<RatioId>>();
  const slotNodes = new Map<string, FreeformSceneNode>();
  const documentsByRatio: Partial<Record<RatioId, FreeformDocument>> = {};

  for (const ratio of targetRatios) {
    const { width, height } = RATIO_DIMENSIONS[ratio];
    const imported = await importHtml(normalizedHtml, {
      width,
      height,
      ratio,
      stripSlotPrefix: true,
      ...(options.renderDistDir !== undefined ? { renderDistDir: options.renderDistDir } : {}),
    });

    if (!imported.ok) {
      throw new Error(`Failed to import template HTML at ratio ${ratio}: ${imported.error}`);
    }

    supportedRatios.push(ratio);
    documentsByRatio[ratio] = imported.document;

    for (const note of imported.notes) {
      const key = `${note.page}|${note.target}|${note.message}`;
      if (!seenNoteKeys.has(key)) {
        seenNoteKeys.add(key);
        allNotes.push(note);
      }
    }

    for (const [slotId, binding] of Object.entries(imported.slotBindings)) {
      if (UNSAFE_EXTRAS_KEYS.has(slotId)) continue;
      if (!Object.prototype.hasOwnProperty.call(mergedBindings, slotId)) {
        mergedBindings[slotId] = binding;
      }
      const ratioSet = slotRatios.get(slotId) ?? new Set<RatioId>();
      ratioSet.add(ratio);
      slotRatios.set(slotId, ratioSet);

      if (!slotNodes.has(slotId)) {
        const slide = imported.document.slides.find((s) => s.id === binding.slideId);
        const node = slide ? findNodeAtPath(slide.nodes, binding.primaryPath) : null;
        if (node) {
          slotNodes.set(slotId, node);
        }
      }
    }
  }

  const slots: SlotDefinition[] = [];
  const seenSlotIds = new Set<string>();
  const decorationNames: string[] = [];
  const templateNodeNames: string[] = [];

  const declaredSlots = extractDeclaredHtmlSlots(normalizedHtml);
  const declaredById = new Map(declaredSlots.map((slot) => [slot.id, slot]));

  for (const [slotId, binding] of Object.entries(mergedBindings)) {
    seenSlotIds.add(slotId);
    const node = slotNodes.get(slotId) ?? null;
    const sanitizedBindingExtras = binding.extras
      ? sanitizeSlotExtrasObject(binding.extras)
      : undefined;
    const declaredSlot = declaredById.get(slotId);
    const mergedExtras: Record<string, unknown> = {
      ...(declaredSlot?.extras ?? {}),
      ...(sanitizedBindingExtras ?? {}),
    };
    const hasMergedExtras = Object.keys(mergedExtras).length > 0;
    const rawRole = mergedExtras.role;
    const rawRoleValid =
      typeof rawRole === 'string' && VALID_SLOT_ROLE_SET.has(rawRole)
        ? (rawRole as SlotRole)
        : undefined;
    const isImg = declaredSlot?.isImg;
    const prelimKind: SlotKind = isImg
      ? 'image'
      : inferKindFromNode(node, slotId, rawRoleValid, isImg);
    const role = inferRoleFromSlot(slotId, prelimKind, rawRole);
    const kind = isImg ? 'image' : inferKindFromNode(node, slotId, role, isImg);
    const required = mergedExtras.required === true;
    const ratiosForSlot = [...(slotRatios.get(slotId) ?? supportedRatios)];
    const declaredRuleRatios = resolveSupportedRatiosFromRules(
      declaredSlot?.ratioRules ?? (binding.ratioRule ? [binding.ratioRule] : undefined),
    );
    const effectiveSupportedRatios =
      declaredRuleRatios !== undefined
        ? declaredRuleRatios
        : ratiosForSlot.length > 0 && ratiosForSlot.length < supportedRatios.length
          ? ratiosForSlot
          : undefined;
    const sampleText = node && node.type === 'text' ? node.text.trim() : undefined;

    if (role === 'decoration') {
      decorationNames.push(slotId);
    }
    if (binding.originalName) {
      templateNodeNames.push(binding.originalName);
    }

    const sanitizedExtras = hasMergedExtras ? { ...mergedExtras, role } : { role };

    slots.push({
      id: slotId,
      kind,
      role,
      required,
      ...(sampleText ? { sampleText, defaultValue: sampleText } : {}),
      extras: sanitizedExtras,
      ...(effectiveSupportedRatios !== undefined
        ? { supportedRatios: effectiveSupportedRatios }
        : {}),
    });
  }

  for (const declared of declaredSlots) {
    if (seenSlotIds.has(declared.id)) continue;
    seenSlotIds.add(declared.id);
    slots.push(resolveDeclaredSlotDefinition(declared));
  }

  if (slots.length === 0) {
    slots.push({
      id: 'content',
      kind: 'text',
      role: 'body',
      required: false,
      extras: { role: 'body' },
    });
  }

  return {
    supportedRatios,
    slots,
    slotBindings: mergedBindings,
    notes: allNotes,
    templateNodeNames: [...new Set(templateNodeNames)],
    decorationNames: [...new Set(decorationNames)],
    documentsByRatio,
  };
}
