import { Suspense, lazy, useEffect, useRef, useState } from 'react';
import type { FreeformDocument } from '@seedstudio/canvas-engine';
import type { SafeAreaOverlayRect } from '@seedstudio/canvas-engine/ui';
import type { SafeZoneId } from '@seedstudio/orchestrator/types';
import type { ReviewLang } from '../i18n/reviewI18n';
import type { CanvasEditingSession } from '../state/useReviewBoardState';
import {
  computeSafeAreaBands,
  formatSafeAreaLabel,
  resolveCanvasImageSrc,
} from '../utils/reviewFilters';

let canvasSetLangFn: ((lang: 'zh' | 'en') => void) | null = null;
let pendingCanvasLang: 'zh' | 'en' = 'zh';

const LazySingleImageCanvasEditor = lazy(() =>
  import('@seedstudio/canvas-engine/ui').then((mod) => {
    canvasSetLangFn = mod.setLang;
    mod.setLang(pendingCanvasLang);
    return {
      default: mod.SingleImageCanvasEditor,
    };
  }),
);

export interface CanvasModalProps {
  readonly session: CanvasEditingSession;
  readonly activeSafeArea: SafeZoneId;
  readonly lang?: ReviewLang | undefined;
  readonly onSave: (doc: FreeformDocument) => Promise<void>;
  readonly onCancel: () => void;
}

/** On-demand SingleImageCanvasEditor modal mounting one variant v44 document with live language sync. */
export function CanvasModal({
  session,
  activeSafeArea,
  lang = 'zh',
  onSave,
  onCancel,
}: CanvasModalProps) {
  const zh = lang === 'zh';
  const latestDocRef = useRef<FreeformDocument>(session.initialDocument);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    latestDocRef.current = session.initialDocument;
  }, [session.initialDocument]);

  useEffect(() => {
    pendingCanvasLang = lang;
    if (canvasSetLangFn) {
      canvasSetLangFn(lang);
    }
  }, [lang]);

  const effectiveSafeZone =
    activeSafeArea !== 'none' ? activeSafeArea : session.safeZone;
  const bands =
    effectiveSafeZone !== 'none'
      ? computeSafeAreaBands(
          { ratio: session.ratio, safeAreaInsets: session.safeAreaInsets },
          effectiveSafeZone,
        )
      : null;

  const safeAreaOverlay: SafeAreaOverlayRect | undefined =
    bands && bands.hasOcclusion
      ? {
          x: bands.safeRect.x,
          y: bands.safeRect.y,
          width: bands.safeRect.width,
          height: bands.safeRect.height,
          label: formatSafeAreaLabel(effectiveSafeZone),
        }
      : undefined;

  const handleSave = async (docOverride?: FreeformDocument) => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(docOverride ?? latestDocRef.current);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      data-testid="canvas-modal"
      className="rb-canvas-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Refine layers for ${session.variantId}`}
    >
      <div className="rb-canvas-shell">
        <div className="rb-canvas-header">
          <div className="rb-canvas-title-group">
            <strong>{zh ? '单图活图层精修' : 'Layer Refinement'}</strong>
            <span className="rb-mono rb-muted-id">{session.variantId}</span>
            <span className="rb-tag-pill">{session.ratio}</span>
            <span className="rb-tag-pill">{session.locale.toUpperCase()}</span>
            {effectiveSafeZone !== 'none' ? (
              <span className="rb-tag-pill">
                {formatSafeAreaLabel(effectiveSafeZone)}
              </span>
            ) : null}
          </div>

          <div className="rb-canvas-header-actions">
            {saveError ? (
              <span className="rb-inline-error" role="alert">
                {saveError}
              </span>
            ) : null}
            <button
              type="button"
              data-testid="canvas-cancel-btn"
              className="rb-btn rb-btn-secondary"
              disabled={saving}
              onClick={onCancel}
            >
              {zh ? '取消' : 'Cancel'}
            </button>
            <button
              type="button"
              data-testid="canvas-save-btn"
              className="rb-btn rb-btn-primary"
              disabled={saving}
              onClick={() => {
                void handleSave();
              }}
            >
              {saving
                ? zh
                  ? '保存并重渲染中…'
                  : 'Saving & Rendering…'
                : zh
                  ? '保存并重渲染'
                  : 'Save & Re-render'}
            </button>
          </div>
        </div>

        <div data-testid="canvas-editor-root" className="rb-canvas-editor-root">
          <Suspense
            fallback={
              <div className="rb-canvas-loading">
                {zh ? '正在加载活图层画布编辑器…' : 'Loading SingleImageCanvasEditor…'}
              </div>
            }
          >
            <LazySingleImageCanvasEditor
              key={lang}
              initialDocument={session.initialDocument}
              resolveImageSrc={resolveCanvasImageSrc}
              onChange={(doc) => {
                latestDocRef.current = doc;
              }}
              title={`${session.variantId} (${session.ratio})`}
              isActive={!saving}
              {...(safeAreaOverlay ? { safeAreaOverlay } : {})}
            />
          </Suspense>
        </div>
      </div>
    </div>
  );
}
