import { randomUUID } from 'node:crypto';
import type { DiskObjectStore, StorageRepository } from '@seedstudio/storage';
import {
  normalizeFreeformDocument,
  reduceFreeformDocument,
  UNSAFE_OBJECT_KEYS,
  type FreeformAction,
  type FreeformDocument,
  type LocaleId,
  type RatioId,
} from '@seedstudio/template-dsl';
import { planBatchVariants } from './planners.js';
import {
  deleteVariantAuditSidecar,
  runBatchQueue,
  toProgressCountsDto,
  type BatchRuntimeConfig,
  type VariantOverrideConfig,
} from './queueWorker.js';
import {
  OrchestratorError,
  type IterateWinnerInput,
  type IterateWinnerResult,
  type MutateVariantsInput,
  type MutateVariantsResult,
  type PlanBatchInput,
} from './types.js';

export interface MutateBatchOptions {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly input: MutateVariantsInput;
  readonly renderDistDir?: string | undefined;
}

/**
 * Mutate selected variants via either batch slot/brandColor rewrite or
 * single-variant FreeformAction[] replay, then re-render and re-audit only targeted variants.
 */
export async function mutateBatchVariants(
  options: MutateBatchOptions,
): Promise<MutateVariantsResult> {
  const { repo, objectStore, input, renderDistDir } = options;
  const batch = repo.getBatch(input.batchId);
  if (!batch) {
    throw new OrchestratorError('NOT_FOUND', `Batch "${input.batchId}" not found`);
  }

  const hasActions = input.actions !== undefined && input.actions.length > 0;
  const hasSlotPatch = input.slotPatch !== undefined && Object.keys(input.slotPatch).length > 0;
  const hasBrandColor = input.brandColor !== undefined;
  if (hasActions && (hasSlotPatch || hasBrandColor)) {
    throw new OrchestratorError(
      'INVALID_INPUT',
      'Cannot combine FreeformAction[] actions with slotPatch or brandColor in a single mutation',
    );
  }

  if (input.slotPatch) {
    for (const key of Object.keys(input.slotPatch)) {
      if (UNSAFE_OBJECT_KEYS.has(key)) {
        throw new OrchestratorError('INVALID_INPUT', `Forbidden slotPatch key "${key}"`);
      }
    }
  }

  if (input.variantIds !== undefined && input.variantIds.length === 0) {
    throw new OrchestratorError('INVALID_INPUT', 'variantIds cannot be empty when provided');
  }

  const uniqueVariantIds =
    input.variantIds !== undefined ? [...new Set(input.variantIds)] : undefined;

  const allVariants = repo.listVariants(input.batchId);
  const targets =
    uniqueVariantIds !== undefined
      ? uniqueVariantIds.map((vid) => {
          const found = allVariants.find((v) => v.id === vid);
          if (!found) {
            throw new OrchestratorError(
              'NOT_FOUND',
              `Variant "${vid}" not found in batch "${input.batchId}"`,
            );
          }
          return found;
        })
      : allVariants.filter((v) => v.status !== 'running');

  if (targets.length === 0) {
    throw new OrchestratorError('INVALID_INPUT', 'No mutable variants matched in batch');
  }

  const mutatedIds: string[] = [];

  if (hasActions && input.actions) {
    if (targets.length !== 1) {
      throw new OrchestratorError(
        'INVALID_INPUT',
        'Single-variant FreeformAction[] mutation requires exactly 1 variantId',
      );
    }
    const target = targets[0];
    if (!target || !target.documentV44RelPath) {
      throw new OrchestratorError(
        'INVALID_STATE',
        `Variant "${target?.id ?? 'unknown'}" has no compiled v44 document yet`,
      );
    }
    let doc = await objectStore.readJson<FreeformDocument>(target.documentV44RelPath);
    for (const rawAction of input.actions) {
      doc = reduceFreeformDocument(doc, rawAction as unknown as FreeformAction);
    }
    const normalized = normalizeFreeformDocument(doc);
    if (!normalized) {
      throw new OrchestratorError(
        'INVALID_INPUT',
        `Resulting v44 document failed validation for variant "${target.id}"`,
      );
    }
    const written = await objectStore.putJson(
      'v44',
      [batch.id, `${target.id}.v${target.version + 1}.json`],
      normalized,
    );
    deleteVariantAuditSidecar(objectStore, batch.id, target.id);
    repo.prepareVariantMutation(target.id, {
      documentV44RelPath: written.relPath,
      jobPayload: { kind: 'v44_actions' },
    });
    mutatedIds.push(target.id);
  } else {
    if (input.brandColor !== undefined) {
      if (!/^#[0-9a-fA-F]{6}$/.test(input.brandColor.trim())) {
        throw new OrchestratorError(
          'INVALID_INPUT',
          `Invalid hex brandColor "${input.brandColor}"`,
        );
      }
      const normalizedColor = input.brandColor.trim().toLowerCase();
      const runtimeConfig = batch.config as unknown as BatchRuntimeConfig;
      const uniqueTargetCount = new Set(targets.map((t) => t.id)).size;
      const isStrictSubset =
        uniqueVariantIds !== undefined &&
        uniqueVariantIds.length > 0 &&
        uniqueTargetCount < allVariants.length;

      const nextItemOverrides: Record<string, VariantOverrideConfig> = {
        ...(runtimeConfig.itemOverridesByVariantId ?? {}),
      };

      if (isStrictSubset) {
        for (const target of targets) {
          nextItemOverrides[target.id] = {
            ...(nextItemOverrides[target.id] ?? {}),
            brandColorOverride: normalizedColor,
          };
        }
        repo.updateBatchStatus(batch.id, batch.status, {
          config: {
            ...batch.config,
            itemOverridesByVariantId: nextItemOverrides,
          },
        });
      } else {
        for (const key of Object.keys(nextItemOverrides)) {
          const existingOverride = nextItemOverrides[key];
          if (existingOverride && 'brandColorOverride' in existingOverride) {
            const { brandColorOverride: _removed, ...rest } = existingOverride;
            nextItemOverrides[key] = rest;
          }
        }
        repo.updateBatchStatus(batch.id, batch.status, {
          config: {
            ...batch.config,
            brandColorOverride: normalizedColor,
            itemOverridesByVariantId: nextItemOverrides,
          },
        });
      }
    }

    const slotPatch = input.slotPatch ?? {};
    for (const target of targets) {
      const nextSlots = {
        ...target.slotValues,
        ...slotPatch,
      };
      deleteVariantAuditSidecar(objectStore, batch.id, target.id);
      repo.prepareVariantMutation(target.id, {
        slotValues: nextSlots,
        jobPayload: { kind: 'slot_patch' },
      });
      mutatedIds.push(target.id);
    }
  }

  const queueResult = await runBatchQueue({
    repo,
    objectStore,
    batchId: batch.id,
    variantIdsFilter: mutatedIds,
    renderDistDir,
  });

  return {
    batchId: batch.id,
    status: queueResult.status,
    mutatedVariantIds: mutatedIds,
    counts: toProgressCountsDto(repo, batch.id),
  };
}

/** Persist an edited FreeformDocument (v44) from Review Board Canvas Modal and re-render. */
export async function saveVariantV44Document(params: {
  readonly repo: StorageRepository;
  readonly objectStore: DiskObjectStore;
  readonly variantId: string;
  readonly documentV44: unknown;
  readonly renderDistDir?: string | undefined;
}): Promise<{
  readonly variantId: string;
  readonly batchId: string;
  readonly status: string;
  readonly p0Count: number;
  readonly p1Count: number;
  readonly p2Count: number;
}> {
  const { repo, objectStore, variantId, documentV44, renderDistDir } = params;
  const variant = repo.getVariant(variantId);
  if (!variant) {
    throw new OrchestratorError('NOT_FOUND', `Variant "${variantId}" not found`);
  }

  const normalized = normalizeFreeformDocument(documentV44);
  if (!normalized) {
    throw new OrchestratorError('INVALID_INPUT', 'Provided documentV44 failed schema validation');
  }

  const written = await objectStore.putJson(
    'v44',
    [variant.batchId, `${variant.id}.v${variant.version + 1}.json`],
    normalized,
  );
  deleteVariantAuditSidecar(objectStore, variant.batchId, variant.id);
  repo.prepareVariantMutation(variant.id, {
    documentV44RelPath: written.relPath,
    jobPayload: { kind: 'v44_actions' },
  });

  await runBatchQueue({
    repo,
    objectStore,
    batchId: variant.batchId,
    variantIdsFilter: [variant.id],
    renderDistDir,
  });

  const updated = repo.getVariant(variant.id);
  if (!updated) {
    throw new OrchestratorError('NOT_FOUND', `Variant "${variantId}" missing after save`);
  }

  return {
    variantId: updated.id,
    batchId: updated.batchId,
    status: updated.status,
    p0Count: updated.p0Count,
    p1Count: updated.p1Count,
    p2Count: updated.p2Count,
  };
}

/**
 * Create a child Planned batch from a winning variant, locking specified attribution
 * factors (e.g. template, locale, ratio) and exploring adjacent variations.
 */
export function iterateFromWinner(params: {
  readonly repo: StorageRepository;
  readonly input: IterateWinnerInput;
}): IterateWinnerResult {
  const { repo, input } = params;
  const winner = repo.getVariant(input.variantId);
  if (!winner) {
    throw new OrchestratorError('NOT_FOUND', `Winning variant "${input.variantId}" not found`);
  }
  const parentBatch = repo.getBatch(winner.batchId);
  if (!parentBatch) {
    throw new OrchestratorError('NOT_FOUND', `Parent batch "${winner.batchId}" not found`);
  }

  const locked = new Set((input.lockFactors ?? []).map((f) => f.toLowerCase()));
  const lockTemplate = locked.has('template') || locked.has('templateid');
  const lockLocale = locked.has('locale');
  const lockRatio = locked.has('ratio');
  const lockAngle = locked.has('angle') || locked.has('hookangle');

  const templates = lockTemplate
    ? [winner.templateId]
    : input.templates && input.templates.length > 0
      ? input.templates
      : [winner.templateId, 'bold-hook-hero', 'price-anchor'].filter(
          (val, idx, arr) => arr.indexOf(val) === idx,
        );

  const locales: readonly LocaleId[] = lockLocale
    ? [winner.locale]
    : input.locales && input.locales.length > 0
      ? input.locales
      : [winner.locale];

  const ratios: readonly RatioId[] = lockRatio
    ? [winner.ratio]
    : input.ratios && input.ratios.length > 0
      ? input.ratios
      : (['1:1', '4:5', '9:16'] as const);

  const winnerAngle =
    typeof winner.factorTags.hookAngle === 'string' ? winner.factorTags.hookAngle : undefined;
  const angles = lockAngle
    ? winnerAngle
      ? [winnerAngle]
      : ['winner-angle']
    : input.angles && input.angles.length > 0
      ? input.angles
      : ['benefit-lead', 'social-proof', 'urgency-offer'];

  const slots: Record<string, string> = {};
  for (const [k, v] of Object.entries(winner.slotValues)) {
    if (typeof v === 'string') slots[k] = v;
  }

  const childBatchId = `batch-${randomUUID().slice(0, 12)}`;
  const childPlanInput: PlanBatchInput = {
    mode: parentBatch.mode,
    name: `Iterate from ${winner.id}`,
    ...(parentBatch.brandId !== null ? { brandId: parentBatch.brandId } : {}),
    ...(parentBatch.subjectId !== null ? { subjectId: parentBatch.subjectId } : {}),
    ...(parentBatch.mode === 'series' && winner.role
      ? { roles: [winner.role as NonNullable<PlanBatchInput['roles']>[number]] }
      : { templates }),
    ratios,
    locales,
    angles,
    slots,
    maxVariants: input.maxVariants ?? 12,
    parentBatchId: parentBatch.id,
  };

  const subjectRec = parentBatch.subjectId ? repo.getSubject(parentBatch.subjectId) : null;
  const planned = planBatchVariants(childBatchId, childPlanInput, repo, subjectRec?.title);

  repo.createBatch({
    id: childBatchId,
    parentBatchId: parentBatch.id,
    brandId: parentBatch.brandId,
    subjectId: parentBatch.subjectId,
    mode: parentBatch.mode,
    status: 'Planned',
    config: {
      ...parentBatch.config,
      iteratedFromVariantId: winner.id,
      lockedFactors: [...locked],
    },
    assetBriefs: planned.assetBriefs as unknown as readonly Record<string, unknown>[],
  });

  repo.createVariants(
    planned.variants.map((v) => ({
      id: v.id,
      batchId: childBatchId,
      templateId: v.templateId,
      ratio: v.ratio,
      locale: v.locale,
      role: v.role,
      sequenceIndex: v.sequenceIndex,
      factorTags: v.factorTags,
      slotValues: v.slotValues,
      assetRefs: {
        ...winner.assetRefs,
        ...v.assetRefs,
      },
      status: 'queued',
    })),
  );

  return {
    batchId: childBatchId,
    parentBatchId: parentBatch.id,
    winnerVariantId: winner.id,
    lockedFactors: [...locked],
    variantCount: planned.variants.length,
    variantIds: planned.variants.map((v) => v.id),
    assetBriefs: planned.assetBriefs,
  };
}
