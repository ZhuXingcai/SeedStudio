import { AttributionModal } from './components/AttributionModal';
import { BulkActionBar } from './components/BulkActionBar';
import { CanvasModal } from './components/CanvasModal';
import { CompareDrawer } from './components/CompareDrawer';
import { CreateBatchModal } from './components/CreateBatchModal';
import { FilterPanel } from './components/FilterPanel';
import { HeaderBar } from './components/HeaderBar';
import { VariantGrid } from './components/VariantGrid';
import { useReviewBoardState } from './state/useReviewBoardState';

const EMPTY_FILTER_OPTIONS = {
  templates: [],
  scenes: [],
  angles: [],
  locales: [],
  ratios: [],
  slots: [],
} as const;

/** Root SeedStudio Batch Review Dashboard and On-Demand Single-Image Canvas application. */
export function App() {
  const state = useReviewBoardState();

  return (
    <div className="rb-app">
      <HeaderBar
        batch={state.batch}
        batches={state.batches}
        compareCount={state.compareIds.length}
        compareOpen={state.compareOpen}
        busyMessage={state.busyMessage}
        onSelectBatch={(batchId) => {
          void state.selectBatch(batchId);
        }}
        onToggleCompare={() => state.setCompareOpen((prev) => !prev)}
        onOpenCreateBatch={() => {
          void state.openCreateModal();
        }}
        onOpenAttribution={state.openAttributionModal}
      />

      {state.errorMessage ? (
        <div className="rb-error-banner" role="alert">
          <span>{state.errorMessage}</span>
          <button
            type="button"
            className="rb-btn rb-btn-sm rb-btn-secondary"
            onClick={() => state.setErrorMessage(null)}
          >
            Dismiss
          </button>
        </div>
      ) : null}

      <FilterPanel
        filters={state.filters}
        filterOptions={state.batch?.filterOptions ?? EMPTY_FILTER_OPTIONS}
        safeAreaMode={state.safeAreaMode}
        visibleCount={state.visibleVariants.length}
        totalCount={state.batch?.variants.length ?? 0}
        onChangeFilter={state.updateFilter}
        onResetFilters={state.resetFilters}
        onChangeSafeArea={state.setSafeAreaMode}
      />

      <BulkActionBar
        availableSlots={state.batch?.filterOptions.slots ?? []}
        selectedCount={state.selectedIds.size}
        visibleCount={state.visibleVariants.length}
        busy={Boolean(state.busyMessage)}
        onToggleSelectAll={state.toggleSelectAllVisible}
        onBulkKeep={() => {
          void state.bulkKeep();
        }}
        onBulkReject={() => {
          void state.bulkReject();
        }}
        onApplyRewrite={state.applyBulkRewrite}
      />

      {state.compareOpen ? (
        <CompareDrawer
          variants={state.visibleVariants}
          compareIds={state.compareIds}
          onRemoveCompare={state.toggleCompareVariant}
          onClose={() => state.setCompareOpen(false)}
        />
      ) : null}

      {state.loading && !state.batch ? (
        <div className="rb-empty-state">
          <p className="rb-empty-title">Loading batch review board…</p>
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
          onResetFilters={state.resetFilters}
        />
      )}

      {state.editingSession ? (
        <CanvasModal
          session={state.editingSession}
          activeSafeArea={state.safeAreaMode}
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
          onAnalyze={state.analyzeAttribution}
          onIterate={state.iterateWinner}
          onClose={state.closeAttributionModal}
        />
      ) : null}
    </div>
  );
}
