import type { CssStyleMap } from './cssTypes'
import type { FreeformTextElement, TextList } from './types'

const MARKER_GAP_EM = 0.4

export function listIndentEm(list: TextList, items: number): number {
  if (list === 'bullet') return 1 + MARKER_GAP_EM
  const digits = String(Math.max(1, items)).length
  return Math.round(((digits + 1) * 0.6 + MARKER_GAP_EM) * 100) / 100
}

export function listItemCount(text: string): number {
  return text.split('\n').filter((paragraph) => paragraph.length > 0).length
}

type LayoutSource = Pick<
  FreeformTextElement,
  'fontFamily' | 'fontSize' | 'align' | 'fontWeight' | 'lineHeight' | 'letterSpacing' | 'italic' | 'vertical'
  | 'verticalAlign' | 'paragraphSpacing' | 'list' | 'text'
>

export function textLayoutStyle(leaf: LayoutSource): CssStyleMap {
  const style: CssStyleMap = {
    fontFamily: leaf.fontFamily,
    fontSize: leaf.fontSize,
    textAlign: leaf.align,
    fontWeight: leaf.fontWeight,
    ...(leaf.lineHeight !== undefined ? { lineHeight: leaf.lineHeight } : {}),
    ...(leaf.letterSpacing !== undefined ? { letterSpacing: `${leaf.letterSpacing}px` } : {}),
    ...(leaf.italic ? { fontStyle: 'italic' } : {}),
    ...(leaf.vertical ? { writingMode: 'vertical-rl' } : {}),
  }
  if (leaf.verticalAlign) {
    style.display = 'flex'
    style.flexDirection = 'column'
    style.justifyContent = leaf.verticalAlign === 'middle' ? 'safe center' : 'safe flex-end'
  }
  if (leaf.paragraphSpacing) style['--freeform-paragraph-spacing'] = `${leaf.paragraphSpacing}px`
  if (leaf.list) style['--freeform-list-indent'] = `${listIndentEm(leaf.list, listItemCount(leaf.text))}em`
  return style
}

export function textLayoutAttributes(leaf: Pick<FreeformTextElement, 'list' | 'paragraphSpacing'>): Record<string, string> {
  return {
    ...(leaf.list ? { 'data-list': leaf.list } : {}),
    ...(leaf.paragraphSpacing ? { 'data-paragraph-spacing': '' } : {}),
  }
}

export function keepsEmptyLine(paragraph: readonly unknown[], index: number, count: number): boolean {
  return paragraph.length === 0 && index < count - 1
}
