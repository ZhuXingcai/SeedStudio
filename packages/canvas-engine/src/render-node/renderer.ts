import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser } from 'playwright-core'
import { buildPdf, pdfPageFor } from '../core/exportPdf'
import { gridCells, isGridPage } from '../core/exportGrid'
import type {
  FontFallback,
  HtmlImportNote,
  HtmlImportPayload,
  InspectedSlide,
  RatioId,
  RenderPageLong,
  RenderPageOutput,
  RenderPageSlide,
  RenderPayload,
  SlotBindingMap,
} from '../core/renderTypes'
import { normalizeFreeformDocument } from '../core/sceneDocument'
import type { FreeformDocument } from '../core/types'
import { BrowserPool, type BrowserPoolOptions } from './browserPool'
import { createStaticServer } from './staticServer'
import {
  browserFetcher,
  FontCache,
  fontCacheDir,
  fontsSource,
  payloadFontStacks,
  WebFontRoutes,
} from './webFonts'

const RENDER_TIMEOUT_MS = 120_000

export interface RenderFile {
  path: string
  slideId?: string | undefined
  name?: string | undefined
  pages?: Array<{ slideId: string; name: string }> | undefined
  width: number
  height: number
  scale?: number | undefined
  tile?: number | undefined
  bytes: number
}

export interface RenderPreview {
  slideId: string
  name: string
  dataUrl: string
}

export interface RenderSuccess {
  ok: true
  files: RenderFile[]
  distDir: string
  previews: RenderPreview[]
  fonts?: FontFallback | undefined
}

export type RenderResult =
  | RenderSuccess
  | { ok: false; error: string }

export interface RenderOptions {
  outputDir: string
  baseName?: string | undefined
  slideIds?: string[] | undefined
  format?: 'png' | 'jpeg' | 'pdf' | undefined
  scale?: 1 | 2 | undefined
  quality?: number | undefined
  long?: boolean | undefined
  grid?: boolean | undefined
  renderDistDir?: string | undefined
}

interface PageResult {
  ok?: boolean
  error?: string
  slides?: RenderPageSlide[]
  long?: RenderPageLong
  inspected?: InspectedSlide[]
  imported?: { document: unknown; notes: HtmlImportNote[]; slotBindings?: SlotBindingMap }
  fonts?: FontFallback
}

function isCanvasEnginePackageDir(dir: string): boolean {
  const pkgPath = path.join(dir, 'package.json')
  if (!existsSync(pkgPath)) return false
  try {
    const parsed = JSON.parse(readFileSync(pkgPath, 'utf8')) as { name?: unknown }
    return parsed.name === '@seedstudio/canvas-engine'
  } catch {
    return false
  }
}

export function renderDistDirFrom(start: string): string | null {
  let dir = start
  for (;;) {
    if (isCanvasEnginePackageDir(dir)) {
      const distRender = path.join(dir, 'dist-render')
      if (existsSync(path.join(distRender, 'render.html'))) return distRender
      const altRender = path.join(dir, 'dist', 'render')
      if (existsSync(path.join(altRender, 'render.html'))) return altRender
      return null
    }
    if (path.basename(dir) === 'node_modules') return null
    const parent = path.dirname(dir)
    if (parent === dir) return null
    dir = parent
  }
}

export function resolveRenderDistDir(
  overrideDir?: string,
  env: NodeJS.ProcessEnv = process.env,
  startDir: string = path.dirname(fileURLToPath(import.meta.url)),
): string {
  const explicit = overrideDir?.trim() || env.SEEDSTUDIO_RENDER_DIST_DIR?.trim()
  if (explicit) {
    const resolved = path.resolve(explicit)
    if (!existsSync(path.join(resolved, 'render.html'))) {
      throw new Error(`renderDistDir=${resolved} 下缺少 render.html；请先执行 pnpm --filter @seedstudio/canvas-engine build:render`)
    }
    return resolved
  }
  const found = renderDistDirFrom(startDir)
  if (found) return found
  throw new Error('Missing packages/canvas-engine/dist-render/render.html — run pnpm --filter @seedstudio/canvas-engine build:render')
}

function containerLaunchArgs(): string[] {
  return process.env.SEEDSTUDIO_IMAGE === '1' || process.env.DINGCARD_IMAGE === '1'
    ? ['--no-sandbox', '--disable-dev-shm-usage']
    : []
}

async function launchBrowser(): Promise<Browser> {
  const chromePath = process.env.SEEDSTUDIO_CHROME_PATH?.trim() || process.env.DINGCARD_CHROME_PATH?.trim()
  if (chromePath) {
    try {
      return await chromium.launch({ executablePath: chromePath, headless: true, args: containerLaunchArgs() })
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      console.error(`[seedstudio-render] SEEDSTUDIO_CHROME_PATH=${chromePath} 启动失败（${reason}），回退系统 Chrome`)
    }
  }
  try {
    return await chromium.launch({ channel: 'chrome', headless: true, args: containerLaunchArgs() })
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    try {
      return await chromium.launch({ headless: true, args: containerLaunchArgs() })
    } catch {
      throw new Error(
        '无可用浏览器：渲染需要系统 Chrome，'
        + '或设置 SEEDSTUDIO_CHROME_PATH 指向浏览器可执行文件，'
        + '或执行 npx playwright install chromium 后重试。'
        + `（原因：${reason}）`,
      )
    }
  }
}

let sharedBrowser = new BrowserPool<Browser>(launchBrowser)

export function configureSharedBrowserPool(options: BrowserPoolOptions): void {
  void sharedBrowser.close()
  sharedBrowser = new BrowserPool<Browser>(launchBrowser, options)
}

export async function closeSharedBrowser(): Promise<void> {
  await sharedBrowser.close()
}

function dataUrlToBuffer(dataUrl: string): Buffer {
  const comma = dataUrl.indexOf(',')
  const base64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  return Buffer.from(base64, 'base64')
}

function sanitizeBaseName(value: string | undefined): string {
  const cleaned = (value ?? 'seedstudio').replace(/[^A-Za-z0-9._-]/g, '-')
  return cleaned.length > 0 ? cleaned : 'seedstudio'
}

async function runInBrowser(payload: RenderPayload, port: number): Promise<PageResult> {
  const source = fontsSource()
  return sharedBrowser.withBrowser(async (browser) => {
    const context = await browser.newContext()
    const fetcher = browserFetcher(browser)
    const fonts = new WebFontRoutes(new FontCache(fontCacheDir()), fetcher.fetch, source)
    const page = await context.newPage()
    const pageErrors: string[] = []
    page.on('pageerror', (error) => pageErrors.push(String(error)))
    try {
      await fonts.install(page)
      await page.addInitScript(
        (init: RenderPayload) => {
          ;(globalThis as unknown as Record<string, unknown>).__SEEDSTUDIO_RENDER__ = init
        },
        payload,
      )
      await page.goto(`http://127.0.0.1:${port}/render.html`, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS })
      await page.waitForFunction(
        () => (globalThis as unknown as Record<string, unknown>).__SEEDSTUDIO_RENDER_RESULT__ !== undefined,
        undefined,
        { timeout: RENDER_TIMEOUT_MS },
      )
      const raw = (await page.evaluate(
        () => (globalThis as unknown as Record<string, unknown>).__SEEDSTUDIO_RENDER_RESULT__,
      )) as PageResult
      if (!raw || raw.ok !== true) throw new Error(raw?.error ?? '渲染页未返回结果')
      const fallback = fonts.fallback(payloadFontStacks(payload))
      return fallback ? { ...raw, fonts: fallback } : raw
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      const contextDetail = pageErrors.length > 0 ? `；页面错误：${pageErrors.slice(0, 3).join(' | ')}` : ''
      throw new Error(`${detail}${contextDetail}`)
    } finally {
      await page.close().catch(() => undefined)
      await fetcher.close()
      await context.close().catch(() => undefined)
    }
  })
}

async function renderInBrowser(
  payload: RenderPayload,
  port: number,
): Promise<{ slides: RenderPageSlide[]; long?: RenderPageLong | undefined; fonts?: FontFallback | undefined }> {
  const result = await runInBrowser(payload, port)
  if (!result.slides) throw new Error('渲染页未返回页面')
  return {
    slides: result.slides,
    ...(result.long !== undefined ? { long: result.long } : {}),
    ...(result.fonts !== undefined ? { fonts: result.fonts } : {}),
  }
}

const EXTENSIONS = { png: 'png', jpeg: 'jpg', pdf: 'pdf' } as const

function inOrder(rendered: RenderPageSlide[], order: Array<{ slideId: string; name: string }>): RenderPageSlide[] {
  const bySlideId = new Map(rendered.map((slide) => [slide.slideId, slide]))
  return order.map((expected) => {
    const produced = bySlideId.get(expected.slideId)
    if (!produced) throw new Error(`渲染结果缺少页面 ${expected.slideId}`)
    return produced
  })
}

async function writeOneFile(options: RenderOptions, suffix: string, bytes: Uint8Array): Promise<string> {
  const outputDir = path.resolve(options.outputDir)
  await mkdir(outputDir, { recursive: true })
  const filePath = path.join(outputDir, `${sanitizeBaseName(options.baseName)}${suffix}`)
  await writeFile(filePath, bytes)
  return filePath
}

async function writePdfFile(slides: RenderPageSlide[], options: RenderOptions): Promise<RenderFile> {
  const first = slides[0]
  if (!first) throw new Error('PDF 缺少页面')
  const scale = options.scale ?? 1
  const bytes = buildPdf(slides.map((slide) => pdfPageFor(
    new Uint8Array(dataUrlToBuffer(slide.dataUrl)),
    slide,
    { width: Math.round(slide.width * scale), height: Math.round(slide.height * scale) },
  )))
  return {
    path: await writeOneFile(options, '.pdf', bytes),
    pages: slides.map((slide) => ({ slideId: slide.slideId, name: slide.name })),
    width: first.width,
    height: first.height,
    bytes: bytes.length,
  }
}

async function writeLongFile(slides: RenderPageSlide[], long: RenderPageLong, options: RenderOptions): Promise<RenderFile> {
  const bytes = dataUrlToBuffer(long.dataUrl)
  if (bytes.length === 0) throw new Error('长图渲染出了空文件')
  return {
    path: await writeOneFile(options, `-long.${EXTENSIONS[options.format === 'jpeg' ? 'jpeg' : 'png']}`, bytes),
    pages: slides.map((slide) => ({ slideId: slide.slideId, name: slide.name })),
    width: long.width,
    height: long.height,
    scale: long.scale,
    bytes: bytes.length,
  }
}

async function writeGridFiles(rendered: RenderPageSlide[], options: RenderOptions): Promise<RenderFile[]> {
  const extension = EXTENSIONS[options.format === 'jpeg' ? 'jpeg' : 'png']
  const scale = options.scale ?? 1
  const files: RenderFile[] = []
  for (const [index, slide] of rendered.entries()) {
    if (!slide.tiles || slide.tiles.length !== 9) throw new Error(`页面 ${slide.slideId} 没有切出九宫格`)
    const cells = gridCells(Math.round(slide.width * scale), Math.round(slide.height * scale))
    for (const [tile, dataUrl] of slide.tiles.entries()) {
      const bytes = dataUrlToBuffer(dataUrl)
      if (bytes.length === 0) throw new Error(`页面 ${slide.slideId} 第 ${tile + 1} 格渲染出了空文件`)
      const cell = cells[tile]
      if (!cell) throw new Error(`页面 ${slide.slideId} 第 ${tile + 1} 格尺寸缺失`)
      files.push({
        path: await writeOneFile(options, `-${String(index + 1).padStart(2, '0')}-${tile + 1}.${extension}`, bytes),
        slideId: slide.slideId,
        name: slide.name,
        tile: tile + 1,
        width: cell.width,
        height: cell.height,
        bytes: bytes.length,
      })
    }
  }
  return files
}

async function writeResultFiles(
  rendered: Array<RenderPageSlide>,
  order: Array<{ slideId: string; name: string }>,
  options: RenderOptions,
): Promise<RenderFile[]> {
  const bySlideId = new Map(rendered.map((slide) => [slide.slideId, slide]))
  const baseName = sanitizeBaseName(options.baseName)
  const outputDir = path.resolve(options.outputDir)
  await mkdir(outputDir, { recursive: true })
  const files: RenderFile[] = []
  for (let index = 0; index < order.length; index++) {
    const expected = order[index]
    if (!expected) continue
    const produced = bySlideId.get(expected.slideId)
    if (!produced) {
      throw new Error(`渲染结果缺少页面 ${expected.slideId}`)
    }
    const fileName = `${baseName}-${String(index + 1).padStart(2, '0')}.${EXTENSIONS[options.format === 'jpeg' ? 'jpeg' : 'png']}`
    const filePath = path.join(outputDir, fileName)
    const bytes = dataUrlToBuffer(produced.dataUrl)
    if (bytes.length === 0) {
      throw new Error(`页面 ${expected.slideId} 渲染出了空文件`)
    }
    await writeFile(filePath, bytes)
    const scale = options.scale ?? 1
    files.push({
      path: filePath,
      slideId: expected.slideId,
      name: produced.name || expected.name,
      width: Math.round(produced.width * scale),
      height: Math.round(produced.height * scale),
      bytes: bytes.length,
    })
  }
  return files
}

export async function builtFrontendDir(overrideDir?: string): Promise<string> {
  return resolveRenderDistDir(overrideDir)
}

async function withRenderPage<T>(work: (port: number) => Promise<T>, renderDistDir?: string): Promise<T> {
  const server = await createStaticServer(resolveRenderDistDir(renderDistDir))
  try {
    return await work(server.port)
  } finally {
    await server.close().catch(() => undefined)
  }
}

export interface InspectedLayout {
  slides: InspectedSlide[]
  fonts?: FontFallback | undefined
}

export async function inspectLayout(
  document: FreeformDocument,
  options: { renderDistDir?: string | undefined } = {},
): Promise<InspectedLayout> {
  return withRenderPage(async (port) => {
    const result = await runInBrowser({ document, inspect: true }, port)
    if (!result.inspected) throw new Error('渲染页未返回测量结果')
    return result.fonts ? { slides: result.inspected, fonts: result.fonts } : { slides: result.inspected }
  }, options.renderDistDir)
}

export type HtmlImportNodeResult =
  | {
      ok: true
      document: FreeformDocument
      notes: HtmlImportNote[]
      slotBindings: SlotBindingMap
      fonts?: FontFallback | undefined
    }
  | { ok: false; error: string }

export interface ImportHtmlOptions {
  width?: number | undefined
  height?: number | undefined
  ratio?: RatioId | undefined
  preScript?: string | undefined
  stripSlotPrefix?: boolean | undefined
  renderDistDir?: string | undefined
}

export async function importHtml(source: string, options: ImportHtmlOptions = {}): Promise<HtmlImportNodeResult> {
  if (!source.trim()) return { ok: false, error: '缺少 HTML' }
  try {
    return await withRenderPage(async (port) => {
      const htmlPayload: HtmlImportPayload = {
        source,
        ...(options.width !== undefined ? { width: options.width } : {}),
        ...(options.height !== undefined ? { height: options.height } : {}),
        ...(options.ratio !== undefined ? { ratio: options.ratio } : {}),
        ...(options.preScript !== undefined ? { preScript: options.preScript } : {}),
        ...(options.stripSlotPrefix !== undefined ? { stripSlotPrefix: options.stripSlotPrefix } : {}),
      }
      const result = await runInBrowser({ html: htmlPayload }, port)
      if (!result.imported) throw new Error('渲染页未返回转换结果')
      const document = normalizeFreeformDocument(result.imported.document)
      if (!document) throw new Error('转换结果没有通过自由画布文档校验')
      return {
        ok: true as const,
        document,
        notes: result.imported.notes,
        slotBindings: result.imported.slotBindings ?? {},
        ...(result.fonts ? { fonts: result.fonts } : {}),
      }
    }, options.renderDistDir)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}

export async function renderPreviews(
  document: FreeformDocument,
  options: { renderDistDir?: string | undefined } = {},
): Promise<RenderPreview[]> {
  return withRenderPage(async (port) => {
    const output: RenderPageOutput = { format: 'png', scale: 1, quality: 0.92, long: false, grid: false }
    const { slides } = await renderInBrowser({ document, output }, port)
    return slides.map((slide) => ({ slideId: slide.slideId, name: slide.name, dataUrl: slide.previewDataUrl }))
  }, options.renderDistDir)
}

async function runRender(
  payload: RenderPayload,
  order: Array<{ slideId: string; name: string }> | null,
  options: RenderOptions,
): Promise<RenderResult> {
  if (!options.outputDir || typeof options.outputDir !== 'string') {
    return { ok: false, error: '缺少 outputDir（PNG 输出目录）' }
  }

  let distDir: string
  try {
    distDir = resolveRenderDistDir(options.renderDistDir)
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }

  const server = await createStaticServer(distDir)
  try {
    const { slides: rendered, long, fonts } = await renderInBrowser(payload, server.port)
    if (rendered.length === 0) {
      return { ok: false, error: '没有可渲染的页面' }
    }
    const expected = order ?? rendered.map((slide) => ({
      slideId: slide.slideId,
      name: slide.name,
    }))
    let files: RenderFile[]
    if (options.format === 'pdf') files = [await writePdfFile(inOrder(rendered, expected), options)]
    else if (options.long && long) files = [await writeLongFile(inOrder(rendered, expected), long, options)]
    else if (options.grid) files = await writeGridFiles(inOrder(rendered, expected), options)
    else files = await writeResultFiles(rendered, expected, options)
    const previews = rendered.map((slide) => ({
      slideId: slide.slideId,
      name: slide.name,
      dataUrl: slide.previewDataUrl,
    }))
    return { ok: true, files, distDir, previews, ...(fonts ? { fonts } : {}) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  } finally {
    await server.close().catch(() => undefined)
  }
}

export async function renderDocument(
  value: unknown,
  options: RenderOptions,
): Promise<RenderResult> {
  const document = normalizeFreeformDocument(value)
  if (!document) {
    return { ok: false, error: '文档未通过自由画布文档校验，已拒绝渲染' }
  }
  const selected = options.slideIds
    ? document.slides.filter((slide) => options.slideIds?.includes(slide.id))
    : document.slides
  const firstSelected = selected[0]
  if (!firstSelected || selected.length === 0) {
    return { ok: false, error: '没有可渲染的页面（slideIds 过滤后为空或不匹配）' }
  }
  if (options.long && options.format === 'pdf') {
    return { ok: false, error: 'long（拼成长图）只用于 png / jpeg；PDF 本来就把每页放在同一个文件里' }
  }
  if (options.grid) {
    if (options.format === 'pdf' || options.long) return { ok: false, error: 'grid（切成九宫格）只用于 png / jpeg 的逐页图片，不能和 PDF 或长图一起用' }
    const uneven = selected.filter((slide) => !isGridPage(slide))
    if (uneven.length > 0) {
      return { ok: false, error: `九宫格只切正方形的页面：${uneven.map((slide) => `${slide.name}（${slide.width}×${slide.height}）`).join('、')} 不是正方形；用 slideIds 只选正方形的页，或先把页面改成正方形（如 3240×3240）` }
    }
  }
  const order = selected.map((slide) => ({ slideId: slide.id, name: slide.name }))
  const output: RenderPageOutput = {
    format: options.format === 'jpeg' || options.format === 'pdf' ? 'jpeg' : 'png',
    scale: options.scale === 2 ? 2 : 1,
    quality: options.quality ?? 0.92,
    long: options.long === true,
    grid: options.grid === true,
  }
  const shown: FreeformDocument = { ...document, slides: selected, activeSlideId: firstSelected.id }
  return runRender({ document: shown, output }, order, options)
}

export interface RenderHtmlNativeOptions {
  readonly width: number
  readonly height: number
  readonly outputPath: string
  readonly scale?: 1 | 2 | undefined
  readonly fontStacks?: readonly string[] | undefined
}

export interface RenderHtmlNativeResult {
  readonly ok: true
  readonly path: string
  readonly width: number
  readonly height: number
  readonly bytes: number
  readonly fonts?: FontFallback | undefined
}

export async function renderHtmlNative(
  html: string,
  options: RenderHtmlNativeOptions,
): Promise<RenderHtmlNativeResult | { readonly ok: false; readonly error: string }> {
  const width = Math.max(1, Math.round(options.width))
  const height = Math.max(1, Math.round(options.height))
  const scale = options.scale === 2 ? 2 : 1
  const outPath = path.resolve(options.outputPath)
  await mkdir(path.dirname(outPath), { recursive: true })
  const source = fontsSource()
  try {
    return await sharedBrowser.withBrowser(async (browser) => {
      const context = await browser.newContext({
        viewport: { width, height },
        deviceScaleFactor: scale,
      })
      const fetcher = browserFetcher(browser)
      const fonts = new WebFontRoutes(new FontCache(fontCacheDir()), fetcher.fetch, source)
      const page = await context.newPage()
      try {
        await fonts.install(page)
        await page.setContent(html, { waitUntil: 'load', timeout: RENDER_TIMEOUT_MS })
        await page.evaluate(async () => {
          const doc = (globalThis as unknown as {
            document?: { fonts?: { ready?: Promise<unknown> } }
          }).document
          if (doc?.fonts?.ready) {
            await doc.fonts.ready
          }
        })
        const bytes = await page.screenshot({
          type: 'png',
          clip: { x: 0, y: 0, width, height },
        })
        await writeFile(outPath, bytes)
        const fallback = fonts.fallback(options.fontStacks ? [...options.fontStacks] : [])
        return {
          ok: true as const,
          path: outPath,
          width: width * scale,
          height: height * scale,
          bytes: bytes.byteLength,
          ...(fallback ? { fonts: fallback } : {}),
        }
      } finally {
        await page.close().catch(() => undefined)
        await fetcher.close()
        await context.close().catch(() => undefined)
      }
    })
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) }
  }
}
