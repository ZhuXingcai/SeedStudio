import type {
  ReviewBatchListItem,
  ReviewBoardBatchPayload,
} from '@seedstudio/orchestrator/types';
import { getBatchExportUrl } from '../api/reviewClient';
import { formatBatchStatus, type ReviewLang } from '../i18n/reviewI18n';
import { CompareIcon, DownloadIcon } from './Icons';

export interface HeaderBarProps {
  readonly batch: ReviewBoardBatchPayload | null;
  readonly batches: readonly ReviewBatchListItem[];
  readonly compareCount: number;
  readonly compareOpen: boolean;
  readonly busyMessage: string | null;
  readonly lang?: ReviewLang | undefined;
  readonly onChangeLang?: ((lang: ReviewLang) => void) | undefined;
  readonly onSelectBatch: (batchId: string) => void;
  readonly onToggleCompare: () => void;
  readonly onOpenCreateBatch: () => void;
  readonly onOpenAttribution?: (() => void) | undefined;
}

/** Frosted top studio bar with batch selector, live counts, language switch, and primary workflow actions. */
export function HeaderBar({
  batch,
  batches,
  compareCount,
  compareOpen,
  busyMessage,
  lang = 'zh',
  onChangeLang,
  onSelectBatch,
  onToggleCompare,
  onOpenCreateBatch,
  onOpenAttribution,
}: HeaderBarProps) {
  const zh = lang === 'zh';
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
          <div className="rb-brand-copy">
            <h1 className="rb-title">SeedStudio</h1>
            <span className="rb-mode-pill">
              {mode === 'series'
                ? zh
                  ? '商品套图'
                  : 'Series Set'
                : zh
                  ? '投流矩阵'
                  : 'Ad Matrix'}
            </span>
          </div>
        </div>

        <div className="rb-header-divider" aria-hidden="true" />

        <div className="rb-batch-picker">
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
              <option value="">{zh ? '暂无批次' : 'No batches'}</option>
            ) : (
              batches.map((item) => (
                <option key={item.batchId} value={item.batchId}>
                  {item.batchId} · {item.mode === 'series' ? (zh ? '套图' : 'series') : zh ? '矩阵' : 'matrix'} · {formatBatchStatus(item.status, lang)}
                </option>
              ))
            )}
          </select>
        </div>

        <span
          data-testid="batch-status-badge"
          className={`rb-status-badge ${statusTone}`}
        >
          <span className="rb-status-dot" aria-hidden="true" />
          {formatBatchStatus(status, lang)}
        </span>

        <div
          data-testid="batch-progress-counts"
          className="rb-progress-counts"
        >
          <span>{zh ? `共 ${counts.total}` : `Total ${counts.total}`}</span>
          <span className="rb-count-sep">·</span>
          <span className="is-kept-text">{zh ? `保留 ${counts.kept}` : `Kept ${counts.kept}`}</span>
          <span className="rb-count-sep">·</span>
          <span>{zh ? `待审 ${counts.ready}` : `Ready ${counts.ready}`}</span>
          {counts.failed > 0 ? (
            <>
              <span className="rb-count-sep">·</span>
              <span className="is-fail-text">{zh ? `异常 ${counts.failed}` : `Failed ${counts.failed}`}</span>
            </>
          ) : null}
        </div>
      </div>

      <div className="rb-header-actions">
        {busyMessage ? (
          <span className="rb-busy-indicator" role="status">
            {busyMessage}
          </span>
        ) : null}

        {onChangeLang ? (
          <div className="rb-lang-switch" data-testid="lang-toggle" role="group" aria-label="Language">
            <button
              type="button"
              data-testid="lang-btn-zh"
              className={`rb-lang-btn ${zh ? 'is-active' : ''}`}
              onClick={() => onChangeLang('zh')}
            >
              中文
            </button>
            <button
              type="button"
              data-testid="lang-btn-en"
              className={`rb-lang-btn ${!zh ? 'is-active' : ''}`}
              onClick={() => onChangeLang('en')}
            >
              EN
            </button>
          </div>
        ) : null}

        <button
          type="button"
          data-testid="new-batch-btn"
          className="rb-btn rb-btn-obsidian"
          disabled={Boolean(busyMessage)}
          onClick={onOpenCreateBatch}
        >
          <span>{zh ? '+ 新建批次' : '+ New Batch'}</span>
        </button>

        {onOpenAttribution ? (
          <button
            type="button"
            data-testid="attribution-btn"
            className="rb-btn rb-btn-secondary"
            disabled={Boolean(busyMessage) || !batch}
            onClick={onOpenAttribution}
          >
            <span>{zh ? '投放归因' : 'Attribution'}</span>
          </button>
        ) : null}

        <button
          type="button"
          className={`rb-btn rb-btn-secondary ${compareOpen ? 'is-active' : ''}`}
          onClick={onToggleCompare}
        >
          <CompareIcon />
          <span>{zh ? `对比 (${compareCount})` : `Compare (${compareCount})`}</span>
        </button>

        {batch ? (
          <a
            data-testid="export-zip-btn"
            className="rb-btn rb-btn-primary"
            href={getBatchExportUrl(batch.batchId)}
            download={`seedstudio-${batch.batchId}.zip`}
          >
            <DownloadIcon />
            <span>{zh ? '导出素材包' : 'Export ZIP'}</span>
          </a>
        ) : (
          <button
            type="button"
            data-testid="export-zip-btn"
            className="rb-btn rb-btn-primary"
            disabled
          >
            <DownloadIcon />
            <span>{zh ? '导出素材包' : 'Export ZIP'}</span>
          </button>
        )}
      </div>
    </header>
  );
}
