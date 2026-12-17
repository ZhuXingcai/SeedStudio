export interface ResolvedImportedFont {
  family: string
  format: string
  dataUrl: string
}

export type ImportedFontResolver = (fontFamily: string) => Promise<ResolvedImportedFont | null>

const cssTextCache = new Map<string, string>()
const fontDataCache = new Map<string, string>()
const fontDataInFlightCache = new Map<string, Promise<string>>()
const builtCache = new Map<string, string>()
const builtInFlightCache = new Map<string, Promise<string>>()

export function primaryFamily(fontFamily: string): string {
  const first = fontFamily.split(',')[0] ?? ''
  return first.trim().replace(/^['"]|['"]$/g, '')
}

async function fetchAsDataUrl(url: string): Promise<string> {
  const cached = fontDataCache.get(url)
  if (cached) return cached
  const inFlight = fontDataInFlightCache.get(url)
  if (inFlight) return inFlight

  const load = (async () => {
    const res = await fetch(url)
    if (!res.ok) throw new Error(`Failed to fetch font (${res.status}): ${url}`)
    const blob = await res.blob()
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const fr = new FileReader()
      fr.onload = () => resolve(fr.result as string)
      fr.onerror = reject
      fr.readAsDataURL(blob)
    })
    fontDataCache.set(url, dataUrl)
    return dataUrl
  })().finally(() => {
    fontDataInFlightCache.delete(url)
  })
  fontDataInFlightCache.set(url, load)
  return load
}

function parseUnicodeRange(value: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = []
  for (const raw of value.split(',')) {
    const token = raw.trim()
    const m = token.match(/^U\+([0-9A-Fa-f?]+)(?:-([0-9A-Fa-f]+))?$/)
    const rangeSpec = m?.[1]
    if (!rangeSpec) continue
    if (rangeSpec.includes('?')) {
      const lo = parseInt(rangeSpec.replace(/\?/g, '0'), 16)
      const hi = parseInt(rangeSpec.replace(/\?/g, 'F'), 16)
      ranges.push([lo, hi])
    } else {
      const lo = parseInt(rangeSpec, 16)
      const hi = m?.[2] ? parseInt(m[2], 16) : lo
      ranges.push([lo, hi])
    }
  }
  return ranges
}

function rangeCoversAny(ranges: Array<[number, number]>, codepoints: Set<number>): boolean {
  for (const cp of codepoints) {
    for (const [lo, hi] of ranges) {
      if (cp >= lo && cp <= hi) return true
    }
  }
  return false
}

function googleFontHrefs(): string[] {
  const links = document.querySelectorAll<HTMLLinkElement>(
    'link[rel="stylesheet"][href*="fonts.googleapis.com"]',
  )
  return Array.from(links).map((l) => l.href)
}

function googleFontHrefIncludesFamily(href: string, family: string): boolean {
  try {
    const url = new URL(href)
    return url.searchParams.getAll('family').some((spec) => {
      const advertisedFamily = spec.split(':')[0]?.trim()
      return advertisedFamily?.toLowerCase() === family.toLowerCase()
    })
  } catch {
    return true
  }
}

function loadedStylesheetText(href: string): string | null {
  for (const sheet of Array.from(document.styleSheets ?? [])) {
    if (sheet.href !== href) continue
    try {
      return Array.from(sheet.cssRules).map((rule) => rule.cssText).join('\n')
    } catch {
      return null
    }
  }
  return null
}

async function stylesheetText(href: string): Promise<string> {
  const cached = cssTextCache.get(href)
  if (cached != null) return cached
  const loaded = loadedStylesheetText(href)
  if (loaded != null) {
    cssTextCache.set(href, loaded)
    return loaded
  }
  const res = await fetch(href)
  if (!res.ok) throw new Error(`Failed to fetch font stylesheet (${res.status}): ${href}`)
  const text = await res.text()
  cssTextCache.set(href, text)
  return text
}

function fontFaceBlocks(css: string): string[] {
  const blocks: string[] = []
  const re = /@font-face\s*\{([^}]*)\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(css))) {
    if (m[1] !== undefined) blocks.push(m[1])
  }
  return blocks
}

function pick(prop: string, block: string): string | null {
  const m = block.match(new RegExp(prop + '\\s*:\\s*([^;]+);', 'i'))
  return m?.[1] ? m[1].trim() : null
}

function normalizeFontWeight(weight: string | number): string {
  const normalized = String(weight).trim().toLowerCase()
  if (normalized === 'normal') return '400'
  if (normalized === 'bold') return '700'
  return normalized
}

function weightsToEmbed(wanted: Set<string>, faces: string[]): Set<string> {
  const available = [...new Set(faces.map((block) => normalizeFontWeight(pick('font-weight', block) ?? '400')))]
    .map(Number)
    .filter(Number.isFinite)
  if (available.length === 0) return wanted
  return new Set([...wanted].map((weight) => {
    const target = Number(weight)
    if (!Number.isFinite(target) || available.includes(target)) return weight
    const nearest = available.reduce((best, candidate) => {
      const gap = Math.abs(candidate - target) - Math.abs(best - target)
      return gap < 0 || (gap === 0 && candidate > best) ? candidate : best
    })
    return String(nearest)
  }))
}

async function buildFontEmbedCSSUncached(
  family: string,
  codepoints: Set<number>,
  fontWeights: Set<string> | null,
): Promise<string> {
  const hrefs = googleFontHrefs().filter((href) => googleFontHrefIncludesFamily(href, family))
  if (hrefs.length === 0) return ''
  const texts = await Promise.all(hrefs.map(stylesheetText))
  const allCss = texts.join('\n')

  const kept: string[] = []
  const fetches: Array<Promise<void>> = []

  const faces = fontFaceBlocks(allCss).filter((block) => {
    const famRaw = pick('font-family', block)
    return famRaw !== null && famRaw.replace(/^['"]|['"]$/g, '').toLowerCase() === family.toLowerCase()
  })
  const weights = fontWeights && weightsToEmbed(fontWeights, faces)

  for (const block of faces) {
    const blockWeight = pick('font-weight', block)
    if (weights && blockWeight && !weights.has(normalizeFontWeight(blockWeight))) continue

    const range = pick('unicode-range', block)
    if (range && !rangeCoversAny(parseUnicodeRange(range), codepoints)) continue

    const srcRaw = pick('src', block)
    if (!srcRaw) continue
    const urlMatch = srcRaw.match(/url\(([^)]+)\)/)
    const rawUrl = urlMatch?.[1]
    if (!rawUrl) continue
    const url = rawUrl.replace(/^['"]|['"]$/g, '')

    const idx = kept.length
    kept.push(block)
    fetches.push(
      fetchAsDataUrl(url).then((dataUrl) => {
        const rewritten = block.replace(/url\([^)]+\)/, `url(${dataUrl})`)
        kept[idx] = `@font-face {${rewritten}}`
      }),
    )
  }

  await Promise.all(fetches)
  return kept.filter((b) => b.startsWith('@font-face')).join('\n')
}

export async function buildFontEmbedCSS(
  text: string,
  fontFamily: string,
  fontWeights?: Iterable<string | number>,
  options?: { resolveImportedFont?: ImportedFontResolver | undefined },
): Promise<string> {
  const family = primaryFamily(fontFamily)
  if (!family) return ''
  if (options?.resolveImportedFont) {
    const imported = await options.resolveImportedFont(fontFamily)
    if (imported) {
      return `@font-face {font-family: '${imported.family}'; src: url(${imported.dataUrl}) format('${imported.format}'); font-display: block;}`
    }
  }

  const codepoints = new Set<number>()
  for (const ch of text) {
    const cp = ch.codePointAt(0)
    if (cp !== undefined) codepoints.add(cp)
  }
  for (let c = 0x20; c <= 0x7e; c++) codepoints.add(c)

  const normalizedWeights = fontWeights
    ? new Set(Array.from(fontWeights, normalizeFontWeight))
    : null
  const weightSig = normalizedWeights ? [...normalizedWeights].sort().join(',') : '*'
  const sig = family + '|w:' + weightSig + '|' + [...codepoints].sort((a, b) => a - b).join(',')
  const cached = builtCache.get(sig)
  if (cached != null) return cached
  const inFlight = builtInFlightCache.get(sig)
  if (inFlight) return inFlight

  const build = buildFontEmbedCSSUncached(family, codepoints, normalizedWeights)
    .then((css) => {
      builtCache.set(sig, css)
      return css
    })
    .finally(() => {
      builtInFlightCache.delete(sig)
    })
  builtInFlightCache.set(sig, build)
  return build
}
