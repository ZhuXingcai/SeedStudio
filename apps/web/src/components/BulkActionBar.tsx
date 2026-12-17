import { useState } from 'react';
import { DEFAULT_SLOT_NAMES, mergeSelectOptions } from '../utils/reviewFilters';
import { CheckIcon, CloseIcon } from './Icons';

export interface BulkActionBarProps {
  readonly availableSlots: readonly string[];
  readonly selectedCount: number;
  readonly visibleCount: number;
  readonly busy: boolean;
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
  onToggleSelectAll,
  onBulkKeep,
  onBulkReject,
  onApplyRewrite,
}: BulkActionBarProps) {
  const slotOptions = mergeSelectOptions(availableSlots, DEFAULT_SLOT_NAMES);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [slotName, setSlotName] = useState<string>(slotOptions[0] ?? 'cta');
  const [slotValue, setSlotValue] = useState<string>('');
  const [brandColor, setBrandColor] = useState<string>('');

  const canApplyRewrite = canSubmitBulkRewrite(slotValue, brandColor);
  const targetLabel =
    selectedCount > 0 ? `${selectedCount} selected` : `${visibleCount} visible`;

  return (
    <section className="rb-bulk-bar" data-testid="bulk-selection-bar">
      <div className="rb-bulk-controls">
        <button
          type="button"
          data-testid="bulk-select-all"
          className="rb-btn rb-btn-secondary"
          disabled={visibleCount === 0}
          onClick={onToggleSelectAll}
        >
          {selectedCount === visibleCount && visibleCount > 0
            ? 'Clear Selection'
            : `Select All (${visibleCount})`}
        </button>

        <span className="rb-selection-pill">Target: {targetLabel}</span>

        <button
          type="button"
          data-testid="bulk-keep-btn"
          className="rb-btn rb-btn-keep"
          disabled={busy || visibleCount === 0}
          onClick={onBulkKeep}
        >
          <CheckIcon />
          <span>Bulk Keep</span>
        </button>

        <button
          type="button"
          data-testid="bulk-reject-btn"
          className="rb-btn rb-btn-reject"
          disabled={busy || visibleCount === 0}
          onClick={onBulkReject}
        >
          <CloseIcon />
          <span>Bulk Reject</span>
        </button>

        <button
          type="button"
          data-testid="bulk-slot-rewrite-open"
          className={`rb-btn rb-btn-secondary ${drawerOpen ? 'is-active' : ''}`}
          aria-expanded={drawerOpen}
          onClick={() => setDrawerOpen((prev) => !prev)}
        >
          Batch Slot / Brand Rewrite
        </button>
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
            <span className="rb-field-label">Slot</span>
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
            <span className="rb-field-label">New Slot Text</span>
            <input
              type="text"
              data-testid="bulk-slot-value-input"
              placeholder="e.g. Shop Winter Drop"
              value={slotValue}
              onChange={(event) => setSlotValue(event.target.value)}
            />
          </label>

          <label className="rb-filter-field">
            <span className="rb-field-label">Brand Color (hex)</span>
            <div className="rb-color-input-row">
              <input
                type="text"
                data-testid="bulk-brand-color-input"
                placeholder="#0f172a"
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
            {busy ? 'Re-rendering…' : 'Apply & Re-render'}
          </button>
        </form>
      ) : null}
    </section>
  );
}
