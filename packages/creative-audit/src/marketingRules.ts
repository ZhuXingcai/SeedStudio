import type {
  FreeformDocument,
  FreeformSceneNode,
  FreeformSlide,
  SlotBindingMap,
} from '@seedstudio/canvas-engine';
import {
  extractDeclaredSlotRatioRules,
  getOwn,
  isHiddenForRatioRule,
  LOCALE_CURRENCY_MAP,
  resolveSafeZoneInsetsPx,
  type AuditIssue,
  type AuditReport,
  type BrandKit,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
  type SlotDefinition,
  type Subject,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import { classifyRuleSeverity } from './rules.js';

export interface EvaluateMarketingRulesInput {
  readonly documentV44: FreeformDocument;
  readonly blueprint: TemplateBlueprint;
  readonly brandKit: BrandKit;
  readonly locale: LocaleId;
  readonly ratio: RatioId;
  readonly safeZone: SafeZoneId;
  readonly subject?: Subject | undefined;
  readonly slotBindings?: SlotBindingMap | undefined;
}

interface PositionedLeaf {
  readonly node: Exclude<FreeformSceneNode, { type: 'group' }>;
  readonly absX: number;
  readonly absY: number;
}

const PLACEHOLDER_URL_PREFIXES = ['about:blank', 'placeholder://', 'missing://'];
const SAFE_AREA_ROLES = new Set([
  'headline',
  'subheadline',
  'body',
  'cta',
  'price',
  'badge',
  'disclaimer',
  'logo',
  'comparison',
  'spec',
]);

function collectVisibleLeaves(
  nodes: readonly FreeformSceneNode[],
  offsetX = 0,
  offsetY = 0,
  out: PositionedLeaf[] = [],
): PositionedLeaf[] {
  for (const node of nodes) {
    if (node.hidden) continue;
    const absX = offsetX + node.x;
    const absY = offsetY + node.y;
    if (node.type === 'group') {
      collectVisibleLeaves(node.children, absX, absY, out);
    } else {
      out.push({ node, absX, absY });
    }
  }
  return out;
}

function extractNodeTexts(node: Exclude<FreeformSceneNode, { type: 'group' }>): string[] {
  if (node.type === 'text') return [node.text];
  if (node.type === 'table') return node.cells;
  if (node.type === 'timeline') {
    return node.items.flatMap((item) =>
      [item.label, item.text].filter((part): part is string => typeof part === 'string'),
    );
  }
  if (node.type === 'progress' && node.label !== undefined) return [node.label];
  return [];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSlotNodeIndex(
  slotBindings: SlotBindingMap | undefined,
): Map<string, { readonly slotId: string; readonly role?: string | undefined }> {
  const byNodeId = new Map<string, { readonly slotId: string; readonly role?: string | undefined }>();
  if (!slotBindings) return byNodeId;
  for (const [slotId, entry] of Object.entries(slotBindings)) {
    for (const nodeId of entry.nodeIds) {
      byNodeId.set(nodeId, { slotId, role: entry.extras?.role });
    }
  }
  return byNodeId;
}

function matchesSlotName(nodeName: string, slotId: string): boolean {
  return nodeName === slotId || nodeName === `__slot:${slotId}`;
}

function findSlotDef(
  blueprint: TemplateBlueprint,
  slotId: string | null,
  nodeName: string,
): SlotDefinition | undefined {
  if (slotId) {
    const byId = blueprint.slots.find((s) => s.id === slotId);
    if (byId) return byId;
  }
  return blueprint.slots.find((s) => s.id === nodeName);
}

function isSlotHiddenAtRatio(
  slot: SlotDefinition,
  ratio: RatioId,
  bindingRatioRule: string | undefined,
  declaredRatioRules: ReadonlyMap<string, readonly (string | null)[]>,
): boolean {
  if (slot.supportedRatios && !slot.supportedRatios.includes(ratio)) return true;
  if (bindingRatioRule !== undefined) {
    return isHiddenForRatioRule(bindingRatioRule, ratio);
  }
  const declared = declaredRatioRules.get(slot.id);
  if (!declared || declared.length === 0) return false;
  return declared.every((rule) => rule !== null && isHiddenForRatioRule(rule, ratio));
}

function evaluateSafeArea(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  ratio: RatioId,
  safeZone: SafeZoneId,
  slotByNodeId: ReadonlyMap<string, { readonly slotId: string; readonly role?: string | undefined }>,
  blueprint: TemplateBlueprint,
): AuditIssue[] {
  if (safeZone === 'none' || (ratio !== '9:16' && ratio !== '4:5')) {
    return [];
  }
  const insets = resolveSafeZoneInsetsPx(ratio, safeZone);
  const minX = insets.left;
  const minY = insets.top;
  const maxX = slide.width - insets.right;
  const maxY = slide.height - insets.bottom;
  const slideArea = slide.width * slide.height;
  const issues: AuditIssue[] = [];

  for (const { node, absX, absY } of leaves) {
    const bound = slotByNodeId.get(node.id);
    const slotDef = findSlotDef(blueprint, bound?.slotId ?? null, node.name);
    const role = bound?.role ?? slotDef?.role;
    if (role === 'decoration') continue;

    const area = node.width * node.height;
    if (area > 0.65 * slideArea && absX <= 2 && absY <= 2) continue;

    const isMonitoredType =
      node.type === 'text' || node.type === 'qrcode' || node.type === 'table';
    const isMonitoredRole = role !== undefined && SAFE_AREA_ROLES.has(role);
    if (!isMonitoredType && !isMonitoredRole) continue;
    if (node.type === 'text' && node.text.trim().length === 0) continue;

    const overlaps: string[] = [];
    if (absX < minX - 2) overlaps.push(`left (${Math.round(minX - absX)}px)`);
    if (absY < minY - 2) overlaps.push(`top (${Math.round(minY - absY)}px)`);
    if (absX + node.width > maxX + 2) {
      overlaps.push(`right (${Math.round(absX + node.width - maxX)}px)`);
    }
    if (absY + node.height > maxY + 2) {
      overlaps.push(`bottom (${Math.round(absY + node.height - maxY)}px)`);
    }

    if (overlaps.length > 0) {
      issues.push({
        ruleId: 'safe-area-violation',
        severity: classifyRuleSeverity('safe-area-violation'),
        page,
        slideId: slide.id,
        nodeId: node.id,
        nodeName: node.name,
        slotId: bound?.slotId ?? slotDef?.id ?? null,
        message: `Element "${node.name}" intrudes into ${safeZone} ${ratio} safe zone on ${overlaps.join(', ')}`,
        autoFixed: false,
      });
    }
  }
  return issues;
}

function evaluateCurrencyLocaleMismatch(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  locale: LocaleId,
  slotByNodeId: ReadonlyMap<string, { readonly slotId: string; readonly role?: string | undefined }>,
): AuditIssue[] {
  const spec = LOCALE_CURRENCY_MAP[locale];
  const issues: AuditIssue[] = [];
  const prefixSymbolPriceRe = /([$€£¥￥₩])\s*\d[\d.,]*/g;
  const suffixSymbolPriceRe = /\d[\d.,]*\s*([$€£¥￥₩])/g;
  const suffixCodePriceRe = /\d[\d.,]*\s*(USD|EUR|GBP|JPY|KRW|RMB|CNY|元|円|원)(?!\p{L})/giu;
  const prefixCodePriceRe = /(?<!\p{L})(USD|EUR|GBP|JPY|KRW|RMB|CNY)\s*\d[\d.,]*/giu;

  const checkToken = (rawToken: string | undefined, mismatchedTokens: Set<string>) => {
    if (!rawToken) return;
    const normalized = /^[A-Za-z]+$/.test(rawToken) ? rawToken.toUpperCase() : rawToken;
    if (!spec.allowedTokens.includes(normalized)) {
      mismatchedTokens.add(normalized);
    }
  };

  for (const { node } of leaves) {
    const texts = extractNodeTexts(node);
    if (texts.length === 0) continue;
    const bound = slotByNodeId.get(node.id);
    const mismatchedTokens = new Set<string>();

    for (const raw of texts) {
      for (const match of raw.matchAll(prefixSymbolPriceRe)) {
        checkToken(match[1], mismatchedTokens);
      }
      for (const match of raw.matchAll(suffixSymbolPriceRe)) {
        checkToken(match[1], mismatchedTokens);
      }
      for (const match of raw.matchAll(suffixCodePriceRe)) {
        checkToken(match[1], mismatchedTokens);
      }
      for (const match of raw.matchAll(prefixCodePriceRe)) {
        checkToken(match[1], mismatchedTokens);
      }
    }

    if (mismatchedTokens.size > 0) {
      const tokens = [...mismatchedTokens].join(', ');
      issues.push({
        ruleId: 'currency-locale-mismatch',
        severity: classifyRuleSeverity('currency-locale-mismatch'),
        page,
        slideId: slide.id,
        nodeId: node.id,
        nodeName: node.name,
        slotId: bound?.slotId ?? null,
        message: `Currency token(s) [${tokens}] in "${node.name}" do not match locale "${locale}" (expected ${spec.defaultSymbol})`,
        autoFixed: false,
      });
    }
  }
  return issues;
}

function buildForbiddenWordRegex(term: string): RegExp {
  const chars = [...term];
  const firstChar = chars[0] ?? '';
  const lastChar = chars[chars.length - 1] ?? '';
  const escaped = escapeRegex(term);
  const leftBoundary = /\p{Script=Latin}/u.test(firstChar)
    ? '(?<![\\p{Script=Latin}0-9-])'
    : /[0-9]/.test(firstChar)
      ? '(?<![A-Za-z0-9])'
      : '';
  const rightBoundary = /\p{Script=Latin}/u.test(lastChar)
    ? '(?![\\p{Script=Latin}0-9-])'
    : /[0-9]/.test(lastChar)
      ? '(?![A-Za-z0-9])'
      : '';
  return new RegExp(`${leftBoundary}${escaped}${rightBoundary}`, 'iu');
}

function evaluateForbiddenWords(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  brandKit: BrandKit,
  slotByNodeId: ReadonlyMap<string, { readonly slotId: string; readonly role?: string | undefined }>,
): AuditIssue[] {
  const terms = brandKit.forbiddenWords
    .map((word) => word.trim())
    .filter((word) => word.length > 0);
  if (terms.length === 0) return [];

  const matchers = terms.map((term) => ({
    term,
    regex: buildForbiddenWordRegex(term),
  }));

  const issues: AuditIssue[] = [];
  for (const { node } of leaves) {
    const texts = extractNodeTexts(node);
    if (texts.length === 0) continue;
    const bound = slotByNodeId.get(node.id);
    const joined = texts.join('\n');
    for (const matcher of matchers) {
      if (matcher.regex.test(joined)) {
        issues.push({
          ruleId: 'forbidden-word',
          severity: classifyRuleSeverity('forbidden-word'),
          page,
          slideId: slide.id,
          nodeId: node.id,
          nodeName: node.name,
          slotId: bound?.slotId ?? null,
          message: `Forbidden term "${matcher.term}" found in "${node.name}"`,
          autoFixed: false,
        });
      }
    }
  }
  return issues;
}

function evaluateMissingDisclaimer(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  blueprint: TemplateBlueprint,
  brandKit: BrandKit,
  subject: Subject | undefined,
  slotByNodeId: ReadonlyMap<string, { readonly slotId: string; readonly role?: string | undefined }>,
  ratio: RatioId,
  slotBindings: SlotBindingMap | undefined,
  totalSlides: number,
  declaredRatioRules: ReadonlyMap<string, readonly (string | null)[]>,
  documentCombinedNormalized: string,
  allDocumentLeaves: readonly PositionedLeaf[],
): AuditIssue[] {
  const requiredTexts = [
    ...brandKit.defaultDisclaimers,
    ...(blueprint.requiredDisclaimer ? [blueprint.requiredDisclaimer] : []),
    ...(subject?.disclaimer ? [subject.disclaimer] : []),
  ]
    .map((item) => item.trim().replace(/\s+/g, ' ').toLowerCase())
    .filter((item) => item.length > 0);

  const visibleTexts = leaves.flatMap((leaf) => extractNodeTexts(leaf.node));
  const combinedNormalized =
    totalSlides > 1
      ? documentCombinedNormalized
      : visibleTexts
          .join('\n')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();

  const issues: AuditIssue[] = [];

  if (totalSlides <= 1 || page === 1) {
    for (const expected of requiredTexts) {
      if (!combinedNormalized.includes(expected)) {
        issues.push({
          ruleId: 'missing-disclaimer',
          severity: classifyRuleSeverity('missing-disclaimer'),
          page,
          slideId: slide.id,
          nodeId: null,
          nodeName: null,
          slotId: 'disclaimer',
          message: `Required disclaimer text "${expected}" is missing from slide`,
          autoFixed: false,
        });
      }
    }
  }

  for (const slot of blueprint.slots) {
    if (slot.role !== 'disclaimer' || !slot.required) continue;
    const binding = getOwn(slotBindings, slot.id);
    if (isSlotHiddenAtRatio(slot, ratio, binding?.ratioRule, declaredRatioRules)) continue;
    if (totalSlides > 1 && binding?.slideId && binding.slideId !== slide.id) continue;
    if (totalSlides > 1 && !binding?.slideId) {
      if (page > 1) continue;
      const anyBoundLeaf = allDocumentLeaves.find((leaf) => {
        const bound = slotByNodeId.get(leaf.node.id);
        return bound?.slotId === slot.id || matchesSlotName(leaf.node.name, slot.id);
      });
      const anyTextContent = anyBoundLeaf ? extractNodeTexts(anyBoundLeaf.node).join('').trim() : '';
      if (!anyBoundLeaf || anyTextContent.length === 0) {
        issues.push({
          ruleId: 'missing-disclaimer',
          severity: classifyRuleSeverity('missing-disclaimer'),
          page,
          slideId: slide.id,
          nodeId: anyBoundLeaf?.node.id ?? null,
          nodeName: anyBoundLeaf?.node.name ?? slot.id,
          slotId: slot.id,
          message: `Required disclaimer slot "${slot.id}" is missing or empty`,
          autoFixed: false,
        });
      }
      continue;
    }
    const boundLeaf = leaves.find((leaf) => {
      const bound = slotByNodeId.get(leaf.node.id);
      return bound?.slotId === slot.id || matchesSlotName(leaf.node.name, slot.id);
    });
    const textContent = boundLeaf ? extractNodeTexts(boundLeaf.node).join('').trim() : '';
    if (!boundLeaf || textContent.length === 0) {
      issues.push({
        ruleId: 'missing-disclaimer',
        severity: classifyRuleSeverity('missing-disclaimer'),
        page,
        slideId: slide.id,
        nodeId: boundLeaf?.node.id ?? null,
        nodeName: boundLeaf?.node.name ?? slot.id,
        slotId: slot.id,
        message: `Required disclaimer slot "${slot.id}" is missing or empty`,
        autoFixed: false,
      });
    }
  }

  return issues;
}

function evaluateHeroRatioViolation(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  blueprint: TemplateBlueprint,
  subject: Subject | undefined,
  slotBindings: SlotBindingMap | undefined,
  ratio: RatioId,
  totalSlides: number,
  declaredRatioRules: ReadonlyMap<string, readonly (string | null)[]>,
  slotByNodeId: ReadonlyMap<string, { readonly slotId: string; readonly role?: string | undefined }>,
): AuditIssue[] {
  const heroSlots = blueprint.slots.filter(
    (s) =>
      s.role === 'hero-image' &&
      s.id !== 'scene_bg' &&
      (s.extras?.minCoverageRatio !== undefined || blueprint.id === 'clean-hero' || blueprint.strictHeroRatio),
  );
  if (heroSlots.length === 0 && blueprint.id !== 'clean-hero' && !blueprint.strictHeroRatio) {
    return [];
  }

  const targetSlot = heroSlots[0];
  const minCoverage =
    typeof targetSlot?.extras?.minCoverageRatio === 'number'
      ? targetSlot.extras.minCoverageRatio
      : 0.85;

  const binding = targetSlot
    ? getOwn(slotBindings, targetSlot.id)
    : getOwn(slotBindings, 'hero_image');
  if (
    targetSlot &&
    isSlotHiddenAtRatio(targetSlot, ratio, binding?.ratioRule, declaredRatioRules)
  ) {
    return [];
  }
  if (totalSlides > 1 && binding?.slideId && binding.slideId !== slide.id) {
    return [];
  }

  const heroLeaf = targetSlot
    ? leaves.find(
        (leaf) =>
          (binding && binding.nodeIds.includes(leaf.node.id)) ||
          matchesSlotName(leaf.node.name, targetSlot.id),
      )
    : leaves.find(
        (leaf) =>
          (binding && binding.nodeIds.includes(leaf.node.id)) ||
          matchesSlotName(leaf.node.name, 'hero_image'),
      ) ??
      leaves.find((leaf) => {
        if (leaf.node.type !== 'image') return false;
        const boundRole = slotByNodeId.get(leaf.node.id)?.role;
        return boundRole !== 'logo' && boundRole !== 'decoration';
      });

  if (!heroLeaf) return [];

  let majorCoverage = Math.max(
    heroLeaf.node.width / slide.width,
    heroLeaf.node.height / slide.height,
  );
  if (subject?.cutoutBounds) {
    const { width: cutoutWidth, height: cutoutHeight, alphaBounds } = subject.cutoutBounds;
    const fitMode = heroLeaf.node.type === 'image' ? heroLeaf.node.fit : 'contain';
    let actualX = heroLeaf.node.width / slide.width;
    let actualY = heroLeaf.node.height / slide.height;
    if (fitMode === 'contain') {
      const scale = Math.min(
        heroLeaf.node.width / cutoutWidth,
        heroLeaf.node.height / cutoutHeight,
      );
      const renderedW = cutoutWidth * scale;
      const renderedH = cutoutHeight * scale;
      const occX = Math.min(1, alphaBounds.width / cutoutWidth);
      const occY = Math.min(1, alphaBounds.height / cutoutHeight);
      actualX = (renderedW * occX) / slide.width;
      actualY = (renderedH * occY) / slide.height;
    } else if (fitMode === 'cover') {
      const scale = Math.max(
        heroLeaf.node.width / cutoutWidth,
        heroLeaf.node.height / cutoutHeight,
      );
      actualX = Math.min(heroLeaf.node.width, alphaBounds.width * scale) / slide.width;
      actualY = Math.min(heroLeaf.node.height, alphaBounds.height * scale) / slide.height;
    } else {
      const occX = Math.min(1, alphaBounds.width / cutoutWidth);
      const occY = Math.min(1, alphaBounds.height / cutoutHeight);
      actualX = (heroLeaf.node.width * occX) / slide.width;
      actualY = (heroLeaf.node.height * occY) / slide.height;
    }
    majorCoverage = Math.max(actualX, actualY);
  }

  const strict = blueprint.id === 'clean-hero' || blueprint.strictHeroRatio;
  if (majorCoverage + 1e-6 < minCoverage) {
    return [
      {
        ruleId: 'hero-ratio-violation',
        severity: classifyRuleSeverity('hero-ratio-violation', { strictHeroRatio: strict }),
        page,
        slideId: slide.id,
        nodeId: heroLeaf.node.id,
        nodeName: heroLeaf.node.name,
        slotId: targetSlot?.id ?? 'hero_image',
        message: `Hero subject coverage is ${(majorCoverage * 100).toFixed(1)}% (minimum required ${(minCoverage * 100).toFixed(0)}%)`,
        autoFixed: false,
      },
    ];
  }
  return [];
}

function isValidImageSrc(src: string | undefined): boolean {
  if (!src) return false;
  const trimmed = src.trim().toLowerCase();
  if (trimmed.length === 0) return false;
  return !PLACEHOLDER_URL_PREFIXES.some((prefix) => trimmed.startsWith(prefix));
}

function extractLeafImageSrc(
  node: Exclude<FreeformSceneNode, { type: 'group' }>,
): string | undefined {
  if (node.type === 'image') return node.src;
  if (node.type === 'shape' && node.fill.type === 'image') return node.fill.src;
  return undefined;
}

function evaluateMissingSlotImages(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  blueprint: TemplateBlueprint,
  ratio: RatioId,
  slotBindings: SlotBindingMap | undefined,
  totalSlides: number,
  declaredRatioRules: ReadonlyMap<string, readonly (string | null)[]>,
  allSlides: readonly FreeformSlide[],
  allDocumentLeaves: readonly PositionedLeaf[],
): AuditIssue[] {
  const issues: AuditIssue[] = [];
  for (const slot of blueprint.slots) {
    const isImageSlot =
      slot.kind === 'image' ||
      ((slot.role === 'hero-image' || slot.role === 'logo') &&
        slot.kind !== 'text' &&
        slot.kind !== 'badge' &&
        slot.kind !== 'table');
    if (!isImageSlot || !slot.required) continue;

    const binding = getOwn(slotBindings, slot.id);
    if (isSlotHiddenAtRatio(slot, ratio, binding?.ratioRule, declaredRatioRules)) continue;
    if (totalSlides > 1 && binding?.slideId && binding.slideId !== slide.id) continue;

    if (totalSlides > 1 && !binding?.slideId) {
      if (page > 1) continue;
      const matchedLeaf = allDocumentLeaves.find(
        (leaf) =>
          (binding && binding.nodeIds.includes(leaf.node.id)) ||
          matchesSlotName(leaf.node.name, slot.id),
      );
      if (!matchedLeaf) {
        if (
          slot.id === 'scene_bg' &&
          allSlides.some((s) => s.background.type === 'image' && isValidImageSrc(s.background.src))
        ) {
          continue;
        }
        issues.push({
          ruleId: 'missing-slot-image',
          severity: classifyRuleSeverity('missing-slot-image'),
          page,
          slideId: slide.id,
          nodeId: null,
          nodeName: slot.id,
          slotId: slot.id,
          message: `Required image slot "${slot.id}" is missing from slide`,
          autoFixed: false,
        });
        continue;
      }
      const docSrc = extractLeafImageSrc(matchedLeaf.node);
      if (!isValidImageSrc(docSrc)) {
        issues.push({
          ruleId: 'missing-slot-image',
          severity: classifyRuleSeverity('missing-slot-image'),
          page,
          slideId: slide.id,
          nodeId: matchedLeaf.node.id,
          nodeName: matchedLeaf.node.name,
          slotId: slot.id,
          message: `Required image slot "${slot.id}" has an empty or placeholder image source`,
          autoFixed: false,
        });
      }
      continue;
    }

    const matchedLeaf = leaves.find(
      (leaf) =>
        (binding && binding.nodeIds.includes(leaf.node.id)) ||
        matchesSlotName(leaf.node.name, slot.id),
    );

    if (!matchedLeaf) {
      if (
        slot.id === 'scene_bg' &&
        slide.background.type === 'image' &&
        isValidImageSrc(slide.background.src)
      ) {
        continue;
      }
      issues.push({
        ruleId: 'missing-slot-image',
        severity: classifyRuleSeverity('missing-slot-image'),
        page,
        slideId: slide.id,
        nodeId: null,
        nodeName: slot.id,
        slotId: slot.id,
        message: `Required image slot "${slot.id}" is missing from slide`,
        autoFixed: false,
      });
      continue;
    }

    const src = extractLeafImageSrc(matchedLeaf.node);

    if (!isValidImageSrc(src)) {
      issues.push({
        ruleId: 'missing-slot-image',
        severity: classifyRuleSeverity('missing-slot-image'),
        page,
        slideId: slide.id,
        nodeId: matchedLeaf.node.id,
        nodeName: matchedLeaf.node.name,
        slotId: slot.id,
        message: `Required image slot "${slot.id}" has an empty or placeholder image source`,
        autoFixed: false,
      });
    }
  }
  return issues;
}

function evaluateRequiredTextSlots(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  blueprint: TemplateBlueprint,
  ratio: RatioId,
  slotBindings: SlotBindingMap | undefined,
  totalSlides: number,
  declaredRatioRules: ReadonlyMap<string, readonly (string | null)[]>,
  allDocumentLeaves: readonly PositionedLeaf[],
): AuditIssue[] {
  const issues: AuditIssue[] = [];
  for (const slot of blueprint.slots) {
    const isTextOrBadge = slot.kind === 'text' || slot.kind === 'badge';
    if (!slot.required || !isTextOrBadge || slot.role === 'decoration') continue;
    if (slot.role === 'disclaimer') continue;

    const binding = getOwn(slotBindings, slot.id);
    if (isSlotHiddenAtRatio(slot, ratio, binding?.ratioRule, declaredRatioRules)) continue;
    if (totalSlides > 1 && binding?.slideId && binding.slideId !== slide.id) continue;

    if (totalSlides > 1 && !binding?.slideId) {
      if (page > 1) continue;
      const docLeaves = allDocumentLeaves.filter(
        (leaf) =>
          (binding && binding.nodeIds.includes(leaf.node.id)) ||
          matchesSlotName(leaf.node.name, slot.id),
      );
      const docText = docLeaves
        .flatMap((leaf) => extractNodeTexts(leaf.node))
        .join('')
        .trim();
      if (docLeaves.length === 0 || docText.length === 0) {
        const primaryLeaf = docLeaves[0];
        issues.push({
          ruleId: 'empty-text',
          severity: classifyRuleSeverity('empty-text', {
            ...(slot.role !== undefined ? { slotRole: slot.role } : {}),
            required: true,
          }),
          page,
          slideId: slide.id,
          nodeId: primaryLeaf?.node.id ?? null,
          nodeName: primaryLeaf?.node.name ?? slot.id,
          slotId: slot.id,
          message:
            docLeaves.length === 0
              ? `Required text slot "${slot.id}" is missing from slide`
              : `Required text slot "${slot.id}" has empty text`,
          autoFixed: false,
        });
      }
      continue;
    }

    const matchedLeaves = leaves.filter(
      (leaf) =>
        (binding && binding.nodeIds.includes(leaf.node.id)) ||
        matchesSlotName(leaf.node.name, slot.id),
    );
    const visibleText = matchedLeaves
      .flatMap((leaf) => extractNodeTexts(leaf.node))
      .join('')
      .trim();

    if (matchedLeaves.length === 0 || visibleText.length === 0) {
      const primaryLeaf = matchedLeaves[0];
      issues.push({
        ruleId: 'empty-text',
        severity: classifyRuleSeverity('empty-text', {
          ...(slot.role !== undefined ? { slotRole: slot.role } : {}),
          required: true,
        }),
        page,
        slideId: slide.id,
        nodeId: primaryLeaf?.node.id ?? null,
        nodeName: primaryLeaf?.node.name ?? slot.id,
        slotId: slot.id,
        message:
          matchedLeaves.length === 0
            ? `Required text slot "${slot.id}" is missing from slide`
            : `Required text slot "${slot.id}" has empty text`,
        autoFixed: false,
      });
    }
  }
  return issues;
}

const BEFORE_AFTER_SENSITIVE_RE =
  /\b(skin|skincare|serum|acne|wrinkle|pores?|complexion|weight|fat\s+loss|slim|slimming|hair\s+loss|anti-aging|scar|eczema|psoriasis|whitening|blemish|cellulite)\b|护肤|精华|毛孔|祛痘|美白|瘦身|减脂|抗衰|祛斑|脱发|生发|皱纹|医美|湿疹/i;

const ABSOLUTE_MEDICAL_CLAIM_RE =
  /\b(cures?|heals?|100%\s*guaranteed|guaranteed\s+results?|instant\s+weight\s+loss|miracle\s+cure|permanently\s+eliminates?|clinically\s+proven\s+to\s+cure)\b|根治|包治|100%有效|永久消除|立竿见影瘦|医疗级疗效|绝对有效/i;

function evaluateAdPolicyRisk(
  slide: FreeformSlide,
  page: number,
  leaves: readonly PositionedLeaf[],
  blueprint: TemplateBlueprint,
  slotByNodeId: ReadonlyMap<string, { readonly slotId: string; readonly role?: string | undefined }>,
): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const allSlideTexts: string[] = [];

  for (const leaf of leaves) {
    const texts = extractNodeTexts(leaf.node);
    if (texts.length === 0) continue;
    const binding = slotByNodeId.get(leaf.node.id);
    const slotId = binding?.slotId ?? null;

    for (const text of texts) {
      allSlideTexts.push(text);
      const claimMatch = ABSOLUTE_MEDICAL_CLAIM_RE.exec(text);
      if (claimMatch) {
        issues.push({
          ruleId: 'ad-policy-risk',
          severity: classifyRuleSeverity('ad-policy-risk'),
          page,
          slideId: slide.id,
          nodeId: leaf.node.id,
          nodeName: leaf.node.name,
          slotId,
          message: `Ad platform policy risk: "${claimMatch[0]}" may trigger Meta/TikTok medical or exaggerated-claim rejection. Rewrite with softer benefit phrasing.`,
          autoFixed: false,
        });
      }
    }
  }

  if (blueprint.id === 'before-after') {
    const combined = allSlideTexts.join(' ');
    const sensitiveMatch = BEFORE_AFTER_SENSITIVE_RE.exec(combined);
    if (sensitiveMatch) {
      issues.push({
        ruleId: 'ad-policy-risk',
        severity: classifyRuleSeverity('ad-policy-risk'),
        page,
        slideId: slide.id,
        nodeId: null,
        nodeName: null,
        slotId: null,
        message: `Meta/TikTok ad policy risk: "before-after" framing paired with body/skin/health term "${sensitiveMatch[0]}" is frequently rejected or restricted. Consider switching to "feature-callout" or "social-proof".`,
        autoFixed: false,
      });
    }
  }

  return issues;
}

/** Evaluate all 7 custom SeedStudio marketing and compliance audit rules over a compiled document. */
export function evaluateMarketingRules(input: EvaluateMarketingRulesInput): AuditIssue[] {
  const slotByNodeId = buildSlotNodeIndex(input.slotBindings);
  const declaredRatioRules = extractDeclaredSlotRatioRules(input.blueprint.html);
  const issues: AuditIssue[] = [];
  const totalSlides = input.documentV44.slides.length;
  const slideLeavesList = input.documentV44.slides.map((slide) => collectVisibleLeaves(slide.nodes));
  const allDocumentLeaves = slideLeavesList.flat();
  const documentCombinedNormalized = allDocumentLeaves
    .flatMap((leaf) => extractNodeTexts(leaf.node))
    .join('\n')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  input.documentV44.slides.forEach((slide, slideIdx) => {
    const page = slideIdx + 1;
    const leaves = slideLeavesList[slideIdx] ?? [];

    issues.push(
      ...evaluateSafeArea(
        slide,
        page,
        leaves,
        input.ratio,
        input.safeZone,
        slotByNodeId,
        input.blueprint,
      ),
      ...evaluateCurrencyLocaleMismatch(slide, page, leaves, input.locale, slotByNodeId),
      ...evaluateForbiddenWords(slide, page, leaves, input.brandKit, slotByNodeId),
      ...evaluateMissingDisclaimer(
        slide,
        page,
        leaves,
        input.blueprint,
        input.brandKit,
        input.subject,
        slotByNodeId,
        input.ratio,
        input.slotBindings,
        totalSlides,
        declaredRatioRules,
        documentCombinedNormalized,
        allDocumentLeaves,
      ),
      ...evaluateHeroRatioViolation(
        slide,
        page,
        leaves,
        input.blueprint,
        input.subject,
        input.slotBindings,
        input.ratio,
        totalSlides,
        declaredRatioRules,
        slotByNodeId,
      ),
      ...evaluateMissingSlotImages(
        slide,
        page,
        leaves,
        input.blueprint,
        input.ratio,
        input.slotBindings,
        totalSlides,
        declaredRatioRules,
        input.documentV44.slides,
        allDocumentLeaves,
      ),
      ...evaluateRequiredTextSlots(
        slide,
        page,
        leaves,
        input.blueprint,
        input.ratio,
        input.slotBindings,
        totalSlides,
        declaredRatioRules,
        allDocumentLeaves,
      ),
      ...evaluateAdPolicyRisk(slide, page, leaves, input.blueprint, slotByNodeId),
    );
  });

  return issues;
}

export interface EvaluateNativeHtmlAuditInput {
  readonly blueprint: TemplateBlueprint;
  readonly brandKit: BrandKit;
  readonly locale: LocaleId;
  readonly ratio: RatioId;
  readonly slots: Readonly<Record<string, string>>;
  readonly assets: Readonly<Record<string, { readonly src: string }>>;
  readonly fontsFallback?: { readonly families: string[]; readonly note: string } | null | undefined;
}

/** Fast compliance and slot-presence audit for native-HTML rendered variants before lazy v44 compilation. */
export function evaluateNativeHtmlAudit(input: EvaluateNativeHtmlAuditInput): AuditReport {
  const issues: AuditIssue[] = [];
  const allTexts: string[] = [];

  const forbiddenMatchers = input.brandKit.forbiddenWords
    .map((word) => word.trim())
    .filter((word) => word.length > 0)
    .map((term) => ({ term, regex: buildForbiddenWordRegex(term) }));

  for (const slot of input.blueprint.slots) {
    if (slot.supportedRatios && !slot.supportedRatios.includes(input.ratio)) continue;
    if (slot.kind === 'image') {
      const bound = input.assets[slot.id];
      if (slot.required && (!bound || bound.src.trim().length === 0)) {
        issues.push({
          ruleId: 'image-failed',
          severity: classifyRuleSeverity('image-failed', { required: true }),
          page: 1,
          slideId: 'native-slide-1',
          nodeId: null,
          nodeName: slot.id,
          slotId: slot.id,
          message: `Required image slot "${slot.id}" has no bound asset`,
          autoFixed: false,
        });
      }
      continue;
    }
    const text = (input.slots[slot.id] ?? '').trim();
    if (slot.required && text.length === 0) {
      issues.push({
        ruleId: 'empty-text',
        severity: classifyRuleSeverity('empty-text', {
          ...(slot.role !== undefined ? { slotRole: slot.role } : {}),
          required: true,
        }),
        page: 1,
        slideId: 'native-slide-1',
        nodeId: null,
        nodeName: slot.id,
        slotId: slot.id,
        message: `Required text slot "${slot.id}" has empty text`,
        autoFixed: false,
      });
      continue;
    }
    if (text.length === 0) continue;
    allTexts.push(text);
    for (const matcher of forbiddenMatchers) {
      if (matcher.regex.test(text)) {
        issues.push({
          ruleId: 'forbidden-word',
          severity: classifyRuleSeverity('forbidden-word'),
          page: 1,
          slideId: 'native-slide-1',
          nodeId: null,
          nodeName: slot.id,
          slotId: slot.id,
          message: `Forbidden term "${matcher.term}" found in "${slot.id}"`,
          autoFixed: false,
        });
      }
    }
    const claimMatch = ABSOLUTE_MEDICAL_CLAIM_RE.exec(text);
    if (claimMatch) {
      issues.push({
        ruleId: 'ad-policy-risk',
        severity: classifyRuleSeverity('ad-policy-risk'),
        page: 1,
        slideId: 'native-slide-1',
        nodeId: null,
        nodeName: slot.id,
        slotId: slot.id,
        message: `Ad platform policy risk: "${claimMatch[0]}" may trigger Meta/TikTok medical or exaggerated-claim rejection. Rewrite with softer benefit phrasing.`,
        autoFixed: false,
      });
    }
  }

  if (input.blueprint.id === 'before-after') {
    const sensitiveMatch = BEFORE_AFTER_SENSITIVE_RE.exec(allTexts.join(' '));
    if (sensitiveMatch) {
      issues.push({
        ruleId: 'ad-policy-risk',
        severity: classifyRuleSeverity('ad-policy-risk'),
        page: 1,
        slideId: 'native-slide-1',
        nodeId: null,
        nodeName: null,
        slotId: null,
        message: `Meta/TikTok ad policy risk: "before-after" framing paired with body/skin/health term "${sensitiveMatch[0]}" is frequently rejected or restricted. Consider switching to "feature-callout" or "social-proof".`,
        autoFixed: false,
      });
    }
  }

  const p0Count = issues.filter((i) => i.severity === 'P0').length;
  const p1Count = issues.filter((i) => i.severity === 'P1').length;
  const p2Count = issues.filter((i) => i.severity === 'P2').length;

  return {
    passedP0: p0Count === 0,
    p0Count,
    p1Count,
    p2Count,
    issues,
    dropped: [],
    fontsFallback: input.fontsFallback ?? null,
    autoFixedCount: 0,
    summary:
      p0Count === 0
        ? `Native HTML fast render passed P0 (P1:${p1Count}, P2:${p2Count})`
        : `Native HTML fast render failed ${p0Count} P0 issue(s)`,
    auditedAt: new Date().toISOString(),
  };
}
