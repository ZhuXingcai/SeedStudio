import type { ReviewVariantCard, SafeZoneId } from '@seedstudio/orchestrator/types';
import { VariantCard } from './VariantCard';

export interface VariantGridProps {
  readonly variants: readonly ReviewVariantCard[];
  readonly totalInBatch: number;
  readonly safeAreaMode: SafeZoneId;
  readonly selectedIds: ReadonlySet<string>;
  readonly focusedVariantId: string | null;
  readonly compareIds: readonly string[];
  readonly busy?: boolean | undefined;
  readonly onFocusVariant: (variantId: string) => void;
  readonly onToggleSelect: (variantId: string) => void;
  readonly onToggleCompare: (variantId: string) => void;
  readonly onKeep: (variantId: string) => void;
  readonly onReject: (variantId: string) => void;
  readonly onOpenCanvas: (variantId: string) => void;
  readonly onResetFilters: () => void;
}

/** Responsive grid of variant review cards with empty-filter fallback state. */
export function VariantGrid({
  variants,
  totalInBatch,
  safeAreaMode,
  selectedIds,
  focusedVariantId,
  compareIds,
  busy = false,
  onFocusVariant,
  onToggleSelect,
  onToggleCompare,
  onKeep,
  onReject,
  onOpenCanvas,
  onResetFilters,
}: VariantGridProps) {
  return (
    <main className="rb-grid-wrap" data-testid="variant-grid">
      {variants.length === 0 ? (
        <div className="rb-empty-state">
          <p className="rb-empty-title">
            {totalInBatch === 0
              ? 'This batch has no rendered variants yet.'
              : 'No variants match the active filters.'}
          </p>
          {totalInBatch > 0 ? (
            <button
              type="button"
              className="rb-btn rb-btn-secondary"
              onClick={onResetFilters}
            >
              Clear Filters
            </button>
          ) : null}
        </div>
      ) : (
        <div className="rb-grid">
          {variants.map((card) => (
            <VariantCard
              key={card.variantId}
              card={card}
              safeAreaMode={safeAreaMode}
              selected={selectedIds.has(card.variantId)}
              focused={focusedVariantId === card.variantId}
              compared={compareIds.includes(card.variantId)}
              busy={busy}
              onFocus={onFocusVariant}
              onToggleSelect={onToggleSelect}
              onToggleCompare={onToggleCompare}
              onKeep={onKeep}
              onReject={onReject}
              onOpenCanvas={onOpenCanvas}
            />
          ))}
        </div>
      )}
    </main>
  );
}
