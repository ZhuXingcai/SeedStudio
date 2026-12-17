import type { ReviewVariantCard, SafeZoneId } from '@seedstudio/orchestrator/types';
import { formatTemplateLabel, formatVariantStatus, type ReviewLang } from '../i18n/reviewI18n';
import { computeSafeAreaBands, formatSafeAreaLabel } from '../utils/reviewFilters';
import { CheckIcon, CloseIcon, LayersIcon } from './Icons';

export interface LightboxModalProps {
  readonly card: ReviewVariantCard;
  readonly lang: ReviewLang;
  readonly safeAreaMode: SafeZoneId;
  readonly index: number;
  readonly total: number;
  readonly busy: boolean;
  readonly onPrev: () => void;
  readonly onNext: () => void;
  readonly onKeep: (variantId: string) => void;
  readonly onReject: (variantId: string) => void;
  readonly onOpenCanvas: (variantId: string) => void;
  readonly onClose: () => void;
}

/** Full-resolution Lightbox preview modal with quick triage and layer refinement actions. */
export function LightboxModal({
  card,
  lang,
  safeAreaMode,
  index,
  total,
  busy,
  onPrev,
  onNext,
  onKeep,
  onReject,
  onOpenCanvas,
  onClose,
}: LightboxModalProps) {
  const zh = lang === 'zh';
  const bands = computeSafeAreaBands(card, safeAreaMode);
  const fullImgSrc = card.renderUrl ?? card.thumbnailUrl;

  return (
    <div
      className="rb-lightbox-backdrop"
      data-testid="lightbox-modal"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div className="rb-lightbox-shell" onClick={(e) => e.stopPropagation()}>
        <div className="rb-lightbox-header">
          <div className="rb-lightbox-title">
            <strong>{formatTemplateLabel(card.templateId, lang)}</strong>
            <span className="rb-pill-subtle">{card.ratio}</span>
            <span className="rb-pill-subtle">{card.locale.toUpperCase()}</span>
            <span className={`rb-variant-status is-${card.status}`}>
              {formatVariantStatus(card.status, lang)}
            </span>
            <span className="rb-lightbox-counter">
              {index + 1} / {total}
            </span>
          </div>
          <button
            type="button"
            data-testid="lightbox-close-btn"
            className="rb-btn rb-btn-ghost rb-btn-sm"
            onClick={onClose}
          >
            <CloseIcon />
            <span>{zh ? '关闭' : 'Close'}</span>
          </button>
        </div>

        <div className="rb-lightbox-stage">
          <button
            type="button"
            className="rb-lightbox-nav is-prev"
            disabled={index <= 0}
            aria-label={zh ? '上一张' : 'Previous'}
            onClick={onPrev}
          >
            ‹
          </button>

          <div className="rb-lightbox-frame">
            {fullImgSrc ? (
              <img src={fullImgSrc} alt={card.variantId} className="rb-lightbox-img" />
            ) : (
              <div className="rb-thumb-placeholder">{zh ? '暂无渲染图' : 'No preview'}</div>
            )}
            {safeAreaMode !== 'none' && bands.hasOcclusion ? (
              <div className="rb-safe-overlay">
                <div className="rb-safe-band rb-safe-top" style={{ height: `${bands.topPct}%` }} />
                <div className="rb-safe-band rb-safe-bottom" style={{ height: `${bands.bottomPct}%` }} />
                <div
                  className="rb-safe-inner-box"
                  style={{
                    top: `${bands.topPct}%`,
                    right: `${bands.rightPct}%`,
                    bottom: `${bands.bottomPct}%`,
                    left: `${bands.leftPct}%`,
                  }}
                />
                <span className="rb-safe-label">{formatSafeAreaLabel(safeAreaMode)}</span>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className="rb-lightbox-nav is-next"
            disabled={index >= total - 1}
            aria-label={zh ? '下一张' : 'Next'}
            onClick={onNext}
          >
            ›
          </button>
        </div>

        <div className="rb-lightbox-footer">
          <span className="rb-mono rb-muted-id">{card.variantId}</span>
          <div className="rb-lightbox-actions">
            <button
              type="button"
              className={`rb-btn rb-btn-keep ${card.status === 'kept' ? 'is-selected' : ''}`}
              disabled={busy}
              onClick={() => onKeep(card.variantId)}
            >
              <CheckIcon />
              <span>{zh ? '保留素材' : 'Keep'}</span>
            </button>
            <button
              type="button"
              className={`rb-btn rb-btn-reject ${card.status === 'rejected' ? 'is-selected' : ''}`}
              disabled={busy}
              onClick={() => onReject(card.variantId)}
            >
              <CloseIcon />
              <span>{zh ? '淘汰' : 'Reject'}</span>
            </button>
            <button
              type="button"
              className="rb-btn rb-btn-obsidian"
              disabled={busy}
              onClick={() => {
                onClose();
                onOpenCanvas(card.variantId);
              }}
            >
              <LayersIcon />
              <span>{zh ? '进入图层精修' : 'Refine Layers'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
