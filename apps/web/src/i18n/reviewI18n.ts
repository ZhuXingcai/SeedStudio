import { useCallback, useEffect, useState } from 'react';
import type { SafeZoneId } from '@seedstudio/orchestrator/types';

export type ReviewLang = 'zh' | 'en';

const STORAGE_KEY = 'seedstudio.ui.lang';

export function detectInitialLang(): ReviewLang {
  if (typeof window === 'undefined') return 'zh';
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'zh' || saved === 'en') return saved;
  } catch {
    void 0;
  }
  const navLang = typeof navigator !== 'undefined' ? navigator.language.toLowerCase() : 'zh';
  return navLang.startsWith('en') ? 'en' : 'zh';
}

export function useReviewLang(): {
  readonly lang: ReviewLang;
  readonly setLang: (next: ReviewLang) => void;
} {
  const [lang, setLangState] = useState<ReviewLang>(() => detectInitialLang());

  const setLang = useCallback((next: ReviewLang) => {
    setLangState(next);
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch {
        void 0;
      }
    }
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
      document.title = lang === 'zh' ? 'SeedStudio · 营销素材创意工作室' : 'SeedStudio · Creative Studio';
    }
  }, [lang]);

  return { lang, setLang };
}

const TEMPLATE_LABELS_ZH: Readonly<Record<string, string>> = {
  'feature-callout': '卖点标注海报',
  'bold-hook-hero': '首屏爆款主图',
  'price-anchor': '价格锚点促销',
  'us-vs-them': '竞品对比卡片',
  'before-after': '前后对比转化',
  'social-proof': '口碑评价证言',
  'ugc-note': '种草笔记卡片',
  'stat-shock': '数据冲击权威',
  'bundle-value': '礼盒组合价值',
  'checklist-reasons': '选购理由清单',
  'marketplace-main-hero': '平台主图 · 旗舰爆款首图',
  'marketplace-sku-matrix': '平台 SKU · 规格对比图',
  'pdp-ingredient-anatomy': '详情页 · 成分/结构拆解',
  'pdp-long-story': '详情长图 · 痛点与实测',
  'dtc-hero-banner': '独立站 · 官网首屏 Hero',
  'dtc-editorial-split': '独立站 · 杂志分屏画册',
  'dtc-bento-grid': '独立站 · Bento 卖点宫格',
  'clean-hero': '套图 · 精修白底主图',
  'lifestyle-banner': '套图 · 场景氛围横幅',
  'spec-table': '套图 · 核心参数表',
  'how-to-steps': '套图 · 使用步骤图',
  'whats-in-box': '套图 · 开箱清单图',
  'trust-guarantee': '套图 · 品质售后保障',
};

const TEMPLATE_LABELS_EN: Readonly<Record<string, string>> = {
  'feature-callout': 'Feature Callout',
  'bold-hook-hero': 'Bold Hook Hero',
  'price-anchor': 'Price Anchor Offer',
  'us-vs-them': 'Us vs Them',
  'before-after': 'Before & After',
  'social-proof': 'Social Proof',
  'ugc-note': 'UGC Native Note',
  'stat-shock': 'Stat Shock',
  'bundle-value': 'Bundle Value Stack',
  'checklist-reasons': 'Checklist Reasons',
  'marketplace-main-hero': 'Marketplace Main Hero',
  'marketplace-sku-matrix': 'Marketplace SKU Matrix',
  'pdp-ingredient-anatomy': 'PDP Ingredient Anatomy',
  'pdp-long-story': 'PDP Detail Story',
  'dtc-hero-banner': 'DTC Storefront Hero',
  'dtc-editorial-split': 'DTC Editorial Split',
  'dtc-bento-grid': 'DTC Bento Grid',
  'clean-hero': 'Series · Clean Hero',
  'lifestyle-banner': 'Series · Lifestyle Banner',
  'spec-table': 'Series · Spec Table',
  'how-to-steps': 'Series · How-to Steps',
  'whats-in-box': 'Series · What’s in Box',
  'trust-guarantee': 'Series · Trust Guarantee',
};

export function formatTemplateLabel(templateId: string, lang: ReviewLang, fallback?: string): string {
  const table = lang === 'zh' ? TEMPLATE_LABELS_ZH : TEMPLATE_LABELS_EN;
  return table[templateId] ?? fallback ?? templateId;
}

export function formatBatchStatus(status: string, lang: ReviewLang): string {
  if (lang === 'en') return status;
  switch (status) {
    case 'Ready':
      return '已就绪';
    case 'Planned':
      return '待排产';
    case 'AssetsReady':
      return '素材就绪';
    case 'Running':
      return '生成中';
    case 'Auditing':
      return '体检中';
    case 'PartialFailed':
      return '部分异常';
    case 'Reviewing':
      return '审图中';
    case 'Exported':
      return '已导出';
    default:
      return status;
  }
}

export function formatVariantStatus(status: string, lang: ReviewLang): string {
  if (lang === 'en') {
    if (status === 'kept') return 'Kept';
    if (status === 'rejected') return 'Rejected';
    if (status === 'ready') return 'Ready';
    if (status === 'failed') return 'Failed';
    return status;
  }
  switch (status) {
    case 'kept':
      return '已保留';
    case 'rejected':
      return '已淘汰';
    case 'ready':
      return '待审核';
    case 'failed':
      return '需修复';
    case 'queued':
      return '排队中';
    case 'running':
      return '渲染中';
    default:
      return status;
  }
}

export function formatLightingSummary(
  band: string,
  kelvin: number,
  direction: string,
  lang: ReviewLang,
): string {
  if (lang === 'en') {
    return `${band} ~${kelvin}K · ${direction}`;
  }
  const bandZh = band === 'warm' ? '暖光' : band === 'cool' ? '冷光' : '中性光';
  const dirMap: Readonly<Record<string, string>> = {
    'top-left': '左上光',
    'top-right': '右上光',
    'side-left': '左侧光',
    'side-right': '右侧光',
    front: '正面柔光',
  };
  return `${bandZh} ~${kelvin}K · ${dirMap[direction] ?? direction}`;
}

export function formatSafeZoneTab(mode: SafeZoneId, lang: ReviewLang): string {
  if (mode === 'none') return lang === 'zh' ? '关闭' : 'Off';
  if (mode === 'tiktok') return 'TikTok';
  if (mode === 'ig-reels') return 'IG Reels';
  return 'YT Shorts';
}
