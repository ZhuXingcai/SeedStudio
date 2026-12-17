import { useState } from 'react';
import type { ReviewVariantCard, SafeZoneId } from '@seedstudio/orchestrator/types';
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
  readonly onFocus: (variantId: string) => void;
  readonly onToggleSelect: (variantId: string) => void;
  readonly onToggleCompare: (variantId: string) => void;
  readonly onKeep: (variantId: string) => void;
  readonly onReject: (variantId: string) => void;
  readonly onOpenCanvas: (variantId: string) => void;
}

const ASPECT_RATIO_CSS: Record<ReviewVariantCard['ratio'], string> = {
  '1:1': '1 / 1',
  '4:5': '4 / 5',
  '9:16': '9 / 16',
  '16:9': '16 / 9',
};

/** Single variant card displaying preview, safe-area overlay, attribution tags, audit badges, and triage actions. */
export function VariantCard({
  card,
  safeAreaMode,
  selected,
  focused,
  compared,
  busy = false,
  onFocus,
  onToggleSelect,
  onToggleCompare,
  onKeep,
  onReject,
  onOpenCanvas,
}: VariantCardProps) {
  const [issuesOpen, setIssuesOpen] = useState(false);
  const auditBucket = getVariantAuditBucket(card);
  const factorTags = formatFactorTags(card);
  const bands = computeSafeAreaBands(card, safeAreaMode);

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
        <div className="rb-card-top">
          <label
            className="rb-checkbox-label"
            onClick={(event) => event.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={selected}
              aria-label={`Select ${card.variantId}`}
              onChange={() => onToggleSelect(card.variantId)}
            />
            <span className="rb-mono rb-card-id">{card.variantId}</span>
          </label>

          <div className="rb-card-top-right">
            <button
              type="button"
              className={`rb-icon-chip ${compared ? 'is-active' : ''}`}
              title="Toggle side-by-side compare"
              onClick={(event) => {
                event.stopPropagation();
                onToggleCompare(card.variantId);
              }}
            >
              <CompareIcon />
            </button>
            <span className={`rb-variant-status is-${card.status}`}>
              {card.status}
            </span>
          </div>
        </div>

        <div className="rb-thumb-stage">
          <div
            className="rb-thumb-frame"
            style={{ aspectRatio: ASPECT_RATIO_CSS[card.ratio] }}
          >
            {card.thumbnailUrl ? (
              <img
                key={card.thumbnailUrl}
                data-testid="variant-thumbnail"
                src={card.thumbnailUrl}
                alt={`${card.templateId} ${card.ratio} ${card.locale}`}
                className="rb-thumb-img"
              />
            ) : (
              <div
                data-testid="variant-thumbnail"
                className="rb-thumb-placeholder"
              >
                <span>No preview ({card.status})</span>
              </div>
            )}

            {safeAreaMode !== 'none' ? (
              <div
                data-testid="variant-safe-area-overlay"
                className="rb-safe-overlay"
              >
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
                    <span className="rb-safe-label">
                      {formatSafeAreaLabel(safeAreaMode)}
                    </span>
                  </>
                ) : (
                  <div className="rb-safe-no-occlusion">
                    <span className="rb-safe-label">
                      {formatSafeAreaLabel(safeAreaMode)} · No occlusion ({card.ratio})
                    </span>
                  </div>
                )}
              </div>
            ) : null}
          </div>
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
              ? 'PASS'
              : auditBucket === 'p1'
                ? 'P1 WARN'
                : 'P0 FAIL'}
          </span>
          <span className="rb-audit-count">P0:{card.p0Count}</span>
          <span className="rb-audit-count">P1:{card.p1Count}</span>
          <span className="rb-audit-count">P2:{card.p2Count}</span>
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
              {issuesOpen ? 'Hide' : `${card.issues.length} issue(s)`}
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

        <div
          className="rb-card-actions"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            data-testid="variant-decision-keep"
            className={`rb-btn rb-btn-sm rb-btn-keep ${card.status === 'kept' ? 'is-selected' : ''}`}
            disabled={busy}
            onClick={() => onKeep(card.variantId)}
          >
            <CheckIcon />
            <span>Keep</span>
          </button>

          <button
            type="button"
            data-testid="variant-decision-reject"
            className={`rb-btn rb-btn-sm rb-btn-reject ${card.status === 'rejected' ? 'is-selected' : ''}`}
            disabled={busy}
            onClick={() => onReject(card.variantId)}
          >
            <CloseIcon />
            <span>Reject</span>
          </button>

          <button
            type="button"
            data-testid="variant-open-canvas-btn"
            className="rb-btn rb-btn-sm rb-btn-canvas"
            disabled={busy}
            onClick={() => onOpenCanvas(card.variantId)}
          >
            <LayersIcon />
            <span>Refine Layers</span>
          </button>
        </div>
      </article>
    </div>
  );
}
