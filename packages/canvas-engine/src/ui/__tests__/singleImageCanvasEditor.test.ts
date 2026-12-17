import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it } from 'vitest'
import { createHistory } from '../../core/history'
import { createImageCropDraft } from '../../core/imageCrop'
import {
  createImageReadinessState,
  updateImageReadiness,
} from '../../core/imageReadiness'
import { scenePathKey } from '../../core/sceneTree'
import {
  FREEFORM_DOCUMENT_VERSION,
  type FreeformDocument,
  type FreeformImageElement,
  type FreeformSlide,
} from '../../core/types'
import { setLang } from '../i18n'
import {
  SingleImageCanvasEditor,
  applyGuardedCommitAction,
  applyGuardedJumpHistory,
  applyGuardedRedo,
  applyGuardedUndo,
  buildContextSubject,
  isImageEditSessionActive,
} from '../SingleImageCanvasEditor'

function makeImageNode(overrides: Partial<FreeformImageElement> = {}): FreeformImageElement {
  return {
    id: 'img-1',
    name: 'Product Image',
    locked: false,
    hidden: false,
    type: 'image',
    x: 40,
    y: 40,
    width: 240,
    height: 160,
    rotation: 0,
    scale: 1,
    src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    alt: 'product',
    fit: 'cover',
    framing: { focusX: 0.5, focusY: 0.5, zoom: 1 },
    ...overrides,
  }
}

function makeDoc(nodes: FreeformSlide['nodes']): FreeformDocument {
  return {
    documentVersion: FREEFORM_DOCUMENT_VERSION,
    activeSlideId: 'slide-1',
    slides: [
      {
        id: 'slide-1',
        name: 'Page 1',
        width: 1080,
        height: 1080,
        background: { type: 'solid', color: '#ffffff' },
        nodes,
      },
    ],
  }
}

describe('SingleImageCanvasEditor crop parity & session mutation guards', () => {
  afterEach(() => {
    setLang('zh')
  })

  it('aligns buildContextSubject crop availability with createImageCropDraft for styled and flipped images', () => {
    const styledNode = makeImageNode({
      opacity: 0.8,
      cornerRadius: 16,
      shadow: { color: '#000000', blur: 8, offsetX: 0, offsetY: 4 },
    })
    const slide = makeDoc([styledNode]).slides[0]!
    const identity = {
      scopeGeneration: 1,
      slideId: slide.id,
      scenePathKey: scenePathKey([styledNode.id]),
      logicalSrc: styledNode.src,
      resolvedSrc: styledNode.src,
    }
    const readiness = updateImageReadiness(
      createImageReadinessState(),
      {
        identity,
        status: 'ready',
        naturalWidth: 400,
        naturalHeight: 200,
      },
      identity,
    )

    const styledSubject = buildContextSubject(slide, [[styledNode.id]], 1, readiness, (s) => s)
    expect(styledSubject.kind).toBe('image')
    if (styledSubject.kind === 'image') {
      expect(styledSubject.canCrop).toBe(true)
      expect(styledSubject.cropDisabledReason).toBeNull()
    }
    expect(createImageCropDraft({ startNode: styledNode, naturalSize: { width: 400, height: 200 } })).not.toBeNull()

    const flippedXNode = makeImageNode({ flipX: true })
    const flippedXSlide = makeDoc([flippedXNode]).slides[0]!
    const flippedXSubject = buildContextSubject(flippedXSlide, [[flippedXNode.id]], 1, readiness, (s) => s)
    expect(flippedXSubject.kind).toBe('image')
    if (flippedXSubject.kind === 'image') {
      expect(flippedXSubject.canCrop).toBe(false)
      expect(flippedXSubject.cropDisabledReason).toBe('翻转后的图片暂不支持裁剪')
    }
    expect(createImageCropDraft({ startNode: flippedXNode, naturalSize: { width: 400, height: 200 } })).toBeNull()

    setLang('en')
    const flippedYNode = makeImageNode({ flipY: true })
    const flippedYSlide = makeDoc([flippedYNode]).slides[0]!
    const flippedYSubject = buildContextSubject(flippedYSlide, [[flippedYNode.id]], 1, readiness, (s) => s)
    expect(flippedYSubject.kind).toBe('image')
    if (flippedYSubject.kind === 'image') {
      expect(flippedYSubject.canCrop).toBe(false)
      expect(flippedYSubject.cropDisabledReason).toBe('Cropping is not available for flipped pictures')
    }
    expect(createImageCropDraft({ startNode: flippedYNode, naturalSize: { width: 400, height: 200 } })).toBeNull()
  })

  it('blocks commitAction, undo, redo, and jumpHistory while crop or framing session is active', () => {
    const initialDoc = makeDoc([makeImageNode()])
    let history = createHistory(initialDoc)

    history = applyGuardedCommitAction(
      history,
      {
        type: 'node/update-geometry',
        slideId: 'slide-1',
        updates: [{ path: ['img-1'], patch: { x: 120 } }],
      },
      { imageCropSession: null, framingSession: null },
      'Move',
      true,
    )
    expect(history.past).toHaveLength(1)
    expect((history.current.slides[0]!.nodes[0] as FreeformImageElement).x).toBe(120)

    const cropActive = { imageCropSession: { slideId: 'slide-1' }, framingSession: null }
    expect(isImageEditSessionActive(cropActive)).toBe(true)

    const blockedMove = applyGuardedCommitAction(
      history,
      {
        type: 'node/update-geometry',
        slideId: 'slide-1',
        updates: [{ path: ['img-1'], patch: { x: 240 } }],
      },
      cropActive,
      'Move during crop',
      true,
    )
    expect(blockedMove).toBe(history)

    const blockedUndo = applyGuardedUndo(history, cropActive)
    expect(blockedUndo).toBe(history)

    const blockedJump = applyGuardedJumpHistory(history, { kind: 'past', index: 0 }, cropActive)
    expect(blockedJump).toBe(history)

    const framingActive = { imageCropSession: null, framingSession: { slideId: 'slide-1' } }
    expect(isImageEditSessionActive(framingActive)).toBe(true)

    const undoneOnce = applyGuardedUndo(history, { imageCropSession: null, framingSession: null })
    expect(undoneOnce.future).toHaveLength(1)

    const blockedRedo = applyGuardedRedo(undoneOnce, framingActive)
    expect(blockedRedo).toBe(undoneOnce)

    const allowedRedo = applyGuardedRedo(undoneOnce, { imageCropSession: null, framingSession: null })
    expect(allowedRedo.past).toHaveLength(1)
    expect((allowedRedo.current.slides[0]!.nodes[0] as FreeformImageElement).x).toBe(120)
  })

  it('renders SingleImageCanvasEditor cleanly via SSR with styled image nodes', () => {
    const doc = makeDoc([
      makeImageNode({
        opacity: 0.85,
        cornerRadius: 12,
        shadow: { color: '#000000', blur: 10, offsetX: 0, offsetY: 4 },
      }),
    ])
    const html = renderToStaticMarkup(
      createElement(SingleImageCanvasEditor, {
        initialDocument: doc,
        onSave: () => undefined,
      }),
    )
    expect(html).toContain('data-testid="single-image-canvas-editor"')
    expect(html).toContain('data-testid="canvas-editor-undo"')
    expect(html).toContain('data-testid="canvas-editor-save"')
  })

  it('defines flex layout rules in styles.css for SingleImageCanvasEditor structural containers', () => {
    const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8')

    const requiredClasses = [
      'freeform-workspace',
      'workspace-toolbar',
      'freeform-editor-body',
      'freeform-stage-column',
      'freeform-stage-viewport',
      'freeform-stage-frame',
      'freeform-artboard',
      'freeform-artwork-clip',
      'freeform-right-panel',
      'freeform-inspector',
      'freeform-inspector-grid',
      'freeform-history-panel',
      'freeform-history-list',
      'freeform-history-item',
      'freeform-stage-head',
      'is-session',
      'freeform-crop-head',
      'freeform-framing-head',
      'freeform-framing-zoom',
      'freeform-framing-surface',
      'freeform-zoom',
    ]
    for (const cls of requiredClasses) {
      expect(css).toMatch(new RegExp(`\\.${cls}(?![\\w-])`))
    }

    const editorBodyMatch = css.match(/\.freeform-editor-body\s*\{([^}]*)\}/)
    expect(editorBodyMatch).not.toBeNull()
    expect(editorBodyMatch![1]).toContain('display: flex')
    expect(editorBodyMatch![1]).toContain('min-height: 0')
    expect(editorBodyMatch![1]).toContain('min-width: 0')
    expect(editorBodyMatch![1]).toContain('overflow: hidden')

    const stageColumnMatch = css.match(/\.freeform-stage-column\s*\{([^}]*)\}/)
    expect(stageColumnMatch).not.toBeNull()
    expect(stageColumnMatch![1]).toContain('display: flex')
    expect(stageColumnMatch![1]).toContain('flex-direction: column')
    expect(stageColumnMatch![1]).toContain('min-height: 0')
    expect(stageColumnMatch![1]).toContain('min-width: 0')

    const stageViewportMatch = css.match(/\.freeform-stage-column\s*>\s*\.freeform-stage-viewport\s*\{([^}]*)\}/)
    expect(stageViewportMatch).not.toBeNull()
    expect(stageViewportMatch![1]).toContain('overflow: auto')
    expect(stageViewportMatch![1]).toContain('min-height: 0')

    const rightPanelMatch = css.match(/\.freeform-editor-body\s*>\s*\.freeform-right-panel\s*\{([^}]*)\}/)
    expect(rightPanelMatch).not.toBeNull()
    expect(rightPanelMatch![1]).toContain('flex: 0 0')
    expect(rightPanelMatch![1]).toContain('min-height: 0')
  })
})
