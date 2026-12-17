import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { FreeformDocument } from '@seedstudio/canvas-engine';
import type {
  ReviewBoardBatchPayload,
  ReviewDocumentResponse,
  ReviewSafeAreaInsets,
  ReviewVariantCard,
  SafeZoneId,
} from '@seedstudio/orchestrator/types';
import {
  DEFAULT_FILTER_STATE,
  computeSafeAreaBands,
  filterVariants,
  getVariantAuditBucket,
  nextSafeAreaMode,
  resolveCanvasImageSrc,
} from '../utils/reviewFilters';
import {
  buildCanvasSession,
  executeBulkRewrite,
  executeBulkTriage,
  executeVariantTriage,
  invalidateInflightTriage,
  recountBatchCounts,
  type BulkRewriteExecutionDeps,
  type BulkTriageExecutionDeps,
  type TriageExecutionDeps,
} from '../state/useReviewBoardState';
import { AttributionModal } from '../components/AttributionModal';
import { HeaderBar } from '../components/HeaderBar';
import { CreateBatchModal } from '../components/CreateBatchModal';
import { LightboxModal } from '../components/LightboxModal';
import { FilterPanel } from '../components/FilterPanel';
import { BulkActionBar, canSubmitBulkRewrite } from '../components/BulkActionBar';
import { VariantGrid } from '../components/VariantGrid';

function buildSafeAreaMap(
  ratio: ReviewVariantCard['ratio'],
): Record<SafeZoneId, ReviewSafeAreaInsets> {
  if (ratio === '9:16') {
    return {
      none: { top: 0, right: 0, bottom: 0, left: 0 },
      tiktok: { top: 150, right: 140, bottom: 380, left: 40 },
      'ig-reels': { top: 210, right: 130, bottom: 340, left: 40 },
      'yt-shorts': { top: 160, right: 140, bottom: 360, left: 40 },
    };
  }
  if (ratio === '4:5') {
    return {
      none: { top: 0, right: 0, bottom: 0, left: 0 },
      tiktok: { top: 80, right: 40, bottom: 150, left: 40 },
      'ig-reels': { top: 80, right: 40, bottom: 150, left: 40 },
      'yt-shorts': { top: 80, right: 40, bottom: 150, left: 40 },
    };
  }
  const zero = { top: 0, right: 0, bottom: 0, left: 0 };
  return { none: zero, tiktok: zero, 'ig-reels': zero, 'yt-shorts': zero };
}

function makeCard(overrides: Partial<ReviewVariantCard> = {}): ReviewVariantCard {
  const ratio = overrides.ratio ?? '1:1';
  return {
    variantId: 'var-1',
    batchId: 'batch-1',
    templateId: 'bold-hook-hero',
    ratio,
    locale: 'en',
    role: null,
    sequenceIndex: 0,
    status: 'ready',
    safeZone: 'none',
    factorTags: { sceneAssetId: 'scene-linen', hookAngle: 'benefit' },
    slotValues: { headline: 'Hydrate Fast', cta: 'Shop Now' },
    p0Count: 0,
    p1Count: 0,
    p2Count: 0,
    fontsFallback: false,
    issues: [],
    thumbnailUrl: '/api/variants/var-1/thumbnail?v=1',
    renderUrl: '/api/variants/var-1/render?v=1',
    safeAreaInsets: buildSafeAreaMap(ratio),
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

describe('reviewFilters utilities', () => {
  const sampleCards: ReviewVariantCard[] = [
    makeCard({
      variantId: 'v-en-1x1',
      templateId: 'bold-hook-hero',
      ratio: '1:1',
      locale: 'en',
      status: 'ready',
      factorTags: { sceneAssetId: 'scene-a', hookAngle: 'pain' },
    }),
    makeCard({
      variantId: 'v-de-9x16',
      templateId: 'us-vs-them',
      ratio: '9:16',
      locale: 'de',
      status: 'kept',
      p1Count: 1,
      factorTags: { sceneAssetId: 'scene-b', hookAngle: 'proof' },
    }),
    makeCard({
      variantId: 'v-ja-4x5-fail',
      templateId: 'price-anchor',
      ratio: '4:5',
      locale: 'ja',
      status: 'failed',
      p0Count: 2,
      fontsFallback: true,
      factorTags: { sceneAssetId: 'scene-a', hookAngle: 'urgency' },
      issues: [
        {
          variantId: 'v-ja-4x5-fail',
          ruleId: 'safe-area-violation',
          severity: 'P0',
          slotId: 'cta',
          message: 'CTA overlaps TikTok bottom occlusion band',
        },
      ],
    }),
  ];

  it('filters variants across template, scene, angle, locale, ratio, auditStatus, and decision', () => {
    expect(filterVariants(sampleCards, DEFAULT_FILTER_STATE)).toHaveLength(3);
    expect(
      filterVariants(sampleCards, { ...DEFAULT_FILTER_STATE, ratio: '9:16' }).map(
        (v) => v.variantId,
      ),
    ).toEqual(['v-de-9x16']);
    expect(
      filterVariants(sampleCards, { ...DEFAULT_FILTER_STATE, scene: 'scene-a', auditStatus: 'p0' }).map(
        (v) => v.variantId,
      ),
    ).toEqual(['v-ja-4x5-fail']);
    expect(
      filterVariants(sampleCards, { ...DEFAULT_FILTER_STATE, decision: 'kept', locale: 'de' }).map(
        (v) => v.variantId,
      ),
    ).toEqual(['v-de-9x16']);
    expect(
      filterVariants(sampleCards, { ...DEFAULT_FILTER_STATE, decision: 'rejected', locale: 'ko' }),
    ).toEqual([]);
  });

  it('classifies audit buckets accurately', () => {
    expect(getVariantAuditBucket(sampleCards[0]!)).toBe('pass');
    expect(getVariantAuditBucket(sampleCards[1]!)).toBe('p1');
    expect(getVariantAuditBucket(sampleCards[2]!)).toBe('p0');
  });

  it('computes exact safe-area percentage bands and cycles modes deterministically', () => {
    const tiktok916 = computeSafeAreaBands(sampleCards[1]!, 'tiktok');
    expect(tiktok916.hasOcclusion).toBe(true);
    expect(tiktok916.topPct).toBeCloseTo((150 / 1920) * 100, 4);
    expect(tiktok916.bottomPct).toBeCloseTo((380 / 1920) * 100, 4);
    expect(tiktok916.safeRect).toEqual({ x: 40, y: 150, width: 900, height: 1390 });

    const square = computeSafeAreaBands(sampleCards[0]!, 'tiktok');
    expect(square.hasOcclusion).toBe(false);
    expect(square.safeRect).toEqual({ x: 0, y: 0, width: 1080, height: 1080 });

    expect(nextSafeAreaMode('none')).toBe('tiktok');
    expect(nextSafeAreaMode('tiktok')).toBe('ig-reels');
    expect(nextSafeAreaMode('ig-reels')).toBe('yt-shorts');
    expect(nextSafeAreaMode('yt-shorts')).toBe('none');
  });

  it('resolves canvas image sources for data URIs, URLs, and asset handles', () => {
    expect(resolveCanvasImageSrc('data:image/png;base64,abc')).toBe('data:image/png;base64,abc');
    expect(resolveCanvasImageSrc('/api/assets/asset-1')).toBe('/api/assets/asset-1');
    expect(resolveCanvasImageSrc('asset-abc123')).toBe('/api/assets/asset-abc123');
  });
});

describe('Review Board SSR components & data-testid contracts', () => {
  it('renders HeaderBar, FilterPanel, BulkActionBar, and VariantGrid with required testids', () => {
    const card = makeCard({ variantId: 'var-916', ratio: '9:16', fontsFallback: true });
    const batch: ReviewBoardBatchPayload = {
      batchId: 'batch-ssr',
      mode: 'series',
      status: 'Reviewing',
      counts: { total: 1, queued: 0, running: 0, ready: 1, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: ['scene-linen'],
        angles: ['benefit'],
        locales: ['en'],
        ratios: ['9:16'],
        slots: ['headline', 'cta'],
      },
      variants: [card],
    };

    const html = renderToStaticMarkup(
      <div>
        <HeaderBar
          batch={batch}
          batches={[
            {
              batchId: 'batch-ssr',
              mode: 'series',
              status: 'Reviewing',
              createdAt: 1,
              updatedAt: 1,
            },
          ]}
          compareCount={0}
          compareOpen={false}
          busyMessage={null}
          onSelectBatch={() => undefined}
          onToggleCompare={() => undefined}
          onOpenCreateBatch={() => undefined}
          onOpenAttribution={() => undefined}
          lang="zh"
          onChangeLang={() => undefined}
        />
        <FilterPanel
          filters={DEFAULT_FILTER_STATE}
          filterOptions={batch.filterOptions}
          safeAreaMode="tiktok"
          visibleCount={1}
          totalCount={1}
          onChangeFilter={() => undefined}
          onResetFilters={() => undefined}
          onChangeSafeArea={() => undefined}
        />
        <BulkActionBar
          availableSlots={batch.filterOptions.slots}
          selectedCount={0}
          visibleCount={1}
          busy={false}
          onToggleSelectAll={() => undefined}
          onBulkKeep={() => undefined}
          onBulkReject={() => undefined}
          onApplyRewrite={async () => undefined}
        />
        <VariantGrid
          variants={[card]}
          totalInBatch={1}
          safeAreaMode="tiktok"
          selectedIds={new Set()}
          focusedVariantId="var-916"
          compareIds={[]}
          onFocusVariant={() => undefined}
          onToggleSelect={() => undefined}
          onToggleCompare={() => undefined}
          onKeep={() => undefined}
          onReject={() => undefined}
          onOpenCanvas={() => undefined}
          onResetFilters={() => undefined}
        />
      </div>,
    );

    expect(html).toContain('data-testid="review-board-header"');
    expect(html).toContain('data-testid="lang-toggle"');
    expect(html).toContain('data-testid="new-batch-btn"');
    expect(html).toContain('data-testid="attribution-btn"');

    const lightboxHtml = renderToStaticMarkup(
      <LightboxModal
        card={card}
        lang="zh"
        safeAreaMode="tiktok"
        index={0}
        total={1}
        busy={false}
        onPrev={() => undefined}
        onNext={() => undefined}
        onKeep={() => undefined}
        onReject={() => undefined}
        onOpenCanvas={() => undefined}
        onClose={() => undefined}
      />,
    );
    expect(lightboxHtml).toContain('data-testid="lightbox-modal"');
    expect(lightboxHtml).toContain('data-testid="lightbox-close-btn"');

    const modalHtml = renderToStaticMarkup(
      <CreateBatchModal
        templates={[
          {
            id: 'feature-callout',
            name: 'Feature Callout',
            mode: 'matrix',
            category: 'conversion',
            seriesRole: null,
            supportedRatios: ['1:1', '4:5', '9:16'],
            slotIds: ['headline', 'cta'],
          },
        ]}
        brandKits={[
          {
            brandId: 'bk-1',
            name: 'Lumina',
            primary: '#245a46',
            accent: '#d97706',
            defaultLocale: 'en',
            forbiddenWords: [],
            updatedAt: 1,
          },
        ]}
        subjects={[
          {
            subjectId: 'subj-1',
            name: 'Serum',
            cutoutAssetId: 'asset-1',
            cutoutUrl: '/api/assets/asset-1',
            lighting: null,
            updatedAt: 1,
          },
        ]}
        busy={false}
        onUploadSubject={async () => ({
          subjectId: 'subj-1',
          name: 'Serum',
          cutoutAssetId: 'asset-1',
          cutoutUrl: '/api/assets/asset-1',
          lighting: null,
        })}
        onSubmit={async () => undefined}
        onClose={() => undefined}
      />,
    );
    expect(modalHtml).toContain('data-testid="create-batch-modal"');
    expect(modalHtml).toContain('data-testid="create-subject-select"');
    expect(modalHtml).toContain('data-testid="create-brand-select"');
    expect(modalHtml).toContain('data-testid="create-render-mode-native"');
    expect(modalHtml).toContain('data-testid="create-auto-scenes-toggle"');
    expect(modalHtml).toContain('data-testid="create-subject-file-input"');
    expect(modalHtml).toContain('data-testid="create-scene-file-input"');
    expect(modalHtml).toContain('data-testid="create-batch-submit-btn"');

    const attrHtml = renderToStaticMarkup(
      <AttributionModal
        batch={batch}
        busy={false}
        onAnalyze={async () => ({
          batchId: batch.batchId,
          matchedRowCount: 0,
          unmatchedRows: [],
          variants: [],
          factorLift: [],
          recommendedWinnerVariantId: null,
          recommendedLockFactors: [],
          summary: '',
        })}
        onIterate={async () => undefined}
        onClose={() => undefined}
      />,
    );
    expect(attrHtml).toContain('data-testid="attribution-modal"');
    expect(attrHtml).toContain('data-testid="attribution-load-sample-btn"');
    expect(attrHtml).toContain('data-testid="attribution-analyze-btn"');
    expect(attrHtml).toContain('data-testid="attribution-iterate-btn"');
    expect(html).toContain('data-mode="series"');
    expect(html).toContain('data-testid="batch-status-badge"');
    expect(html).toContain('data-testid="batch-progress-counts"');
    expect(html).toContain('data-testid="export-zip-btn"');
    expect(html).toContain('data-testid="filter-locale"');
    expect(html).toContain('value="ko"');
    expect(html).toContain('value="rejected"');
    expect(html).toContain('data-testid="safe-area-toggle-tiktok"');
    expect(html).toContain('data-testid="variant-card-var-916"');
    expect(html).toContain('data-variant-id="var-916"');
    expect(html).toContain('data-testid="variant-safe-area-overlay"');
    expect(html).toContain('fontsFallback');
  });
});

describe('Review Board deep-link session, triage rollback & bulk-rewrite guards', () => {
  it('buildCanvasSession preserves variant safeZone & safeAreaInsets for deep-linked 9:16 cards', () => {
    const card916 = makeCard({
      variantId: 'var-deep-916',
      ratio: '9:16',
      safeZone: 'tiktok',
    });
    const docResponse: ReviewDocumentResponse = {
      variantId: 'var-deep-916',
      batchId: 'batch-1',
      ratio: '9:16',
      locale: 'en',
      documentV44: {
        documentVersion: 44,
        activeSlideId: 's1',
        slides: [],
      } as unknown as FreeformDocument,
    };

    const session = buildCanvasSession(docResponse, card916);
    expect(session.safeZone).toBe('tiktok');
    expect(session.safeAreaInsets.tiktok).toEqual({
      top: 150,
      right: 140,
      bottom: 380,
      left: 40,
    });

    const bands = computeSafeAreaBands(
      { ratio: session.ratio, safeAreaInsets: session.safeAreaInsets },
      session.safeZone,
    );
    expect(bands.hasOcclusion).toBe(true);
    expect(bands.safeRect).toEqual({ x: 40, y: 150, width: 900, height: 1390 });

    const fallbackSession = buildCanvasSession(docResponse, undefined);
    expect(fallbackSession.safeZone).toBe('none');
    expect(fallbackSession.safeAreaInsets.tiktok).toEqual({
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
    });
  });

  it('canSubmitBulkRewrite rejects empty submissions and allows slot or brandColor updates', () => {
    expect(canSubmitBulkRewrite('', '')).toBe(false);
    expect(canSubmitBulkRewrite('', '   ')).toBe(false);
    expect(canSubmitBulkRewrite('Shop Now', '')).toBe(true);
    expect(canSubmitBulkRewrite('', '#0f172a')).toBe(true);
  });
});

function createSeqAllocator() {
  let seq = 0;
  return () => {
    seq += 1;
    return seq;
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function assertCountInvariant(batch: ReviewBoardBatchPayload): void {
  const { total, queued, running, ready, failed, kept, rejected } = batch.counts;
  expect(queued + running + ready + failed + kept + rejected).toBe(total);
}

describe('recountBatchCounts & concurrent triage state invariants', () => {
  it('recountBatchCounts tallies all lifecycle statuses and derives total from variants.length', () => {
    const variants: ReviewVariantCard[] = [
      makeCard({ variantId: 'v-q', status: 'queued' }),
      makeCard({ variantId: 'v-run', status: 'running' }),
      makeCard({ variantId: 'v-rdy', status: 'ready' }),
      makeCard({ variantId: 'v-fail', status: 'failed' }),
      makeCard({ variantId: 'v-keep', status: 'kept' }),
      makeCard({ variantId: 'v-rej', status: 'rejected' }),
    ];
    expect(recountBatchCounts(variants)).toEqual({
      total: 6,
      queued: 1,
      running: 1,
      ready: 1,
      failed: 1,
      kept: 1,
      rejected: 1,
    });
    expect(recountBatchCounts([])).toEqual({
      total: 0,
      queued: 0,
      running: 0,
      ready: 0,
      failed: 0,
      kept: 0,
      rejected: 0,
    });
  });

  it('maintains count invariant on concurrent 500 rollback when another variant settles 200', async () => {
    let currentBatch: ReviewBoardBatchPayload | null = {
      batchId: 'batch-c500',
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 2, queued: 0, running: 0, ready: 2, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [
        makeCard({ variantId: 'v0', batchId: 'batch-c500', status: 'ready' }),
        makeCard({ variantId: 'v1', batchId: 'batch-c500', status: 'ready' }),
      ],
    };
    let lastError: string | null = null;
    const reqV0 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const reqV1 = createDeferred<{ readonly variantId: string; readonly status: string }>();

    const deps: TriageExecutionDeps = {
      allocateSeq: createSeqAllocator(),
      seqByVariant: new Map(),
      baselineByVariant: new Map(),
      getBatch: () => currentBatch,
      updateBatch: (updater) => {
        currentBatch = updater(currentBatch);
        if (currentBatch) assertCountInvariant(currentBatch);
      },
      setError: (msg) => {
        lastError = msg;
      },
      sendTriage: (variantId) => (variantId === 'v0' ? reqV0.promise : reqV1.promise),
      refetchBatch: async () => {
        throw new Error('unexpected refetch');
      },
    };

    const p0 = executeVariantTriage(deps, 'v0', 'kept');
    const p1 = executeVariantTriage(deps, 'v1', 'rejected');

    expect(currentBatch.counts).toEqual({
      total: 2,
      queued: 0,
      running: 0,
      ready: 0,
      failed: 0,
      kept: 1,
      rejected: 1,
    });

    reqV1.resolve({ variantId: 'v1', status: 'rejected' });
    await p1;
    expect(currentBatch.counts).toEqual({
      total: 2,
      queued: 0,
      running: 0,
      ready: 0,
      failed: 0,
      kept: 1,
      rejected: 1,
    });

    reqV0.reject(new Error('Simulated server 500'));
    await p0;

    expect(currentBatch.variants.map((v) => v.status)).toEqual(['ready', 'rejected']);
    expect(currentBatch.counts).toEqual({
      total: 2,
      queued: 0,
      running: 0,
      ready: 1,
      failed: 0,
      kept: 0,
      rejected: 1,
    });
    assertCountInvariant(currentBatch);
    expect(lastError).toBe('Simulated server 500');
  });

  it('derives counts from variants on out-of-order 200 settlements without stale clobbering', async () => {
    let currentBatch: ReviewBoardBatchPayload | null = {
      batchId: 'batch-ooo',
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 3, queued: 0, running: 0, ready: 3, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [
        makeCard({ variantId: 'v0', batchId: 'batch-ooo', status: 'ready' }),
        makeCard({ variantId: 'v1', batchId: 'batch-ooo', status: 'ready' }),
        makeCard({ variantId: 'v2', batchId: 'batch-ooo', status: 'ready' }),
      ],
    };
    const reqV0 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const reqV1 = createDeferred<{ readonly variantId: string; readonly status: string }>();

    const deps: TriageExecutionDeps = {
      allocateSeq: createSeqAllocator(),
      seqByVariant: new Map(),
      baselineByVariant: new Map(),
      getBatch: () => currentBatch,
      updateBatch: (updater) => {
        currentBatch = updater(currentBatch);
        if (currentBatch) assertCountInvariant(currentBatch);
      },
      setError: () => undefined,
      sendTriage: (variantId) => (variantId === 'v0' ? reqV0.promise : reqV1.promise),
      refetchBatch: async () => {
        throw new Error('unexpected refetch');
      },
    };

    const p0 = executeVariantTriage(deps, 'v0', 'kept');
    const p1 = executeVariantTriage(deps, 'v1', 'rejected');

    reqV1.resolve({ variantId: 'v1', status: 'rejected' });
    await p1;

    reqV0.resolve({ variantId: 'v0', status: 'kept' });
    await p0;

    expect(currentBatch.variants.map((v) => v.status)).toEqual(['kept', 'rejected', 'ready']);
    expect(currentBatch.counts).toEqual({
      total: 3,
      queued: 0,
      running: 0,
      ready: 1,
      failed: 0,
      kept: 1,
      rejected: 1,
    });
    assertCountInvariant(currentBatch);
  });

  it('ignores stale same-variant out-of-order 200 and 500 responses and rolls back to pre-flight baseline', async () => {
    let currentBatch: ReviewBoardBatchPayload | null = {
      batchId: 'batch-same',
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 1, queued: 0, running: 0, ready: 1, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [makeCard({ variantId: 'v0', batchId: 'batch-same', status: 'ready' })],
    };
    let lastError: string | null = null;
    const req1 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const req2 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    let callCount = 0;

    const deps: TriageExecutionDeps = {
      allocateSeq: createSeqAllocator(),
      seqByVariant: new Map(),
      baselineByVariant: new Map(),
      getBatch: () => currentBatch,
      updateBatch: (updater) => {
        currentBatch = updater(currentBatch);
        if (currentBatch) assertCountInvariant(currentBatch);
      },
      setError: (msg) => {
        lastError = msg;
      },
      sendTriage: () => {
        callCount += 1;
        return callCount === 1 ? req1.promise : req2.promise;
      },
      refetchBatch: async () => {
        throw new Error('unexpected refetch');
      },
    };

    const p1 = executeVariantTriage(deps, 'v0', 'kept');
    const p2 = executeVariantTriage(deps, 'v0', 'rejected');

    req2.resolve({ variantId: 'v0', status: 'rejected' });
    await p2;
    expect(currentBatch.variants[0]?.status).toBe('rejected');

    req1.resolve({ variantId: 'v0', status: 'kept' });
    await p1;
    expect(currentBatch.variants[0]?.status).toBe('rejected');
    expect(currentBatch.counts).toEqual({
      total: 1,
      queued: 0,
      running: 0,
      ready: 0,
      failed: 0,
      kept: 0,
      rejected: 1,
    });

    currentBatch = {
      ...currentBatch,
      counts: { total: 1, queued: 0, running: 0, ready: 1, failed: 0, kept: 0, rejected: 0 },
      variants: [makeCard({ variantId: 'v0', batchId: 'batch-same', status: 'ready' })],
    };
    const req3 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const req4 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    let secondBurstCall = 0;
    const burstDeps: TriageExecutionDeps = {
      ...deps,
      sendTriage: () => {
        secondBurstCall += 1;
        return secondBurstCall === 1 ? req3.promise : req4.promise;
      },
    };

    const p3 = executeVariantTriage(burstDeps, 'v0', 'kept');
    const p4 = executeVariantTriage(burstDeps, 'v0', 'rejected');
    req4.reject(new Error('Latest failed'));
    await p4;
    expect(currentBatch.variants[0]?.status).toBe('ready');
    expect(lastError).toBe('Latest failed');

    req3.reject(new Error('Stale failed'));
    await p3;
    expect(currentBatch.variants[0]?.status).toBe('ready');
    expect(lastError).toBe('Latest failed');
    assertCountInvariant(currentBatch);
  });

  it('partial executeBulkTriage preserves concurrent single-variant triage on non-targeted variants', async () => {
    const makeBatch = (batchId: string): ReviewBoardBatchPayload => ({
      batchId,
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 3, queued: 0, running: 0, ready: 3, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [
        makeCard({ variantId: 'v0', batchId, status: 'ready' }),
        makeCard({ variantId: 'v1', batchId, status: 'ready' }),
        makeCard({ variantId: 'v2', batchId, status: 'ready' }),
      ],
    });

    let currentBatch: ReviewBoardBatchPayload | null = makeBatch('batch-4b-inflight');
    const allocateSeq = createSeqAllocator();
    const seqByVariant = new Map<string, number>();
    const baselineByVariant = new Map<string, 'ready' | 'kept' | 'rejected' | 'queued' | 'running' | 'failed'>();
    const bulkReq1 = createDeferred<{ readonly variants: readonly ReviewVariantCard[] }>();
    const singleReq1 = createDeferred<{ readonly variantId: string; readonly status: string }>();

    const updateBatch = (
      updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null,
    ) => {
      currentBatch = updater(currentBatch);
      if (currentBatch) assertCountInvariant(currentBatch);
    };

    const singleDeps: TriageExecutionDeps = {
      allocateSeq,
      seqByVariant,
      baselineByVariant,
      getBatch: () => currentBatch,
      updateBatch,
      setError: () => undefined,
      sendTriage: () => singleReq1.promise,
      refetchBatch: async () => {
        throw new Error('unexpected refetch');
      },
    };
    const bulkDeps: BulkTriageExecutionDeps = {
      allocateSeq,
      seqByVariant,
      baselineByVariant,
      getBatch: () => currentBatch,
      updateBatch,
      setBusy: () => undefined,
      setError: () => undefined,
      sendBulkTriage: () => bulkReq1.promise,
    };

    const bulkP1 = executeBulkTriage(bulkDeps, ['v0'], 'kept');
    const singleP1 = executeVariantTriage(singleDeps, 'v1', 'rejected');

    expect(currentBatch.variants.map((v) => v.status)).toEqual(['ready', 'rejected', 'ready']);
    expect(baselineByVariant.get('v1')).toBe('ready');

    bulkReq1.resolve({
      variants: [
        makeCard({ variantId: 'v0', batchId: 'batch-4b-inflight', status: 'kept' }),
        makeCard({ variantId: 'v1', batchId: 'batch-4b-inflight', status: 'ready' }),
        makeCard({ variantId: 'v2', batchId: 'batch-4b-inflight', status: 'ready' }),
      ],
    });
    await bulkP1;

    expect(currentBatch.variants.map((v) => v.status)).toEqual(['kept', 'rejected', 'ready']);
    expect(baselineByVariant.get('v1')).toBe('ready');
    expect(currentBatch.counts).toEqual({
      total: 3,
      queued: 0,
      running: 0,
      ready: 1,
      failed: 0,
      kept: 1,
      rejected: 1,
    });

    singleReq1.resolve({ variantId: 'v1', status: 'rejected' });
    await singleP1;
    expect(baselineByVariant.size).toBe(0);
    expect(currentBatch.variants.map((v) => v.status)).toEqual(['kept', 'rejected', 'ready']);

    currentBatch = makeBatch('batch-4b-settled');
    const bulkReq2 = createDeferred<{ readonly variants: readonly ReviewVariantCard[] }>();
    const singleReq2 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const settledSingleDeps: TriageExecutionDeps = {
      ...singleDeps,
      sendTriage: () => singleReq2.promise,
    };
    const settledBulkDeps: BulkTriageExecutionDeps = {
      ...bulkDeps,
      sendBulkTriage: () => bulkReq2.promise,
    };

    const bulkP2 = executeBulkTriage(settledBulkDeps, ['v0'], 'kept');
    const singleP2 = executeVariantTriage(settledSingleDeps, 'v1', 'rejected');

    singleReq2.resolve({ variantId: 'v1', status: 'rejected' });
    await singleP2;

    bulkReq2.resolve({
      variants: [
        makeCard({ variantId: 'v0', batchId: 'batch-4b-settled', status: 'kept' }),
        makeCard({ variantId: 'v1', batchId: 'batch-4b-settled', status: 'ready' }),
        makeCard({ variantId: 'v2', batchId: 'batch-4b-settled', status: 'ready' }),
      ],
    });
    await bulkP2;

    expect(currentBatch.variants.map((v) => v.status)).toEqual(['kept', 'rejected', 'ready']);
    expect(baselineByVariant.size).toBe(0);
    assertCountInvariant(currentBatch);
  });

  it('executeBulkTriage 500 failure reconciles superseded single-variant optimistic status back to baseline', async () => {
    const makeTwoCardBatch = (batchId: string): ReviewBoardBatchPayload => ({
      batchId,
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 2, queued: 0, running: 0, ready: 2, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [
        makeCard({ variantId: 'v0', batchId, status: 'ready' }),
        makeCard({ variantId: 'v1', batchId, status: 'ready' }),
      ],
    });

    for (const settleOrder of ['single-then-bulk', 'bulk-then-single'] as const) {
      let currentBatch: ReviewBoardBatchPayload | null = makeTwoCardBatch(`batch-4c-${settleOrder}`);
      let lastError: string | null = null;
      const allocateSeq = createSeqAllocator();
      const seqByVariant = new Map<string, number>();
      const baselineByVariant = new Map<string, 'ready' | 'kept' | 'rejected' | 'queued' | 'running' | 'failed'>();
      const singleReq = createDeferred<{ readonly variantId: string; readonly status: string }>();
      const bulkReq = createDeferred<{ readonly variants: readonly ReviewVariantCard[] }>();

      const updateBatch = (
        updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null,
      ) => {
        currentBatch = updater(currentBatch);
        if (currentBatch) assertCountInvariant(currentBatch);
      };

      const singleDeps: TriageExecutionDeps = {
        allocateSeq,
        seqByVariant,
        baselineByVariant,
        getBatch: () => currentBatch,
        updateBatch,
        setError: (msg) => {
          lastError = msg;
        },
        sendTriage: () => singleReq.promise,
        refetchBatch: async () => {
          throw new Error('unexpected refetch');
        },
      };
      const bulkDeps: BulkTriageExecutionDeps = {
        allocateSeq,
        seqByVariant,
        baselineByVariant,
        getBatch: () => currentBatch,
        updateBatch,
        setBusy: () => undefined,
        setError: (msg) => {
          lastError = msg;
        },
        sendBulkTriage: () => bulkReq.promise,
      };

      const singleP = executeVariantTriage(singleDeps, 'v0', 'kept');
      expect(currentBatch.variants[0]?.status).toBe('kept');
      expect(baselineByVariant.get('v0')).toBe('ready');

      const bulkP = executeBulkTriage(bulkDeps, ['v0', 'v1'], 'rejected');

      if (settleOrder === 'single-then-bulk') {
        singleReq.reject(new Error('Single 500'));
        await singleP;
        expect(currentBatch.variants[0]?.status).toBe('kept');
        expect(baselineByVariant.get('v0')).toBe('ready');

        bulkReq.reject(new Error('Bulk 500'));
        await bulkP;
      } else {
        bulkReq.reject(new Error('Bulk 500'));
        await bulkP;
        expect(currentBatch.variants.map((v) => v.status)).toEqual(['ready', 'ready']);
        expect(baselineByVariant.size).toBe(0);

        singleReq.reject(new Error('Single 500'));
        await singleP;
      }

      expect(currentBatch.variants.map((v) => v.status)).toEqual(['ready', 'ready']);
      expect(currentBatch.counts).toEqual({
        total: 2,
        queued: 0,
        running: 0,
        ready: 2,
        failed: 0,
        kept: 0,
        rejected: 0,
      });
      expect(baselineByVariant.size).toBe(0);
      expect(lastError).toBe('Bulk 500');
      assertCountInvariant(currentBatch);
    }
  });

  it('prevents seq=1 aliasing across refresh invalidation while a triage request is in flight', async () => {
    const makeBatch = (): ReviewBoardBatchPayload => ({
      batchId: 'batch-refresh-alias',
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 1, queued: 0, running: 0, ready: 1, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [makeCard({ variantId: 'v0', batchId: 'batch-refresh-alias', status: 'ready' })],
    });

    let currentBatch: ReviewBoardBatchPayload | null = makeBatch();
    let lastError: string | null = null;
    const req1 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const req2 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    const req3 = createDeferred<{ readonly variantId: string; readonly status: string }>();
    let callCount = 0;

    const deps: TriageExecutionDeps = {
      allocateSeq: createSeqAllocator(),
      seqByVariant: new Map(),
      baselineByVariant: new Map(),
      getBatch: () => currentBatch,
      updateBatch: (updater) => {
        currentBatch = updater(currentBatch);
        if (currentBatch) assertCountInvariant(currentBatch);
      },
      setError: (msg) => {
        lastError = msg;
      },
      sendTriage: () => {
        callCount += 1;
        if (callCount === 1) return req1.promise;
        if (callCount === 2) return req2.promise;
        return req3.promise;
      },
      refetchBatch: async () => {
        throw new Error('unexpected refetch');
      },
    };

    const p1 = executeVariantTriage(deps, 'v0', 'kept');
    expect(deps.seqByVariant.get('v0')).toBe(1);

    invalidateInflightTriage(deps.seqByVariant, deps.baselineByVariant, deps.allocateSeq, ['v0']);
    currentBatch = makeBatch();
    expect(deps.seqByVariant.get('v0')).toBe(2);
    expect(deps.baselineByVariant.size).toBe(0);

    const p2 = executeVariantTriage(deps, 'v0', 'rejected');
    expect(deps.seqByVariant.get('v0')).toBe(3);

    req1.resolve({ variantId: 'v0', status: 'kept' });
    await p1;
    expect(currentBatch.variants[0]?.status).toBe('rejected');

    req2.resolve({ variantId: 'v0', status: 'rejected' });
    await p2;
    expect(currentBatch.variants[0]?.status).toBe('rejected');
    expect(deps.baselineByVariant.size).toBe(0);

    currentBatch = makeBatch();
    const p3 = executeVariantTriage(deps, 'v0', 'kept');
    const seqBeforeRefresh = deps.seqByVariant.get('v0');
    expect(seqBeforeRefresh).toBe(4);
    invalidateInflightTriage(deps.seqByVariant, deps.baselineByVariant, deps.allocateSeq, ['v0']);
    currentBatch = makeBatch();

    req3.reject(new Error('Stale pre-refresh 500'));
    await p3;
    expect(currentBatch.variants[0]?.status).toBe('ready');
    expect(lastError).toBeNull();
    assertCountInvariant(currentBatch);
  });

  it('Tier 5 hardening: disables VariantCard triage/canvas buttons while busy and preserves non-targeted triage across executeBulkRewrite', async () => {
    const card = makeCard({ variantId: 'var-busy', ratio: '1:1' });
    const busyHtml = renderToStaticMarkup(
      <VariantGrid
        variants={[card]}
        totalInBatch={1}
        safeAreaMode="none"
        selectedIds={new Set()}
        focusedVariantId="var-busy"
        compareIds={[]}
        busy={true}
        onFocusVariant={() => undefined}
        onToggleSelect={() => undefined}
        onToggleCompare={() => undefined}
        onKeep={() => undefined}
        onReject={() => undefined}
        onOpenCanvas={() => undefined}
        onResetFilters={() => undefined}
      />,
    );
    expect(busyHtml).toMatch(/data-testid="variant-decision-keep"[^>]*disabled=""/);
    expect(busyHtml).toMatch(/data-testid="variant-decision-reject"[^>]*disabled=""/);
    expect(busyHtml).toMatch(/data-testid="variant-open-canvas-btn"[^>]*disabled=""/);

    let currentBatch: ReviewBoardBatchPayload | null = {
      batchId: 'batch-rewrite-conc',
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 2, queued: 0, running: 0, ready: 2, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [
        makeCard({ variantId: 'v0', batchId: 'batch-rewrite-conc', status: 'ready' }),
        makeCard({ variantId: 'v1', batchId: 'batch-rewrite-conc', status: 'ready' }),
      ],
    };
    const allocateSeq = createSeqAllocator();
    const seqByVariant = new Map<string, number>();
    const baselineByVariant = new Map<string, 'ready' | 'kept' | 'rejected' | 'queued' | 'running' | 'failed'>();
    const rewriteDeferred = createDeferred<ReviewBoardBatchPayload>();
    const singleDeferred = createDeferred<{ readonly variantId: string; readonly status: string }>();

    const updateBatch = (
      updater: (current: ReviewBoardBatchPayload | null) => ReviewBoardBatchPayload | null,
    ) => {
      currentBatch = updater(currentBatch);
      if (currentBatch) assertCountInvariant(currentBatch);
    };

    const rewriteDeps: BulkRewriteExecutionDeps = {
      allocateSeq,
      seqByVariant,
      baselineByVariant,
      getBatch: () => currentBatch,
      updateBatch,
      setBusy: () => undefined,
      setError: () => undefined,
      runRewrite: () => rewriteDeferred.promise,
    };
    const singleDeps: TriageExecutionDeps = {
      allocateSeq,
      seqByVariant,
      baselineByVariant,
      getBatch: () => currentBatch,
      updateBatch,
      setError: () => undefined,
      sendTriage: () => singleDeferred.promise,
      refetchBatch: async () => {
        throw new Error('unexpected refetch');
      },
    };

    const rewriteP = executeBulkRewrite(rewriteDeps, ['v0'], 'Re-rendering 1 variant(s)...');
    const singleP = executeVariantTriage(singleDeps, 'v1', 'kept');
    singleDeferred.resolve({ variantId: 'v1', status: 'kept' });
    await singleP;
    expect(currentBatch.variants[1]?.status).toBe('kept');

    rewriteDeferred.resolve({
      ...currentBatch,
      variants: [
        makeCard({ variantId: 'v0', batchId: 'batch-rewrite-conc', status: 'ready', slotValues: { headline: 'Updated' } }),
        makeCard({ variantId: 'v1', batchId: 'batch-rewrite-conc', status: 'ready' }),
      ],
    });
    await rewriteP;

    expect(currentBatch.variants[0]?.slotValues.headline).toBe('Updated');
    expect(currentBatch.variants[1]?.status).toBe('kept');
    assertCountInvariant(currentBatch);
  });

  it('Tier 5 iteration 2: disables HeaderBar batch switcher while busy and scopes busyToken acquire/release across executeBulkRewrite and executeBulkTriage', async () => {
    const busyHeaderHtml = renderToStaticMarkup(
      <HeaderBar
        batch={null}
        batches={[
          { batchId: 'b-1', mode: 'matrix', status: 'Ready', createdAt: 1, updatedAt: 1 },
          { batchId: 'b-2', mode: 'matrix', status: 'Ready', createdAt: 2, updatedAt: 2 },
        ]}
        compareCount={0}
        compareOpen={false}
        busyMessage="Re-rendering 1 variant(s)..."
        onSelectBatch={() => undefined}
        onToggleCompare={() => undefined}
        onOpenCreateBatch={() => undefined}
      />,
    );
    expect(busyHeaderHtml).toMatch(/aria-label="Select batch"[^>]*disabled=""/);

    const idleHeaderHtml = renderToStaticMarkup(
      <HeaderBar
        batch={null}
        batches={[
          { batchId: 'b-1', mode: 'matrix', status: 'Ready', createdAt: 1, updatedAt: 1 },
        ]}
        compareCount={0}
        compareOpen={false}
        busyMessage={null}
        onSelectBatch={() => undefined}
        onToggleCompare={() => undefined}
        onOpenCreateBatch={() => undefined}
      />,
    );
    expect(idleHeaderHtml).not.toMatch(/aria-label="Select batch"[^>]*disabled=""/);

    let currentBatch: ReviewBoardBatchPayload | null = {
      batchId: 'batch-A',
      mode: 'matrix',
      status: 'Ready',
      counts: { total: 1, queued: 0, running: 0, ready: 1, failed: 0, kept: 0, rejected: 0 },
      filterOptions: {
        templates: ['bold-hook-hero'],
        scenes: [],
        angles: [],
        locales: ['en'],
        ratios: ['1:1'],
        slots: ['headline'],
      },
      variants: [makeCard({ variantId: 'a-v1', batchId: 'batch-A', status: 'ready' })],
    };
    let busyTokenCounter = 0;
    let busyMessageState: string | null = null;
    const acquireBusy = (msg: string) => {
      busyTokenCounter += 1;
      busyMessageState = msg;
      return busyTokenCounter;
    };
    const releaseBusy = (token: number) => {
      if (busyTokenCounter === token) {
        busyMessageState = null;
      }
    };

    const reqA = createDeferred<ReviewBoardBatchPayload>();
    const allocateSeq = createSeqAllocator();
    const rewriteDeps: BulkRewriteExecutionDeps = {
      allocateSeq,
      seqByVariant: new Map(),
      baselineByVariant: new Map(),
      getBatch: () => currentBatch,
      updateBatch: (updater) => {
        currentBatch = updater(currentBatch);
      },
      setBusy: () => undefined,
      acquireBusy,
      releaseBusy,
      setError: () => undefined,
      runRewrite: () => reqA.promise,
    };

    const pA = executeBulkRewrite(rewriteDeps, ['a-v1'], 'Batch A busy...');
    expect(busyMessageState).toBe('Batch A busy...');

    const tokenB = acquireBusy('Batch B busy...');
    expect(busyMessageState).toBe('Batch B busy...');

    reqA.resolve({
      ...currentBatch,
      variants: [makeCard({ variantId: 'a-v1', batchId: 'batch-A', status: 'ready' })],
    });
    await pA;

    expect(busyMessageState).toBe('Batch B busy...');
    releaseBusy(tokenB);
    expect(busyMessageState).toBeNull();
  });
});
