import { useState } from 'react';
import type { ReviewVariantCard, SafeZoneId } from '@seedstudio/orchestrator/types';
import {
  formatTemplateLabel,
  formatVariantStatus,
  type ReviewLang,
} from '../i18n/reviewI18n';
import {
  computeSafeAreaBands,
  formatFactorTags,
  formatSafeAreaLabel,
  getVariantAuditBucket,
} from '../utils/reviewFilters';
import { CheckIcon, CloseIcon, CompareIcon, LayersIcon } from './Icons';

export interface VariantCardProps {
  readonly card: ReviewVariantCard;
  readonly safeAreaMode: SafeZoneId;
  readonly selected: boolean;
  readonly focused: boolean;
  readonly compared: boolean;
  readonly busy?: boolean | undefined;
  readonly lang?: ReviewLang | undefined;
  readonly onFocus: (variantId: string) => void;
  readonly onToggleSelect: (variantId: string) => void;
  readonly onToggleCompare: (variantId: string) => void;
  readonly onKeep: (variantId: string) => void;
  readonly onReject: (variantId: string) => void;
  readonly onOpenCanvas: (variantId: string) => void;
  readonly onPreview?: ((variantId: string) => void) | undefined;
}

const ASPECT_RATIO_CSS: Record<ReviewVariantCard['ratio'], string> = {
  '1:1': '1 / 1',
  '4:5': '4 / 5',
  '9:16': '9 / 16',
  '16:9': '16 / 9',
};

/** Gallery-first creative card displaying large artwork mat, safe-area overlay, audit health, and triage controls. */
export function VariantCard({
  card,
  safeAreaMode,
  selected,
  focused,
  compared,
  busy = false,
  lang = 'zh',
  onFocus,
  onToggleSelect,
  onToggleCompare,
  onKeep,
  onReject,
  onOpenCanvas,
  onPreview,
}: VariantCardProps) {
  const zh = lang === 'zh';
  const [issuesOpen, setIssuesOpen] = useState(false);
  const auditBucket = getVariantAuditBucket(card);
  const factorTags = formatFactorTags(card);
  const bands = computeSafeAreaBands(card, safeAreaMode);
  const displayName = formatTemplateLabel(card.templateId, lang);

  const cardClasses = [
    'rb-card',
    focused ? 'is-focused' : '',
    selected ? 'is-selected' : '',
    card.status === 'kept'
      ? 'is-kept'
      : card.status === 'rejected'
        ? 'is-rejected'
        : card.status === 'failed'
          ? 'is-failed'
          : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div data-testid={`variant-card-${card.variantId}`} className="rb-card-slot">
      <article
        data-testid="variant-card"
        data-variant-id={card.variantId}
        className={cardClasses}
        onClick={() => onFocus(card.variantId)}
      >
        <div
          className="rb-thumb-stage"
          onClick={(event) => {
            if (onPreview && card.thumbnailUrl) {
              event.stopPropagation();
              onFocus(card.variantId);
              onPreview(card.variantId);
            }
          }}
        >
          <div className="rb-card-floating-top" onClick={(event) => event.stopPropagation()}>
            <label className="rb-checkbox-pill">
              <input
                type="checkbox"
                checked={selected}
                aria-label={`Select ${card.variantId}`}
                onChange={() => onToggleSelect(card.variantId)}
              />
              <span>{card.ratio}</span>
            </label>

            <div className="rb-card-top-right">
              <button
                type="button"
                className={`rb-icon-chip ${compared ? 'is-active' : ''}`}
                title={zh ? '加入并排对比' : 'Toggle side-by-side compare'}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleCompare(card.variantId);
                }}
              >
                <CompareIcon />
              </button>
              <span className={`rb-variant-status is-${card.status}`}>
                {formatVariantStatus(card.status, lang)}
              </span>
            </div>
          </div>

          <div
            className="rb-thumb-frame"
            style={{ aspectRatio: ASPECT_RATIO_CSS[card.ratio] }}
          >
            {card.thumbnailUrl ? (
              <img
                key={card.thumbnailUrl}
                data-testid="variant-thumbnail"
                src={card.thumbnailUrl}
                alt={`${displayName} ${card.ratio} ${card.locale}`}
                className="rb-thumb-img"
              />
            ) : (
              <div data-testid="variant-thumbnail" className="rb-thumb-placeholder">
                <span>{zh ? `暂无预览 (${card.status})` : `No preview (${card.status})`}</span>
              </div>
            )}

            {safeAreaMode !== 'none' ? (
              <div data-testid="variant-safe-area-overlay" className="rb-safe-overlay">
                {bands.hasOcclusion ? (
                  <>
                    <div
                      className="rb-safe-band rb-safe-top"
                      style={{ height: `${bands.topPct}%` }}
                    />
                    <div
                      className="rb-safe-band rb-safe-bottom"
                      style={{ height: `${bands.bottomPct}%` }}
                    />
                    <div
                      className="rb-safe-band rb-safe-left"
                      style={{
                        top: `${bands.topPct}%`,
                        bottom: `${bands.bottomPct}%`,
                        width: `${bands.leftPct}%`,
                      }}
                    />
                    <div
                      className="rb-safe-band rb-safe-right"
                      style={{
                        top: `${bands.topPct}%`,
                        bottom: `${bands.bottomPct}%`,
                        width: `${bands.rightPct}%`,
                      }}
                    />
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
                  </>
                ) : (
                  <div className="rb-safe-no-occlusion">
                    <span className="rb-safe-label">
                      {formatSafeAreaLabel(safeAreaMode)} · {zh ? '无遮挡' : 'No occlusion'} ({card.ratio})
                    </span>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          {onPreview && card.thumbnailUrl ? (
            <span className="rb-preview-hover-pill">
              {zh ? '点击查看大图' : 'Click to inspect'}
            </span>
          ) : null}
        </div>

        <div className="rb-card-body">
          <div className="rb-card-heading-row">
            <h3 className="rb-card-title" title={card.variantId}>
              {displayName}
            </h3>
            <span className="rb-locale-badge">{card.locale.toUpperCase()}</span>
          </div>

          <div data-testid="variant-factor-tags" className="rb-factor-tags">
            {factorTags.map((tag) => (
              <span key={tag} className="rb-tag-pill">
                {tag}
              </span>
            ))}
          </div>

          <div data-testid="variant-audit-badges" className="rb-audit-badges">
            <span className={`rb-audit-pill is-${auditBucket}`}>
              {auditBucket === 'pass'
                ? zh
                  ? '体检通过'
                  : 'PASS'
                : auditBucket === 'p1'
                  ? zh
                    ? '合规提醒'
                    : 'P1 WARN'
                  : zh
                    ? '阻断异常'
                    : 'P0 FAIL'}
            </span>
            <span className="rb-audit-count">
              P0:{card.p0Count} · P1:{card.p1Count} · P2:{card.p2Count}
            </span>
            {card.fontsFallback ? (
              <span className="rb-font-fallback-pill">fontsFallback</span>
            ) : null}
            {card.issues.length > 0 ? (
              <button
                type="button"
                className="rb-link-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  setIssuesOpen((prev) => !prev);
                }}
              >
                {issuesOpen
                  ? zh
                    ? '收起'
                    : 'Hide'
                  : zh
                    ? `${card.issues.length} 条详情`
                    : `${card.issues.length} issue(s)`}
              </button>
            ) : null}
          </div>

          {issuesOpen && card.issues.length > 0 ? (
            <ul className="rb-issue-list">
              {card.issues.map((issue, idx) => (
                <li
                  key={`${issue.ruleId}-${issue.slotId ?? 'global'}-${idx}`}
                  className={`rb-issue-item is-${issue.severity.toLowerCase()}`}
                >
                  <strong>[{issue.severity}]</strong> {issue.ruleId}
                  {issue.slotId ? ` (${issue.slotId})` : ''}: {issue.message}
                </li>
              ))}
            </ul>
          ) : null}

          <div className="rb-card-actions" onClick={(event) => event.stopPropagation()}>
            <button
              type="button"
              data-testid="variant-decision-keep"
              className={`rb-btn rb-btn-sm rb-btn-keep ${card.status === 'kept' ? 'is-selected' : ''}`}
              disabled={busy}
              onClick={() => onKeep(card.variantId)}
            >
              <CheckIcon />
              <span>{zh ? '保留' : 'Keep'}</span>
            </button>

            <button
              type="button"
              data-testid="variant-decision-reject"
              className={`rb-btn rb-btn-sm rb-btn-reject ${card.status === 'rejected' ? 'is-selected' : ''}`}
              disabled={busy}
              onClick={() => onReject(card.variantId)}
            >
              <CloseIcon />
              <span>{zh ? '淘汰' : 'Reject'}</span>
            </button>

            <button
              type="button"
              data-testid="variant-open-canvas-btn"
              className="rb-btn rb-btn-sm rb-btn-canvas"
              disabled={busy}
              onClick={() => onOpenCanvas(card.variantId)}
            >
              <LayersIcon />
              <span>{zh ? '精修图层' : 'Refine Layers'}</span>
            </button>
          </div>
        </div>
      </article>
    </div>
  );
}
