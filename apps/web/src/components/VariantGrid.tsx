import type { ReviewVariantCard, SafeZoneId } from '@seedstudio/orchestrator/types';
import type { ReviewLang } from '../i18n/reviewI18n';
import { VariantCard } from './VariantCard';

export interface VariantGridProps {
  readonly variants: readonly ReviewVariantCard[];
  readonly totalInBatch: number;
  readonly safeAreaMode: SafeZoneId;
  readonly selectedIds: ReadonlySet<string>;
  readonly focusedVariantId: string | null;
  readonly compareIds: readonly string[];
  readonly busy?: boolean | undefined;
  readonly lang?: ReviewLang | undefined;
  readonly onFocusVariant: (variantId: string) => void;
  readonly onToggleSelect: (variantId: string) => void;
  readonly onToggleCompare: (variantId: string) => void;
  readonly onKeep: (variantId: string) => void;
  readonly onReject: (variantId: string) => void;
  readonly onOpenCanvas: (variantId: string) => void;
  readonly onPreviewVariant?: ((variantId: string) => void) | undefined;
  readonly onResetFilters: () => void;
  readonly onOpenCreateBatch?: (() => void) | undefined;
}

/** Responsive creative gallery grid with editorial empty-state prompts. */
export function VariantGrid({
  variants,
  totalInBatch,
  safeAreaMode,
  selectedIds,
  focusedVariantId,
  compareIds,
  busy = false,
  lang = 'zh',
  onFocusVariant,
  onToggleSelect,
  onToggleCompare,
  onKeep,
  onReject,
  onOpenCanvas,
  onPreviewVariant,
  onResetFilters,
  onOpenCreateBatch,
}: VariantGridProps) {
  const zh = lang === 'zh';
  return (
    <main className="rb-grid-wrap" data-testid="variant-grid">
      {variants.length === 0 ? (
        <div className="rb-empty-state">
          <p className="rb-empty-title">
            {totalInBatch === 0
              ? zh
                ? '当前批次还没有已生成的营销素材'
                : 'This batch has no rendered variants yet.'
              : zh
                ? '当前筛选条件下没有匹配的素材'
                : 'No variants match the active filters.'}
          </p>
          <p className="rb-empty-sub">
            {totalInBatch === 0
              ? zh
                ? '上传一张商品实拍图，选择广告框架与尺寸，几秒内批量产出可精修的投流海报。'
                : 'Upload a product photo and pick ad frameworks to batch-generate editable creatives.'
              : zh
                ? '尝试放宽模板、画幅比例或审核状态条件查看全部作品。'
                : 'Try resetting active template, ratio, or decision filters.'}
          </p>
          {totalInBatch > 0 ? (
            <button
              type="button"
              className="rb-btn rb-btn-secondary"
              onClick={onResetFilters}
            >
              {zh ? '清空全部筛选' : 'Clear Filters'}
            </button>
          ) : onOpenCreateBatch ? (
            <button
              type="button"
              className="rb-btn rb-btn-primary"
              onClick={onOpenCreateBatch}
            >
              {zh ? '+ 立即新建批次' : '+ Create First Batch'}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="rb-grid">
          {variants.map((card) => (
            <VariantCard
              key={card.variantId}
              card={card}
              safeAreaMode={safeAreaMode}
              selected={selectedIds.has(card.variantId)}
              focused={focusedVariantId === card.variantId}
              compared={compareIds.includes(card.variantId)}
              busy={busy}
              lang={lang}
              onFocus={onFocusVariant}
              onToggleSelect={onToggleSelect}
              onToggleCompare={onToggleCompare}
              onKeep={onKeep}
              onReject={onReject}
              onOpenCanvas={onOpenCanvas}
              onPreview={onPreviewVariant}
            />
          ))}
        </div>
      )}
    </main>
  );
}
