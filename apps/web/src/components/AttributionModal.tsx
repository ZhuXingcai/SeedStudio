import { useState, type ChangeEvent } from 'react';
import type {
  AnalyzeAttributionResult,
  ReviewBoardBatchPayload,
  ReviewIterateBatchRequest,
} from '@seedstudio/orchestrator/types';
import { formatTemplateLabel, type ReviewLang } from '../i18n/reviewI18n';

export interface AttributionModalProps {
  readonly batch: ReviewBoardBatchPayload;
  readonly busy: boolean;
  readonly lang?: ReviewLang | undefined;
  readonly onAnalyze: (csvText: string) => Promise<AnalyzeAttributionResult>;
  readonly onIterate: (request: ReviewIterateBatchRequest) => Promise<void>;
  readonly onClose: () => void;
}

const LOCKABLE_FACTORS: readonly {
  readonly id: string;
  readonly zh: string;
  readonly en: string;
}[] = [
  { id: 'template', zh: '锁定模板框架', en: 'template' },
  { id: 'ratio', zh: '锁定画幅比例', en: 'ratio' },
  { id: 'locale', zh: '锁定语种', en: 'locale' },
  { id: 'angle', zh: '锁定切入点', en: 'angle' },
];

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

/** Atria-inspired ad attribution analytics and one-click winner iteration modal. */
export function AttributionModal({
  batch,
  busy,
  lang = 'zh',
  onAnalyze,
  onIterate,
  onClose,
}: AttributionModalProps) {
  const zh = lang === 'zh';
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
      setCsvText(await file.text());
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleAnalyze = async () => {
    if (!csvText.trim()) {
      setLocalError(zh ? '请先上传或粘贴广告投放报表 CSV。' : 'Paste or upload an ad performance CSV first.');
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
      setLocalError(zh ? '请选择一条赢家素材再发起裂变。' : 'Select a winning variant to iterate.');
      return;
    }
    setLocalError(null);
    try {
      await onIterate({ variantId: selectedWinnerId, lockFactors, maxVariants: 6 });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const disabled = busy || analyzing;
  const topWinner = report?.variants[0] ?? null;

  return (
    <div className="rb-canvas-backdrop" data-testid="attribution-modal" role="dialog" aria-modal="true">
      <div className="rb-create-modal">
        <div className="rb-modal-header">
          <div>
            <strong className="rb-modal-title">{zh ? '投放归因分析与赢家裂变' : 'Ad Attribution & Winner Iteration'}</strong>
            <span className="rb-create-hint">
              {zh
                ? `导入 Meta / TikTok 广告 CSV，自动识别高转化因子并生成下一轮赛马子批次`
                : `Import Meta/TikTok CSV for ${batch.batchId}`}
            </span>
          </div>
          <button
            type="button"
            data-testid="attribution-close-btn"
            className="rb-btn rb-btn-ghost rb-btn-sm"
            disabled={disabled}
            onClick={onClose}
          >
            {zh ? '关闭' : 'Close'}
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
                {zh ? '载入演示投放报表' : 'Load Demo Ad CSV'}
              </button>
              <button
                type="button"
                data-testid="attribution-analyze-btn"
                className="rb-btn rb-btn-obsidian rb-btn-sm"
                disabled={disabled || !csvText.trim()}
                onClick={() => void handleAnalyze()}
              >
                {analyzing ? (zh ? '分析中…' : 'Analyzing…') : zh ? '开始归因分析' : 'Analyze CSV'}
              </button>
            </div>
            <textarea
              data-testid="attribution-csv-textarea"
              className="rb-attr-textarea"
              rows={4}
              placeholder="ad_name,impressions,clicks,spend,conversions,revenue"
              value={csvText}
              disabled={disabled}
              onChange={(e) => setCsvText(e.target.value)}
            />
          </section>

          {report ? (
            <>
              <section className="rb-create-section" data-testid="attribution-results">
                {topWinner ? (
                  <div className="rb-kpi-grid">
                    <div className="rb-kpi-card">
                      <span className="rb-field-label">{zh ? '已匹配素材' : 'Matched'}</span>
                      <strong>{report.matchedRowCount}</strong>
                    </div>
                    <div className="rb-kpi-card is-highlight">
                      <span className="rb-field-label">{zh ? '冠军框架' : 'Top Framework'}</span>
                      <strong>{formatTemplateLabel(topWinner.templateId, lang)}</strong>
                    </div>
                    <div className="rb-kpi-card">
                      <span className="rb-field-label">{zh ? '冠军点击率 CTR' : 'Top CTR'}</span>
                      <strong>{(topWinner.ctr * 100).toFixed(2)}%</strong>
                    </div>
                    <div className="rb-kpi-card">
                      <span className="rb-field-label">{zh ? '冠军投产比 ROAS' : 'Top ROAS'}</span>
                      <strong>{topWinner.roas.toFixed(2)}x</strong>
                    </div>
                  </div>
                ) : (
                  <div className="rb-attr-summary">{report.summary}</div>
                )}

                {report.factorLift.length > 0 ? (
                  <div className="rb-chip-row">
                    {report.factorLift.slice(0, 6).map((item) => (
                      <span key={`${item.dimension}-${item.value}`} className="rb-lighting-pill">
                        {item.dimension === 'templateId'
                          ? formatTemplateLabel(item.value, lang)
                          : `${item.dimension}: ${item.value}`}{' '}
                        · CTR {(item.avgCtr * 100).toFixed(1)}% · ROAS {item.avgRoas.toFixed(2)}x
                      </span>
                    ))}
                  </div>
                ) : null}

                {report.variants.length > 0 ? (
                  <table className="rb-attr-table">
                    <thead>
                      <tr>
                        <th>{zh ? '选择' : 'Pick'}</th>
                        <th>{zh ? '框架' : 'Template'}</th>
                        <th>{zh ? '比例' : 'Ratio'}</th>
                        <th>CTR</th>
                        <th>ROAS</th>
                        <th>{zh ? '综合分' : 'Score'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.variants.map((item) => (
                        <tr
                          key={item.variantId}
                          className={selectedWinnerId === item.variantId ? 'is-selected-row' : ''}
                          onClick={() => setSelectedWinnerId(item.variantId)}
                        >
                          <td>
                            <input
                              type="radio"
                              name="winner-variant"
                              checked={selectedWinnerId === item.variantId}
                              disabled={disabled}
                              onChange={() => setSelectedWinnerId(item.variantId)}
                            />
                          </td>
                          <td>
                            <strong>{formatTemplateLabel(item.templateId, lang)}</strong>
                            <div className="rb-mono rb-muted-id">{item.variantId}</div>
                          </td>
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
                  <span className="rb-field-label">{zh ? '锁定高转化因子' : 'Lock Winning Factors'}</span>
                  {LOCKABLE_FACTORS.map((factor) => (
                    <button
                      key={factor.id}
                      type="button"
                      className={`rb-chip ${lockFactors.includes(factor.id) ? 'is-active' : ''}`}
                      disabled={disabled}
                      onClick={() => toggleLock(factor.id)}
                    >
                      {zh ? factor.zh : factor.en}
                    </button>
                  ))}
                </div>
              </section>
            </>
          ) : null}
        </div>

        <div className="rb-create-footer">
          <span className="rb-create-hint">
            {selectedWinnerId
              ? zh
                ? `已选定冠军素材：${selectedWinnerId}`
                : `Selected winner: ${selectedWinnerId}`
              : zh
                ? '完成归因分析后即可一键裂变下一轮子批次'
                : 'Analyze CSV to unlock winner iteration'}
          </span>
          <button
            type="button"
            data-testid="attribution-iterate-btn"
            className="rb-btn rb-btn-primary"
            disabled={disabled || !selectedWinnerId}
            onClick={() => void handleIterate()}
          >
            {busy
              ? zh
                ? '正在裂变并渲染子批次…'
                : 'Iterating Child Batch…'
              : zh
                ? '一键裂变赢家批次'
                : 'Iterate Winner Batch'}
          </button>
        </div>
      </div>
    </div>
  );
}
