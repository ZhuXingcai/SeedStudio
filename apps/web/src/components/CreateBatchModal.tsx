import { useState, type ChangeEvent, type FormEvent } from 'react';
import type {
  BatchMode,
  BatchRenderMode,
  LocaleId,
  RatioId,
  ReviewBrandKitItemDto,
  ReviewBrandKitUpsertRequest,
  ReviewCreateBatchRequest,
  ReviewSubjectItemDto,
  ReviewSubjectUploadRequest,
  ReviewSubjectUploadResponse,
  ReviewTemplateOptionDto,
  SafeZoneId,
} from '@seedstudio/orchestrator/types';
import {
  formatLightingSummary,
  formatTemplateLabel,
  type ReviewLang,
} from '../i18n/reviewI18n';

export interface CreateBatchModalProps {
  readonly templates: readonly ReviewTemplateOptionDto[];
  readonly brandKits?: readonly ReviewBrandKitItemDto[] | undefined;
  readonly subjects?: readonly ReviewSubjectItemDto[] | undefined;
  readonly busy: boolean;
  readonly lang?: ReviewLang | undefined;
  readonly onUploadSubject: (
    request: ReviewSubjectUploadRequest,
  ) => Promise<ReviewSubjectUploadResponse>;
  readonly onSaveBrandKit?: (
    request: ReviewBrandKitUpsertRequest,
  ) => Promise<ReviewBrandKitItemDto>;
  readonly onSubmit: (request: ReviewCreateBatchRequest) => Promise<void>;
  readonly onClose: () => void;
}

const ALL_RATIOS: readonly RatioId[] = ['4:5', '1:1', '9:16', '16:9'];
const ALL_LOCALES: readonly LocaleId[] = ['en', 'zh', 'de', 'fr', 'es', 'ja', 'ko'];
const ALL_SAFE_ZONES: readonly SafeZoneId[] = ['none', 'tiktok', 'ig-reels', 'yt-shorts'];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image file as data URL'));
    };
    reader.onerror = () => reject(new Error('Failed to read selected image file'));
    reader.readAsDataURL(file);
  });
}

function defaultTemplatesForMode(
  templates: readonly ReviewTemplateOptionDto[],
  mode: BatchMode,
): string[] {
  const matching = templates.filter((t) => t.mode === mode || t.mode === 'both');
  if (mode === 'matrix') {
    const preferred = ['feature-callout', 'bold-hook-hero'].filter((id) =>
      matching.some((t) => t.id === id),
    );
    if (preferred.length > 0) return preferred;
  }
  return matching.slice(0, 2).map((t) => t.id);
}

/** Two-column Creative Atelier modal for product/scene ingestion, framework selection, and batch launch. */
export function CreateBatchModal({
  templates,
  brandKits = [],
  subjects = [],
  busy,
  lang = 'zh',
  onUploadSubject,
  onSaveBrandKit,
  onSubmit,
  onClose,
}: CreateBatchModalProps) {
  const zh = lang === 'zh';
  const [mode, setMode] = useState<BatchMode>('matrix');
  const [templateGroup, setTemplateGroup] = useState<'all' | 'marketplace' | 'dtc' | 'ads'>('all');
  const [renderMode, setRenderMode] = useState<BatchRenderMode>('native-html');
  const [selectedTemplates, setSelectedTemplates] = useState<string[]>(() =>
    defaultTemplatesForMode(templates, 'matrix'),
  );
  const [selectedRatios, setSelectedRatios] = useState<RatioId[]>(['4:5']);
  const [selectedLocales, setSelectedLocales] = useState<LocaleId[]>(['en']);
  const [safeZone, setSafeZone] = useState<SafeZoneId>('none');
  const [selectedBrandId, setSelectedBrandId] = useState<string>('');
  const [brandName, setBrandName] = useState<string>('Lumina Lab');
  const [brandColor, setBrandColor] = useState<string>('#245a46');
  const [savingBrand, setSavingBrand] = useState<boolean>(false);
  const [headline, setHeadline] = useState<string>('Glass-Skin Hydration in 30 Seconds');
  const [subheadline, setSubheadline] = useState<string>(
    'Lightweight botanical serum built for daily barrier glow',
  );
  const [calloutsText, setCalloutsText] = useState<string>(
    'Cold-pressed botanical extracts\nFast-absorbing velvet finish\nZero sticky residue',
  );
  const [cta, setCta] = useState<string>('Shop Now');
  const [cutoutEnabled, setCutoutEnabled] = useState<boolean>(true);
  const [autoGenerateScenes, setAutoGenerateScenes] = useState<boolean>(false);
  const [subjectResult, setSubjectResult] = useState<ReviewSubjectUploadResponse | null>(null);
  const [uploadingSubject, setUploadingSubject] = useState<boolean>(false);
  const [sceneDataUrl, setSceneDataUrl] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const modeTemplates = templates.filter((t) => t.mode === mode || t.mode === 'both');
  const visibleTemplates =
    mode === 'series' || templateGroup === 'all'
      ? modeTemplates
      : modeTemplates.filter((t) => {
          if (templateGroup === 'marketplace') {
            return t.category === 'marketplace' || t.category === 'pdp-detail';
          }
          if (templateGroup === 'dtc') {
            return t.category === 'dtc-storefront';
          }
          return (
            t.category !== 'marketplace' &&
            t.category !== 'pdp-detail' &&
            t.category !== 'dtc-storefront'
          );
        });
  const effectiveSelectedTemplates =
    selectedTemplates.length > 0
      ? selectedTemplates.filter((id) => modeTemplates.some((t) => t.id === id))
      : defaultTemplatesForMode(templates, mode);

  const handleModeChange = (nextMode: BatchMode) => {
    setMode(nextMode);
    setSelectedTemplates(defaultTemplatesForMode(templates, nextMode));
  };

  const toggleItem = <T extends string>(list: readonly T[], item: T, setter: (next: T[]) => void) => {
    if (list.includes(item)) {
      if (list.length > 1) setter(list.filter((v) => v !== item));
      return;
    }
    setter([...list, item]);
  };

  const handleSubjectFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    setUploadingSubject(true);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '') || 'Product Subject';
      const uploaded = await onUploadSubject({ name: cleanName, dataUrl, cutout: cutoutEnabled });
      setSubjectResult(uploaded);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      setUploadingSubject(false);
    }
  };

  const handleSceneFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setLocalError(null);
    try {
      setSceneDataUrl(await readFileAsDataUrl(file));
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const handleSelectSavedSubject = (subjectId: string) => {
    if (!subjectId) {
      setSubjectResult(null);
      return;
    }
    const found = subjects.find((s) => s.subjectId === subjectId);
    if (found) {
      setSubjectResult({
        subjectId: found.subjectId,
        name: found.name,
        cutoutAssetId: found.cutoutAssetId,
        cutoutUrl: found.cutoutUrl,
        lighting: found.lighting,
      });
    }
  };

  const handleSelectSavedBrand = (brandId: string) => {
    setSelectedBrandId(brandId);
    const found = brandKits.find((b) => b.brandId === brandId);
    if (found) {
      setBrandName(found.name);
      setBrandColor(found.primary);
    }
  };

  const handleSaveBrand = async () => {
    if (!onSaveBrandKit || !brandName.trim()) return;
    setSavingBrand(true);
    setLocalError(null);
    try {
      const saved = await onSaveBrandKit({
        ...(selectedBrandId ? { id: selectedBrandId } : {}),
        name: brandName.trim(),
        primary: brandColor,
        defaultLocale: selectedLocales[0] ?? 'en',
      });
      setSelectedBrandId(saved.brandId);
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    } finally {
      setSavingBrand(false);
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setLocalError(null);
    if (effectiveSelectedTemplates.length === 0) {
      setLocalError(zh ? '请至少选择 1 套模板框架。' : 'Select at least one framework template.');
      return;
    }
    if (!headline.trim()) {
      setLocalError(zh ? '请填写核心主标题。' : 'Headline is required.');
      return;
    }
    const callouts = calloutsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    try {
      await onSubmit({
        mode,
        renderMode,
        templateIds: effectiveSelectedTemplates,
        ratios: selectedRatios,
        locales: selectedLocales,
        safeZone,
        ...(selectedBrandId ? { brandId: selectedBrandId } : {}),
        brandName: brandName.trim() || 'Studio Brand',
        brandColor,
        headline: headline.trim(),
        ...(subheadline.trim() ? { subheadline: subheadline.trim() } : {}),
        ...(cta.trim() ? { cta: cta.trim() } : {}),
        ...(callouts.length > 0 ? { callouts } : {}),
        ...(subjectResult ? { subjectId: subjectResult.subjectId } : {}),
        ...(sceneDataUrl ? { sceneDataUrl } : {}),
        ...(!sceneDataUrl && autoGenerateScenes ? { autoGenerateScenes: true } : {}),
        cutoutOverlay: Boolean(subjectResult && (sceneDataUrl || autoGenerateScenes)),
      });
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error));
    }
  };

  const disabled = busy || uploadingSubject || savingBrand;
  const lighting = subjectResult?.lighting ?? null;
  const variantTotal =
    effectiveSelectedTemplates.length * selectedRatios.length * selectedLocales.length;

  return (
    <div className="rb-canvas-backdrop" data-testid="create-batch-modal" role="dialog" aria-modal="true">
      <form className="rb-create-modal rb-atelier-modal" onSubmit={(e) => void handleSubmit(e)}>
        <div className="rb-modal-header">
          <div>
            <strong className="rb-modal-title">{zh ? '新建批量素材任务' : 'Create New Batch'}</strong>
            <span className="rb-create-hint">
              {zh
                ? '上传商品图自动抠图识别光影，选择框架与尺寸一键批量出图'
                : 'Upload product photo, pick frameworks, render & audit'}
            </span>
          </div>
          <button
            type="button"
            data-testid="create-batch-cancel-btn"
            className="rb-btn rb-btn-ghost rb-btn-sm"
            disabled={disabled}
            onClick={onClose}
          >
            {zh ? '关闭' : 'Close'}
          </button>
        </div>

        {localError ? <div className="rb-error-banner rb-modal-error" role="alert">{localError}</div> : null}

        <div className="rb-atelier-grid">
          <aside className="rb-atelier-sidebar">
            <h2 className="rb-create-heading">{zh ? '1. 商品与场景素材' : '1. Product & Scene Assets'}</h2>
            <div className="rb-upload-box">
              <label className="rb-field-label" htmlFor="create-subject-input">
                {zh ? '商品实拍图' : 'Product Photo'}
              </label>
              {subjects.length > 0 ? (
                <select
                  data-testid="create-subject-select"
                  aria-label="Reuse saved product subject"
                  className="rb-studio-select"
                  value={subjectResult?.subjectId ?? ''}
                  disabled={disabled}
                  onChange={(e) => handleSelectSavedSubject(e.target.value)}
                >
                  <option value="">{zh ? '或选择历史已抠图商品…' : 'Reuse saved product…'}</option>
                  {subjects.map((sub) => (
                    <option key={sub.subjectId} value={sub.subjectId}>
                      {zh ? '复用：' : 'Reuse: '}
                      {sub.name}
                      {sub.lighting
                        ? ` (${formatLightingSummary(sub.lighting.temperatureBand, sub.lighting.estimatedKelvin, sub.lighting.direction, lang)})`
                        : ''}
                    </option>
                  ))}
                </select>
              ) : null}
              <input
                id="create-subject-input"
                data-testid="create-subject-file-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={disabled}
                onChange={(e) => void handleSubjectFile(e)}
              />
              <label className="rb-check-row">
                <input
                  type="checkbox"
                  checked={cutoutEnabled}
                  disabled={disabled}
                  onChange={(e) => setCutoutEnabled(e.target.checked)}
                />
                <span>{zh ? '本地免 Key 自动抠图并裁白边' : 'Auto local cutout & trim'}</span>
              </label>
              {uploadingSubject ? (
                <span className="rb-create-hint">
                  {zh ? '正在抠图并估算色温/主光源方向…' : 'Cutting out & analyzing lighting…'}
                </span>
              ) : null}
              {subjectResult ? (
                <div className="rb-upload-preview" data-testid="create-subject-preview">
                  {subjectResult.cutoutUrl ? (
                    <img src={subjectResult.cutoutUrl} alt={subjectResult.name} className="rb-upload-thumb" />
                  ) : null}
                  <div className="rb-upload-meta">
                    <strong>{subjectResult.name}</strong>
                    {lighting ? (
                      <span className="rb-lighting-pill" data-testid="create-subject-lighting">
                        {formatLightingSummary(lighting.temperatureBand, lighting.estimatedKelvin, lighting.direction, lang)}
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="rb-upload-box">
              <label className="rb-field-label" htmlFor="create-scene-input">
                {zh ? '场景底图（可选）' : 'Scene Background (Optional)'}
              </label>
              <input
                id="create-scene-input"
                data-testid="create-scene-file-input"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={disabled}
                onChange={(e) => void handleSceneFile(e)}
              />
              {sceneDataUrl ? (
                <div className="rb-upload-preview">
                  <img src={sceneDataUrl} alt="Scene background" className="rb-upload-thumb" />
                  <button
                    type="button"
                    className="rb-btn rb-btn-sm rb-btn-secondary"
                    disabled={disabled}
                    onClick={() => setSceneDataUrl(null)}
                  >
                    {zh ? '移除底图' : 'Remove'}
                  </button>
                </div>
              ) : (
                <>
                  <label className="rb-check-row">
                    <input
                      data-testid="create-auto-scenes-toggle"
                      type="checkbox"
                      checked={autoGenerateScenes}
                      disabled={disabled}
                      onChange={(e) => setAutoGenerateScenes(e.target.checked)}
                    />
                    <span>{zh ? '按光影 Prompt 自动生成场景底图' : 'Auto-generate scene from lighting brief'}</span>
                  </label>
                  <span className="rb-create-hint">
                    {zh
                      ? '留空则用纯净画廊底色；上传实拍或 AI 场景图可自动叠加方向接触阴影。'
                      : 'Leave blank for clean studio backdrop, or upload a scene for directional shadow compositing.'}
                  </span>
                </>
              )}
            </div>
          </aside>

          <div className="rb-atelier-main">
            <section className="rb-create-section">
              <h2 className="rb-create-heading">{zh ? '2. 生成模式、框架与尺寸' : '2. Frameworks, Ratios & Locales'}</h2>
              <div className="rb-chip-row">
                <button
                  type="button"
                  data-testid="create-mode-matrix"
                  className={`rb-chip ${mode === 'matrix' ? 'is-active' : ''}`}
                  disabled={disabled}
                  onClick={() => handleModeChange('matrix')}
                >
                  {zh ? '投流测试矩阵' : 'Ad Matrix'}
                </button>
                <button
                  type="button"
                  data-testid="create-mode-series"
                  className={`rb-chip ${mode === 'series' ? 'is-active' : ''}`}
                  disabled={disabled}
                  onClick={() => handleModeChange('series')}
                >
                  {zh ? '一致性商品套图' : 'Product Series'}
                </button>
                <span className="rb-chip-sep" aria-hidden="true" />
                <button
                  type="button"
                  data-testid="create-render-mode-native"
                  className={`rb-chip ${renderMode === 'native-html' ? 'is-active' : ''}`}
                  disabled={disabled}
                  onClick={() => setRenderMode('native-html')}
                >
                  {zh ? '极速原生直出（懒转活图层）' : 'Native HTML Fast (Lazy v44)'}
                </button>
                <button
                  type="button"
                  data-testid="create-render-mode-v44"
                  className={`rb-chip ${renderMode === 'v44' ? 'is-active' : ''}`}
                  disabled={disabled}
                  onClick={() => setRenderMode('v44')}
                >
                  {zh ? '全量 v44 活图层' : 'Editable v44'}
                </button>
              </div>

              {mode === 'matrix' ? (
                <div className="rb-chip-row">
                  <span className="rb-field-label">{zh ? '场景分类' : 'Scenario'}</span>
                  {(
                    [
                      ['all', '全部框架 (17)', 'All (17)'],
                      ['marketplace', '平台电商 · 主图/SKU/详情', 'Marketplace & PDP'],
                      ['dtc', '独立站 · 首屏/分屏/Bento', 'DTC Storefront'],
                      ['ads', '效果投流广告', 'Performance Ads'],
                    ] as const
                  ).map(([key, labelZh, labelEn]) => (
                    <button
                      key={key}
                      type="button"
                      className={`rb-chip ${templateGroup === key ? 'is-active' : ''}`}
                      disabled={disabled}
                      onClick={() => setTemplateGroup(key)}
                    >
                      {zh ? labelZh : labelEn}
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="rb-chip-row" data-testid="create-template-chips">
                {visibleTemplates.map((tpl) => {
                  const active = effectiveSelectedTemplates.includes(tpl.id);
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      data-testid={`create-template-${tpl.id}`}
                      className={`rb-chip ${active ? 'is-active' : ''}`}
                      disabled={disabled}
                      onClick={() => toggleItem(effectiveSelectedTemplates, tpl.id, setSelectedTemplates)}
                    >
                      {formatTemplateLabel(tpl.id, lang, tpl.name)}
                    </button>
                  );
                })}
              </div>

              <div className="rb-create-inline-controls">
                <div className="rb-chip-row">
                  <span className="rb-field-label">{zh ? '画幅' : 'Ratios'}</span>
                  {ALL_RATIOS.map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      className={`rb-chip ${selectedRatios.includes(ratio) ? 'is-active' : ''}`}
                      disabled={disabled}
                      onClick={() => toggleItem(selectedRatios, ratio, setSelectedRatios)}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
                <div className="rb-chip-row">
                  <span className="rb-field-label">{zh ? '语种' : 'Locales'}</span>
                  {ALL_LOCALES.map((loc) => (
                    <button
                      key={loc}
                      type="button"
                      className={`rb-chip ${selectedLocales.includes(loc) ? 'is-active' : ''}`}
                      disabled={disabled}
                      onClick={() => toggleItem(selectedLocales, loc, setSelectedLocales)}
                    >
                      {loc.toUpperCase()}
                    </button>
                  ))}
                </div>
                <label className="rb-inline-select">
                  <span className="rb-field-label">{zh ? '安全区' : 'Safe Zone'}</span>
                  <select
                    className="rb-studio-select"
                    value={safeZone}
                    disabled={disabled}
                    onChange={(e) => setSafeZone(e.target.value as SafeZoneId)}
                  >
                    {ALL_SAFE_ZONES.map((sz) => (
                      <option key={sz} value={sz}>{sz === 'none' ? (zh ? '关闭' : 'none') : sz}</option>
                    ))}
                  </select>
                </label>
              </div>
            </section>

            <section className="rb-create-section">
              <h2 className="rb-create-heading">{zh ? '3. 品牌规范与营销文案' : '3. Copy & Brand'}</h2>
              <div className="rb-attr-toolbar">
                {brandKits.length > 0 ? (
                  <select
                    data-testid="create-brand-select"
                    aria-label="Reuse saved brand kit"
                    className="rb-studio-select"
                    value={selectedBrandId}
                    disabled={disabled}
                    onChange={(e) => handleSelectSavedBrand(e.target.value)}
                  >
                    <option value="">{zh ? '自定义品牌规范…' : 'Custom BrandKit…'}</option>
                    {brandKits.map((bk) => (
                      <option key={bk.brandId} value={bk.brandId}>
                        {zh ? '复用：' : 'Reuse: '}
                        {bk.name} ({bk.primary})
                      </option>
                    ))}
                  </select>
                ) : null}
                {onSaveBrandKit ? (
                  <button
                    type="button"
                    data-testid="create-save-brand-btn"
                    className="rb-btn rb-btn-secondary rb-btn-sm"
                    disabled={disabled || !brandName.trim()}
                    onClick={() => void handleSaveBrand()}
                  >
                    {zh ? '保存为可复用 BrandKit' : 'Save BrandKit'}
                  </button>
                ) : null}
              </div>

              <div className="rb-create-form-grid">
                <label className="rb-form-field">
                  <span className="rb-field-label">{zh ? '品牌名称' : 'Brand Name'}</span>
                  <input type="text" value={brandName} disabled={disabled} onChange={(e) => setBrandName(e.target.value)} />
                </label>
                <label className="rb-form-field">
                  <span className="rb-field-label">{zh ? '品牌主色' : 'Brand Color'}</span>
                  <div className="rb-color-picker-wrap">
                    <input type="color" value={brandColor} disabled={disabled} onChange={(e) => setBrandColor(e.target.value)} />
                    <span className="rb-mono">{brandColor}</span>
                  </div>
                </label>
                <label className="rb-form-field rb-span-2">
                  <span className="rb-field-label">{zh ? '核心主标题' : 'Headline'}</span>
                  <input
                    data-testid="create-headline-input"
                    type="text"
                    required
                    value={headline}
                    disabled={disabled}
                    onChange={(e) => setHeadline(e.target.value)}
                  />
                </label>
                <label className="rb-form-field rb-span-2">
                  <span className="rb-field-label">{zh ? '副标题说明' : 'Subheadline'}</span>
                  <input type="text" value={subheadline} disabled={disabled} onChange={(e) => setSubheadline(e.target.value)} />
                </label>
                <label className="rb-form-field rb-span-2">
                  <span className="rb-field-label">{zh ? '核心卖点（每行一条）' : 'Selling Points (one per line)'}</span>
                  <textarea rows={3} value={calloutsText} disabled={disabled} onChange={(e) => setCalloutsText(e.target.value)} />
                </label>
                <label className="rb-form-field">
                  <span className="rb-field-label">{zh ? '行动按钮 (CTA)' : 'CTA'}</span>
                  <input data-testid="create-cta-input" type="text" value={cta} disabled={disabled} onChange={(e) => setCta(e.target.value)} />
                </label>
              </div>
            </section>
          </div>
        </div>

        <div className="rb-create-footer">
          <span className="rb-create-hint">
            {zh
              ? `本次将批量生成并体检 ${variantTotal} 张素材`
              : `Will generate ${variantTotal} variant(s)`}
          </span>
          <button
            type="submit"
            data-testid="create-batch-submit-btn"
            className="rb-btn rb-btn-primary"
            disabled={disabled}
          >
            {busy
              ? zh
                ? '正在渲染与体检中…'
                : 'Generating & Auditing…'
              : zh
                ? `立即生成 ${variantTotal} 张素材`
                : 'Generate Batch'}
          </button>
        </div>
      </form>
    </div>
  );
}
