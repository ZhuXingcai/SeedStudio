import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FreeformDocument } from '@seedstudio/canvas-engine';
import type {
  AnalyzeAttributionResult,
  BatchProgressCountsDto,
  LocaleId,
  RatioId,
  ReviewBatchListItem,
  ReviewBoardBatchPayload,
  ReviewBrandKitItemDto,
  ReviewBrandKitUpsertRequest,
  ReviewCreateBatchRequest,
  ReviewDocumentResponse,
  ReviewIterateBatchRequest,
  ReviewSafeAreaInsets,
  ReviewSubjectItemDto,
  ReviewSubjectUploadRequest,
  ReviewSubjectUploadResponse,
  ReviewTemplateOptionDto,
  ReviewVariantCard,
  SafeZoneId,
  VariantLifecycleStatus,
} from '@seedstudio/orchestrator/types';
import {
  analyzeBatchAttribution,
  createReviewBatch,
  fetchBatchList,
  fetchBatchPayload,
  fetchBrandKits,
  fetchSubjects,
  fetchTemplateOptions,
  fetchVariantDocument,
  iterateWinnerBatch,
  mutateBatchVariants,
  saveReviewBrandKit,
  saveVariantDocument,
  triageBulkVariants,
  triageSingleVariant,
  uploadReviewSubject,
} from '../api/reviewClient';
import {
  DEFAULT_FILTER_STATE,
  filterVariants,
  nextSafeAreaMode,
  type ReviewFilterState,
} from '../utils/reviewFilters';

export interface CanvasEditingSession {
  readonly variantId: string;
  readonly ratio: RatioId;
  readonly locale: LocaleId;
  readonly safeZone: SafeZoneId;
  readonly safeAreaInsets: Record<SafeZoneId, ReviewSafeAreaInsets>;
  readonly initialDocument: FreeformDocument;
}

export interface TriageExecutionDeps {
  readonly allocateSeq: () => number;
  readonly seqByVariant: Map<string, number>;
  readonly baselineByVariant: Map<string, VariantLifecycleStatus>;
  readonly getBatch: () => ReviewBoardBatchPayload | null;
  readonly updateBatch: (
    updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null,
  ) => void;
  readonly setError: (message: string | null) => void;
  readonly sendTriage: (
    variantId: string,
    decision: 'kept' | 'rejected',
  ) => Promise<{ readonly variantId: string; readonly status: string }>;
  readonly refetchBatch: (batchId: string) => Promise<ReviewBoardBatchPayload>;
}

export interface BulkTriageExecutionDeps {
  readonly allocateSeq: () => number;
  readonly seqByVariant: Map<string, number>;
  readonly baselineByVariant: Map<string, VariantLifecycleStatus>;
  readonly getBatch: () => ReviewBoardBatchPayload | null;
  readonly updateBatch: (
    updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null,
  ) => void;
  readonly setBusy: (message: string | null) => void;
  readonly acquireBusy?: ((message: string) => number) | undefined;
  readonly releaseBusy?: ((token: number) => void) | undefined;
  readonly setError: (message: string | null) => void;
  readonly sendBulkTriage: (
    batchId: string,
    request: { readonly variantIds: readonly string[]; readonly decision: 'kept' | 'rejected' },
  ) => Promise<{ readonly variants: readonly ReviewVariantCard[] }>;
}

/** Advance monotonic sequence IDs for all tracked or reloaded variants and clear in-flight baselines. */
export function invalidateInflightTriage(
  seqByVariant: Map<string, number>,
  baselineByVariant: Map<string, VariantLifecycleStatus>,
  allocateSeq: () => number,
  variantIds?: readonly string[],
): void {
  const keysToSupersede = new Set<string>(seqByVariant.keys());
  if (variantIds) {
    for (const id of variantIds) {
      keysToSupersede.add(id);
    }
  }
  for (const id of keysToSupersede) {
    seqByVariant.set(id, allocateSeq());
  }
  baselineByVariant.clear();
}

/** Recompute batch progress counts directly from the current variant list. */
export function recountBatchCounts(
  variants: readonly ReviewVariantCard[],
): BatchProgressCountsDto {
  let queued = 0;
  let running = 0;
  let ready = 0;
  let failed = 0;
  let kept = 0;
  let rejected = 0;
  for (const variant of variants) {
    if (variant.status === 'queued') queued += 1;
    else if (variant.status === 'running') running += 1;
    else if (variant.status === 'ready') ready += 1;
    else if (variant.status === 'failed') failed += 1;
    else if (variant.status === 'kept') kept += 1;
    else if (variant.status === 'rejected') rejected += 1;
  }
  return {
    total: variants.length,
    queued,
    running,
    ready,
    failed,
    kept,
    rejected,
  };
}

/** Apply a single variant status change and derive consistent progress counts from variants. */
export function applyVariantStatus(
  batch: ReviewBoardBatchPayload,
  variantId: string,
  status: VariantLifecycleStatus,
): ReviewBoardBatchPayload {
  if (!batch.variants.some((v) => v.variantId === variantId)) {
    return batch;
  }
  const nextVariants = batch.variants.map((v) =>
    v.variantId === variantId ? { ...v, status } : v,
  );
  return {
    ...batch,
    counts: recountBatchCounts(nextVariants),
    variants: nextVariants,
  };
}

/** Execute optimistic single-variant triage with monotonic per-variant sequence guards and count recomputation. */
export async function executeVariantTriage(
  deps: TriageExecutionDeps,
  variantId: string,
  decision: 'kept' | 'rejected',
): Promise<void> {
  const nextSeq = deps.allocateSeq();
  deps.seqByVariant.set(variantId, nextSeq);

  const initialBatch = deps.getBatch();
  const requestBatchId = initialBatch?.batchId ?? null;
  const currentCard = initialBatch?.variants.find((v) => v.variantId === variantId);
  if (!deps.baselineByVariant.has(variantId) && currentCard) {
    deps.baselineByVariant.set(variantId, currentCard.status);
  }

  deps.updateBatch((current) => {
    if (!current || (requestBatchId !== null && current.batchId !== requestBatchId)) {
      return current;
    }
    return applyVariantStatus(current, variantId, decision);
  });
  deps.setError(null);

  try {
    const result = await deps.sendTriage(variantId, decision);
    if (deps.seqByVariant.get(variantId) !== nextSeq) {
      return;
    }
    deps.baselineByVariant.delete(variantId);
    deps.updateBatch((current) => {
      if (!current || (requestBatchId !== null && current.batchId !== requestBatchId)) {
        return current;
      }
      return applyVariantStatus(
        current,
        result.variantId,
        result.status as VariantLifecycleStatus,
      );
    });
  } catch (error) {
    if (deps.seqByVariant.get(variantId) !== nextSeq) {
      return;
    }
    const baselineStatus = deps.baselineByVariant.get(variantId);
    deps.baselineByVariant.delete(variantId);
    if (baselineStatus !== undefined) {
      deps.updateBatch((current) => {
        if (!current || (requestBatchId !== null && current.batchId !== requestBatchId)) {
          return current;
        }
        return applyVariantStatus(current, variantId, baselineStatus);
      });
    } else {
      const latestBatch = deps.getBatch();
      if (latestBatch && (requestBatchId === null || latestBatch.batchId === requestBatchId)) {
        const refreshed = await deps.refetchBatch(latestBatch.batchId).catch(() => null);
        if (refreshed && deps.seqByVariant.get(variantId) === nextSeq) {
          deps.updateBatch((current) => {
            if (current && requestBatchId !== null && current.batchId !== requestBatchId) {
              return current;
            }
            return refreshed;
          });
        }
      }
    }
    deps.setError(error instanceof Error ? error.message : String(error));
  }
}

/** Execute bulk triage while preserving concurrent non-targeted updates and reconciling superseded failures. */
export async function executeBulkTriage(
  deps: BulkTriageExecutionDeps,
  targetIds: readonly string[],
  decision: 'kept' | 'rejected',
): Promise<void> {
  const activeBatch = deps.getBatch();
  if (!activeBatch || targetIds.length === 0) return;

  const requestBatchId = activeBatch.batchId;
  const bulkSeqs = new Map<string, number>();
  for (const id of targetIds) {
    const nextSeq = deps.allocateSeq();
    deps.seqByVariant.set(id, nextSeq);
    bulkSeqs.set(id, nextSeq);
  }

  const busyLabel = `Updating ${targetIds.length} variant(s) to ${decision === 'kept' ? 'Kept' : 'Rejected'}...`;
  const busyToken = deps.acquireBusy ? deps.acquireBusy(busyLabel) : null;
  if (busyToken === null) {
    deps.setBusy(busyLabel);
  }
  deps.setError(null);
  try {
    const result = await deps.sendBulkTriage(requestBatchId, {
      variantIds: targetIds,
      decision,
    });
    for (const id of targetIds) {
      if (deps.seqByVariant.get(id) === bulkSeqs.get(id)) {
        deps.baselineByVariant.delete(id);
      }
    }
    deps.updateBatch((current) => {
      if (!current || current.batchId !== requestBatchId) {
        return current;
      }
      const currentById = new Map(current.variants.map((v) => [v.variantId, v]));
      const nextVariants = result.variants.map((incoming) => {
        const expectedSeq = bulkSeqs.get(incoming.variantId);
        if (
          expectedSeq === undefined ||
          deps.seqByVariant.get(incoming.variantId) !== expectedSeq
        ) {
          return currentById.get(incoming.variantId) ?? incoming;
        }
        return incoming;
      });
      return {
        ...current,
        counts: recountBatchCounts(nextVariants),
        variants: nextVariants,
      };
    });
  } catch (error) {
    const rollbacks: Array<{ readonly variantId: string; readonly status: VariantLifecycleStatus }> =
      [];
    for (const id of targetIds) {
      if (deps.seqByVariant.get(id) === bulkSeqs.get(id) && deps.baselineByVariant.has(id)) {
        const baselineStatus = deps.baselineByVariant.get(id);
        deps.baselineByVariant.delete(id);
        if (baselineStatus !== undefined) {
          rollbacks.push({ variantId: id, status: baselineStatus });
        }
      }
    }
    if (rollbacks.length > 0) {
      deps.updateBatch((current) => {
        if (!current || current.batchId !== requestBatchId) {
          return current;
        }
        let next = current;
        for (const item of rollbacks) {
          next = applyVariantStatus(next, item.variantId, item.status);
        }
        return next;
      });
    }
    if (deps.getBatch()?.batchId === requestBatchId) {
      deps.setError(error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (busyToken !== null && deps.releaseBusy) {
      deps.releaseBusy(busyToken);
    } else {
      deps.setBusy(null);
    }
  }
}

export interface BulkRewriteExecutionDeps {
  readonly allocateSeq: () => number;
  readonly seqByVariant: Map<string, number>;
  readonly baselineByVariant: Map<string, VariantLifecycleStatus>;
  readonly getBatch: () => ReviewBoardBatchPayload | null;
  readonly updateBatch: (
    updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null,
  ) => void;
  readonly setBusy: (message: string | null) => void;
  readonly acquireBusy?: ((message: string) => number) | undefined;
  readonly releaseBusy?: ((token: number) => void) | undefined;
  readonly setError: (message: string | null) => void;
  readonly runRewrite: (
    batchId: string,
    targetIds: readonly string[],
  ) => Promise<ReviewBoardBatchPayload>;
}

/** Execute bulk slot/brand rewrite while preserving concurrent/non-targeted variant triage state. */
export async function executeBulkRewrite(
  deps: BulkRewriteExecutionDeps,
  targetIds: readonly string[],
  busyLabel: string,
): Promise<void> {
  const activeBatch = deps.getBatch();
  if (!activeBatch || targetIds.length === 0) return;

  const requestBatchId = activeBatch.batchId;
  const targetIdSet = new Set(targetIds);
  const rewriteSeqs = new Map<string, number>();
  for (const id of targetIds) {
    const nextSeq = deps.allocateSeq();
    deps.seqByVariant.set(id, nextSeq);
    rewriteSeqs.set(id, nextSeq);
  }

  const busyToken = deps.acquireBusy ? deps.acquireBusy(busyLabel) : null;
  if (busyToken === null) {
    deps.setBusy(busyLabel);
  }
  deps.setError(null);
  try {
    const updatedPayload = await deps.runRewrite(requestBatchId, targetIds);
    if (deps.getBatch()?.batchId !== requestBatchId) {
      return;
    }
    for (const id of targetIds) {
      if (deps.seqByVariant.get(id) === rewriteSeqs.get(id)) {
        deps.baselineByVariant.delete(id);
      }
    }
    deps.updateBatch((current) => {
      if (!current || current.batchId !== requestBatchId) {
        return current;
      }
      const currentById = new Map(current.variants.map((v) => [v.variantId, v]));
      const nextVariants = updatedPayload.variants.map((incoming) => {
        if (!targetIdSet.has(incoming.variantId)) {
          return currentById.get(incoming.variantId) ?? incoming;
        }
        const expectedSeq = rewriteSeqs.get(incoming.variantId);
        if (
          expectedSeq === undefined ||
          deps.seqByVariant.get(incoming.variantId) !== expectedSeq
        ) {
          return currentById.get(incoming.variantId) ?? incoming;
        }
        return incoming;
      });
      return {
        ...updatedPayload,
        counts: recountBatchCounts(nextVariants),
        variants: nextVariants,
      };
    });
  } catch (error) {
    if (deps.getBatch()?.batchId === requestBatchId) {
      deps.setError(error instanceof Error ? error.message : String(error));
    }
  } finally {
    if (busyToken !== null && deps.releaseBusy) {
      deps.releaseBusy(busyToken);
    } else {
      deps.setBusy(null);
    }
  }
}

export function buildCanvasSession(
  docResponse: ReviewDocumentResponse,
  targetCard?: ReviewVariantCard | null,
): CanvasEditingSession {
  const fallbackInsets: Record<SafeZoneId, ReviewSafeAreaInsets> = {
    none: { top: 0, right: 0, bottom: 0, left: 0 },
    tiktok: { top: 0, right: 0, bottom: 0, left: 0 },
    'ig-reels': { top: 0, right: 0, bottom: 0, left: 0 },
    'yt-shorts': { top: 0, right: 0, bottom: 0, left: 0 },
  };
  return {
    variantId: docResponse.variantId,
    ratio: docResponse.ratio,
    locale: docResponse.locale,
    safeZone: targetCard?.safeZone ?? 'none',
    safeAreaInsets: targetCard?.safeAreaInsets ?? fallbackInsets,
    initialDocument: docResponse.documentV44 as FreeformDocument,
  };
}

function readInitialUrlParams(): { batchId: string | null; variantId: string | null } {
  if (typeof window === 'undefined') {
    return { batchId: null, variantId: null };
  }
  const params = new URLSearchParams(window.location.search);
  const batchId = params.get('batchId')?.trim() || null;
  const variantId = params.get('variantId')?.trim() || null;
  return { batchId, variantId };
}

/** Central state hook for the SeedStudio Batch Review Dashboard and Canvas Modal. */
export function useReviewBoardState() {
  const initialParams = useMemo(() => readInitialUrlParams(), []);
  const deepLinkedVariantHandledRef = useRef(false);

  const [batches, setBatches] = useState<ReviewBatchListItem[]>([]);
  const [batch, setBatch] = useState<ReviewBoardBatchPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [filters, setFilters] = useState<ReviewFilterState>(DEFAULT_FILTER_STATE);
  const [safeAreaMode, setSafeAreaMode] = useState<SafeZoneId>('none');
  const [selectedIds, setSelectedIds] = useState<ReadonlySet<string>>(() => new Set());
  const [compareIds, setCompareIds] = useState<readonly string[]>([]);
  const [compareOpen, setCompareOpen] = useState<boolean>(false);
  const [focusedVariantId, setFocusedVariantId] = useState<string | null>(
    initialParams.variantId,
  );
  const [editingSession, setEditingSession] = useState<CanvasEditingSession | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState<boolean>(false);
  const [attributionModalOpen, setAttributionModalOpen] = useState<boolean>(false);
  const [templates, setTemplates] = useState<readonly ReviewTemplateOptionDto[]>([]);
  const [brandKits, setBrandKits] = useState<readonly ReviewBrandKitItemDto[]>([]);
  const [subjects, setSubjects] = useState<readonly ReviewSubjectItemDto[]>([]);
  const batchRef = useRef<ReviewBoardBatchPayload | null>(null);
  const nextSeqCounterRef = useRef(0);
  const loadSeqRef = useRef(0);
  const canvasOpenSeqRef = useRef(0);
  const canvasSaveSeqRef = useRef(0);
  const busyTokenRef = useRef(0);
  const busyRef = useRef(false);
  const triageSeqRef = useRef<Map<string, number>>(new Map());
  const inflightBaselineRef = useRef<Map<string, VariantLifecycleStatus>>(new Map());

  const setBusyState = useCallback((message: string | null) => {
    busyTokenRef.current += 1;
    busyRef.current = message !== null;
    setBusyMessage(message);
  }, []);

  const acquireBusy = useCallback((message: string): number => {
    const token = ++busyTokenRef.current;
    busyRef.current = true;
    setBusyMessage(message);
    return token;
  }, []);

  const releaseBusy = useCallback((token: number): void => {
    if (busyTokenRef.current === token) {
      busyRef.current = false;
      setBusyMessage(null);
    }
  }, []);

  const clearBusy = useCallback((): void => {
    busyTokenRef.current += 1;
    busyRef.current = false;
    setBusyMessage(null);
  }, []);

  const allocateSeq = useCallback(() => {
    nextSeqCounterRef.current += 1;
    return nextSeqCounterRef.current;
  }, []);

  const updateBatch = useCallback(
    (updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null) => {
      setBatch((current) => {
        const next = updater(current);
        if (next !== current) {
          batchRef.current = next;
        }
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    batchRef.current = batch;
  }, [batch]);

  const visibleVariants = useMemo<readonly ReviewVariantCard[]>(() => {
    if (!batch) return [];
    return filterVariants(batch.variants, filters);
  }, [batch, filters]);

  const effectiveFocusedId = useMemo<string | null>(() => {
    if (visibleVariants.length === 0) return null;
    if (
      focusedVariantId &&
      visibleVariants.some((variant) => variant.variantId === focusedVariantId)
    ) {
      return focusedVariantId;
    }
    return visibleVariants[0]?.variantId ?? null;
  }, [visibleVariants, focusedVariantId]);

  const loadBatch = useCallback(
    async (batchId?: string | null) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setErrorMessage(null);
      try {
        const [list, payload] = await Promise.all([
          fetchBatchList(),
          fetchBatchPayload(batchId),
        ]);
        if (loadSeqRef.current !== seq) {
          return null;
        }
        invalidateInflightTriage(
          triageSeqRef.current,
          inflightBaselineRef.current,
          allocateSeq,
          payload.variants.map((v) => v.variantId),
        );
        const syncedPayload: ReviewBoardBatchPayload = {
          ...payload,
          counts: recountBatchCounts(payload.variants),
        };
        setBatches(list);
        batchRef.current = syncedPayload;
        setBatch(syncedPayload);
        setSelectedIds(new Set());
        setCompareIds((prev) =>
          prev.filter((id) => syncedPayload.variants.some((v) => v.variantId === id)),
        );
        return syncedPayload;
      } catch (error) {
        if (loadSeqRef.current !== seq) {
          return null;
        }
        setErrorMessage(error instanceof Error ? error.message : String(error));
        return null;
      } finally {
        if (loadSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [allocateSeq],
  );

  const handleOpenCanvas = useCallback(
    async (variantId: string, cardOverride?: ReviewVariantCard) => {
      if (busyRef.current) return;
      const expectedBatchId = batchRef.current?.batchId ?? null;
      const openSeq = ++canvasOpenSeqRef.current;
      const targetCard =
        cardOverride ??
        batchRef.current?.variants.find((v) => v.variantId === variantId);
      const busyToken = acquireBusy(`Loading Canvas editor for ${variantId}...`);
      setErrorMessage(null);
      try {
        const docResponse = await fetchVariantDocument(variantId);
        if (
          canvasOpenSeqRef.current !== openSeq ||
          (expectedBatchId !== null && batchRef.current?.batchId !== expectedBatchId) ||
          (batchRef.current !== null && docResponse.batchId !== batchRef.current.batchId)
        ) {
          return;
        }
        canvasSaveSeqRef.current += 1;
        setEditingSession(buildCanvasSession(docResponse, targetCard));
      } catch (error) {
        if (
          canvasOpenSeqRef.current === openSeq &&
          (expectedBatchId === null || batchRef.current?.batchId === expectedBatchId)
        ) {
          setErrorMessage(error instanceof Error ? error.message : String(error));
        }
      } finally {
        releaseBusy(busyToken);
      }
    },
    [acquireBusy, releaseBusy],
  );

  useEffect(() => {
    let active = true;
    void (async () => {
      const loaded = await loadBatch(initialParams.batchId);
      if (!active || !loaded) return;
      const matchedCard = initialParams.variantId
        ? loaded.variants.find((v) => v.variantId === initialParams.variantId)
        : undefined;
      if (
        initialParams.variantId &&
        !deepLinkedVariantHandledRef.current &&
        matchedCard
      ) {
        deepLinkedVariantHandledRef.current = true;
        setFocusedVariantId(initialParams.variantId);
        await handleOpenCanvas(initialParams.variantId, matchedCard);
      }
    })();
    return () => {
      active = false;
    };
  }, [initialParams.batchId, initialParams.variantId, loadBatch, handleOpenCanvas]);

  const handleSelectBatch = useCallback(
    async (batchId: string) => {
      canvasOpenSeqRef.current += 1;
      canvasSaveSeqRef.current += 1;
      clearBusy();
      setEditingSession(null);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('batchId', batchId);
        url.searchParams.delete('variantId');
        window.history.replaceState(null, '', url.toString());
      }
      setFilters(DEFAULT_FILTER_STATE);
      await loadBatch(batchId);
    },
    [clearBusy, loadBatch],
  );

  const handleUpdateFilter = useCallback(
    <K extends keyof ReviewFilterState>(key: K, value: ReviewFilterState[K]) => {
      setFilters((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const handleResetFilters = useCallback(() => {
    setFilters(DEFAULT_FILTER_STATE);
  }, []);

  const handleToggleSelectVariant = useCallback((variantId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(variantId)) {
        next.delete(variantId);
      } else {
        next.add(variantId);
      }
      return next;
    });
  }, []);

  const handleToggleSelectAllVisible = useCallback(() => {
    setSelectedIds((prev) => {
      const allSelected =
        visibleVariants.length > 0 &&
        visibleVariants.every((variant) => prev.has(variant.variantId));
      if (allSelected) {
        return new Set();
      }
      return new Set(visibleVariants.map((variant) => variant.variantId));
    });
  }, [visibleVariants]);

  const handleTriageVariant = useCallback(
    async (variantId: string, decision: 'kept' | 'rejected') => {
      if (busyRef.current) return;
      await executeVariantTriage(
        {
          allocateSeq,
          seqByVariant: triageSeqRef.current,
          baselineByVariant: inflightBaselineRef.current,
          getBatch: () => batchRef.current,
          updateBatch,
          setError: setErrorMessage,
          sendTriage: triageSingleVariant,
          refetchBatch: fetchBatchPayload,
        },
        variantId,
        decision,
      );
    },
    [allocateSeq, updateBatch],
  );

  const handleBulkTriage = useCallback(
    async (decision: 'kept' | 'rejected') => {
      if (busyRef.current) return;
      const targetIds =
        selectedIds.size > 0
          ? Array.from(selectedIds)
          : visibleVariants.map((variant) => variant.variantId);
      await executeBulkTriage(
        {
          allocateSeq,
          seqByVariant: triageSeqRef.current,
          baselineByVariant: inflightBaselineRef.current,
          getBatch: () => batchRef.current,
          updateBatch,
          setBusy: setBusyState,
          acquireBusy,
          releaseBusy,
          setError: setErrorMessage,
          sendBulkTriage: triageBulkVariants,
        },
        targetIds,
        decision,
      );
    },
    [acquireBusy, allocateSeq, releaseBusy, selectedIds, setBusyState, updateBatch, visibleVariants],
  );

  const handleApplyBulkRewrite = useCallback(
    async (params: {
      readonly slotName: string;
      readonly slotValue: string;
      readonly brandColor: string;
    }) => {
      if (busyRef.current) return;
      const activeBatch = batchRef.current;
      if (!activeBatch) return;
      const targetIds =
        selectedIds.size > 0
          ? Array.from(selectedIds)
          : visibleVariants.map((variant) => variant.variantId);
      if (targetIds.length === 0) return;

      const trimmedColor = params.brandColor.trim();
      const hasSlotPatch = params.slotName.trim().length > 0 && params.slotValue.length > 0;
      if (!hasSlotPatch && trimmedColor.length === 0) return;

      await executeBulkRewrite(
        {
          allocateSeq,
          seqByVariant: triageSeqRef.current,
          baselineByVariant: inflightBaselineRef.current,
          getBatch: () => batchRef.current,
          updateBatch,
          setBusy: setBusyState,
          acquireBusy,
          releaseBusy,
          setError: setErrorMessage,
          runRewrite: (batchId, variantIds) =>
            mutateBatchVariants(batchId, {
              variantIds,
              ...(hasSlotPatch
                ? { slotPatch: { [params.slotName.trim()]: params.slotValue } }
                : {}),
              ...(trimmedColor.length > 0 ? { brandColor: trimmedColor } : {}),
            }),
        },
        targetIds,
        `Re-rendering ${targetIds.length} variant(s)...`,
      );
    },
    [acquireBusy, allocateSeq, releaseBusy, selectedIds, setBusyState, updateBatch, visibleVariants],
  );

  const handleSaveCanvas = useCallback(
    async (doc: FreeformDocument) => {
      if (!editingSession || busyRef.current) return;
      const targetId = editingSession.variantId;
      const expectedBatchId = batchRef.current?.batchId ?? null;
      const saveSeq = allocateSeq();
      const saveOpSeq = ++canvasSaveSeqRef.current;
      triageSeqRef.current.set(targetId, saveSeq);
      const busyToken = acquireBusy(`Saving & re-rendering ${targetId}...`);
      setErrorMessage(null);
      try {
        const saved = await saveVariantDocument(targetId, {
          documentV44: doc,
        });
        const refreshed = await fetchBatchPayload(saved.batchId);
        const batchMatches =
          expectedBatchId !== null
            ? batchRef.current?.batchId === expectedBatchId
            : batchRef.current === null || batchRef.current.batchId === saved.batchId;
        if (!batchMatches || canvasSaveSeqRef.current !== saveOpSeq) {
          return;
        }
        if (triageSeqRef.current.get(targetId) === saveSeq) {
          inflightBaselineRef.current.delete(targetId);
        }
        updateBatch((current) => {
          if (!current || current.batchId !== saved.batchId) {
            return current;
          }
          const currentById = new Map(current.variants.map((v) => [v.variantId, v]));
          const nextVariants = refreshed.variants.map((incoming) => {
            if (incoming.variantId !== targetId) {
              return currentById.get(incoming.variantId) ?? incoming;
            }
            if (triageSeqRef.current.get(targetId) !== saveSeq) {
              return currentById.get(targetId) ?? incoming;
            }
            return incoming;
          });
          return {
            ...refreshed,
            counts: recountBatchCounts(nextVariants),
            variants: nextVariants,
          };
        });
        setEditingSession((prev) => (prev?.variantId === targetId ? null : prev));
      } catch (error) {
        const batchMatches =
          expectedBatchId !== null
            ? batchRef.current?.batchId === expectedBatchId
            : batchRef.current === null;
        if (batchMatches && canvasSaveSeqRef.current === saveOpSeq) {
          setErrorMessage(error instanceof Error ? error.message : String(error));
        }
        throw error;
      } finally {
        releaseBusy(busyToken);
      }
    },
    [acquireBusy, allocateSeq, editingSession, releaseBusy, updateBatch],
  );

  const handleCancelCanvas = useCallback(() => {
    setEditingSession(null);
  }, []);

  const handleOpenCreateModal = useCallback(async () => {
    setErrorMessage(null);
    setCreateModalOpen(true);
    try {
      const [tplList, bkList, subList] = await Promise.all([
        templates.length === 0 ? fetchTemplateOptions() : Promise.resolve([...templates]),
        fetchBrandKits().catch(() => []),
        fetchSubjects().catch(() => []),
      ]);
      if (templates.length === 0) setTemplates(tplList);
      setBrandKits(bkList);
      setSubjects(subList);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }, [templates]);

  const handleCloseCreateModal = useCallback(() => {
    if (busyRef.current) return;
    setCreateModalOpen(false);
  }, []);

  const handleUploadSubject = useCallback(
    async (request: ReviewSubjectUploadRequest): Promise<ReviewSubjectUploadResponse> => {
      const uploaded = await uploadReviewSubject(request);
      const latestSubjects = await fetchSubjects().catch(() => null);
      if (latestSubjects) setSubjects(latestSubjects);
      return uploaded;
    },
    [],
  );

  const handleSaveBrandKit = useCallback(
    async (request: ReviewBrandKitUpsertRequest): Promise<ReviewBrandKitItemDto> => {
      const saved = await saveReviewBrandKit(request);
      const latest = await fetchBrandKits().catch(() => null);
      if (latest) setBrandKits(latest);
      return saved;
    },
    [],
  );

  const handleOpenAttributionModal = useCallback(() => {
    setErrorMessage(null);
    setAttributionModalOpen(true);
  }, []);

  const handleCloseAttributionModal = useCallback(() => {
    if (busyRef.current) return;
    setAttributionModalOpen(false);
  }, []);

  const handleAnalyzeAttribution = useCallback(
    async (csvText: string): Promise<AnalyzeAttributionResult> => {
      const activeBatch = batchRef.current;
      if (!activeBatch) {
        throw new Error('No active batch selected for attribution analysis');
      }
      return analyzeBatchAttribution(activeBatch.batchId, csvText);
    },
    [],
  );

  const handleIterateWinner = useCallback(
    async (request: ReviewIterateBatchRequest): Promise<void> => {
      const activeBatch = batchRef.current;
      if (!activeBatch || busyRef.current) return;
      const busyToken = acquireBusy(`Iterating winner ${request.variantId}...`);
      setErrorMessage(null);
      try {
        const childPayload = await iterateWinnerBatch(activeBatch.batchId, request);
        const list = await fetchBatchList().catch(() => []);
        invalidateInflightTriage(
          triageSeqRef.current,
          inflightBaselineRef.current,
          allocateSeq,
          childPayload.variants.map((v) => v.variantId),
        );
        const synced: ReviewBoardBatchPayload = {
          ...childPayload,
          counts: recountBatchCounts(childPayload.variants),
        };
        if (list.length > 0) setBatches(list);
        batchRef.current = synced;
        setBatch(synced);
        setFilters(DEFAULT_FILTER_STATE);
        setSelectedIds(new Set());
        setCompareIds([]);
        setFocusedVariantId(synced.variants[0]?.variantId ?? null);
        setAttributionModalOpen(false);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : String(error));
        throw error;
      } finally {
        releaseBusy(busyToken);
      }
    },
    [acquireBusy, allocateSeq, releaseBusy],
  );

  const handleCreateBatch = useCallback(
    async (request: ReviewCreateBatchRequest): Promise<void> => {
      if (busyRef.current) return;
      const busyToken = acquireBusy('Generating & auditing new batch...');
      setErrorMessage(null);
      try {
        const created = await createReviewBatch(request);
        const list = await fetchBatchList().catch(() => []);
        invalidateInflightTriage(
          triageSeqRef.current,
          inflightBaselineRef.current,
          allocateSeq,
          created.variants.map((v) => v.variantId),
        );
        const synced: ReviewBoardBatchPayload = {
          ...created,
          counts: recountBatchCounts(created.variants),
        };
        if (list.length > 0) {
          setBatches(list);
        }
        batchRef.current = synced;
        setBatch(synced);
        setFilters(DEFAULT_FILTER_STATE);
        setSelectedIds(new Set());
        setCompareIds([]);
        setFocusedVariantId(synced.variants[0]?.variantId ?? null);
        setCreateModalOpen(false);
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : String(error));
        throw error;
      } finally {
        releaseBusy(busyToken);
      }
    },
    [acquireBusy, allocateSeq, releaseBusy],
  );

  const handleToggleCompareVariant = useCallback((variantId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(variantId)) {
        return prev.filter((id) => id !== variantId);
      }
      if (prev.length >= 4) {
        return [...prev.slice(1), variantId];
      }
      return [...prev, variantId];
    });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (editingSession !== null || createModalOpen || attributionModalOpen) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const activeEl = document.activeElement;
      if (activeEl instanceof HTMLElement) {
        const tag = activeEl.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          activeEl.isContentEditable
        ) {
          return;
        }
      }

      const lower = event.key.toLowerCase();
      if (lower === 's') {
        event.preventDefault();
        setSafeAreaMode((prev) => nextSafeAreaMode(prev));
        return;
      }

      if (visibleVariants.length === 0) return;
      const currentIdx = effectiveFocusedId
        ? visibleVariants.findIndex((v) => v.variantId === effectiveFocusedId)
        : 0;
      const safeIdx = currentIdx >= 0 ? currentIdx : 0;

      if (event.key === 'ArrowRight' || lower === 'j') {
        event.preventDefault();
        const nextIdx = Math.min(visibleVariants.length - 1, safeIdx + 1);
        const nextVariant = visibleVariants[nextIdx];
        if (nextVariant) setFocusedVariantId(nextVariant.variantId);
        return;
      }

      if (event.key === 'ArrowLeft' || lower === 'k') {
        event.preventDefault();
        const prevIdx = Math.max(0, safeIdx - 1);
        const prevVariant = visibleVariants[prevIdx];
        if (prevVariant) setFocusedVariantId(prevVariant.variantId);
        return;
      }

      const focused = visibleVariants[safeIdx];
      if (!focused) return;

      if (event.key === '1' || lower === 'a') {
        event.preventDefault();
        if (busyRef.current || busyMessage !== null) return;
        void handleTriageVariant(focused.variantId, 'kept');
        return;
      }

      if (event.key === '2' || lower === 'x') {
        event.preventDefault();
        if (busyRef.current || busyMessage !== null) return;
        void handleTriageVariant(focused.variantId, 'rejected');
        return;
      }

      if (lower === 'e') {
        event.preventDefault();
        if (busyRef.current || busyMessage !== null) return;
        void handleOpenCanvas(focused.variantId);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [
    attributionModalOpen,
    busyMessage,
    createModalOpen,
    editingSession,
    visibleVariants,
    effectiveFocusedId,
    handleTriageVariant,
    handleOpenCanvas,
  ]);

  return {
    batches,
    batch,
    loading,
    busyMessage,
    errorMessage,
    filters,
    safeAreaMode,
    selectedIds,
    compareIds,
    compareOpen,
    visibleVariants,
    effectiveFocusedId,
    editingSession,
    createModalOpen,
    attributionModalOpen,
    templates,
    brandKits,
    subjects,
    setSafeAreaMode,
    setFocusedVariantId,
    setCompareOpen,
    setErrorMessage,
    reloadBatch: () => loadBatch(batchRef.current?.batchId ?? batch?.batchId),
    selectBatch: handleSelectBatch,
    updateFilter: handleUpdateFilter,
    resetFilters: handleResetFilters,
    toggleSelectVariant: handleToggleSelectVariant,
    toggleSelectAllVisible: handleToggleSelectAllVisible,
    keepVariant: (variantId: string) => handleTriageVariant(variantId, 'kept'),
    rejectVariant: (variantId: string) => handleTriageVariant(variantId, 'rejected'),
    bulkKeep: () => handleBulkTriage('kept'),
    bulkReject: () => handleBulkTriage('rejected'),
    applyBulkRewrite: handleApplyBulkRewrite,
    openCanvas: (variantId: string) => handleOpenCanvas(variantId),
    saveCanvas: handleSaveCanvas,
    cancelCanvas: handleCancelCanvas,
    openCreateModal: handleOpenCreateModal,
    closeCreateModal: handleCloseCreateModal,
    uploadSubject: handleUploadSubject,
    saveBrandKit: handleSaveBrandKit,
    createBatch: handleCreateBatch,
    openAttributionModal: handleOpenAttributionModal,
    closeAttributionModal: handleCloseAttributionModal,
    analyzeAttribution: handleAnalyzeAttribution,
    iterateWinner: handleIterateWinner,
    toggleCompareVariant: handleToggleCompareVariant,
  };
}
