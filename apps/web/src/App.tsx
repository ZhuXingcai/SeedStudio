import { useState } from 'react';
import { AttributionModal } from './components/AttributionModal';
import { BulkActionBar } from './components/BulkActionBar';
import { CanvasModal } from './components/CanvasModal';
import { CompareDrawer } from './components/CompareDrawer';
import { CreateBatchModal } from './components/CreateBatchModal';
import { FilterPanel } from './components/FilterPanel';
import { HeaderBar } from './components/HeaderBar';
import { LightboxModal } from './components/LightboxModal';
import { VariantGrid } from './components/VariantGrid';
import { useReviewLang } from './i18n/reviewI18n';
import { useReviewBoardState } from './state/useReviewBoardState';

const EMPTY_FILTER_OPTIONS = {
  templates: [],
  scenes: [],
  angles: [],
  locales: [],
  ratios: [],
  slots: [],
} as const;

/** Root SeedStudio Creative Atelier Dashboard with bilingual UI, lightbox review, and lazy v44 canvas. */
export function App() {
  const { lang, setLang } = useReviewLang();
  const state = useReviewBoardState();
  const [previewVariantId, setPreviewVariantId] = useState<string | null>(null);
  const zh = lang === 'zh';

  const previewIndex = previewVariantId
    ? state.visibleVariants.findIndex((v) => v.variantId === previewVariantId)
    : -1;
  const previewCard = previewIndex >= 0 ? state.visibleVariants[previewIndex] ?? null : null;

  return (
    <div className="rb-app">
      <HeaderBar
        batch={state.batch}
        batches={state.batches}
        compareCount={state.compareIds.length}
        compareOpen={state.compareOpen}
        busyMessage={state.busyMessage}
        lang={lang}
        onChangeLang={setLang}
        onSelectBatch={(batchId) => {
          setPreviewVariantId(null);
          void state.selectBatch(batchId);
        }}
        onToggleCompare={() => state.setCompareOpen((prev) => !prev)}
        onOpenCreateBatch={() => {
          setPreviewVariantId(null);
          void state.openCreateModal();
        }}
        onOpenAttribution={() => {
          setPreviewVariantId(null);
          state.openAttributionModal();
        }}
      />

      <div className="rb-workspace">
        {state.errorMessage ? (
          <div className="rb-error-banner" role="alert">
            <span>{state.errorMessage}</span>
            <button
              type="button"
              className="rb-btn rb-btn-sm rb-btn-secondary"
              onClick={() => state.setErrorMessage(null)}
            >
              {zh ? '关闭提示' : 'Dismiss'}
            </button>
          </div>
        ) : null}

        <div className="rb-studio-dock">
          <FilterPanel
            filters={state.filters}
            filterOptions={state.batch?.filterOptions ?? EMPTY_FILTER_OPTIONS}
            safeAreaMode={state.safeAreaMode}
            visibleCount={state.visibleVariants.length}
            totalCount={state.batch?.variants.length ?? 0}
            lang={lang}
            onChangeFilter={state.updateFilter}
            onResetFilters={state.resetFilters}
            onChangeSafeArea={state.setSafeAreaMode}
          />

          <BulkActionBar
            availableSlots={state.batch?.filterOptions.slots ?? []}
            selectedCount={state.selectedIds.size}
            visibleCount={state.visibleVariants.length}
            busy={Boolean(state.busyMessage)}
            lang={lang}
            onToggleSelectAll={state.toggleSelectAllVisible}
            onBulkKeep={() => {
              void state.bulkKeep();
            }}
            onBulkReject={() => {
              void state.bulkReject();
            }}
            onApplyRewrite={state.applyBulkRewrite}
          />
        </div>

        {state.compareOpen ? (
          <CompareDrawer
            variants={state.visibleVariants}
            compareIds={state.compareIds}
            lang={lang}
            onRemoveCompare={state.toggleCompareVariant}
            onClose={() => state.setCompareOpen(false)}
          />
        ) : null}

        {state.loading && !state.batch ? (
          <div className="rb-empty-state">
            <p className="rb-empty-title">
              {zh ? '正在加载创意审图工作台…' : 'Loading Creative Review Studio…'}
            </p>
          </div>
        ) : (
          <VariantGrid
            variants={state.visibleVariants}
            totalInBatch={state.batch?.variants.length ?? 0}
            safeAreaMode={state.safeAreaMode}
            selectedIds={state.selectedIds}
            focusedVariantId={state.effectiveFocusedId}
            compareIds={state.compareIds}
            busy={Boolean(state.busyMessage)}
            lang={lang}
            onFocusVariant={state.setFocusedVariantId}
            onToggleSelect={state.toggleSelectVariant}
            onToggleCompare={state.toggleCompareVariant}
            onKeep={(variantId) => {
              void state.keepVariant(variantId);
            }}
            onReject={(variantId) => {
              void state.rejectVariant(variantId);
            }}
            onOpenCanvas={(variantId) => {
              void state.openCanvas(variantId);
            }}
            onPreviewVariant={(variantId) => setPreviewVariantId(variantId)}
            onResetFilters={state.resetFilters}
            onOpenCreateBatch={() => {
              void state.openCreateModal();
            }}
          />
        )}
      </div>

      {previewCard ? (
        <LightboxModal
          card={previewCard}
          lang={lang}
          safeAreaMode={state.safeAreaMode}
          index={previewIndex}
          total={state.visibleVariants.length}
          busy={Boolean(state.busyMessage)}
          onPrev={() => {
            const prev = state.visibleVariants[previewIndex - 1];
            if (prev) setPreviewVariantId(prev.variantId);
          }}
          onNext={() => {
            const next = state.visibleVariants[previewIndex + 1];
            if (next) setPreviewVariantId(next.variantId);
          }}
          onKeep={(variantId) => {
            void state.keepVariant(variantId);
          }}
          onReject={(variantId) => {
            void state.rejectVariant(variantId);
          }}
          onOpenCanvas={(variantId) => {
            void state.openCanvas(variantId);
          }}
          onClose={() => setPreviewVariantId(null)}
        />
      ) : null}

      {state.editingSession ? (
        <CanvasModal
          session={state.editingSession}
          activeSafeArea={state.safeAreaMode}
          lang={lang}
          onSave={state.saveCanvas}
          onCancel={state.cancelCanvas}
        />
      ) : null}

      {state.createModalOpen ? (
        <CreateBatchModal
          templates={state.templates}
          brandKits={state.brandKits}
          subjects={state.subjects}
          busy={Boolean(state.busyMessage)}
          lang={lang}
          onUploadSubject={state.uploadSubject}
          onSaveBrandKit={state.saveBrandKit}
          onSubmit={state.createBatch}
          onClose={state.closeCreateModal}
        />
      ) : null}

      {state.attributionModalOpen && state.batch ? (
        <AttributionModal
          batch={state.batch}
          busy={Boolean(state.busyMessage)}
          lang={lang}
          onAnalyze={state.analyzeAttribution}
          onIterate={state.iterateWinner}
          onClose={state.closeAttributionModal}
        />
      ) : null}
    </div>
  );
}
