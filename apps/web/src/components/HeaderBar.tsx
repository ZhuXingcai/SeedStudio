import type {
  ReviewBatchListItem,
  ReviewBoardBatchPayload,
} from '@seedstudio/orchestrator/types';
import { getBatchExportUrl } from '../api/reviewClient';
import { CompareIcon, DownloadIcon } from './Icons';

export interface HeaderBarProps {
  readonly batch: ReviewBoardBatchPayload | null;
  readonly batches: readonly ReviewBatchListItem[];
  readonly compareCount: number;
  readonly compareOpen: boolean;
  readonly busyMessage: string | null;
  readonly onSelectBatch: (batchId: string) => void;
  readonly onToggleCompare: () => void;
  readonly onOpenCreateBatch: () => void;
  readonly onOpenAttribution?: (() => void) | undefined;
}

/** Top header displaying batch mode, batch switcher, status badge, progress counts, and ZIP export. */
export function HeaderBar({
  batch,
  batches,
  compareCount,
  compareOpen,
  busyMessage,
  onSelectBatch,
  onToggleCompare,
  onOpenCreateBatch,
  onOpenAttribution,
}: HeaderBarProps) {
  const mode = batch?.mode ?? 'matrix';
  const status = batch?.status ?? 'Planned';
  const counts = batch?.counts ?? {
    total: 0,
    queued: 0,
    running: 0,
    ready: 0,
    failed: 0,
    kept: 0,
    rejected: 0,
  };
  const statusTone =
    status === 'PartialFailed'
      ? 'is-warn'
      : status === 'Exported' || status === 'Ready'
        ? 'is-ok'
        : 'is-neutral';

  return (
    <header
      className="rb-header"
      data-testid="review-board-header"
      data-mode={mode}
    >
      <div className="rb-header-left">
        <div className="rb-brand">
          <span className="rb-brand-mark" aria-hidden="true">S</span>
          <div>
            <h1 className="rb-title">SeedStudio Review Board</h1>
            <div className="rb-subtitle">
              <span className="rb-mode-pill">{mode === 'series' ? 'Series Set' : 'Ad Matrix'}</span>
              {batch ? <span className="rb-batch-id">{batch.batchId}</span> : null}
            </div>
          </div>
        </div>

        <label className="rb-batch-picker">
          <span className="rb-field-label">Batch</span>
          <select
            aria-label="Select batch"
            disabled={Boolean(busyMessage)}
            value={batch?.batchId ?? ''}
            onChange={(event) => {
              const nextId = event.target.value;
              if (nextId) onSelectBatch(nextId);
            }}
          >
            {batches.length === 0 ? (
              <option value="">No batches</option>
            ) : (
              batches.map((item) => (
                <option key={item.batchId} value={item.batchId}>
                  {item.batchId} ({item.mode} · {item.status})
                </option>
              ))
            )}
          </select>
        </label>

        <span
          data-testid="batch-status-badge"
          className={`rb-status-badge ${statusTone}`}
        >
          {status}
        </span>

        <span
          data-testid="batch-progress-counts"
          className="rb-progress-counts"
        >
          Total:{counts.total} Ready:{counts.ready} Kept:{counts.kept} Rejected:{counts.rejected} Failed:{counts.failed}
        </span>
      </div>

      <div className="rb-header-actions">
        {busyMessage ? (
          <span className="rb-busy-indicator" role="status">
            {busyMessage}
          </span>
        ) : null}

        <button
          type="button"
          data-testid="new-batch-btn"
          className="rb-btn rb-btn-secondary"
          disabled={Boolean(busyMessage)}
          onClick={onOpenCreateBatch}
        >
          <span>+ New Batch</span>
        </button>

        {onOpenAttribution ? (
          <button
            type="button"
            data-testid="attribution-btn"
            className="rb-btn rb-btn-secondary"
            disabled={Boolean(busyMessage) || !batch}
            onClick={onOpenAttribution}
          >
            <span>Attribution</span>
          </button>
        ) : null}

        <button
          type="button"
          className={`rb-btn rb-btn-secondary ${compareOpen ? 'is-active' : ''}`}
          onClick={onToggleCompare}
        >
          <CompareIcon />
          <span>Compare ({compareCount})</span>
        </button>

        {batch ? (
          <a
            data-testid="export-zip-btn"
            className="rb-btn rb-btn-primary"
            href={getBatchExportUrl(batch.batchId)}
            download={`seedstudio-${batch.batchId}.zip`}
          >
            <DownloadIcon />
            <span>Export ZIP</span>
          </a>
        ) : (
          <button
            type="button"
            data-testid="export-zip-btn"
            className="rb-btn rb-btn-primary"
            disabled
          >
            <DownloadIcon />
            <span>Export ZIP</span>
          </button>
        )}
      </div>
    </header>
  );
}
