import { useState, type ChangeEvent } from 'react';
import type {
  AnalyzeAttributionResult,
  ReviewBoardBatchPayload,
  ReviewIterateBatchRequest,
} from '@seedstudio/orchestrator/types';

export interface AttributionModalProps {
  readonly batch: ReviewBoardBatchPayload;
  readonly busy: boolean;
  readonly onAnalyze: (csvText: string) => Promise<AnalyzeAttributionResult>;
  readonly onIterate: (request: ReviewIterateBatchRequest) => Promise<void>;
  readonly onClose: () => void;
}

const LOCKABLE_FACTORS = ['template', 'ratio', 'locale', 'angle'] as const;

function buildSampleAttributionCsv(batch: ReviewBoardBatchPayload): string {
  const header = 'ad_name,impressions,clicks,spend,conversions,revenue';
  const rows = batch.variants.slice(0, 8).map((v, idx) => {
    const rankFactor = Math.max(0.45, 1.45 - idx * 0.28);
    const impressions = Math.round(12000 + idx * 1800);
    const clicks = Math.round(impressions * (0.018 + 0.022 * rankFactor));
    const spend = Math.round(180 + idx * 35);
    const conversions = Math.max(1, Math.round(clicks * (0.045 + 0.04 * rankFactor)));
    const revenue = Math.round(conversions * 46);
    const adName = `${batch.batchId}__${v.variantId}__${v.templateId}__${v.ratio.replace(':', 'x')}__${v.locale}`;
    return `${adName},${impressions},${clicks},${spend},${conversions},${revenue}`;
  });
  return [header, ...rows].join('\n');
}

/** Modal for importing Meta/TikTok ad CSV metrics, inspecting winning factor lift, and iterating winners. */
export function AttributionModal({
  batch,
  busy,
  onAnalyze,
  onIterate,
  onClose,
}: AttributionModalProps) {
  const [csvText, setCsvText] = useState<string>('');
  const [report, setReport] = useState<AnalyzeAttributionResult | null>(null);
  const [selectedWinnerId, setSelectedWinnerId] = useState<string>('');
  const [lockFactors, setLockFactors] = useState<string[]>(['template', 'ratio']);
  const [analyzing, setAnalyzing] = useState<boolean>(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const handleFileUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    try {
      const text = await file.text();
      setCsvText(text);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleAnalyze = async () => {
    if (!csvText.trim()) {
      setLocalError('Paste or upload an ad performance CSV first.');
      return;
    }
    setLocalError(null);
    setAnalyzing(true);
    try {
      const result = await onAnalyze(csvText);
      setReport(result);
      setSelectedWinnerId(result.recommendedWinnerVariantId ?? '');
      if (result.recommendedLockFactors.length > 0) {
        setLockFactors([...result.recommendedLockFactors]);
      }
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      setAnalyzing(false);
    }
  };

  const toggleLock = (factor: string) => {
    setLockFactors((prev) =>
      prev.includes(factor) ? prev.filter((item) => item !== factor) : [...prev, factor],
    );
  };

  const handleIterate = async () => {
    if (!selectedWinnerId) {
      setLocalError('Select a winning variant to iterate.');
      return;
    }
    setLocalError(null);
    try {
      await onIterate({
        variantId: selectedWinnerId,
        lockFactors,
        maxVariants: 6,
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const disabled = busy || analyzing;

  return (
    <div className="rb-canvas-backdrop" data-testid="attribution-modal" role="dialog" aria-modal="true">
      <div className="rb-create-modal">
        <div className="rb-canvas-header">
          <div>
            <strong>Ad Attribution &amp; Winner Iteration</strong>
            <span className="rb-create-hint">Import Meta/TikTok CSV for {batch.batchId}</span>
          </div>
          <button
            type="button"
            data-testid="attribution-close-btn"
            className="rb-btn rb-btn-secondary rb-btn-sm"
            disabled={disabled}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div className="rb-create-body">
          {localError ? <div className="rb-error-banner" role="alert">{localError}</div> : null}

          <section className="rb-create-section">
            <div className="rb-attr-toolbar">
              <input
                data-testid="attribution-csv-file-input"
                type="file"
                accept=".csv,text/csv"
                disabled={disabled}
                onChange={(e) => void handleFileUpload(e)}
              />
              <button
                type="button"
                data-testid="attribution-load-sample-btn"
                className="rb-btn rb-btn-secondary rb-btn-sm"
                disabled={disabled}
                onClick={() => {
                  setCsvText(buildSampleAttributionCsv(batch));
                  setLocalError(null);
                }}
              >
                Load Demo Ad CSV
              </button>
              <button
                type="button"
                data-testid="attribution-analyze-btn"
                className="rb-btn rb-btn-primary rb-btn-sm"
                disabled={disabled || !csvText.trim()}
                onClick={() => void handleAnalyze()}
              >
                {analyzing ? 'Analyzing…' : 'Analyze CSV'}
              </button>
            </div>
            <textarea
              data-testid="attribution-csv-textarea"
              className="rb-attr-textarea"
              rows={5}
              placeholder="ad_name,impressions,clicks,spend,conversions,revenue"
              value={csvText}
              disabled={disabled}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </section>

          {report ? (
            <>
              <section className="rb-create-section" data-testid="attribution-results">
                <div className="rb-attr-summary">{report.summary}</div>
                {report.factorLift.length > 0 ? (
                  <div className="rb-chip-row">
                    {report.factorLift.slice(0, 6).map((item) => (
                      <span key={`${item.dimension}-${item.value}`} className="rb-lighting-pill">
                        {item.dimension}: {item.value} · CTR {(item.avgCtr * 100).toFixed(1)}% · ROAS {item.avgRoas.toFixed(2)}x
                      </span>
                    ))}
                  </div>
                ) : null}
                {report.variants.length > 0 ? (
                  <table className="rb-attr-table">
                    <thead>
                      <tr>
                        <th>Pick</th>
                        <th>Variant</th>
                        <th>Template</th>
                        <th>Ratio</th>
                        <th>CTR</th>
                        <th>ROAS</th>
                        <th>Score</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.variants.map((item) => (
                        <tr key={item.variantId}>
                          <td>
                            <input
                              type="radio"
                              name="winner-variant"
                              checked={selectedWinnerId === item.variantId}
                              disabled={disabled}
                              onChange={() => setSelectedWinnerId(item.variantId)}
                            />
                          </td>
                          <td>{item.variantId}</td>
                          <td>{item.templateId}</td>
                          <td>{item.ratio}</td>
                          <td>{(item.ctr * 100).toFixed(2)}%</td>
                          <td>{item.roas.toFixed(2)}x</td>
                          <td>{item.score.toFixed(2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
              </section>

              <section className="rb-create-section">
                <div className="rb-chip-row">
                  <span className="rb-field-label">Lock Winning Factors</span>
                  {LOCKABLE_FACTORS.map((factor) => (
                    <button
                      key={factor}
                      type="button"
                      className={`rb-chip ${lockFactors.includes(factor) ? 'is-active' : ''}`}
                      disabled={disabled}
                      onClick={() => toggleLock(factor)}
                    >
                      {factor}
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : null}
        </div>

        <div className="rb-create-footer">
          <span className="rb-create-hint">
            {selectedWinnerId ? `Selected winner: ${selectedWinnerId}` : 'Analyze CSV to unlock winner iteration'}
          </span>
          <button
            type="button"
            data-testid="attribution-iterate-btn"
            className="rb-btn rb-btn-primary"
            disabled={disabled || !selectedWinnerId}
            onClick={() => void handleIterate()}
          >
            {busy ? 'Iterating Child Batch…' : 'Iterate Winner Batch'}
          </button>
        </div>
      </div>
    </div>
  );
}
