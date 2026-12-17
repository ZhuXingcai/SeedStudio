import { describe, expect, it } from 'vitest'
import { collapseSpaces, importHtmlDocument, progressShare, readHtmlTable, type PreparedHtml, type Run } from '../htmlImport'

/** A run as the importer reads it, each chunk mapped to itself. */
function run(text: string): Run {
  const map: Run['map'] = []
  const pattern = / +|[^ ]+/g
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    map.push([match.index, match.index + match[0].length, match.index, match.index + match[0].length])
  }
  return { text, node: null, element: {} as Element, map }
}

const texts = (runs: Run[]) => runs.map((entry) => entry.text)

describe('html import whitespace', () => {
  it('keeps one space where words meet, none at the ends or beside a line break', () => {
    expect(texts(collapseSpaces([run(' Every cup '), run(' is'), run(' brewed ')], () => true))).toEqual(['Every cup ', 'is', ' brewed'])
    expect(texts(collapseSpaces([run('a '), run('\n'), run(' b')], () => true))).toEqual(['a', '\n', 'b'])
  })

  it('keeps every space of preformatted text', () => {
    expect(texts(collapseSpaces([run('  indented  ')], () => false))).toEqual(['  indented  '])
  })
})

describe('html table reading', () => {
  const cell = (tag: string, text: string) => ({ tagName: tag, textContent: text }) as unknown as Element

  it('reads header, rows and cells, padding short rows', () => {
    const read = readHtmlTable([
      [cell('TH', ' 来源 '), cell('TH', '金额')],
      [cell('TD', '广告'), cell('TD', '3000')],
      [cell('TD', '带货')],
    ])
    expect(read).toMatchObject({ rows: 3, cols: 2, headerRow: true, droppedRows: 0, droppedCells: 0, cutChars: 0 })
    expect(read.cells).toEqual(['来源', '金额', '广告', '3000', '带货', ''])
  })

  it('an all-td table is not a header table', () => {
    expect(readHtmlTable([[cell('TD', 'a'), cell('TD', 'b')], [cell('TD', 'c'), cell('TD', 'd')]]).headerRow).toBe(false)
  })

  it('drops rows past 12, cells past 6 columns, and cuts cells past 24 characters', () => {
    const long = Array.from({ length: 15 }, () => Array.from({ length: 8 }, (_, index) => cell('TD', `格${index}`)))
    const read = readHtmlTable(long)
    expect(read.rows).toBe(12)
    expect(read.cols).toBe(6)
    expect(read.cells).toHaveLength(72)
    expect(read.droppedRows).toBe(3)
    expect(read.droppedCells).toBe(24)

    const cut = readHtmlTable([
      [cell('TH', 'a'), cell('TH', 'b')],
      [cell('TD', '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十'), cell('TD', 'ok')],
    ])
    expect(cut.cells[2]).toHaveLength(24)
    expect(cut.cutChars).toBe(1)
    expect(cut.cells[3]).toBe('ok')
  })

  it('squeezes a cell\'s whitespace to single spaces', () => {
    const read = readHtmlTable([[cell('TH', 'a'), cell('TH', 'b')], [cell('TD', '换行\n和   空格'), cell('TD', 'x')]])
    expect(read.cells[2]).toBe('换行 和 空格')
  })
})

describe('html progress share', () => {
  it('reads the share of the max, clamped and rounded to one decimal', () => {
    expect(progressShare(65, 100)).toBe(65)
    expect(progressShare(0.42, 1)).toBe(42)
    expect(progressShare(1.5, 1)).toBe(100)
    expect(progressShare(-3, 100)).toBe(0)
    expect(progressShare(1, 3)).toBeCloseTo(33.3, 6)
    expect(progressShare(7, 0)).toBe(100)
  })
})

describe('importHtmlDocument slotMeta warnings', () => {
  it('emits an explicit HtmlImportNote when a slotMeta entry binds to zero nodes', async () => {
    const styleStub = {
      display: 'block',
      visibility: 'visible',
      opacity: '1',
      backgroundColor: 'rgb(255, 255, 255)',
      backgroundImage: 'none',
      backgroundSize: 'auto',
      backgroundPosition: '0% 0%',
      position: 'static',
      zIndex: 'auto',
      overflow: 'visible',
      overflowX: 'visible',
      overflowY: 'visible',
      transform: 'none',
      filter: 'none',
      mixBlendMode: 'normal',
      boxShadow: 'none',
      borderTopWidth: '0px',
      borderRightWidth: '0px',
      borderBottomWidth: '0px',
      borderLeftWidth: '0px',
      borderTopStyle: 'none',
      borderRightStyle: 'none',
      borderBottomStyle: 'none',
      borderLeftStyle: 'none',
      borderTopLeftRadius: '0px',
      borderTopRightRadius: '0px',
      borderBottomRightRadius: '0px',
      borderBottomLeftRadius: '0px',
      clipPath: 'none',
      outlineWidth: '0px',
      outlineStyle: 'none',
    } as unknown as CSSStyleDeclaration

    const makeEl = (tagName: string, attrs: Record<string, string> = {}): Element => ({
      tagName,
      localName: tagName.toLowerCase(),
      id: attrs.id ?? '',
      className: '',
      children: [],
      childNodes: [],
      parentElement: null,
      textContent: '',
      contains: () => false,
      hasAttribute: (k: string) => k in attrs,
      getAttribute: (k: string) => attrs[k] ?? null,
      querySelectorAll: () => [],
      getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) }),
    } as unknown as Element)

    const body = makeEl('BODY')
    const orphanSlot = makeEl('SPAN', { 'data-slot': 'inline-tag' })
    Object.assign(body, { contains: (target: unknown) => target === body || target === orphanSlot })
    const docEl = makeEl('HTML')
    const fakeDoc = {
      body,
      documentElement: docEl,
      defaultView: {
        getComputedStyle: () => styleStub,
      },
    } as unknown as Document

    const prepared: PreparedHtml = {
      replacedFonts: new Set(),
      transforms: new Map(),
      pseudoElements: new Set(),
      notes: [],
    }
    const slotMeta = new Map([
      [orphanSlot, { slot: 'inline-tag' }],
    ])

    const result = await importHtmlDocument(fakeDoc, prepared, {
      width: 1080,
      height: 1080,
      slotMeta,
    })

    expect(result.slotBindings['inline-tag']).toBeUndefined()
    expect(result.notes).toContainEqual(expect.objectContaining({
      page: 1,
      target: 'inline-tag',
      message: expect.stringContaining('inline-tag'),
    }))
  })
})
