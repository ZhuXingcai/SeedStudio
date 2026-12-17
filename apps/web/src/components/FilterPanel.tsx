import type { ReviewFilterOptions, SafeZoneId } from '@seedstudio/orchestrator/types';
import {
  formatSafeZoneTab,
  formatTemplateLabel,
  type ReviewLang,
} from '../i18n/reviewI18n';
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
  readonly lang?: ReviewLang | undefined;
  readonly onChangeFilter: <K extends keyof ReviewFilterState>(
    key: K,
    value: ReviewFilterState[K],
  ) => void;
  readonly onResetFilters: () => void;
  readonly onChangeSafeArea: (mode: SafeZoneId) => void;
}

const QUICK_DECISION_TABS: readonly {
  readonly value: DecisionFilterValue;
  readonly zh: string;
  readonly en: string;
}[] = [
  { value: 'all', zh: '全部素材', en: 'All' },
  { value: 'pending', zh: '待审核', en: 'Pending' },
  { value: 'kept', zh: '已保留', en: 'Kept' },
  { value: 'rejected', zh: '已淘汰', en: 'Rejected' },
  { value: 'failed', zh: '异常', en: 'Failed' },
];

/** Streamlined creative review filter bar with quick triage tabs, safe-area toggles, and pill selectors. */
export function FilterPanel({
  filters,
  filterOptions,
  safeAreaMode,
  visibleCount,
  totalCount,
  lang = 'zh',
  onChangeFilter,
  onResetFilters,
  onChangeSafeArea,
}: FilterPanelProps) {
  const zh = lang === 'zh';
  const localeOptions = mergeSelectOptions(filterOptions.locales, STANDARD_LOCALES);
  const ratioOptions = mergeSelectOptions(filterOptions.ratios, STANDARD_RATIOS);
  const hasActiveFilter =
    filters.template !== 'all' ||
    filters.scene !== 'all' ||
    filters.angle !== 'all' ||
    filters.locale !== 'all' ||
    filters.ratio !== 'all' ||
    filters.auditStatus !== 'all' ||
    filters.decision !== 'all';

  return (
    <section className="rb-filter-panel" data-testid="filter-panel">
      <div className="rb-dock-top-row">
        <div className="rb-decision-tabs" role="tablist" aria-label={zh ? '素材状态筛选' : 'Decision filter'}>
          {QUICK_DECISION_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={filters.decision === tab.value}
              className={`rb-tab-pill ${filters.decision === tab.value ? 'is-active' : ''}`}
              onClick={() => onChangeFilter('decision', tab.value)}
            >
              {zh ? tab.zh : tab.en}
            </button>
          ))}
        </div>

        <div className="rb-safezone-cluster">
          <span className="rb-safezone-title">
            <SafeZoneIcon />
            <span>{zh ? '平台安全区 (S)' : 'Safe Area (S)'}</span>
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
                {formatSafeZoneTab(mode, lang)}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="rb-filter-pills-row">
        <select
          data-testid="filter-template"
          aria-label={zh ? '模板框架' : 'Template'}
          className={`rb-filter-pill-select ${filters.template !== 'all' ? 'is-filtered' : ''}`}
          value={filters.template}
          onChange={(e) => onChangeFilter('template', e.target.value)}
        >
          <option value="all">{zh ? '框架：全部' : 'Template: All'}</option>
          {filterOptions.templates.map((tpl) => (
            <option key={tpl} value={tpl}>
              {formatTemplateLabel(tpl, lang)}
            </option>
          ))}
        </select>

        <select
          data-testid="filter-ratio"
          aria-label={zh ? '画幅比例' : 'Ratio'}
          className={`rb-filter-pill-select ${filters.ratio !== 'all' ? 'is-filtered' : ''}`}
          value={filters.ratio}
          onChange={(e) => onChangeFilter('ratio', e.target.value)}
        >
          <option value="all">{zh ? '比例：全部' : 'Ratio: All'}</option>
          {ratioOptions.map((ratio) => (
            <option key={ratio} value={ratio}>
              {ratio}
            </option>
          ))}
        </select>

        <select
          data-testid="filter-locale"
          aria-label={zh ? '语言区域' : 'Locale'}
          className={`rb-filter-pill-select ${filters.locale !== 'all' ? 'is-filtered' : ''}`}
          value={filters.locale}
          onChange={(e) => onChangeFilter('locale', e.target.value)}
        >
          <option value="all">{zh ? '语种：全部' : 'Locale: All'}</option>
          {localeOptions.map((loc) => (
            <option key={loc} value={loc}>
              {loc.toUpperCase()}
            </option>
          ))}
        </select>

        <select
          data-testid="filter-audit-status"
          aria-label={zh ? '体检结果' : 'Audit'}
          className={`rb-filter-pill-select ${filters.auditStatus !== 'all' ? 'is-filtered' : ''}`}
          value={filters.auditStatus}
          onChange={(e) => onChangeFilter('auditStatus', e.target.value as AuditFilterStatus)}
        >
          <option value="all">{zh ? '体检：全部' : 'Audit: All'}</option>
          <option value="pass">{zh ? '体检通过' : 'Pass (0 P0/P1)'}</option>
          <option value="p1">{zh ? '存在提醒 (P1)' : 'Warnings (P1)'}</option>
          <option value="p0">{zh ? '严重阻断 (P0)' : 'Failed (P0)'}</option>
        </select>

        <select
          data-testid="filter-scene"
          aria-label={zh ? '底图场景' : 'Scene'}
          className={`rb-filter-pill-select ${filters.scene !== 'all' ? 'is-filtered' : ''}`}
          value={filters.scene}
          onChange={(e) => onChangeFilter('scene', e.target.value)}
        >
          <option value="all">{zh ? '场景：全部' : 'Scene: All'}</option>
          {filterOptions.scenes.map((scene) => (
            <option key={scene} value={scene}>
              {scene}
            </option>
          ))}
        </select>

        <select
          data-testid="filter-angle"
          aria-label={zh ? '营销切入点' : 'Angle'}
          className={`rb-filter-pill-select ${filters.angle !== 'all' ? 'is-filtered' : ''}`}
          value={filters.angle}
          onChange={(e) => onChangeFilter('angle', e.target.value)}
        >
          <option value="all">{zh ? '切入点：全部' : 'Angle: All'}</option>
          {filterOptions.angles.map((angle) => (
            <option key={angle} value={angle}>
              {angle}
            </option>
          ))}
        </select>

        <select
          data-testid="filter-decision"
          aria-label={zh ? '审核决策' : 'Decision'}
          className={`rb-filter-pill-select rb-sr-compact ${filters.decision !== 'all' ? 'is-filtered' : ''}`}
          value={filters.decision}
          onChange={(e) => onChangeFilter('decision', e.target.value as DecisionFilterValue)}
        >
          <option value="all">{zh ? '决策：全部' : 'Decision: All'}</option>
          <option value="kept">{zh ? '已保留' : 'Kept'}</option>
          <option value="rejected">{zh ? '已淘汰' : 'Rejected'}</option>
          <option value="pending">{zh ? '待审核' : 'Pending (Ready)'}</option>
          <option value="failed">{zh ? '异常' : 'Failed'}</option>
        </select>

        <button
          type="button"
          data-testid="filter-reset-btn"
          className={`rb-btn rb-btn-ghost rb-btn-sm ${hasActiveFilter ? 'is-accent' : ''}`}
          onClick={onResetFilters}
        >
          {zh ? `重置 (${visibleCount}/${totalCount})` : `Reset (${visibleCount}/${totalCount})`}
        </button>

        <span className="rb-shortcut-hint">
          {zh ? (
            <>
              快捷键 <code>J/K</code> 切换 · <code>1</code> 保留 · <code>2</code> 淘汰 · <code>E</code> 精修
            </>
          ) : (
            <>
              <code>J/K</code> focus · <code>1</code> Keep · <code>2</code> Reject · <code>E</code> Refine
            </>
          )}
        </span>
      </div>
    </section>
  );
}
