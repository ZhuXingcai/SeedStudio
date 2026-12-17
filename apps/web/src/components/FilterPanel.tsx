import type { ReviewFilterOptions, SafeZoneId } from '@seedstudio/orchestrator/types';
import {
  mergeSelectOptions,
  SAFE_AREA_MODES,
  STANDARD_LOCALES,
  STANDARD_RATIOS,
  type AuditFilterStatus,
  type DecisionFilterValue,
  type ReviewFilterState,
} from '../utils/reviewFilters';
import { SafeZoneIcon } from './Icons';

export interface FilterPanelProps {
  readonly filters: ReviewFilterState;
  readonly filterOptions: ReviewFilterOptions;
  readonly safeAreaMode: SafeZoneId;
  readonly visibleCount: number;
  readonly totalCount: number;
  readonly onChangeFilter: <K extends keyof ReviewFilterState>(
    key: K,
    value: ReviewFilterState[K],
  ) => void;
  readonly onResetFilters: () => void;
  readonly onChangeSafeArea: (mode: SafeZoneId) => void;
}

const SAFE_AREA_LABELS: Record<SafeZoneId, string> = {
  none: 'Off',
  tiktok: 'TikTok',
  'ig-reels': 'IG Reels',
  'yt-shorts': 'YT Shorts',
};

/** Multi-dimension filter controls and safe-area overlay toggles. */
export function FilterPanel({
  filters,
  filterOptions,
  safeAreaMode,
  visibleCount,
  totalCount,
  onChangeFilter,
  onResetFilters,
  onChangeSafeArea,
}: FilterPanelProps) {
  const localeOptions = mergeSelectOptions(filterOptions.locales, STANDARD_LOCALES);
  const ratioOptions = mergeSelectOptions(filterOptions.ratios, STANDARD_RATIOS);

  return (
    <section className="rb-filter-panel" data-testid="filter-panel">
      <div className="rb-filter-grid">
        <label className="rb-filter-field">
          <span className="rb-field-label">Template</span>
          <select
            data-testid="filter-template"
            value={filters.template}
            onChange={(e) => onChangeFilter('template', e.target.value)}
          >
            <option value="all">All Templates</option>
            {filterOptions.templates.map((tpl) => (
              <option key={tpl} value={tpl}>
                {tpl}
              </option>
            ))}
          </select>
        </label>

        <label className="rb-filter-field">
          <span className="rb-field-label">Scene</span>
          <select
            data-testid="filter-scene"
            value={filters.scene}
            onChange={(e) => onChangeFilter('scene', e.target.value)}
          >
            <option value="all">All Scenes</option>
            {filterOptions.scenes.map((scene) => (
              <option key={scene} value={scene}>
                {scene}
              </option>
            ))}
          </select>
        </label>

        <label className="rb-filter-field">
          <span className="rb-field-label">Angle</span>
          <select
            data-testid="filter-angle"
            value={filters.angle}
            onChange={(e) => onChangeFilter('angle', e.target.value)}
          >
            <option value="all">All Angles</option>
            {filterOptions.angles.map((angle) => (
              <option key={angle} value={angle}>
                {angle}
              </option>
            ))}
          </select>
        </label>

        <label className="rb-filter-field">
          <span className="rb-field-label">Locale</span>
          <select
            data-testid="filter-locale"
            value={filters.locale}
            onChange={(e) => onChangeFilter('locale', e.target.value)}
          >
            <option value="all">All Locales</option>
            {localeOptions.map((loc) => (
              <option key={loc} value={loc}>
                {loc}
              </option>
            ))}
          </select>
        </label>

        <label className="rb-filter-field">
          <span className="rb-field-label">Ratio</span>
          <select
            data-testid="filter-ratio"
            value={filters.ratio}
            onChange={(e) => onChangeFilter('ratio', e.target.value)}
          >
            <option value="all">All Ratios</option>
            {ratioOptions.map((ratio) => (
              <option key={ratio} value={ratio}>
                {ratio}
              </option>
            ))}
          </select>
        </label>

        <label className="rb-filter-field">
          <span className="rb-field-label">Audit</span>
          <select
            data-testid="filter-audit-status"
            value={filters.auditStatus}
            onChange={(e) =>
              onChangeFilter('auditStatus', e.target.value as AuditFilterStatus)
            }
          >
            <option value="all">All Audit</option>
            <option value="pass">Pass (0 P0/P1)</option>
            <option value="p1">Warnings (P1)</option>
            <option value="p0">Failed (P0)</option>
          </select>
        </label>

        <label className="rb-filter-field">
          <span className="rb-field-label">Decision</span>
          <select
            data-testid="filter-decision"
            value={filters.decision}
            onChange={(e) =>
              onChangeFilter('decision', e.target.value as DecisionFilterValue)
            }
          >
            <option value="all">All Decisions</option>
            <option value="kept">Kept</option>
            <option value="rejected">Rejected</option>
            <option value="pending">Pending (Ready)</option>
            <option value="failed">Failed</option>
          </select>
        </label>

        <div className="rb-filter-actions">
          <button
            type="button"
            data-testid="filter-reset-btn"
            className="rb-btn rb-btn-secondary"
            onClick={onResetFilters}
          >
            Reset ({visibleCount}/{totalCount})
          </button>
        </div>
      </div>

      <div className="rb-safezone-row">
        <span className="rb-safezone-title">
          <SafeZoneIcon />
          <span>Safe-Area Overlay (S):</span>
        </span>
        <div className="rb-segmented" role="group" aria-label="Safe area overlay">
          {SAFE_AREA_MODES.map((mode) => (
            <button
              key={mode}
              type="button"
              data-testid={`safe-area-toggle-${mode}`}
              className={`rb-segment-btn ${safeAreaMode === mode ? 'is-active' : ''}`}
              aria-pressed={safeAreaMode === mode}
              onClick={() => onChangeSafeArea(mode)}
            >
              {SAFE_AREA_LABELS[mode]}
            </button>
          ))}
        </div>
        <span className="rb-shortcut-hint">
          Shortcuts: <code>J/K</code> focus · <code>1/A</code> Keep · <code>2/X</code> Reject · <code>S</code> Safe-Area · <code>E</code> Edit Layers
        </span>
      </div>
    </section>
  );
}
