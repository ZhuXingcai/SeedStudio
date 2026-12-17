import type { RatioId, SlotExtras, SlotPrePassMeta } from '../core/renderTypes'

export type RatioRuleMode = 'only' | 'hide'

export interface ParsedRatioRule {
  mode: RatioRuleMode
  ratios: Set<string>
}

export type ParseRatioRuleResult =
  | { ok: true; rule: ParsedRatioRule }
  | { ok: false; error: string }

export interface RatioVisibilityResult {
  visible: boolean
  warning?: string
}

export type ParseSlotExtrasResult =
  | { ok: true; extras: SlotExtras }
  | { ok: false; warning: string }

export interface SlotPrePassNote {
  element: Element
  message: string
}

export interface SlotPrePassResult {
  slotMeta: Map<Element, SlotPrePassMeta>
  notes: SlotPrePassNote[]
}

const RATIO_TOKEN_RE = /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/

function parseRatioTokens(listRaw: string): { ok: true; ratios: Set<string> } | { ok: false; error: string } {
  const tokens = listRaw.split(',').map((token) => token.trim()).filter(Boolean)
  if (tokens.length === 0) {
    return { ok: false, error: 'data-ratio-rule 缺少比例列表' }
  }
  const invalid = tokens.filter((token) => !RATIO_TOKEN_RE.test(token))
  if (invalid.length > 0) {
    return { ok: false, error: `data-ratio-rule 存在非法比例：${invalid.join(', ')}` }
  }
  return { ok: true, ratios: new Set(tokens) }
}

export function parseRatioRule(raw: string): ParseRatioRuleResult {
  const trimmed = raw.trim()
  if (!trimmed) {
    return { ok: false, error: 'data-ratio-rule 不能为空' }
  }
  if (trimmed.startsWith('only:')) {
    const parsed = parseRatioTokens(trimmed.slice('only:'.length))
    return parsed.ok ? { ok: true, rule: { mode: 'only', ratios: parsed.ratios } } : parsed
  }
  if (trimmed.startsWith('hide:') || trimmed.startsWith('exclude:')) {
    const listPart = trimmed.startsWith('hide:')
      ? trimmed.slice('hide:'.length)
      : trimmed.slice('exclude:'.length)
    const parsed = parseRatioTokens(listPart)
    return parsed.ok ? { ok: true, rule: { mode: 'hide', ratios: parsed.ratios } } : parsed
  }
  if (trimmed.includes(':') && !RATIO_TOKEN_RE.test(trimmed.split(',')[0]?.trim() ?? '')) {
    return { ok: false, error: `未知的 data-ratio-rule 前缀：${trimmed}` }
  }
  const parsed = parseRatioTokens(trimmed)
  return parsed.ok ? { ok: true, rule: { mode: 'only', ratios: parsed.ratios } } : parsed
}

export function shouldShowForRatio(rawRule: string, ratio: string | undefined): RatioVisibilityResult {
  if (!ratio) return { visible: true }
  const parsed = parseRatioRule(rawRule)
  if (!parsed.ok) return { visible: true, warning: parsed.error }
  const matches = parsed.rule.ratios.has(ratio)
  return {
    visible: parsed.rule.mode === 'only' ? matches : !matches,
  }
}

export function parseSlotExtras(raw: string): ParseSlotExtrasResult {
  const trimmed = raw.trim()
  if (!trimmed) return { ok: true, extras: {} }
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return { ok: false, warning: 'data-slot-extras 必须是 JSON 对象' }
    }
    return { ok: true, extras: parsed as SlotExtras }
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, warning: `data-slot-extras JSON 解析失败：${reason}` }
  }
}

function isHiddenInDom(element: Element, view: Window | null): boolean {
  if (!view) return false
  let cur: Element | null = element
  while (cur) {
    if (view.getComputedStyle(cur).display === 'none') return true
    cur = cur.parentElement
  }
  return false
}

export function applySlotPrePass(doc: Document, options: { ratio?: RatioId | undefined } = {}): SlotPrePassResult {
  const slotMeta = new Map<Element, SlotPrePassMeta>()
  const notes: SlotPrePassNote[] = []
  if (!doc.body) return { slotMeta, notes }

  const view = doc.defaultView
  if (options.ratio) {
    doc.body.setAttribute('data-ratio', options.ratio)
    for (const child of Array.from(doc.body.children)) {
      if (child.tagName === 'SECTION') {
        child.setAttribute('data-ratio', options.ratio)
      }
    }
  }

  for (const element of Array.from(doc.body.querySelectorAll('[data-ratio-rule]'))) {
    const rule = element.getAttribute('data-ratio-rule')
    if (rule === null) continue
    const result = shouldShowForRatio(rule, options.ratio)
    if (result.warning) {
      notes.push({ element, message: result.warning })
    }
    if (!result.visible && 'style' in element) {
      ;(element as HTMLElement).style.setProperty('display', 'none', 'important')
    }
  }

  for (const element of Array.from(doc.body.querySelectorAll('[data-slot]'))) {
    if (isHiddenInDom(element, view)) continue
    const rawSlot = element.getAttribute('data-slot') ?? ''
    const slot = rawSlot.trim()
    if (!slot) {
      notes.push({ element, message: 'data-slot 属性为空，已忽略' })
      continue
    }
    const existingName = element.getAttribute('data-name')
    const originalName = existingName !== null && existingName.trim().length > 0 ? existingName : undefined
    if (!originalName) {
      element.setAttribute('data-name', `__slot:${slot}`)
    }
    const rawExtras = element.getAttribute('data-slot-extras')
    let extras: SlotExtras | undefined
    if (rawExtras !== null) {
      const parsed = parseSlotExtras(rawExtras)
      if (parsed.ok) {
        extras = parsed.extras
      } else {
        notes.push({ element, message: parsed.warning })
      }
    }
    const rawRatioRule = element.getAttribute('data-ratio-rule')
    const ratioRule = rawRatioRule !== null && rawRatioRule.trim().length > 0 ? rawRatioRule.trim() : undefined
    slotMeta.set(element, {
      slot,
      ...(originalName !== undefined ? { originalName } : {}),
      ...(extras !== undefined ? { extras } : {}),
      ...(ratioRule !== undefined ? { ratioRule } : {}),
    })
  }

  return { slotMeta, notes }
}
