import { useState } from 'react';
import type { ReviewLang } from '../i18n/reviewI18n';
import { DEFAULT_SLOT_NAMES, mergeSelectOptions } from '../utils/reviewFilters';
import { CheckIcon, CloseIcon } from './Icons';

export interface BulkActionBarProps {
  readonly availableSlots: readonly string[];
  readonly selectedCount: number;
  readonly visibleCount: number;
  readonly busy: boolean;
  readonly lang?: ReviewLang | undefined;
  readonly onToggleSelectAll: () => void;
  readonly onBulkKeep: () => void;
  readonly onBulkReject: () => void;
  readonly onApplyRewrite: (params: {
    readonly slotName: string;
    readonly slotValue: string;
    readonly brandColor: string;
  }) => Promise<void>;
}

/** Returns true when at least one slot text or brand color override is provided. */
export function canSubmitBulkRewrite(slotValue: string, brandColor: string): boolean {
  return slotValue.length > 0 || brandColor.trim().length > 0;
}

/** Bulk selection, batch triage, and targeted slot/BrandKit color rewrite bar. */
export function BulkActionBar({
  availableSlots,
  selectedCount,
  visibleCount,
  busy,
  lang = 'zh',
  onToggleSelectAll,
  onBulkKeep,
  onBulkReject,
  onApplyRewrite,
}: BulkActionBarProps) {
  const zh = lang === 'zh';
  const slotOptions = mergeSelectOptions(availableSlots, DEFAULT_SLOT_NAMES);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [slotName, setSlotName] = useState<string>(slotOptions[0] ?? 'cta');
  const [slotValue, setSlotValue] = useState<string>('');
  const [brandColor, setBrandColor] = useState<string>('');

  const canApplyRewrite = canSubmitBulkRewrite(slotValue, brandColor);
  const targetLabel =
    selectedCount > 0
      ? zh
        ? `已选 ${selectedCount} 张`
        : `${selectedCount} selected`
      : zh
        ? `当前可见 ${visibleCount} 张`
        : `${visibleCount} visible`;

  return (
    <section
      className={`rb-bulk-bar ${selectedCount > 0 ? 'has-selection' : ''}`}
      data-testid="bulk-selection-bar"
    >
      <div className="rb-bulk-controls">
        <button
          type="button"
          data-testid="bulk-select-all"
          className="rb-btn rb-btn-secondary rb-btn-sm"
          disabled={visibleCount === 0}
          onClick={onToggleSelectAll}
        >
          {selectedCount === visibleCount && visibleCount > 0
            ? zh
              ? '取消全选'
              : 'Clear Selection'
            : zh
              ? `全选 (${visibleCount})`
              : `Select All (${visibleCount})`}
        </button>

        <span className="rb-selection-pill">
          {zh ? `生效范围：${targetLabel}` : `Target: ${targetLabel}`}
        </span>

        <div className="rb-bulk-right">
          <button
            type="button"
            data-testid="bulk-keep-btn"
            className="rb-btn rb-btn-keep rb-btn-sm"
            disabled={busy || visibleCount === 0}
            onClick={onBulkKeep}
          >
            <CheckIcon />
            <span>{zh ? '批量保留' : 'Bulk Keep'}</span>
          </button>

          <button
            type="button"
            data-testid="bulk-reject-btn"
            className="rb-btn rb-btn-reject rb-btn-sm"
            disabled={busy || visibleCount === 0}
            onClick={onBulkReject}
          >
            <CloseIcon />
            <span>{zh ? '批量淘汰' : 'Bulk Reject'}</span>
          </button>

          <button
            type="button"
            data-testid="bulk-slot-rewrite-open"
            className={`rb-btn rb-btn-secondary rb-btn-sm ${drawerOpen ? 'is-active' : ''}`}
            aria-expanded={drawerOpen}
            onClick={() => setDrawerOpen((prev) => !prev)}
          >
            {zh ? '批量改文案 / 品牌色' : 'Batch Copy / Color'}
          </button>
        </div>
      </div>

      {drawerOpen ? (
        <form
          className="rb-rewrite-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!canApplyRewrite) return;
            void onApplyRewrite({ slotName, slotValue, brandColor });
          }}
        >
          <label className="rb-filter-field">
            <span className="rb-field-label">{zh ? '目标文案位' : 'Slot'}</span>
            <select
              data-testid="bulk-slot-name-select"
              value={slotName}
              onChange={(event) => setSlotName(event.target.value)}
            >
              {slotOptions.map((slot) => (
                <option key={slot} value={slot}>
                  {slot}
                </option>
              ))}
            </select>
          </label>

          <label className="rb-filter-field rb-rewrite-value">
            <span className="rb-field-label">{zh ? '替换为新文案' : 'New Slot Text'}</span>
            <input
              type="text"
              data-testid="bulk-slot-value-input"
              placeholder={zh ? '例如：限时买一赠一' : 'e.g. Shop Winter Drop'}
              value={slotValue}
              onChange={(event) => setSlotValue(event.target.value)}
            />
          </label>

          <label className="rb-filter-field">
            <span className="rb-field-label">{zh ? '覆盖品牌主色 (HEX)' : 'Brand Color (hex)'}</span>
            <div className="rb-color-input-row">
              <input
                type="text"
                data-testid="bulk-brand-color-input"
                placeholder="#245a46"
                value={brandColor}
                onChange={(event) => setBrandColor(event.target.value)}
              />
              {/^#[0-9a-fA-F]{6}$/.test(brandColor.trim()) ? (
                <span
                  className="rb-color-swatch"
                  style={{ backgroundColor: brandColor.trim() }}
                  aria-hidden="true"
                />
              ) : null}
            </div>
          </label>

          <button
            type="submit"
            data-testid="bulk-slot-apply-btn"
            className="rb-btn rb-btn-primary"
            disabled={busy || visibleCount === 0 || !canApplyRewrite}
          >
            {busy
              ? zh
                ? '重新渲染中…'
                : 'Re-rendering…'
              : zh
                ? '应用并重渲染'
                : 'Apply & Re-render'}
          </button>
        </form>
      ) : null}
    </section>
  );
}
