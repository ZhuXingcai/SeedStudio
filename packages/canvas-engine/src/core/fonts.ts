export interface FontPreset {
  id: string
  label: string
}

export const FONTS = [
  { id: 'PingFang SC', label: '苹方 PingFang' },
  { id: "'Noto Sans SC', sans-serif", label: '思源黑体' },
  { id: "'Noto Serif SC', serif", label: '思源宋体' },
  { id: "'LXGW WenKai TC', cursive", label: '霞鹜文楷' },
  { id: "'ZCOOL XiaoWei', serif", label: '站酷小薇' },
  { id: 'Songti SC, serif', label: '系统宋体' },
  { id: 'system-ui, sans-serif', label: '系统默认' },
]

/**
 * Display faces the freeform editor adds for titles and posters (Google Fonts,
 * OFL): a Didone serif, a black grotesque, a script, a heavy Chinese display
 * face and a brush face.
 */
export const DISPLAY_FONTS = [
  { id: "'Playfair Display', serif", label: 'Playfair Display' },
  { id: "'Archivo Black', sans-serif", label: 'Archivo Black' },
  { id: "'Great Vibes', cursive", label: 'Great Vibes' },
  { id: "'ZCOOL QingKe HuangYou', sans-serif", label: '站酷黄油体' },
  { id: "'Ma Shan Zheng', cursive", label: '马善政毛笔' },
]

/** What the freeform font pickers offer: the shared fonts, then the display faces. */
export const FREEFORM_FONTS = [...FONTS, ...DISPLAY_FONTS]
