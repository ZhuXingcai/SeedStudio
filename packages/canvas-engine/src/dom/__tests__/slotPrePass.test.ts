import { describe, expect, it } from 'vitest'
import { applySlotPrePass } from '../slotPrePass'

function makeFakeElement(attrs: Record<string, string>) {
  const store = new Map(Object.entries(attrs))
  return {
    getAttribute(name: string) {
      return store.get(name) ?? null
    },
    setAttribute(name: string, value: string) {
      store.set(name, value)
    },
    removeAttribute(name: string) {
      store.delete(name)
    },
  }
}

function makeFakeDoc(elements: ReturnType<typeof makeFakeElement>[]) {
  return {
    body: {
      setAttribute() {},
      children: [],
      querySelectorAll(selector: string) {
        if (selector.includes('data-slot')) {
          return elements.filter((el) => el.getAttribute('data-slot') !== null)
        }
        if (selector.includes('data-ratio-rule')) {
          return elements.filter((el) => el.getAttribute('data-ratio-rule') !== null)
        }
        return []
      },
    },
    defaultView: null,
  } as unknown as Document
}

describe('applySlotPrePass', () => {
  it('writes data-name="__slot:<id>" when absent, preserves originalName, and records metadata', () => {
    const headline = makeFakeElement({
      'data-slot': 'headline',
      'data-name': 'Main Title',
      'data-slot-extras': '{"role":"headline","maxChars":28,"required":true}',
      'data-ratio-rule': 'only:9:16',
    })
    const badge = makeFakeElement({
      'data-slot': 'badge',
    })
    const doc = makeFakeDoc([headline, badge])

    const { slotMeta, notes } = applySlotPrePass(doc, { ratio: '9:16' })

    expect(notes).toEqual([])
    expect(headline.getAttribute('data-name')).toBe('Main Title')
    expect(badge.getAttribute('data-name')).toBe('__slot:badge')

    expect(slotMeta.get(headline as unknown as Element)).toEqual({
      slot: 'headline',
      originalName: 'Main Title',
      extras: { role: 'headline', maxChars: 28, required: true },
      ratioRule: 'only:9:16',
    })

    expect(slotMeta.get(badge as unknown as Element)).toEqual({
      slot: 'badge',
    })
  })

  it('records warnings for malformed data-slot-extras JSON and empty data-slot safely', () => {
    const blank = makeFakeElement({ 'data-slot': '   ', 'data-name': 'KeepMe' })
    const broken = makeFakeElement({ 'data-slot': 'sub', 'data-slot-extras': '{bad json' })
    const doc = makeFakeDoc([blank, broken])

    const { slotMeta, notes } = applySlotPrePass(doc)

    expect(slotMeta.has(blank as unknown as Element)).toBe(false)
    expect(blank.getAttribute('data-name')).toBe('KeepMe')
    expect(broken.getAttribute('data-name')).toBe('__slot:sub')
    expect(slotMeta.get(broken as unknown as Element)).toEqual({ slot: 'sub' })
    expect(notes.length).toBe(2)
  })
})
