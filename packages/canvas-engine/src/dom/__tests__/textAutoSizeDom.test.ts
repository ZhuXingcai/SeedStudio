import { describe, expect, it } from 'vitest'
import { collectTextAutoSize } from '../../core/textAutoSize'
import type { FreeformTextElement } from '../../core/types'
import { textContentExtent } from '../textAutoSizeDom'

function textNode(overrides: Partial<FreeformTextElement> = {}): FreeformTextElement {
  return {
    id: 'text-dom-1',
    name: '文本1',
    locked: false,
    hidden: false,
    type: 'text',
    x: 0,
    y: 0,
    width: 200,
    height: 100,
    rotation: 0,
    scale: 1,
    text: '内容',
    fontSize: 24,
    fontFamily: 'system-ui, sans-serif',
    textFill: { type: 'solid', color: '#1B1714' },
    align: 'left',
    fontWeight: 'normal',
    ...overrides,
  }
}

describe('textContentExtent', () => {
  function box(justifyContent: string, start: number, end: number): HTMLElement {
    const style = { justifyContent }
    const read = () => (style.justifyContent === '' || style.justifyContent === 'flex-start' ? start : end)
    return {
      style,
      get scrollHeight() { return read() },
      get scrollWidth() { return read() },
    } as unknown as HTMLElement
  }

  it('reads words set to the end of their box as if they sat at its start, and puts the alignment back', () => {
    const textbox = box('safe flex-end', 305, 465)

    expect(textContentExtent(textbox, false)).toBe(305)
    expect(textbox.style.justifyContent).toBe('safe flex-end')
    expect(collectTextAutoSize([textNode({ height: 440 })], () => textContentExtent(textbox, false))).toEqual([])
  })

  it('reads vertical text across, and centred words the same way', () => {
    const textbox = box('safe center', 208, 230)

    expect(textContentExtent(textbox, true)).toBe(208)
    expect(textbox.style.justifyContent).toBe('safe center')
  })

  it('reads words at the top as they are', () => {
    expect(textContentExtent(box('', 180, 999), false)).toBe(180)
  })
})
