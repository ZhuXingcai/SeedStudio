import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import type { Browser, Page, Route } from 'playwright-core'
import type { FontFallback } from '../core/renderTypes'

export type { FontFallback }

export const FONT_STYLESHEET_HOST = 'fonts.googleapis.com'
const FONT_FILE_HOST = 'fonts.gstatic.com'
export const FONT_FETCH_TIMEOUT_MS = 10_000
export const STYLESHEET_FRESH_MS = 30 * 24 * 60 * 60_000

export function fontCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  const configured = env.SEEDSTUDIO_FONT_CACHE_DIR?.trim() || env.DINGCARD_FONT_CACHE_DIR?.trim()
  if (configured) return path.resolve(configured)
  const base = env.XDG_CACHE_HOME?.trim() || path.join(os.homedir(), '.cache')
  return path.join(base, 'seedstudio', 'fonts')
}

export function fontsSource(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = env.FONTS_BASE_URL?.trim() || env.SEEDSTUDIO_FONTS_URL?.trim() || env.DINGCARD_FONTS_URL?.trim()
  if (!value) return null
  let url: URL | null = null
  try {
    url = new URL(value)
  } catch {
    url = null
  }
  if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    throw new Error(`FONTS_BASE_URL=${value} 不是有效网址；它替代 https://fonts.googleapis.com`)
  }
  return url.origin + url.pathname.replace(/\/+$/, '')
}

export function fromSource(url: string, source: string | null): string {
  if (!source) return url
  const original = new URL(url)
  return `${source}${original.pathname}${original.search}`
}

export function stylesheetFamilies(url: string): string[] {
  try {
    return new URL(url).searchParams
      .getAll('family')
      .map((spec) => (spec.split(':')[0] ?? '').trim())
      .filter(Boolean)
  } catch {
    return []
  }
}

export function primaryFamily(stack: string): string {
  return (stack.split(',')[0] ?? '').trim().replace(/^['"]|['"]$/g, '')
}

export function payloadFontStacks(payload: unknown): string[] | null {
  if (typeof payload !== 'object' || payload === null) return null
  if (!('document' in payload)) return null
  const stacks: string[] = []
  const walk = (value: unknown): void => {
    if (Array.isArray(value)) {
      for (const item of value) walk(item)
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, inner] of Object.entries(value)) {
        if (key === 'fontFamily' && typeof inner === 'string') stacks.push(inner)
        else walk(inner)
      }
    }
  }
  walk(payload.document)
  return stacks
}

export function stylesheetFaces(css: string): Array<{ family: string; url: string }> {
  const faces: Array<{ family: string; url: string }> = []
  for (const block of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = block[1]
    if (!body) continue
    const family = body.match(/font-family:\s*(['"]?)([^;'"]+)\1/)?.[2]?.trim()
    if (!family) continue
    for (const source of body.matchAll(/url\((['"]?)(https?:\/\/[^)'"]+)\1\)/g)) {
      const url = source[2]
      if (url) faces.push({ family, url })
    }
  }
  return faces
}

export interface CachedFont {
  body: Buffer
  contentType: string
  savedAt: number
}

export class FontCache {
  constructor(private readonly dir: string) {}

  private base(url: string): string {
    return path.join(this.dir, createHash('sha256').update(url).digest('hex').slice(0, 40))
  }

  async get(url: string): Promise<CachedFont | null> {
    try {
      const base = this.base(url)
      const meta = JSON.parse(await readFile(`${base}.json`, 'utf8')) as { url?: unknown; contentType?: unknown; savedAt?: unknown }
      if (meta.url !== url) return null
      return {
        body: await readFile(`${base}.body`),
        contentType: typeof meta.contentType === 'string' ? meta.contentType : '',
        savedAt: typeof meta.savedAt === 'number' ? meta.savedAt : 0,
      }
    } catch {
      return null
    }
  }

  async put(url: string, body: Buffer, contentType: string): Promise<void> {
    try {
      await mkdir(this.dir, { recursive: true })
      const base = this.base(url)
      const temp = `${base}.${process.pid}-${Math.random().toString(36).slice(2)}`
      await writeFile(`${temp}.body`, body)
      await rename(`${temp}.body`, `${base}.body`)
      await writeFile(`${temp}.json`, JSON.stringify({ url, contentType, savedAt: Date.now() }))
      await rename(`${temp}.json`, `${base}.json`)
    } catch {
      // Cache write failure is non-fatal.
    }
  }
}

export interface FetchedFont {
  status: number
  contentType: string
  body: Buffer
}

export type FontFetcher = (url: string, timeoutMs: number) => Promise<FetchedFont>

export function browserFetcher(browser: Pick<Browser, 'newPage'>): { fetch: FontFetcher; close: () => Promise<void> } {
  let helper: Promise<Page> | null = null
  return {
    async fetch(url, timeoutMs) {
      helper ??= browser.newPage()
      const page = await helper
      const answer = await page.evaluate(async ({ url, timeoutMs }) => {
        const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), credentials: 'omit' })
        const bytes = new Uint8Array(await response.arrayBuffer())
        let binary = ''
        for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
        return { status: response.status, contentType: response.headers.get('content-type') ?? '', data: btoa(binary) }
      }, { url, timeoutMs })
      return { status: answer.status, contentType: answer.contentType, body: Buffer.from(answer.data, 'base64') }
    },
    async close() {
      if (helper) await helper.then((page) => page.close()).catch(() => undefined)
    },
  }
}

export class WebFontRoutes {
  private readonly fileHosts = new Set([FONT_FILE_HOST])
  private readonly familyOf = new Map<string, string>()
  private readonly missed = new Set<string>()
  private readonly loading = new Map<string, Promise<CachedFont | null>>()
  private unreachable = false

  constructor(
    private readonly cache: FontCache,
    private readonly fetchFont: FontFetcher,
    private readonly source: string | null = null,
    private readonly timeoutMs = FONT_FETCH_TIMEOUT_MS,
  ) {}

  handles(url: URL): boolean {
    return url.hostname === FONT_STYLESHEET_HOST || this.fileHosts.has(url.hostname)
  }

  async install(page: Page): Promise<void> {
    await page.route((url) => this.handles(url), (route) => this.answer(route))
  }

  async answer(route: Pick<Route, 'request' | 'fulfill' | 'abort'>): Promise<void> {
    const requested = route.request().url()
    const stylesheet = new URL(requested).hostname === FONT_STYLESHEET_HOST
    const font = await this.load(stylesheet ? fromSource(requested, this.source) : requested, stylesheet)
    if (!font) {
      this.missed.add(requested)
      await route.abort('failed').catch(() => undefined)
      return
    }
    if (stylesheet) this.learn(font.body.toString('utf8'))
    await route.fulfill({
      status: 200,
      headers: {
        'content-type': font.contentType || (stylesheet ? 'text/css; charset=utf-8' : 'font/woff2'),
        'access-control-allow-origin': '*',
      },
      body: font.body,
    }).catch(() => undefined)
  }

  private load(url: string, stylesheet: boolean): Promise<CachedFont | null> {
    let pending = this.loading.get(url)
    if (!pending) {
      pending = this.loadOnce(url, stylesheet)
      this.loading.set(url, pending)
    }
    return pending
  }

  private async loadOnce(url: string, stylesheet: boolean): Promise<CachedFont | null> {
    const cached = await this.cache.get(url)
    if (cached && (!stylesheet || Date.now() - cached.savedAt < STYLESHEET_FRESH_MS)) return cached
    if (!this.unreachable) {
      try {
        const fetched = await this.fetchFont(url, this.timeoutMs)
        if (fetched.status >= 200 && fetched.status < 300 && fetched.body.length > 0) {
          await this.cache.put(url, fetched.body, fetched.contentType)
          return { body: fetched.body, contentType: fetched.contentType, savedAt: Date.now() }
        }
      } catch {
        this.unreachable = true
      }
    }
    return cached
  }

  private learn(css: string): void {
    for (const face of stylesheetFaces(css)) {
      this.familyOf.set(face.url, face.family)
      try {
        this.fileHosts.add(new URL(face.url).hostname)
      } catch {
        // Ignore invalid URL.
      }
    }
  }

  fallback(stacks: readonly string[] | null): FontFallback | null {
    if (this.missed.size === 0) return null
    const wanted = stacks ? new Set(stacks.map(primaryFamily)) : null
    const families = new Set<string>()
    let untold = false
    for (const url of this.missed) {
      if (new URL(url).hostname === FONT_STYLESHEET_HOST) {
        if (!wanted) untold = true
        else for (const family of stylesheetFamilies(url)) if (wanted.has(family)) families.add(family)
      } else {
        const family = this.familyOf.get(url)
        if (family) families.add(family)
      }
    }
    if (families.size === 0 && !untold) return null
    const list = [...families].sort()
    const which = list.length > 0 ? `网页字体 ${list.join('、')} ` : '用到的网页字体'
    return {
      families: list,
      note: `${which}这次没加载到（连不上字体源或超过 ${this.timeoutMs / 1000} 秒），换成了系统字体；可设置 FONTS_BASE_URL 或 SEEDSTUDIO_FONT_CACHE_DIR 配置镜像或本地字体缓存。`,
    }
  }
}
