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

export interface CreateBatchModalProps {
  readonly templates: readonly ReviewTemplateOptionDto[];
  readonly brandKits?: readonly ReviewBrandKitItemDto[] | undefined;
  readonly subjects?: readonly ReviewSubjectItemDto[] | undefined;
  readonly busy: boolean;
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
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read image file as data URL'));
      }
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

/** Modal wizard for uploading a product photo, choosing frameworks/ratios, and launching a batch. */
export function CreateBatchModal({
  templates,
  brandKits = [],
  subjects = [],
  busy,
  onUploadSubject,
  onSaveBrandKit,
  onSubmit,
  onClose,
}: CreateBatchModalProps) {
  const [mode, setMode] = useState<BatchMode>('matrix');
  const [renderMode, setRenderMode] = useState<BatchRenderMode>('v44');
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
  const effectiveSelectedTemplates =
    selectedTemplates.length > 0
      ? selectedTemplates.filter((id) => modeTemplates.some((t) => t.id === id))
      : defaultTemplatesForMode(templates, mode);

  const handleModeChange = (nextMode: BatchMode) => {
    setMode(nextMode);
    setSelectedTemplates(defaultTemplatesForMode(templates, nextMode));
  };

  const toggleItem = <T extends string>(
    list: readonly T[],
    item: T,
    setter: (next: T[]) => void,
  ) => {
    if (list.includes(item)) {
      if (list.length > 1) {
        setter(list.filter((v) => v !== item));
      }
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
      const uploaded = await onUploadSubject({
        name: cleanName,
        dataUrl,
        cutout: cutoutEnabled,
      });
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
      const dataUrl = await readFileAsDataUrl(file);
      setSceneDataUrl(dataUrl);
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
      setLocalError('Select at least one framework template.');
      return;
    }
    if (!headline.trim()) {
      setLocalError('Headline is required.');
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

  return (
    <div className="rb-canvas-backdrop" data-testid="create-batch-modal" role="dialog" aria-modal="true">
      <form className="rb-create-modal" onSubmit={(e) => void handleSubmit(e)}>
        <div className="rb-canvas-header">
          <div>
            <strong>Create New Batch</strong>
            <span className="rb-create-hint">Upload product photo, pick frameworks, render &amp; audit</span>
          </div>
          <button
            type="button"
            data-testid="create-batch-cancel-btn"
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
            <h2 className="rb-create-heading">1. Product &amp; Scene Assets</h2>
            <div className="rb-create-upload-grid">
              <div className="rb-upload-box">
                <label className="rb-field-label" htmlFor="create-subject-input">Product Photo</label>
                {subjects.length > 0 ? (
                  <select
                    data-testid="create-subject-select"
                    aria-label="Reuse saved product subject"
                    value={subjectResult?.subjectId ?? ''}
                    disabled={disabled}
                    onChange={(e) => handleSelectSavedSubject(e.target.value)}
                  >
                    <option value="">Upload new product photo…</option>
                    {subjects.map((sub) => (
                      <option key={sub.subjectId} value={sub.subjectId}>
                        Reuse: {sub.name}
                        {sub.lighting ? ` (${sub.lighting.temperatureBand} ~${sub.lighting.estimatedKelvin}K)` : ''}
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
                  <span>Auto local cutout &amp; trim</span>
                </label>
                {uploadingSubject ? <span className="rb-create-hint">Cutting out &amp; analyzing lighting…</span> : null}
                {subjectResult ? (
                  <div className="rb-upload-preview" data-testid="create-subject-preview">
                    {subjectResult.cutoutUrl ? (
                      <img src={subjectResult.cutoutUrl} alt={subjectResult.name} className="rb-upload-thumb" />
                    ) : null}
                    <div className="rb-upload-meta">
                      <strong>{subjectResult.name}</strong>
                      {lighting ? (
                        <span className="rb-lighting-pill" data-testid="create-subject-lighting">
                          {lighting.temperatureBand} ~{lighting.estimatedKelvin}K · {lighting.direction}
                        </span>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>
              <div className="rb-upload-box">
                <label className="rb-field-label" htmlFor="create-scene-input">Scene Background (Optional)</label>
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
                      Remove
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
                      <span>Auto-generate scene from lighting brief (BYOK / Studio)</span>
                    </label>
                    <span className="rb-create-hint">Leave unchecked for clean studio backdrop, or upload a scene photo for directional-shadow compositing.</span>
                  </>
                )}
              </div>
            </div>
          </section>
          <section className="rb-create-section">
            <h2 className="rb-create-heading">2. Frameworks, Ratios &amp; Locales</h2>
            <div className="rb-chip-row">
              <button
                type="button"
                data-testid="create-mode-matrix"
                className={`rb-chip ${mode === 'matrix' ? 'is-active' : ''}`}
                disabled={disabled}
                onClick={() => handleModeChange('matrix')}
              >
                Ad Matrix
              </button>
              <button
                type="button"
                data-testid="create-mode-series"
                className={`rb-chip ${mode === 'series' ? 'is-active' : ''}`}
                disabled={disabled}
                onClick={() => handleModeChange('series')}
              >
                Product Series
              </button>
              <span className="rb-field-label">Render</span>
              <button
                type="button"
                data-testid="create-render-mode-v44"
                className={`rb-chip ${renderMode === 'v44' ? 'is-active' : ''}`}
                disabled={disabled}
                onClick={() => setRenderMode('v44')}
              >
                Editable v44
              </button>
              <button
                type="button"
                data-testid="create-render-mode-native"
                className={`rb-chip ${renderMode === 'native-html' ? 'is-active' : ''}`}
                disabled={disabled}
                onClick={() => setRenderMode('native-html')}
              >
                Native HTML Fast (Lazy v44)
              </button>
            </div>
            <div className="rb-chip-row" data-testid="create-template-chips">
              {modeTemplates.map((tpl) => {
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
                    {tpl.name}
                  </button>
                );
              })}
            </div>
            <div className="rb-create-inline-controls">
              <div className="rb-chip-row">
                <span className="rb-field-label">Ratios</span>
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
                <span className="rb-field-label">Locales</span>
                {ALL_LOCALES.map((loc) => (
                  <button
                    key={loc}
                    type="button"
                    className={`rb-chip ${selectedLocales.includes(loc) ? 'is-active' : ''}`}
                    disabled={disabled}
                    onClick={() => toggleItem(selectedLocales, loc, setSelectedLocales)}
                  >
                    {loc}
                  </button>
                ))}
              </div>
              <label className="rb-inline-select">
                <span className="rb-field-label">Safe Zone</span>
                <select
                  value={safeZone}
                  disabled={disabled}
                  onChange={(e) => setSafeZone(e.target.value as SafeZoneId)}
                >
                  {ALL_SAFE_ZONES.map((sz) => (
                    <option key={sz} value={sz}>{sz}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section className="rb-create-section">
            <h2 className="rb-create-heading">3. Copy &amp; Brand</h2>
            {brandKits.length > 0 ? (
              <div className="rb-attr-toolbar">
                <select
                  data-testid="create-brand-select"
                  aria-label="Reuse saved brand kit"
                  value={selectedBrandId}
                  disabled={disabled}
                  onChange={(e) => handleSelectSavedBrand(e.target.value)}
                >
                  <option value="">Custom BrandKit…</option>
                  {brandKits.map((bk) => (
                    <option key={bk.brandId} value={bk.brandId}>
                      Reuse: {bk.name} ({bk.primary})
                    </option>
                  ))}
                </select>
                {onSaveBrandKit ? (
                  <button
                    type="button"
                    data-testid="create-save-brand-btn"
                    className="rb-btn rb-btn-secondary rb-btn-sm"
                    disabled={disabled || !brandName.trim()}
                    onClick={() => void handleSaveBrand()}
                  >
                    Save BrandKit
                  </button>
                ) : null}
              </div>
            ) : onSaveBrandKit ? (
              <div className="rb-attr-toolbar">
                <button
                  type="button"
                  data-testid="create-save-brand-btn"
                  className="rb-btn rb-btn-secondary rb-btn-sm"
                  disabled={disabled || !brandName.trim()}
                  onClick={() => void handleSaveBrand()}
                >
                  Save as Reusable BrandKit
                </button>
              </div>
            ) : null}
            <div className="rb-create-form-grid">
              <label className="rb-form-field">
                <span className="rb-field-label">Brand Name</span>
                <input type="text" value={brandName} disabled={disabled} onChange={(e) => setBrandName(e.target.value)} />
              </label>
              <label className="rb-form-field">
                <span className="rb-field-label">Brand Color</span>
                <input type="color" value={brandColor} disabled={disabled} onChange={(e) => setBrandColor(e.target.value)} />
              </label>
              <label className="rb-form-field rb-span-2">
                <span className="rb-field-label">Headline</span>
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
                <span className="rb-field-label">Subheadline</span>
                <input type="text" value={subheadline} disabled={disabled} onChange={(e) => setSubheadline(e.target.value)} />
              </label>
              <label className="rb-form-field rb-span-2">
                <span className="rb-field-label">Selling Points (one per line)</span>
                <textarea rows={3} value={calloutsText} disabled={disabled} onChange={(e) => setCalloutsText(e.target.value)} />
              </label>
              <label className="rb-form-field">
                <span className="rb-field-label">CTA</span>
                <input data-testid="create-cta-input" type="text" value={cta} disabled={disabled} onChange={(e) => setCta(e.target.value)} />
              </label>
            </div>
          </section>
        </div>
        <div className="rb-create-footer">
          <span className="rb-create-hint">
            Will generate {effectiveSelectedTemplates.length * selectedRatios.length * selectedLocales.length} variant(s)
          </span>
          <button
            type="submit"
            data-testid="create-batch-submit-btn"
            className="rb-btn rb-btn-primary"
            disabled={disabled}
          >
            {busy ? 'Generating & Auditing…' : 'Generate Batch'}
          </button>
        </div>
      </form>
    </div>
  );
}
