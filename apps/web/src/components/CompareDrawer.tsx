import type { ReviewVariantCard } from '@seedstudio/orchestrator/types';
import {
  formatTemplateLabel,
  formatVariantStatus,
  type ReviewLang,
} from '../i18n/reviewI18n';

export interface CompareDrawerProps {
  readonly variants: readonly ReviewVariantCard[];
  readonly compareIds: readonly string[];
  readonly lang?: ReviewLang | undefined;
  readonly onRemoveCompare: (variantId: string) => void;
  readonly onClose: () => void;
}

/** Side-by-side comparison gallery for pinned or top visible variants. */
export function CompareDrawer({
  variants,
  compareIds,
  lang = 'zh',
  onRemoveCompare,
  onClose,
}: CompareDrawerProps) {
  const zh = lang === 'zh';
  const pinned = compareIds
    .map((id) => variants.find((v) => v.variantId === id))
    .filter((v): v is ReviewVariantCard => Boolean(v));
  const items = pinned.length > 0 ? pinned : variants.slice(0, 3);

  return (
    <section className="rb-compare-panel" aria-label={zh ? '并排对比视图' : 'Side-by-side comparison'}>
      <div className="rb-compare-head">
        <div>
          <strong>{zh ? '并排视觉对比' : 'Side-by-Side Comparison'}</strong>
          <span className="rb-compare-hint">
            {pinned.length > 0
              ? zh
                ? `正在对比已固定的 ${pinned.length} 张素材`
                : `Comparing ${pinned.length} pinned variant(s)`
              : zh
                ? `自动展示前 ${items.length} 张素材（点击卡片右上角对比图标可自由固定）`
                : `Showing top ${items.length} visible variants (click Compare on cards to pin)`}
          </span>
        </div>
        <button type="button" className="rb-btn rb-btn-secondary rb-btn-sm" onClick={onClose}>
          {zh ? '关闭对比' : 'Close Compare'}
        </button>
      </div>

      {items.length === 0 ? (
        <p className="rb-empty-note">{zh ? '当前没有可对比的素材。' : 'No visible variants to compare.'}</p>
      ) : (
        <div className="rb-compare-grid">
          {items.map((card) => (
            <div key={card.variantId} className="rb-compare-item">
              <div className="rb-compare-item-head">
                <strong>{formatTemplateLabel(card.templateId, lang)}</strong>
                {pinned.some((p) => p.variantId === card.variantId) ? (
                  <button
                    type="button"
                    className="rb-link-btn"
                    onClick={() => onRemoveCompare(card.variantId)}
                  >
                    {zh ? '取消固定' : 'Unpin'}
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
                <div className="rb-compare-thumb rb-thumb-missing">
                  {zh ? '暂无渲染图' : 'No render'}
                </div>
              )}
              <div className="rb-compare-meta">
                <span>{card.ratio} · {card.locale.toUpperCase()}</span>
                <span>{formatVariantStatus(card.status, lang)}</span>
                <span>P0:{card.p0Count} P1:{card.p1Count}</span>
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
