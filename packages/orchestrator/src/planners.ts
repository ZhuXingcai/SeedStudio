import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  extractDeclaredHtmlSlots,
  RATIO_DIMENSIONS,
  RATIO_IDS,
  resolveDeclaredSlotDefinition,
  type LocaleId,
  type RatioId,
  type SafeZoneId,
  type SeriesRole,
  type SlotDefinition,
  type TemplateBlueprint,
} from '@seedstudio/template-dsl';
import type { StorageRepository } from '@seedstudio/storage';
import { blueprintToUpsertInput, recordToBlueprint } from './adapters.js';
import {
  OrchestratorError,
  type FlatOrNestedBrandKitInput,
  type OrchestratorAssetBrief,
  type PlanBatchInput,
  type PlanBatchItemInput,
  type SamplingStrategy,
  type SubjectLightingDto,
} from './types.js';

export interface PlannedVariantSpec {
  readonly id: string;
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly role: string | null;
  readonly sequenceIndex: number;
  readonly safeZone: SafeZoneId;
  readonly cutoutOverlay: boolean;
  readonly factorTags: Record<string, string | number>;
  readonly slotValues: Record<string, string>;
  readonly assetRefs: Record<string, string>;
  readonly brandKitOverride?: FlatOrNestedBrandKitInput | undefined;
  readonly subjectImagePath?: string | undefined;
  readonly sceneImagePath?: string | undefined;
  readonly expectedCurrency?: string | null | undefined;
}

export interface PlannedBatchOutput {
  readonly samplingStrategy: SamplingStrategy;
  readonly variants: readonly PlannedVariantSpec[];
  readonly assetBriefs: readonly OrchestratorAssetBrief[];
}

function parseHtmlSlotsSynchronously(html: string): SlotDefinition[] {
  const declared = extractDeclaredHtmlSlots(html);
  if (declared.length === 0) {
    return [{ id: 'content', kind: 'text', role: 'body', required: false }];
  }
  return declared.map(resolveDeclaredSlotDefinition);
}

function resolveTemplateForItem(
  repo: StorageRepository,
  item: PlanBatchItemInput,
): TemplateBlueprint {
  if (item.templateHtmlPath) {
    const resolved = path.resolve(item.templateHtmlPath);
    if (!existsSync(resolved)) {
      throw new OrchestratorError('ASSET_MISSING', `Template HTML path not found: ${resolved}`);
    }
    const html = readFileSync(resolved, 'utf8');
    if (html.trim().length === 0) {
      throw new OrchestratorError('INVALID_INPUT', `Template HTML file is empty: ${resolved}`);
    }
    const existing = repo.getTemplate(item.templateId);
    if (existing && existing.htmlSource === html) {
      return recordToBlueprint(existing);
    }

    const hash = createHash('sha256').update(html).digest('hex').slice(0, 8);
    const customId =
      existing && existing.sourceKind === 'builtin'
        ? `${item.templateId}-custom-${hash}`
        : existing
          ? `${item.templateId}-${hash}`
          : item.templateId;

    const already = repo.getTemplate(customId);
    if (already) {
      return recordToBlueprint(already);
    }

    const nowIso = new Date().toISOString();
    const bp: TemplateBlueprint = {
      id: customId,
      name: item.templateId,
      mode: 'both',
      category: 'custom',
      description: `Custom HTML template from ${path.basename(resolved)}`,
      styles: ['custom-html'],
      supportedRatios: item.ratios.length > 0 ? [...item.ratios] : [...RATIO_IDS],
      html,
      slots: parseHtmlSlotsSynchronously(html),
      safeZoneDefault: item.safeZone ?? 'none',
      strictHeroRatio: item.templateId === 'clean-hero',
      approvedColourPairs: [],
      decorationNames: [],
      templateNodeNames: [],
      source: 'custom',
      archived: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    repo.upsertTemplate(blueprintToUpsertInput(bp));
    return bp;
  }

  const found = repo.getTemplate(item.templateId);
  if (!found) {
    throw new OrchestratorError('NOT_FOUND', `Template "${item.templateId}" not found`);
  }
  return recordToBlueprint(found);
}

function resolveTemplateByIdOrRole(
  repo: StorageRepository,
  templateIdOrRole: string,
): TemplateBlueprint {
  const direct = repo.getTemplate(templateIdOrRole);
  if (direct) {
    return recordToBlueprint(direct);
  }
  const all = repo.listTemplates({ includeArchived: false });
  const byRole = all.find((rec) => rec.slotSchema.seriesRole === templateIdOrRole);
  if (byRole) {
    return recordToBlueprint(byRole);
  }
  throw new OrchestratorError('NOT_FOUND', `Template or series role "${templateIdOrRole}" not found`);
}

function orthogonalSample<T extends {
  readonly templateId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly hookAngle?: string | undefined;
}>(items: readonly T[], maxVariants: number): T[] {
  if (items.length <= maxVariants) {
    return [...items];
  }

  const chosen: T[] = [];
  const chosenIdx = new Set<number>();
  const seenTemplates = new Set<string>();
  const seenRatios = new Set<RatioId>();
  const seenLocales = new Set<LocaleId>();
  const seenAngles = new Set<string>();

  const scoreCandidate = (item: T): number => {
    let score = 0;
    if (!seenTemplates.has(item.templateId)) score += 4;
    if (!seenRatios.has(item.ratio)) score += 3;
    if (!seenLocales.has(item.locale)) score += 2;
    if (item.hookAngle && !seenAngles.has(item.hookAngle)) score += 2;
    return score;
  };

  while (chosen.length < maxVariants && chosen.length < items.length) {
    let bestIdx = -1;
    let bestScore = -1;

    for (let i = 0; i < items.length; i += 1) {
      if (chosenIdx.has(i)) continue;
      const candidate = items[i];
      if (!candidate) continue;
      const score = scoreCandidate(candidate);
      if (score > bestScore) {
        bestScore = score;
        bestIdx = i;
      }
    }

    if (bestIdx < 0) break;
    if (bestScore === 0) {
      const remaining = items
        .map((item, idx) => ({ item, idx }))
        .filter((entry) => !chosenIdx.has(entry.idx));
      const stride = Math.max(1, Math.floor(remaining.length / (maxVariants - chosen.length)));
      for (let k = 0; k < remaining.length && chosen.length < maxVariants; k += stride) {
        const picked = remaining[k];
        if (!picked) continue;
        chosenIdx.add(picked.idx);
        chosen.push(picked.item);
      }
      break;
    }

    const picked = items[bestIdx];
    if (!picked) break;
    chosenIdx.add(bestIdx);
    chosen.push(picked);
    seenTemplates.add(picked.templateId);
    seenRatios.add(picked.ratio);
    seenLocales.add(picked.locale);
    if (picked.hookAngle) seenAngles.add(picked.hookAngle);
  }

  return chosen;
}

/**
 * Generate 3-5 BYO-Agent asset briefs with explicit safe-area whitespace
 * instructions covering the planned batch ratios and slots without rendering.
 */
export function generateAssetBriefs(
  batchId: string,
  variants: readonly PlannedVariantSpec[],
  subjectName?: string,
  subjectLighting?: SubjectLightingDto | null,
): OrchestratorAssetBrief[] {
  const uniqueRatios = [...new Set(variants.map((v) => v.ratio))];
  const ratiosToCover: RatioId[] =
    uniqueRatios.length > 0 ? uniqueRatios : ['1:1', '4:5', '9:16'];
  const subjectHint = subjectName ? ` for "${subjectName}"` : '';
  const lightingSuffix = subjectLighting ? ` ${subjectLighting.promptGuidance}` : '';
  const moods = [
    'Clean editorial studio tabletop with generous negative space',
    'Soft natural morning window light on textured stone surface',
    'High-contrast architectural backdrop with uncluttered hero zone',
    'Warm minimalist lifestyle environment with shallow depth of field',
    'Crisp gradient studio sweep optimized for cutout product overlay',
  ];

  const targetCount = Math.min(5, Math.max(3, ratiosToCover.length));
  const briefs: OrchestratorAssetBrief[] = [];

  for (let i = 0; i < targetCount; i += 1) {
    const ratio = ratiosToCover[i % ratiosToCover.length] ?? '1:1';
    const dims = RATIO_DIMENSIONS[ratio];
    const mood = moods[i % moods.length] ?? moods[0] ?? 'Clean studio background';
    const safeAreaHint =
      ratio === '9:16'
        ? 'Reserve top 150px, bottom 380px, and right 140px (TikTok/Reels/Shorts safe area) free of key focal subjects; leave centered hero whitespace for product cutout.'
        : ratio === '4:5'
          ? 'Reserve top 80px and bottom 150px safe margins; keep upper-third and bottom CTA zone clean and low-clutter.'
          : 'Keep outer 64px margins and headline/CTA zones clean with smooth contrast for readable overlay copy.';

    briefs.push({
      id: `${batchId}-brief-${i + 1}`,
      prompt: `${mood}${subjectHint}. Target ratio ${ratio} (${dims.width}x${dims.height}px). ${safeAreaHint}${lightingSuffix}`,
      aspectRatio: ratio,
      targetSlot: 'scene_bg',
      targetWidth: dims.width,
      targetHeight: dims.height,
      safeAreaHint,
    });
  }

  return briefs;
}

/** Plan matrix, series, or explicit-items batch variants deterministically without Chromium. */
export function planBatchVariants(
  batchId: string,
  input: PlanBatchInput,
  repo: StorageRepository,
  subjectName?: string,
  subjectLighting?: SubjectLightingDto | null,
): PlannedBatchOutput {
  if (input.items && input.items.length > 0) {
    const planned: PlannedVariantSpec[] = [];
    let seq = 0;

    for (const item of input.items) {
      const bp = resolveTemplateForItem(repo, item);
      const itemLocales: LocaleId[] = [
        item.locale ?? 'en',
        ...(item.additionalLocales ?? []),
      ];
      const itemRatios: readonly RatioId[] =
        item.ratios.length > 0 ? item.ratios : ['1:1'];

      for (const locale of itemLocales) {
        for (const ratio of itemRatios) {
          const id = `${batchId}-${String(seq + 1).padStart(3, '0')}-${randomUUID().slice(0, 6)}`;
          const factorTags: Record<string, string | number> = {
            templateId: item.templateId,
            locale,
            ratio,
            itemId: item.id,
            ...(item.role !== undefined ? { seriesRole: item.role, orderIndex: seq } : {}),
            ...(item.factorTags ?? {}),
          };
          const slotValues: Record<string, string> = {
            ...(input.slots ?? {}),
            ...(item.slots ?? {}),
          };
          planned.push({
            id,
            templateId: bp.id,
            ratio,
            locale,
            role: item.role ?? bp.seriesRole ?? null,
            sequenceIndex: seq,
            safeZone: item.safeZone ?? input.safeZone ?? bp.safeZoneDefault ?? 'none',
            cutoutOverlay: item.cutoutOverlay ?? input.cutoutOverlay ?? false,
            factorTags,
            slotValues,
            assetRefs: {},
            ...(item.brandKit !== undefined
              ? { brandKitOverride: item.brandKit }
              : input.brandKit !== undefined
                ? { brandKitOverride: input.brandKit }
                : {}),
            ...(item.subjectImage !== undefined ? { subjectImagePath: item.subjectImage } : {}),
            ...(item.sceneImage !== undefined ? { sceneImagePath: item.sceneImage } : {}),
            ...(item.expectedCurrency !== undefined ? { expectedCurrency: item.expectedCurrency } : {}),
          });
          seq += 1;
        }
      }
    }

    const briefs = generateAssetBriefs(batchId, planned, subjectName, subjectLighting);
    return {
      samplingStrategy: input.mode === 'series' ? 'series' : 'cartesian',
      variants: planned,
      assetBriefs: briefs,
    };
  }

  if (input.mode === 'series') {
    const roles: readonly SeriesRole[] = input.roles ?? [];
    if (roles.length === 0) {
      throw new OrchestratorError(
        'INVALID_INPUT',
        'Series batch planning requires a non-empty "roles" array',
      );
    }

    const ratios: readonly RatioId[] =
      input.ratios && input.ratios.length > 0 ? input.ratios : ['1:1'];
    const locales: readonly LocaleId[] =
      input.locales && input.locales.length > 0 ? input.locales : ['en'];

    const planned: PlannedVariantSpec[] = [];
    let seq = 0;

    for (let roleIdx = 0; roleIdx < roles.length; roleIdx += 1) {
      const role = roles[roleIdx];
      if (!role) continue;
      const bp = resolveTemplateByIdOrRole(repo, role);
      for (const locale of locales) {
        for (const ratio of ratios) {
          const id = `${batchId}-${String(seq + 1).padStart(3, '0')}-${randomUUID().slice(0, 6)}`;
          planned.push({
            id,
            templateId: bp.id,
            ratio,
            locale,
            role,
            sequenceIndex: seq,
            safeZone: input.safeZone ?? bp.safeZoneDefault ?? 'none',
            cutoutOverlay: input.cutoutOverlay ?? false,
            factorTags: {
              templateId: bp.id,
              seriesRole: role,
              orderIndex: roleIdx,
              locale,
              ratio,
            },
            slotValues: { ...(input.slots ?? {}) },
            assetRefs: {},
            ...(input.brandKit !== undefined ? { brandKitOverride: input.brandKit } : {}),
          });
          seq += 1;
        }
      }
    }

    const briefs = generateAssetBriefs(batchId, planned, subjectName, subjectLighting);
    return {
      samplingStrategy: 'series',
      variants: planned,
      assetBriefs: briefs,
    };
  }

  const templateIds =
    input.templates && input.templates.length > 0 ? input.templates : ['bold-hook-hero'];
  const ratios: readonly RatioId[] =
    input.ratios && input.ratios.length > 0 ? input.ratios : ['1:1'];
  const locales: readonly LocaleId[] =
    input.locales && input.locales.length > 0 ? input.locales : ['en'];
  const angles: readonly (string | undefined)[] =
    input.angles && input.angles.length > 0 ? input.angles : [undefined];
  const sceneIds: readonly (string | undefined)[] =
    input.sceneAssets && input.sceneAssets.length > 0 ? input.sceneAssets : [undefined];

  const blueprints = templateIds.map((id) => resolveTemplateByIdOrRole(repo, id));

  interface MatrixCandidate {
    readonly blueprint: TemplateBlueprint;
    readonly templateId: string;
    readonly ratio: RatioId;
    readonly locale: LocaleId;
    readonly hookAngle?: string | undefined;
    readonly sceneAssetId?: string | undefined;
  }

  const candidates: MatrixCandidate[] = [];
  for (const bp of blueprints) {
    for (const sceneAssetId of sceneIds) {
      for (const hookAngle of angles) {
        for (const locale of locales) {
          for (const ratio of ratios) {
            candidates.push({
              blueprint: bp,
              templateId: bp.id,
              ratio,
              locale,
              ...(hookAngle !== undefined ? { hookAngle } : {}),
              ...(sceneAssetId !== undefined ? { sceneAssetId } : {}),
            });
          }
        }
      }
    }
  }

  const cap = input.maxVariants !== undefined && input.maxVariants > 0
    ? Math.trunc(input.maxVariants)
    : 24;
  const isOrthogonal = candidates.length > cap;
  const selected = isOrthogonal ? orthogonalSample(candidates, cap) : candidates;

  const planned: PlannedVariantSpec[] = selected.map((cand, seq) => {
    const id = `${batchId}-${String(seq + 1).padStart(3, '0')}-${randomUUID().slice(0, 6)}`;
    const factorTags: Record<string, string | number> = {
      templateId: cand.templateId,
      locale: cand.locale,
      ratio: cand.ratio,
      ...(cand.hookAngle !== undefined ? { hookAngle: cand.hookAngle } : {}),
      ...(cand.sceneAssetId !== undefined ? { sceneAssetId: cand.sceneAssetId } : {}),
    };
    const assetRefs: Record<string, string> = {};
    if (cand.sceneAssetId !== undefined) {
      assetRefs.scene_bg = cand.sceneAssetId;
    }

    return {
      id,
      templateId: cand.blueprint.id,
      ratio: cand.ratio,
      locale: cand.locale,
      role: cand.blueprint.seriesRole ?? null,
      sequenceIndex: seq,
      safeZone: input.safeZone ?? cand.blueprint.safeZoneDefault ?? 'none',
      cutoutOverlay: input.cutoutOverlay ?? false,
      factorTags,
      slotValues: { ...(input.slots ?? {}) },
      assetRefs,
      ...(input.brandKit !== undefined ? { brandKitOverride: input.brandKit } : {}),
    };
  });

  const briefs = generateAssetBriefs(batchId, planned, subjectName, subjectLighting);
  return {
    samplingStrategy: isOrthogonal ? 'orthogonal' : 'cartesian',
    variants: planned,
    assetBriefs: briefs,
  };
}
