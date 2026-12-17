import type { FreeformDocument, ScenePath } from './types'

export type RatioId = '1:1' | '4:5' | '9:16' | '16:9'

export interface SlotExtras {
  role?:
    | 'headline'
    | 'subheadline'
    | 'body'
    | 'cta'
    | 'price'
    | 'badge'
    | 'disclaimer'
    | 'hero-image'
    | 'logo'
    | 'comparison'
    | 'spec'
    | 'decoration'
  required?: boolean
  maxChars?: number
  maxLines?: number
  minFontScale?: number
  overflow?: 'shrink' | 'truncate' | 'spill'
  preserveCutout?: boolean
  contactShadow?: boolean
  safeZone?: 'tiktok' | 'ig-reels' | 'yt-shorts' | 'none'
  [key: string]: unknown
}

export interface SlotBindingEntry {
  slot: string
  nodeIds: string[]
  paths: ScenePath[]
  primaryNodeId: string
  primaryPath: ScenePath
  originalName?: string
  extras?: SlotExtras
  ratioRule?: string
  slideIndex: number
  slideId: string
}

export type SlotBindingMap = Record<string, SlotBindingEntry>

export interface HtmlImportNote {
  page: number
  target: string
  message: string
}

export type RasterRequest = {
  width: number
  height: number
  backgroundImage: string
  backgroundSize: string
  backgroundPosition: string
  backgroundRepeat: string
}

export interface SlotPrePassMeta {
  slot: string
  originalName?: string
  extras?: SlotExtras
  ratioRule?: string
}

export interface HtmlImportOptions {
  width?: number
  height?: number
  rasterize?: ((request: RasterRequest) => Promise<string | null>) | undefined
  slotMeta?: ReadonlyMap<unknown, SlotPrePassMeta> | undefined
  stripSlotPrefix?: boolean | undefined
}

export interface HtmlImportResult {
  document: FreeformDocument
  notes: HtmlImportNote[]
  slotBindings: SlotBindingMap
}

export interface HtmlImportPayload {
  source: string
  width?: number
  height?: number
  ratio?: RatioId
  preScript?: string
  stripSlotPrefix?: boolean
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface InspectedSlide {
  slideId: string
  nodes: Array<{ nodeId: string; rect: Rect }>
  texts: Array<{
    nodeId: string
    overflowY: number
    overflowX: number
    fitFontSize: number | null
    area: Rect | null
  }>
  paths?: Array<{ nodeId: string; bounds: Rect; mask?: string }>
  backdrops?: Array<{ nodeId: string; color: string }>
  imageError: string | null
}

export interface FontFallback {
  families: string[]
  note: string
}

export interface RenderPageOutput {
  format: 'png' | 'jpeg'
  scale: number
  quality: number
  long: boolean
  grid: boolean
}

export type RenderPayload =
  | { document: unknown; inspect?: boolean; output?: Partial<RenderPageOutput> }
  | { html: HtmlImportPayload }

export interface RenderPageSlide {
  slideId: string
  name: string
  width: number
  height: number
  dataUrl: string
  previewDataUrl: string
  tiles?: string[]
}

export interface RenderPageLong {
  dataUrl: string
  width: number
  height: number
  scale: number
}

export type RenderPageResult =
  | { ok: true; slides: RenderPageSlide[]; long?: RenderPageLong }
  | { ok: true; inspected: InspectedSlide[] }
  | { ok: true; imported: { document: FreeformDocument; notes: HtmlImportNote[]; slotBindings: SlotBindingMap } }
  | { ok: false; error: string }

export interface TemplateDecorationMark {
  name: string
  text: string
  fontSize: number
  width: number
  height: number
}

export interface TemplateAuditContext {
  templateNodeNames?: readonly string[]
  knownSamples?: ReadonlyMap<string, readonly string[] | ReadonlySet<string>> | Readonly<Record<string, readonly string[]>>
  templateDecorations?: readonly (string | TemplateDecorationMark)[]
  approvedColourPairs?: readonly [string, string][]
}
