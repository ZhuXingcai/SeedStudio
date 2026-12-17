import type { ReviewVariantCard } from '@seedstudio/orchestrator/types';

export interface CompareDrawerProps {
  readonly variants: readonly ReviewVariantCard[];
  readonly compareIds: readonly string[];
  readonly onRemoveCompare: (variantId: string) => void;
  readonly onClose: () => void;
}

/** Side-by-side comparison strip for pinned or top visible variants. */
export function CompareDrawer({
  variants,
  compareIds,
  onRemoveCompare,
  onClose,
}: CompareDrawerProps) {
  const pinned = compareIds
    .map((id) => variants.find((v) => v.variantId === id))
    .filter((v): v is ReviewVariantCard => Boolean(v));
  const items = pinned.length > 0 ? pinned : variants.slice(0, 3);

  return (
    <section className="rb-compare-panel" aria-label="Side-by-side comparison">
      <div className="rb-compare-head">
        <div>
          <strong>Side-by-Side Comparison</strong>
          <span className="rb-compare-hint">
            {pinned.length > 0
              ? `Comparing ${pinned.length} pinned variant(s)`
              : `Showing top ${items.length} visible variants (click Compare on cards to pin)`}
          </span>
        </div>
        <button type="button" className="rb-btn rb-btn-secondary" onClick={onClose}>
          Close Compare
        </button>
      </div>

      {items.length === 0 ? (
        <p className="rb-empty-note">No visible variants to compare.</p>
      ) : (
        <div className="rb-compare-grid">
          {items.map((card) => (
            <div key={card.variantId} className="rb-compare-item">
              <div className="rb-compare-item-head">
                <span className="rb-mono">{card.variantId}</span>
                {pinned.some((p) => p.variantId === card.variantId) ? (
                  <button
                    type="button"
                    className="rb-link-btn"
                    onClick={() => onRemoveCompare(card.variantId)}
                  >
                    Unpin
                  </button>
                ) : null}
              </div>
              {card.thumbnailUrl ? (
                <img
                  src={card.thumbnailUrl}
                  alt={card.variantId}
                  className="rb-compare-thumb"
                />
              ) : (
                <div className="rb-compare-thumb rb-thumb-missing">No render</div>
              )}
              <div className="rb-compare-meta">
                <span>{card.templateId}</span>
                <span>{card.ratio} · {card.locale}</span>
                <span>Status: {card.status}</span>
                <span>P0:{card.p0Count} P1:{card.p1Count} P2:{card.p2Count}</span>
              </div>
              <dl className="rb-compare-slots">
                {Object.entries(card.slotValues).slice(0, 4).map(([slotKey, slotVal]) => (
                  <div key={slotKey} className="rb-compare-slot-row">
                    <dt>{slotKey}</dt>
                    <dd>{slotVal}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
