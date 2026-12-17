import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { describeFreeformAction } from '../core/actionLabels'
import {
  DEFAULT_PAGE_PAINT,
  paintFallbackColor,
  slideBackgroundToCss,
} from '../core/paint'
import {
  createImageElement,
  createLineElement,
  createShapeElement,
  createTextElement,
  freeformReducer,
} from '../core/document'
import {
  createHistory,
  jumpHistory,
  pushHistory,
  redo,
  undo,
  type HistoryState,
} from '../core/history'
import {
  createImageCropDraft,
  imageCropDraftToUpdate,
  imageCropScreenScale,
  type ImageCropNodeUpdate,
} from '../core/imageCrop'
import {
  imageFramingEquals,
  MAX_IMAGE_ZOOM,
  MIN_IMAGE_ZOOM,
  panImageFramingFromScreen,
  type ImageFrameSize,
} from '../core/imageFraming'
import {
  clearAllImageReadiness,
  createImageReadinessState,
  imageCropReadinessInvalidation,
  imageDecodeIdentityEquals,
  readReadyImage,
  updateImageReadiness,
  type ImageDecodeIdentity,
  type ImageDecodeReport,
  type ImageReadinessState,
} from '../core/imageReadiness'
import { fitPathData } from '../core/pathData'
import {
  scenePropertyMutation,
  type ScenePropertyEdit,
} from '../core/sceneProperties'
import {
  directChildPathForScope,
  effectiveSceneState,
  fallbackScenePath,
  normalizeSceneSelection,
} from '../core/sceneSelection'
import {
  sceneNodeBoundsInParent,
  sceneNodesBoundsInParent,
  sceneWorldMatrixAtPath,
  type Matrix2D,
} from '../core/sceneTransform'
import {
  findNodeAtPath,
  getChildrenAtPath,
  scenePathKey,
} from '../core/sceneTree'
import {
  ROTATION_SNAP_STEP,
  snapRotationDegrees,
  snapSceneDrag,
  type SnapLine,
} from '../core/snapping'
import { staggerNewElement } from '../core/insertPlacement'
import {
  calculateFitScale,
  calculateRenderScale,
  clampZoomPercent,
  DEFAULT_ZOOM_PERCENT,
  MAX_ZOOM_PERCENT,
  MIN_ZOOM_PERCENT,
  ZOOM_STEP,
} from '../core/viewportScale'
import type {
  ColorPaint,
  FreeformAction,
  FreeformDocument,
  FreeformImageElement,
  FreeformNodeStylePatch,
  FreeformSceneLeaf,
  FreeformSceneNode,
  FreeformShapeElement,
  FreeformSlide,
  ImageFraming,
  ScenePath,
  ShapeFill,
  SlideBackground,
} from '../core/types'
import { DeckColorsContext } from './deckColors'
import {
  FreeformContextToolbar,
  type ContextToolbarSubject,
  type ToolbarAlignment,
  type ToolbarOrder,
} from './FreeformContextToolbar'
import { FreeformInsertMenu, type FreeformInsertMenuOption } from './FreeformInsertMenu'
import { FreeformLayersPanel } from './FreeformLayersPanel'
import { FreeformPageBackground } from './FreeformPageBackground'
import { FreeformRightPanel, type FreeformRightPanelTab } from './FreeformRightPanel'
import { FreeformSceneNodeView, type SceneNodePointerState } from './FreeformSceneNodeView'
import {
  FreeformSelectionOverlay,
  RESIZE_HANDLE_AXES,
  type ResizeHandle,
  type SelectionOverlayInteraction,
  type SelectionOverlayTarget,
} from './FreeformSelectionOverlay'
import { FreeformZoomControl } from './FreeformZoomControl'
import { ImageCropOverlay } from './ImageCropOverlay'
import { t } from './i18n'
import {
  ChevronLeftIcon,
  ImageIcon,
  LineToolIcon,
  RedoIcon,
  ShapesIcon,
  TextIcon,
  UndoIcon,
} from './icons'
import { InspectorNumberInput } from './InspectorNumberInput'
import { InspectorSection } from './InspectorSection'
import { PaintField } from './PaintField'
import { TextEffectField } from './TextEffectField'
import {
  useImageCropSession,
  type ImageCropFinishReason,
  type ImageCropSession,
} from './useImageCropSession'

export interface SafeAreaOverlayRect {
  x: number
  y: number
  width: number
  height: number
  label?: string | undefined
}

export interface SingleImageCanvasEditorProps {
  initialDocument: FreeformDocument
  resolveImageSrc?: ((src: string) => string) | undefined
  onUploadImage?: ((file: File) => Promise<string>) | undefined
  onChange?: ((doc: FreeformDocument) => void) | undefined
  onSave?: ((doc: FreeformDocument) => void | Promise<void>) | undefined
  onClose?: (() => void) | undefined
  safeAreaOverlay?: SafeAreaOverlayRect | undefined
  title?: string | undefined
  isActive?: boolean | undefined
}

type InsertOptionId = 'text' | 'image' | 'rect' | 'ellipse' | 'triangle' | 'line' | 'arrow'

const INSERT_OPTIONS: Array<FreeformInsertMenuOption<InsertOptionId>> = [
  { id: 'text', label: '文本框', icon: <TextIcon />, testId: 'freeform-insert-text' },
  { id: 'image', label: '图片', icon: <ImageIcon />, testId: 'freeform-insert-image' },
  { id: 'rect', label: '矩形', icon: <ShapesIcon />, testId: 'freeform-insert-rect' },
  { id: 'ellipse', label: '圆形', icon: <ShapesIcon />, testId: 'freeform-insert-ellipse' },
  { id: 'triangle', label: '三角形', icon: <ShapesIcon />, testId: 'freeform-insert-triangle' },
  { id: 'line', label: '直线', icon: <LineToolIcon />, testId: 'freeform-insert-line' },
  { id: 'arrow', label: '箭头', icon: <LineToolIcon />, testId: 'freeform-insert-arrow' },
]

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ''))
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read image file'))
    reader.readAsDataURL(file)
  })
}

function collectSlideColors(slide: FreeformSlide): string[] {
  const colors = new Set<string>()
  const push = (c: string | undefined) => {
    if (c && c.startsWith('#')) colors.add(c.toLowerCase())
  }
  if (slide.background.type === 'solid') push(slide.background.color)
  const visit = (nodes: readonly FreeformSceneNode[]) => {
    for (const node of nodes) {
      if (node.type === 'group') {
        visit(node.children)
        continue
      }
      if ('textFill' in node && node.textFill.type === 'solid') push(node.textFill.color)
      if ('fill' in node && node.fill.type === 'solid') push(node.fill.color)
      if ('stroke' in node) push(node.stroke)
    }
  }
  visit(slide.nodes)
  return [...colors].slice(0, 12)
}

function activeSlideOf(doc: FreeformDocument): FreeformSlide {
  const found = doc.slides.find((s) => s.id === doc.activeSlideId) ?? doc.slides[0]
  if (!found) throw new Error('FreeformDocument must contain at least one slide')
  return found
}

type ImageCropAspectId = 'original' | '1:1' | '4:3' | '3:4' | '16:9' | '9:16'

const IMAGE_CROP_ASPECTS: Array<FreeformInsertMenuOption<ImageCropAspectId>> = [
  { id: 'original', label: '原比例' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: '3:4', label: '3:4' },
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
]

const IMAGE_CROP_ASPECT_RATIOS: Record<ImageCropAspectId, number | 'original'> = {
  original: 'original',
  '1:1': 1,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
}

interface ImageFramingTarget {
  targetKind: 'image' | 'shape-fill'
  logicalSrc: string
  resolvedSrc: string
  fit: 'cover' | 'contain'
  framing: ImageFraming
  frameSize: ImageFrameSize
  shape: FreeformShapeElement['shape'] | null
  clipPath?: string
}

interface ImageFramingSession {
  scopeGeneration: number
  slideId: string
  path: ScenePath
  logicalSrc: string
  resolvedSrc: string
  naturalSize: ImageFrameSize
  startDocument: FreeformDocument
  startFraming: ImageFraming
}

function identitySrc(src: string): string {
  return src
}

function imageFramingTargetForNode(
  node: FreeformSceneNode | null | undefined,
  resolveSrc: (src: string) => string,
): ImageFramingTarget | null {
  if (node?.type === 'image') {
    return {
      targetKind: 'image',
      logicalSrc: node.src,
      resolvedSrc: resolveSrc(node.src),
      fit: node.fit,
      framing: node.framing,
      frameSize: { width: node.width, height: node.height },
      shape: null,
    }
  }
  if (node?.type === 'shape' && node.fill.type === 'image') {
    return {
      targetKind: 'shape-fill',
      logicalSrc: node.fill.src,
      resolvedSrc: resolveSrc(node.fill.src),
      fit: node.fill.fit,
      framing: node.fill.framing,
      frameSize: { width: node.width, height: node.height },
      shape: node.shape,
    }
  }
  if (node?.type === 'path' && node.fill.type === 'image') {
    const boxPathData = fitPathData(node.d, node.viewBox, node.width, node.height)
    return {
      targetKind: 'shape-fill',
      logicalSrc: node.fill.src,
      resolvedSrc: resolveSrc(node.fill.src),
      fit: node.fill.fit,
      framing: node.fill.framing,
      frameSize: { width: node.width, height: node.height },
      shape: null,
      ...(boxPathData !== null ? { clipPath: `path("${boxPathData}")` } : {}),
    }
  }
  return null
}

function imageDecodeIdentityForTarget(
  scopeGeneration: number,
  slideId: string,
  path: ScenePath,
  target: ImageFramingTarget,
): ImageDecodeIdentity {
  return {
    scopeGeneration,
    slideId,
    scenePathKey: scenePathKey(path),
    logicalSrc: target.logicalSrc,
    resolvedSrc: target.resolvedSrc,
  }
}

function imageCropDecodeIdentityForSession(session: ImageCropSession): ImageDecodeIdentity {
  return {
    scopeGeneration: session.scopeGeneration,
    slideId: session.slideId,
    scenePathKey: scenePathKey(session.path),
    logicalSrc: session.logicalSrc,
    resolvedSrc: session.resolvedSrc,
  }
}

function imageFramingUpdateAction(
  slideId: string,
  path: ScenePath,
  target: ImageFramingTarget,
  framing: ImageFraming,
): FreeformAction {
  return {
    type: 'node/update-style',
    slideId,
    updates: [{
      path: [...path],
      patch: target.targetKind === 'image'
        ? { framing }
        : {
            fill: {
              type: 'image',
              src: target.logicalSrc,
              fit: target.fit,
              framing,
            },
          },
    }],
  }
}

function imageCropUpdateChangesNode(
  node: FreeformImageElement,
  update: ImageCropNodeUpdate,
): boolean {
  return node.x !== update.x
    || node.y !== update.y
    || node.width !== update.width
    || node.height !== update.height
    || !imageFramingEquals(node.framing, update.framing)
}

function clampImageZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MIN_IMAGE_ZOOM
  return Math.min(MAX_IMAGE_ZOOM, Math.max(MIN_IMAGE_ZOOM, Math.round(zoom * 100) / 100))
}

export function isImageEditSessionActive(sessions: {
  imageCropSession: unknown
  framingSession: unknown
}): boolean {
  return Boolean(sessions.imageCropSession || sessions.framingSession)
}

export function applyGuardedCommitAction(
  history: HistoryState<FreeformDocument>,
  action: FreeformAction,
  sessions: { imageCropSession: unknown; framingSession: unknown },
  label?: string,
  push = true,
): HistoryState<FreeformDocument> {
  if (isImageEditSessionActive(sessions)) return history
  const next = freeformReducer(history.current, action)
  if (next === history.current) return history
  return push
    ? pushHistory(history, next, label ?? describeFreeformAction(action))
    : { ...history, current: next }
}

export function applyGuardedUndo(
  history: HistoryState<FreeformDocument>,
  sessions: { imageCropSession: unknown; framingSession: unknown },
): HistoryState<FreeformDocument> {
  if (isImageEditSessionActive(sessions)) return history
  return undo(history)
}

export function applyGuardedRedo(
  history: HistoryState<FreeformDocument>,
  sessions: { imageCropSession: unknown; framingSession: unknown },
): HistoryState<FreeformDocument> {
  if (isImageEditSessionActive(sessions)) return history
  return redo(history)
}

export function applyGuardedJumpHistory(
  history: HistoryState<FreeformDocument>,
  target: { kind: 'past' | 'future'; index: number },
  sessions: { imageCropSession: unknown; framingSession: unknown },
): HistoryState<FreeformDocument> {
  if (isImageEditSessionActive(sessions)) return history
  return jumpHistory(history, target)
}

export function buildContextSubject(
  slide: FreeformSlide,
  selectionPaths: readonly ScenePath[],
  scopeGeneration: number,
  imageReadiness: ImageReadinessState,
  resolveSrc: (src: string) => string,
): ContextToolbarSubject {
  if (selectionPaths.length === 0) return { kind: 'page' }
  if (selectionPaths.length > 1) return { kind: 'multi', count: selectionPaths.length }
  const path = selectionPaths[0]
  if (!path) return { kind: 'page' }
  const node = findNodeAtPath(slide.nodes, path)
  if (!node) return { kind: 'page' }
  const state = effectiveSceneState(slide.nodes, path)
  if (state?.locked) return { kind: 'locked', name: node.name ?? t('对象') }
  if (node.type === 'group') return { kind: 'group', name: node.name ?? t('组') }
  if (node.type === 'text') return { kind: 'text', node, fontSize: node.fontSize }

  const imageTarget = imageFramingTargetForNode(node, resolveSrc)
  const readySize = imageTarget
    ? readReadyImage(
        imageReadiness,
        imageDecodeIdentityForTarget(scopeGeneration, slide.id, path, imageTarget),
      )
    : null

  if (node.type === 'shape') {
    const canFrame = Boolean(imageTarget && imageTarget.fit === 'cover' && readySize)
    const frameDisabledReason = node.fill.type !== 'image'
      ? t('先填充图片再调整取景')
      : node.fill.fit === 'contain'
        ? t('适应模式不支持调整取景')
        : !readySize
          ? t('图片加载完成后可调整取景')
          : null
    return {
      kind: 'shape',
      node,
      strokeWidth: node.strokeWidth ?? 0,
      canFrame,
      frameDisabledReason,
    }
  }
  if (node.type === 'image') {
    const flipped = Boolean(node.flipX || node.flipY)
    const canCrop = node.fit === 'cover' && !flipped && readySize !== null
    const cropDisabledReason = node.fit === 'contain'
      ? t('请先切换到填满模式后裁剪')
      : flipped
        ? t('翻转后的图片暂不支持裁剪')
        : !readySize
          ? t('图片加载完成后可裁剪')
          : null
    return {
      kind: 'image',
      node,
      canCrop,
      cropDisabledReason,
    }
  }
  if (node.type === 'line') return { kind: 'line', node, strokeWidth: node.strokeWidth }
  if (node.type === 'path') {
    const canFrame = Boolean(imageTarget && imageTarget.fit === 'cover' && readySize)
    const frameDisabledReason = node.fill.type !== 'image'
      ? t('先填充图片再调整取景')
      : node.fill.fit === 'contain'
        ? t('适应模式不支持调整取景')
        : !readySize
          ? t('图片加载完成后可调整取景')
          : null
    return {
      kind: 'path',
      node,
      strokeWidth: node.strokeWidth,
      canFrame,
      frameDisabledReason,
    }
  }
  if (node.type === 'qrcode') return { kind: 'qrcode', node }
  if (node.type === 'chart') return { kind: 'chart', node }
  if (node.type === 'table') return { kind: 'table', node }
  if (node.type === 'timeline') return { kind: 'timeline', node }
  return { kind: 'progress', node }
}

export function SingleImageCanvasEditor({
  initialDocument,
  resolveImageSrc,
  onUploadImage,
  onChange,
  onSave,
  onClose,
  safeAreaOverlay,
  title,
  isActive = true,
}: SingleImageCanvasEditorProps) {
  const [history, setHistory] = useState<HistoryState<FreeformDocument>>(() =>
    createHistory(initialDocument),
  )
  const doc = history.current
  const slide = activeSlideOf(doc)

  const [activeGroupPath, setActiveGroupPath] = useState<ScenePath>([])
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [zoomPercent, setZoomPercent] = useState(DEFAULT_ZOOM_PERCENT)
  const [panelOpen, setPanelOpen] = useState(true)
  const [panelTab, setPanelTab] = useState<FreeformRightPanelTab>('properties')
  const [saving, setSaving] = useState(false)
  const [activeInteraction, setActiveInteraction] = useState<SelectionOverlayInteraction>(null)
  const [interactionBadge, setInteractionBadge] = useState<string | null>(null)
  const [snapLines, setSnapLines] = useState<SnapLine[]>([])
  const [viewportSize, setViewportSize] = useState({ width: 960, height: 720 })
  const [imageReadiness, setImageReadiness] = useState<ImageReadinessState>(() =>
    createImageReadinessState(),
  )
  const [framingSession, setFramingSession] = useState<ImageFramingSession | null>(null)

  const stageViewportRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const propertiesTabRef = useRef<HTMLButtonElement>(null)
  const framingSurfaceRef = useRef<HTMLDivElement>(null)
  const framingDragPointerIdRef = useRef<number | null>(null)
  const scopeGenerationRef = useRef(1)
  const historyRef = useRef(history)
  historyRef.current = history
  const activeGroupPathRef = useRef(activeGroupPath)
  activeGroupPathRef.current = activeGroupPath
  const selectedIdsRef = useRef(selectedIds)
  selectedIdsRef.current = selectedIds
  const imageReadinessRef = useRef(imageReadiness)
  imageReadinessRef.current = imageReadiness
  const framingSessionRef = useRef(framingSession)
  framingSessionRef.current = framingSession
  const resolveSrc = resolveImageSrc ?? identitySrc

  const resolvedParentPath = useMemo(
    () => fallbackScenePath(slide.nodes, activeGroupPath),
    [slide.nodes, activeGroupPath],
  )

  const selectionPaths = useMemo(
    () =>
      normalizeSceneSelection(
        slide.nodes,
        resolvedParentPath,
        selectedIds.map((id) => [...resolvedParentPath, id]),
      ),
    [slide.nodes, resolvedParentPath, selectedIds],
  )

  const resolvedSelectedIds = useMemo(
    () =>
      selectionPaths
        .map((p) => p[p.length - 1])
        .filter((id): id is string => id !== undefined),
    [selectionPaths],
  )

  const renderScale = useMemo(() => {
    const fit = calculateFitScale(
      Math.max(120, viewportSize.width - 48),
      Math.max(120, viewportSize.height - 48),
      slide.width,
      slide.height,
    )
    return calculateRenderScale(fit, zoomPercent) ?? 1
  }, [slide.width, slide.height, viewportSize.width, viewportSize.height, zoomPercent])

  const imageCropSessionApi = useImageCropSession(renderScale)
  const imageCropSession = imageCropSessionApi.session
  const imageCropSessionRef = useRef<ImageCropSession | null>(null)
  imageCropSessionRef.current = imageCropSession

  useEffect(() => {
    scopeGenerationRef.current += 1
    imageCropSessionApi.invalidate()
    framingSessionRef.current = null
    framingDragPointerIdRef.current = null
    setFramingSession(null)
    setImageReadiness((current) => {
      const next = clearAllImageReadiness(current)
      imageReadinessRef.current = next
      return next
    })
    setHistory(createHistory(initialDocument))
    setActiveGroupPath([])
    setSelectedIds([])
  }, [initialDocument, imageCropSessionApi.invalidate])

  useEffect(() => {
    const el = stageViewportRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      setViewportSize({
        width: Math.max(120, entry.contentRect.width),
        height: Math.max(120, entry.contentRect.height),
      })
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const blockDocumentMutationDuringInteraction = useCallback(
    () =>
      isImageEditSessionActive({
        imageCropSession: imageCropSessionRef.current,
        framingSession: framingSessionRef.current,
      }),
    [],
  )

  const applyLiveDocumentAction = useCallback(
    (action: FreeformAction): FreeformDocument => {
      const current = historyRef.current
      const next = freeformReducer(current.current, action)
      if (next === current.current) return current.current
      const nextHistory = { ...current, current: next }
      historyRef.current = nextHistory
      setHistory(nextHistory)
      onChange?.(next)
      return next
    },
    [onChange],
  )

  const commitAction = useCallback(
    (action: FreeformAction, label?: string, push = true): FreeformDocument => {
      const current = historyRef.current
      const nextHistory = applyGuardedCommitAction(
        current,
        action,
        {
          imageCropSession: imageCropSessionRef.current,
          framingSession: framingSessionRef.current,
        },
        label,
        push,
      )
      if (nextHistory === current) return current.current
      historyRef.current = nextHistory
      setHistory(nextHistory)
      onChange?.(nextHistory.current)
      return nextHistory.current
    },
    [onChange],
  )

  const deckColorsValue = useMemo(
    () => ({
      colors: collectSlideColors(slide),
      replace: (from: string, to: string) => {
        commitAction({ type: 'document/restyle', colors: { [from]: to } })
      },
    }),
    [slide, commitAction],
  )

  const handleUndo = useCallback(() => {
    const current = historyRef.current
    const nextHistory = applyGuardedUndo(current, {
      imageCropSession: imageCropSessionRef.current,
      framingSession: framingSessionRef.current,
    })
    if (nextHistory === current) return
    historyRef.current = nextHistory
    setHistory(nextHistory)
    onChange?.(nextHistory.current)
  }, [onChange])

  const handleRedo = useCallback(() => {
    const current = historyRef.current
    const nextHistory = applyGuardedRedo(current, {
      imageCropSession: imageCropSessionRef.current,
      framingSession: framingSessionRef.current,
    })
    if (nextHistory === current) return
    historyRef.current = nextHistory
    setHistory(nextHistory)
    onChange?.(nextHistory.current)
  }, [onChange])

  const singleSelectedPath = selectionPaths.length === 1 ? selectionPaths[0] : undefined
  const singleSelectedNode = useMemo(
    () => (singleSelectedPath ? findNodeAtPath(slide.nodes, singleSelectedPath) : null),
    [slide.nodes, singleSelectedPath],
  )
  const singleSelectedLeaf: FreeformSceneLeaf | null =
    singleSelectedNode && singleSelectedNode.type !== 'group' ? singleSelectedNode : null

  const contextSubject = useMemo(
    () =>
      buildContextSubject(
        slide,
        selectionPaths,
        scopeGenerationRef.current,
        imageReadiness,
        resolveSrc,
      ),
    [imageReadiness, resolveSrc, selectionPaths, slide],
  )

  const selectedLocked = useMemo(
    () =>
      selectionPaths.some((path) => Boolean(effectiveSceneState(slide.nodes, path)?.locked)),
    [slide.nodes, selectionPaths],
  )

  const updateSelectedStyle = useCallback(
    (patch: FreeformNodeStylePatch): boolean => {
      if (selectionPaths.length === 0) return false
      const before = historyRef.current.current
      const after = commitAction({
        type: 'node/update-style',
        slideId: slide.id,
        updates: selectionPaths.map((path) => ({ path, patch })),
      })
      return after !== before
    },
    [commitAction, selectionPaths, slide.id],
  )

  const commitSceneProperty = useCallback(
    (edit: ScenePropertyEdit) => {
      const targetPath = selectionPaths[0]
      if (!targetPath) return
      const res = scenePropertyMutation(slide.nodes, targetPath, edit)
      if (!res.ok || !res.update) return
      if (res.category === 'geometry') {
        commitAction({
          type: 'node/update-geometry',
          slideId: slide.id,
          updates: [res.update],
        })
      } else {
        commitAction({
          type: 'node/update-style',
          slideId: slide.id,
          updates: [res.update],
        })
      }
    },
    [commitAction, selectionPaths, slide.id, slide.nodes],
  )

  const insertImageFile = useCallback(
    async (file: File) => {
      if (blockDocumentMutationDuringInteraction()) return
      const src = onUploadImage ? await onUploadImage(file) : await readFileAsDataUrl(file)
      if (blockDocumentMutationDuringInteraction()) return
      const currentSlide = activeSlideOf(historyRef.current.current)
      const created = createImageElement(currentSlide, src, file.name)
      const placed = staggerNewElement(created, currentSlide.nodes, currentSlide)
      commitAction(
        {
          type: 'node/insert-children',
          slideId: currentSlide.id,
          parentPath: activeGroupPathRef.current,
          nodes: [placed],
        },
        t('添加图片'),
      )
      setSelectedIds([placed.id])
    },
    [blockDocumentMutationDuringInteraction, commitAction, onUploadImage],
  )

  const handleInsertSelect = useCallback(
    (option: InsertOptionId) => {
      if (blockDocumentMutationDuringInteraction()) return
      if (option === 'image') {
        fileInputRef.current?.click()
        return
      }
      const currentSlide = activeSlideOf(historyRef.current.current)
      let node: FreeformSceneNode
      if (option === 'text') {
        node = staggerNewElement(createTextElement(currentSlide), currentSlide.nodes, currentSlide)
      } else if (option === 'line' || option === 'arrow') {
        node = staggerNewElement(
          createLineElement(currentSlide, option),
          currentSlide.nodes,
          currentSlide,
        )
      } else {
        node = staggerNewElement(
          createShapeElement(currentSlide, option),
          currentSlide.nodes,
          currentSlide,
        )
      }
      commitAction({
        type: 'node/insert-children',
        slideId: currentSlide.id,
        parentPath: resolvedParentPath,
        nodes: [node],
      })
      setSelectedIds([node.id])
    },
    [blockDocumentMutationDuringInteraction, commitAction, resolvedParentPath],
  )

  const deleteSelection = useCallback(() => {
    if (resolvedSelectedIds.length === 0) return
    commitAction({
      type: 'node/delete',
      slideId: slide.id,
      parentPath: resolvedParentPath,
      nodeIds: resolvedSelectedIds,
    })
    setSelectedIds([])
  }, [commitAction, resolvedParentPath, resolvedSelectedIds, slide.id])

  const duplicateSelection = useCallback(() => {
    if (resolvedSelectedIds.length === 0) return
    const next = commitAction({
      type: 'node/clone',
      slideId: slide.id,
      parentPath: resolvedParentPath,
      nodeIds: resolvedSelectedIds,
    })
    const nextSlide = activeSlideOf(next)
    const siblings = getChildrenAtPath(nextSlide.nodes, resolvedParentPath) ?? []
    const tail = siblings.slice(-resolvedSelectedIds.length).map((n) => n.id)
    if (tail.length > 0) setSelectedIds(tail)
  }, [commitAction, resolvedParentPath, resolvedSelectedIds, slide.id])

  const groupSelection = useCallback((): boolean => {
    if (resolvedSelectedIds.length < 2) return false
    const beforeIds = new Set(
      (getChildrenAtPath(slide.nodes, resolvedParentPath) ?? []).map((n) => n.id),
    )
    const next = commitAction({
      type: 'group/create',
      slideId: slide.id,
      parentPath: resolvedParentPath,
      nodeIds: resolvedSelectedIds,
    })
    const nextSlide = activeSlideOf(next)
    const created = (getChildrenAtPath(nextSlide.nodes, resolvedParentPath) ?? []).find(
      (n) => !beforeIds.has(n.id),
    )
    if (created) setSelectedIds([created.id])
    return created !== undefined
  }, [commitAction, resolvedParentPath, resolvedSelectedIds, slide.id, slide.nodes])

  const ungroupSelection = useCallback((): boolean => {
    const groupIds = resolvedSelectedIds.filter((id) => {
      const node = findNodeAtPath(slide.nodes, [...resolvedParentPath, id])
      return node?.type === 'group'
    })
    if (groupIds.length === 0) return false
    commitAction({
      type: 'group/ungroup',
      slideId: slide.id,
      parentPath: resolvedParentPath,
      groupIds,
      mode: 'one-level',
    })
    return true
  }, [commitAction, resolvedParentPath, resolvedSelectedIds, slide.id, slide.nodes])

  const alignSelection = useCallback(
    (alignment: ToolbarAlignment) => {
      if (selectionPaths.length === 0) return
      const siblings = getChildrenAtPath(slide.nodes, resolvedParentPath) ?? []
      const selectedNodes = resolvedSelectedIds
        .map((id) => siblings.find((n) => n.id === id))
        .filter((n): n is FreeformSceneNode => Boolean(n))
      if (selectedNodes.length === 0) return

      const targetBounds =
        selectedNodes.length === 1
          ? { x: 0, y: 0, width: slide.width, height: slide.height }
          : sceneNodesBoundsInParent(selectedNodes)
      if (!targetBounds) return

      const updates = selectedNodes
        .map((node) => {
          const bounds = sceneNodeBoundsInParent(node)
          if (!bounds) return null
          let dx = 0
          let dy = 0
          if (alignment === 'left') dx = targetBounds.x - bounds.x
          else if (alignment === 'h-center') dx = targetBounds.x + targetBounds.width / 2 - (bounds.x + bounds.width / 2)
          else if (alignment === 'right') dx = targetBounds.x + targetBounds.width - (bounds.x + bounds.width)
          else if (alignment === 'top') dy = targetBounds.y - bounds.y
          else if (alignment === 'v-center') dy = targetBounds.y + targetBounds.height / 2 - (bounds.y + bounds.height / 2)
          else if (alignment === 'bottom') dy = targetBounds.y + targetBounds.height - (bounds.y + bounds.height)
          if (dx === 0 && dy === 0) return null
          return {
            path: [...resolvedParentPath, node.id],
            patch: { x: Math.round(node.x + dx), y: Math.round(node.y + dy) },
          }
        })
        .filter((u): u is NonNullable<typeof u> => u !== null)
      if (updates.length === 0) return
      commitAction({ type: 'node/update-geometry', slideId: slide.id, updates }, t('对齐对象'))
    },
    [commitAction, resolvedParentPath, resolvedSelectedIds, selectionPaths.length, slide.height, slide.id, slide.nodes, slide.width],
  )

  const distributeSelection = useCallback(
    (axis: 'horizontal' | 'vertical') => {
      if (resolvedSelectedIds.length < 3) return
      const siblings = getChildrenAtPath(slide.nodes, resolvedParentPath) ?? []
      const items = resolvedSelectedIds
        .map((id) => siblings.find((n) => n.id === id))
        .filter((n): n is FreeformSceneNode => Boolean(n))
        .map((node) => ({ node, bounds: sceneNodeBoundsInParent(node) }))
        .filter(
          (
            entry,
          ): entry is {
            node: FreeformSceneNode
            bounds: NonNullable<ReturnType<typeof sceneNodeBoundsInParent>>
          } => Boolean(entry.bounds),
        )
      if (items.length < 3) return

      items.sort((a, b) => (axis === 'horizontal' ? a.bounds.x - b.bounds.x : a.bounds.y - b.bounds.y))
      const first = items[0]
      const last = items[items.length - 1]
      if (!first || !last) return

      const span =
        axis === 'horizontal'
          ? last.bounds.x + last.bounds.width - first.bounds.x
          : last.bounds.y + last.bounds.height - first.bounds.y
      const totalSize = items.reduce(
        (sum, item) => sum + (axis === 'horizontal' ? item.bounds.width : item.bounds.height),
        0,
      )
      const gap = (span - totalSize) / (items.length - 1)
      let cursor = axis === 'horizontal' ? first.bounds.x : first.bounds.y
      const updates: Array<{ path: ScenePath; patch: { x?: number; y?: number } }> = []

      for (const item of items) {
        const delta = cursor - (axis === 'horizontal' ? item.bounds.x : item.bounds.y)
        if (Math.abs(delta) > 0.5) {
          updates.push({
            path: [...resolvedParentPath, item.node.id],
            patch:
              axis === 'horizontal'
                ? { x: Math.round(item.node.x + delta) }
                : { y: Math.round(item.node.y + delta) },
          })
        }
        cursor += (axis === 'horizontal' ? item.bounds.width : item.bounds.height) + gap
      }
      if (updates.length > 0) {
        commitAction({ type: 'node/update-geometry', slideId: slide.id, updates }, t('均分对象'))
      }
    },
    [commitAction, resolvedParentPath, resolvedSelectedIds, slide.id, slide.nodes],
  )

  const reorderSelection = useCallback(
    (direction: ToolbarOrder) => {
      if (resolvedSelectedIds.length === 0) return
      commitAction({
        type: 'node/reorder',
        slideId: slide.id,
        parentPath: resolvedParentPath,
        nodeIds: resolvedSelectedIds,
        direction,
      })
    },
    [commitAction, resolvedParentPath, resolvedSelectedIds, slide.id],
  )

  const toggleSelectionLock = useCallback(() => {
    const path = selectionPaths[0]
    if (!path) return
    const nextLocked = !effectiveSceneState(slide.nodes, path)?.locked
    commitAction({ type: 'node/set-locked', slideId: slide.id, path, locked: nextLocked })
  }, [commitAction, selectionPaths, slide.id, slide.nodes])

  const beginMovePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, targetNodeIds: readonly string[]) => {
      if (event.button !== 0 || targetNodeIds.length === 0) return
      event.stopPropagation()
      const startX = event.clientX
      const startY = event.clientY
      const baseSlide = activeSlideOf(historyRef.current.current)
      const startNodes = targetNodeIds
        .map((id) => {
          const path = [...resolvedParentPath, id]
          const node = findNodeAtPath(baseSlide.nodes, path)
          return node ? { id, path, x: node.x, y: node.y } : null
        })
        .filter((item): item is NonNullable<typeof item> => item !== null)
      if (startNodes.length === 0) return

      let lastDx = 0
      let lastDy = 0
      setActiveInteraction('move')

      const computeDelta = (ev: PointerEvent) => {
        const rawDx = (ev.clientX - startX) / renderScale
        const rawDy = (ev.clientY - startY) / renderScale
        if (ev.altKey) return { dx: rawDx, dy: rawDy, lines: [] as SnapLine[] }
        const snap = snapSceneDrag(
          baseSlide,
          baseSlide.nodes,
          resolvedParentPath,
          targetNodeIds,
          rawDx,
          rawDy,
        )
        return { dx: snap.dx, dy: snap.dy, lines: snap.lines }
      }

      const applyDelta = (dx: number, dy: number, push: boolean) => {
        commitAction(
          {
            type: 'node/update-geometry',
            slideId: baseSlide.id,
            updates: startNodes.map((n) => ({
              path: n.path,
              patch: { x: Math.round(n.x + dx), y: Math.round(n.y + dy) },
            })),
          },
          t('移动对象'),
          push,
        )
      }

      const onMove = (ev: PointerEvent) => {
        const { dx, dy, lines } = computeDelta(ev)
        lastDx = dx
        lastDy = dy
        setSnapLines(lines)
        setInteractionBadge(`${Math.round(dx)}, ${Math.round(dy)}`)
        applyDelta(dx, dy, false)
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setActiveInteraction(null)
        setInteractionBadge(null)
        setSnapLines([])
        if (Math.abs(lastDx) > 0.5 || Math.abs(lastDy) > 0.5) {
          historyRef.current = {
            ...historyRef.current,
            current: freeformReducer(historyRef.current.current, {
              type: 'node/update-geometry',
              slideId: baseSlide.id,
              updates: startNodes.map((n) => ({
                path: n.path,
                patch: { x: n.x, y: n.y },
              })),
            }),
          }
          applyDelta(lastDx, lastDy, true)
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [commitAction, renderScale, resolvedParentPath],
  )

  const onResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>, target: SelectionOverlayTarget, handle: ResizeHandle) => {
      if (event.button !== 0 || target.paths.length !== 1) return
      const path = target.paths[0]
      if (!path) return
      const baseSlide = activeSlideOf(historyRef.current.current)
      const node = findNodeAtPath(baseSlide.nodes, path)
      if (!node || node.type === 'group') return
      event.stopPropagation()

      const startX = event.clientX
      const startY = event.clientY
      const startGeom = { x: node.x, y: node.y, width: node.width, height: node.height }
      const axes = RESIZE_HANDLE_AXES[handle]
      let lastGeom = startGeom
      setActiveInteraction('resize')

      const onMove = (ev: PointerEvent) => {
        const dx = (ev.clientX - startX) / renderScale
        const dy = (ev.clientY - startY) / renderScale
        let nextX = startGeom.x
        let nextY = startGeom.y
        let nextW = startGeom.width
        let nextH = startGeom.height

        if (axes.x === 1) {
          nextW = Math.max(12, startGeom.width + dx)
        } else if (axes.x === -1) {
          nextW = Math.max(12, startGeom.width - dx)
          nextX = startGeom.x + (startGeom.width - nextW)
        }
        if (axes.y === 1) {
          nextH = Math.max(12, startGeom.height + dy)
        } else if (axes.y === -1) {
          nextH = Math.max(12, startGeom.height - dy)
          nextY = startGeom.y + (startGeom.height - nextH)
        }

        lastGeom = {
          x: Math.round(nextX),
          y: Math.round(nextY),
          width: Math.round(nextW),
          height: Math.round(nextH),
        }
        setInteractionBadge(`${lastGeom.width}×${lastGeom.height}`)
        commitAction(
          { type: 'node/update-geometry', slideId: baseSlide.id, updates: [{ path, patch: lastGeom }] },
          t('调整大小'),
          false,
        )
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setActiveInteraction(null)
        setInteractionBadge(null)
        if (
          lastGeom.x !== startGeom.x ||
          lastGeom.y !== startGeom.y ||
          lastGeom.width !== startGeom.width ||
          lastGeom.height !== startGeom.height
        ) {
          historyRef.current = {
            ...historyRef.current,
            current: freeformReducer(historyRef.current.current, {
              type: 'node/update-geometry',
              slideId: baseSlide.id,
              updates: [{ path, patch: startGeom }],
            }),
          }
          commitAction(
            { type: 'node/update-geometry', slideId: baseSlide.id, updates: [{ path, patch: lastGeom }] },
            t('调整大小'),
            true,
          )
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [commitAction, renderScale],
  )

  const onRotatePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>, target: SelectionOverlayTarget) => {
      if (event.button !== 0 || target.paths.length !== 1) return
      const path = target.paths[0]
      if (!path) return
      const baseSlide = activeSlideOf(historyRef.current.current)
      const node = findNodeAtPath(baseSlide.nodes, path)
      if (!node) return
      event.stopPropagation()

      const buttonRect = event.currentTarget.getBoundingClientRect()
      const artboardEl = event.currentTarget.closest('.freeform-artboard')
      const artRect = artboardEl?.getBoundingClientRect()
      const centerClientX = artRect
        ? artRect.left + target.center.x * renderScale
        : buttonRect.left + buttonRect.width / 2
      const centerClientY = artRect
        ? artRect.top + target.center.y * renderScale
        : buttonRect.top + 80

      const startAngle =
        (Math.atan2(event.clientY - centerClientY, event.clientX - centerClientX) * 180) / Math.PI
      const startRotation = node.rotation
      let lastRotation = startRotation
      setActiveInteraction('rotate')

      const onMove = (ev: PointerEvent) => {
        const angle =
          (Math.atan2(ev.clientY - centerClientY, ev.clientX - centerClientX) * 180) / Math.PI
        let next = Math.round(startRotation + (angle - startAngle))
        if (ev.shiftKey) next = snapRotationDegrees(next)
        else if (Math.abs(next % ROTATION_SNAP_STEP) === 0) next = Math.round(next)
        lastRotation = next
        setInteractionBadge(`${Math.round(next)}°`)
        commitAction(
          { type: 'node/update-geometry', slideId: baseSlide.id, updates: [{ path, patch: { rotation: next } }] },
          t('旋转对象'),
          false,
        )
      }

      const onUp = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        setActiveInteraction(null)
        setInteractionBadge(null)
        if (lastRotation !== startRotation) {
          historyRef.current = {
            ...historyRef.current,
            current: freeformReducer(historyRef.current.current, {
              type: 'node/update-geometry',
              slideId: baseSlide.id,
              updates: [{ path, patch: { rotation: startRotation } }],
            }),
          }
          commitAction(
            { type: 'node/update-geometry', slideId: baseSlide.id, updates: [{ path, patch: { rotation: lastRotation } }] },
            t('旋转对象'),
            true,
          )
        }
      }

      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    },
    [commitAction, renderScale],
  )

  const currentTargetForImageCropSession = useCallback(
    (session: ImageCropSession): { slide: FreeformSlide; node: FreeformImageElement } | null => {
      if (session.scopeGeneration !== scopeGenerationRef.current) return null
      const currentDoc = historyRef.current.current
      if (currentDoc.activeSlideId !== session.slideId) return null
      const activeSlide = currentDoc.slides.find((c) => c.id === session.slideId)
      if (!activeSlide) return null
      const state = effectiveSceneState(activeSlide.nodes, session.path)
      const node = findNodeAtPath(activeSlide.nodes, session.path)
      if (
        !state
        || state.locked
        || state.hidden
        || node?.type !== 'image'
        || node.fit !== 'cover'
        || node.flipX
        || node.flipY
      ) {
        return null
      }
      const target = imageFramingTargetForNode(node, resolveSrc)
      if (!target || target.targetKind !== 'image') return null
      const identity = imageDecodeIdentityForTarget(
        session.scopeGeneration,
        activeSlide.id,
        session.path,
        target,
      )
      if (!imageDecodeIdentityEquals(identity, imageCropDecodeIdentityForSession(session))) {
        return null
      }
      const naturalSize = readReadyImage(imageReadinessRef.current, identity)
      if (
        !naturalSize
        || naturalSize.width !== session.naturalSize.width
        || naturalSize.height !== session.naturalSize.height
      ) {
        return null
      }
      return { slide: activeSlide, node }
    },
    [resolveSrc],
  )

  const currentTargetForFramingSession = useCallback(
    (session: ImageFramingSession): { slide: FreeformSlide; target: ImageFramingTarget } | null => {
      if (session.scopeGeneration !== scopeGenerationRef.current) return null
      const currentDoc = historyRef.current.current
      const activeSlide = currentDoc.slides.find((c) => c.id === session.slideId)
      if (!activeSlide) return null
      const node = findNodeAtPath(activeSlide.nodes, session.path)
      const target = imageFramingTargetForNode(node, resolveSrc)
      if (
        !target
        || target.logicalSrc !== session.logicalSrc
        || target.resolvedSrc !== session.resolvedSrc
      ) {
        return null
      }
      return { slide: activeSlide, target }
    },
    [resolveSrc],
  )

  const handleImageDecodeReport = useCallback(
    (report: ImageDecodeReport) => {
      if (report.identity.scopeGeneration !== scopeGenerationRef.current) return
      let path: ScenePath | null = null
      try {
        const parsed: unknown = JSON.parse(report.identity.scenePathKey)
        if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((id) => typeof id === 'string')) {
          path = parsed
        }
      } catch {
        path = null
      }
      if (!path) return

      const cropSession = imageCropSessionRef.current
      if (cropSession) {
        const sessionIdentity = imageCropDecodeIdentityForSession(cropSession)
        const currentCrop = currentTargetForImageCropSession(cropSession)
        const invalidation = imageCropReadinessInvalidation({
          sessionIdentity,
          currentIdentity: currentCrop ? sessionIdentity : null,
          readiness: report,
        })
        if (invalidation.invalidate) {
          imageCropSessionApi.invalidate()
          imageCropSessionRef.current = null
        }
      }

      const targetSlide = historyRef.current.current.slides.find(
        (candidate) => candidate.id === report.identity.slideId,
      )
      const target = targetSlide
        ? imageFramingTargetForNode(findNodeAtPath(targetSlide.nodes, path), resolveSrc)
        : null
      if (!target || !targetSlide) return
      const expectedIdentity = imageDecodeIdentityForTarget(
        scopeGenerationRef.current,
        targetSlide.id,
        path,
        target,
      )
      setImageReadiness((current) => {
        const next = updateImageReadiness(current, report, expectedIdentity)
        imageReadinessRef.current = next
        return next
      })
    },
    [currentTargetForImageCropSession, imageCropSessionApi.invalidate, resolveSrc],
  )

  const startImageCrop = useCallback(
    (path: ScenePath): boolean => {
      if (imageCropSessionRef.current || framingSessionRef.current) return false
      const currentDoc = historyRef.current.current
      const activeSlide = activeSlideOf(currentDoc)
      const state = effectiveSceneState(activeSlide.nodes, path)
      const node = findNodeAtPath(activeSlide.nodes, path)
      if (
        !state
        || state.locked
        || state.hidden
        || node?.type !== 'image'
        || node.fit !== 'cover'
        || node.flipX
        || node.flipY
      ) {
        return false
      }
      const target = imageFramingTargetForNode(node, resolveSrc)
      if (!target || target.targetKind !== 'image') return false
      const identity = imageDecodeIdentityForTarget(
        scopeGenerationRef.current,
        activeSlide.id,
        path,
        target,
      )
      const naturalSize = readReadyImage(imageReadinessRef.current, identity)
      const worldMatrix = sceneWorldMatrixAtPath(activeSlide.nodes, path)
      if (!naturalSize || !worldMatrix) return false
      const draft = createImageCropDraft({ startNode: node, naturalSize })
      if (!draft || imageCropScreenScale({ renderScale, startWorldMatrix: worldMatrix }) === null) {
        return false
      }
      const started = imageCropSessionApi.start({
        scopeGeneration: scopeGenerationRef.current,
        draftScopeKey: String(scopeGenerationRef.current),
        slideId: activeSlide.id,
        path: [...path],
        logicalSrc: node.src,
        resolvedSrc: target.resolvedSrc,
        naturalSize: { ...naturalSize },
        startDocument: currentDoc,
        startNode: { ...node, framing: { ...node.framing } },
        startWorldMatrix: [...worldMatrix] as Matrix2D,
        draft,
      })
      if (!started) return false
      const nodeId = path[path.length - 1]
      if (nodeId) setSelectedIds([nodeId])
      return true
    },
    [imageCropSessionApi, renderScale, resolveSrc],
  )

  const finishImageCrop = useCallback(
    (reason: ImageCropFinishReason = 'done') => {
      const finished = imageCropSessionApi.finish(reason)
      imageCropSessionRef.current = null
      if (!finished) return
      const { session, draft } = finished
      const current = currentTargetForImageCropSession(session)
      if (!current) return
      const update = imageCropDraftToUpdate({
        startNode: session.startNode,
        naturalSize: session.naturalSize,
        draft,
      })
      if (!update || !imageCropUpdateChangesNode(session.startNode, update)) return
      historyRef.current = {
        ...historyRef.current,
        current: session.startDocument,
      }
      commitAction(
        {
          type: 'node/update-image-crop',
          slideId: session.slideId,
          path: [...session.path],
          patch: { ...update, framing: { ...update.framing } },
        },
        t('调整裁切'),
        true,
      )
    },
    [commitAction, currentTargetForImageCropSession, imageCropSessionApi],
  )

  const startImageFraming = useCallback(
    (path: ScenePath): boolean => {
      if (framingSessionRef.current || imageCropSessionRef.current) return false
      const currentDoc = historyRef.current.current
      const activeSlide = activeSlideOf(currentDoc)
      const state = effectiveSceneState(activeSlide.nodes, path)
      if (!state || state.locked || state.hidden) return false
      const target = imageFramingTargetForNode(findNodeAtPath(activeSlide.nodes, path), resolveSrc)
      if (!target || target.fit !== 'cover') return false
      const identity = imageDecodeIdentityForTarget(
        scopeGenerationRef.current,
        activeSlide.id,
        path,
        target,
      )
      const naturalSize = readReadyImage(imageReadinessRef.current, identity)
      if (!naturalSize) return false
      const session: ImageFramingSession = {
        scopeGeneration: scopeGenerationRef.current,
        slideId: activeSlide.id,
        path: [...path],
        logicalSrc: target.logicalSrc,
        resolvedSrc: target.resolvedSrc,
        naturalSize: { ...naturalSize },
        startDocument: currentDoc,
        startFraming: { ...target.framing },
      }
      const nodeId = path[path.length - 1]
      if (nodeId) setSelectedIds([nodeId])
      framingSessionRef.current = session
      setFramingSession(session)
      return true
    },
    [resolveSrc],
  )

  const clearImageFramingSession = useCallback(() => {
    framingSessionRef.current = null
    framingDragPointerIdRef.current = null
    setFramingSession(null)
  }, [])

  const replaceSessionFraming = useCallback(
    (session: ImageFramingSession, framing: ImageFraming) => {
      if (framingSessionRef.current !== session) return
      const current = currentTargetForFramingSession(session)
      if (!current || current.target.fit !== 'cover') return
      if (imageFramingEquals(current.target.framing, framing)) return
      applyLiveDocumentAction(
        imageFramingUpdateAction(session.slideId, session.path, current.target, framing),
      )
    },
    [applyLiveDocumentAction, currentTargetForFramingSession],
  )

  const finishImageFraming = useCallback(() => {
    const session = framingSessionRef.current
    if (!session) return
    const current = currentTargetForFramingSession(session)
    clearImageFramingSession()
    if (!current || imageFramingEquals(current.target.framing, session.startFraming)) {
      if (historyRef.current.current !== session.startDocument) {
        const restored = { ...historyRef.current, current: session.startDocument }
        historyRef.current = restored
        setHistory(restored)
        onChange?.(session.startDocument)
      }
    } else {
      historyRef.current = {
        ...historyRef.current,
        current: session.startDocument,
      }
      commitAction(
        imageFramingUpdateAction(
          session.slideId,
          session.path,
          current.target,
          current.target.framing,
        ),
        t('调整取景'),
        true,
      )
    }
  }, [clearImageFramingSession, commitAction, currentTargetForFramingSession, onChange])

  const cancelImageFraming = useCallback(() => {
    const session = framingSessionRef.current
    if (!session) return
    if (historyRef.current.current !== session.startDocument) {
      const restored = { ...historyRef.current, current: session.startDocument }
      historyRef.current = restored
      setHistory(restored)
      onChange?.(session.startDocument)
    }
    clearImageFramingSession()
  }, [clearImageFramingSession, onChange])

  const updateImageFramingZoom = useCallback(
    (zoom: number) => {
      const session = framingSessionRef.current
      if (!session) return
      const current = currentTargetForFramingSession(session)
      if (!current) return
      replaceSessionFraming(session, {
        ...current.target.framing,
        zoom: clampImageZoom(zoom),
      })
    },
    [currentTargetForFramingSession, replaceSessionFraming],
  )

  const onImageFramingPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!event.isPrimary || event.button !== 0 || framingDragPointerIdRef.current !== null) return
      const session = framingSessionRef.current
      const current = session ? currentTargetForFramingSession(session) : null
      const worldMatrix = session && current
        ? sceneWorldMatrixAtPath(current.slide.nodes, session.path)
        : null
      if (!session || !current || !worldMatrix) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.focus()
      const pointerId = event.pointerId
      framingDragPointerIdRef.current = pointerId
      const startClient = { x: event.clientX, y: event.clientY }
      const startFraming = { ...current.target.framing }
      const frameSize = { ...current.target.frameSize }
      const activeRenderScale = renderScale
      let finished = false

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        window.removeEventListener('pointercancel', onCancel)
        window.removeEventListener('blur', onBlur)
        if (framingDragPointerIdRef.current === pointerId) {
          framingDragPointerIdRef.current = null
        }
      }
      const onMove = (moveEvent: PointerEvent) => {
        if (finished || moveEvent.pointerId !== pointerId) return
        moveEvent.preventDefault()
        replaceSessionFraming(session, panImageFramingFromScreen({
          naturalSize: session.naturalSize,
          frameSize,
          framing: startFraming,
          screenDelta: {
            x: moveEvent.clientX - startClient.x,
            y: moveEvent.clientY - startClient.y,
          },
          renderScale: activeRenderScale,
          worldMatrix,
        }))
      }
      const onUp = (upEvent: PointerEvent) => {
        if (finished || upEvent.pointerId !== pointerId) return
        finished = true
        cleanup()
      }
      const restore = () => {
        if (finished) return
        finished = true
        cleanup()
        replaceSessionFraming(session, startFraming)
      }
      const onCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId === pointerId) restore()
      }
      const onBlur = () => restore()

      window.addEventListener('pointermove', onMove, { passive: false })
      window.addEventListener('pointerup', onUp)
      window.addEventListener('pointercancel', onCancel)
      window.addEventListener('blur', onBlur)
    },
    [currentTargetForFramingSession, renderScale, replaceSessionFraming],
  )

  const onSceneNodePointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLDivElement>,
      _node: FreeformSceneLeaf,
      path: ScenePath,
      state: SceneNodePointerState,
    ) => {
      event.stopPropagation()
      if (imageCropSessionRef.current || framingSessionRef.current) return
      const directPath = directChildPathForScope(slide.nodes, resolvedParentPath, path)
      const directId = directPath?.[directPath.length - 1]
      if (!directId) return
      const nextSelected = event.shiftKey
        ? selectedIdsRef.current.includes(directId)
          ? selectedIdsRef.current.filter((id) => id !== directId)
          : [...selectedIdsRef.current, directId]
        : [directId]
      setSelectedIds(nextSelected)
      if (!state.locked && !event.shiftKey) {
        beginMovePointerDown(event, nextSelected)
      }
    },
    [beginMovePointerDown, resolvedParentPath, slide.nodes],
  )

  const onSceneNodeDoubleClick = useCallback(
    (_event: ReactMouseEvent<HTMLDivElement>, _node: FreeformSceneLeaf, path: ScenePath) => {
      if (blockDocumentMutationDuringInteraction()) return
      const directPath = directChildPathForScope(slide.nodes, resolvedParentPath, path)
      if (!directPath) return
      const target = findNodeAtPath(slide.nodes, directPath)
      if (target?.type === 'group') {
        setActiveGroupPath(directPath)
        setSelectedIds([])
        return
      }
      if (target?.type === 'image') {
        startImageCrop(directPath)
        return
      }
      if ((target?.type === 'shape' || target?.type === 'path') && target.fill.type === 'image') {
        startImageFraming(directPath)
      }
    },
    [blockDocumentMutationDuringInteraction, resolvedParentPath, slide.nodes, startImageCrop, startImageFraming],
  )

  useEffect(() => {
    if (!isActive) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      if (imageCropSessionRef.current) {
        if (event.key === 'Escape' || event.key === 'Enter') {
          event.preventDefault()
          finishImageCrop(event.key === 'Enter' ? 'enter' : 'done')
        }
        return
      }
      if (framingSessionRef.current) {
        if (event.key === 'Escape') {
          event.preventDefault()
          cancelImageFraming()
        } else if (event.key === 'Enter') {
          event.preventDefault()
          finishImageFraming()
        }
        return
      }
      const mod = event.metaKey || event.ctrlKey
      if (mod && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        if (event.shiftKey) handleRedo()
        else handleUndo()
      } else if (mod && event.key.toLowerCase() === 'y') {
        event.preventDefault()
        handleRedo()
      } else if (mod && event.key.toLowerCase() === 'd') {
        event.preventDefault()
        duplicateSelection()
      } else if (mod && event.key.toLowerCase() === 'g') {
        event.preventDefault()
        if (event.shiftKey) ungroupSelection()
        else groupSelection()
      } else if (event.key === 'Delete' || event.key === 'Backspace') {
        if (resolvedSelectedIds.length > 0 && !selectedLocked) {
          event.preventDefault()
          deleteSelection()
        }
      } else if (event.key === 'Escape') {
        if (resolvedSelectedIds.length > 0) setSelectedIds([])
        else if (resolvedParentPath.length > 0) setActiveGroupPath(resolvedParentPath.slice(0, -1))
      } else if (
        resolvedSelectedIds.length > 0 &&
        !selectedLocked &&
        ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
      ) {
        event.preventDefault()
        const step = event.shiftKey ? 10 : 1
        const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
        const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
        const updates = resolvedSelectedIds
          .map((id) => {
            const p = [...resolvedParentPath, id]
            const node = findNodeAtPath(slide.nodes, p)
            return node ? { path: p, patch: { x: node.x + dx, y: node.y + dy } } : null
          })
          .filter((u): u is NonNullable<typeof u> => u !== null)
        if (updates.length > 0) {
          commitAction({ type: 'node/update-geometry', slideId: slide.id, updates }, t('微调位置'))
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    cancelImageFraming,
    commitAction,
    deleteSelection,
    duplicateSelection,
    finishImageCrop,
    finishImageFraming,
    groupSelection,
    handleRedo,
    handleUndo,
    isActive,
    resolvedParentPath,
    resolvedSelectedIds,
    selectedLocked,
    slide.id,
    slide.nodes,
    ungroupSelection,
  ])

  const onStageDrop = (event: ReactDragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (blockDocumentMutationDuringInteraction()) return
    const files = Array.from(event.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
    for (const file of files) {
      void insertImageFile(file).catch(() => undefined)
    }
  }

  const handleSave = async () => {
    if (!onSave || saving || blockDocumentMutationDuringInteraction()) return
    setSaving(true)
    try {
      await onSave(historyRef.current.current)
    } finally {
      setSaving(false)
    }
  }

  const framingRenderTarget = framingSession
    ? currentTargetForFramingSession(framingSession)
    : null
  const framingWorldMatrix = framingSession && framingRenderTarget
    ? sceneWorldMatrixAtPath(framingRenderTarget.slide.nodes, framingSession.path)
    : null
  const framingOverlayStyle: CSSProperties | undefined = framingWorldMatrix && framingRenderTarget
    ? {
        transform: `matrix(${framingWorldMatrix.join(',')})`,
        width: framingRenderTarget.target.frameSize.width,
        height: framingRenderTarget.target.frameSize.height,
      }
    : undefined
  const framingShapeClass = framingRenderTarget?.target.shape
    ? ` shape-${framingRenderTarget.target.shape}`
    : ''

  const imageCropRenderTarget = imageCropSession
    ? currentTargetForImageCropSession(imageCropSession)
    : null
  const imageCropRenderScale = imageCropSession && imageCropRenderTarget
    ? imageCropScreenScale({
        renderScale,
        startWorldMatrix: imageCropSession.startWorldMatrix,
      })
    : null
  const imageCropPathKey = imageCropRenderTarget && imageCropSession
    ? scenePathKey(imageCropSession.path)
    : undefined
  const hasImageEditSession = Boolean(framingSession || imageCropSession)

  return (
    <DeckColorsContext.Provider value={deckColorsValue}>
      <div className="freeform-workspace" data-testid="single-image-canvas-editor">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ''
            if (file && !blockDocumentMutationDuringInteraction()) {
              void insertImageFile(file).catch(() => undefined)
            }
          }}
        />

        <div className="workspace-toolbar freeform-toolbar" role="toolbar" aria-label={t('画布工具栏')}>
          {onClose && (
            <button
              type="button"
              className="bar-btn"
              onClick={onClose}
              aria-label={t('返回')}
              data-testid="canvas-editor-close"
            >
              <ChevronLeftIcon />
              <span>{t('返回')}</span>
            </button>
          )}
          <span className="freeform-page-meta">{title ?? slide.name ?? t('画布编辑')}</span>
          <div className="toolbar-divider" aria-hidden="true" />

          <FreeformInsertMenu
            isActive={isActive}
            disabled={hasImageEditSession}
            testId="freeform-insert"
            label={t('添加元素')}
            options={INSERT_OPTIONS}
            onSelect={handleInsertSelect}
          />

          <button
            type="button"
            className="bar-btn"
            onClick={handleUndo}
            disabled={hasImageEditSession || history.past.length === 0}
            aria-label={t('撤销')}
            data-testid="canvas-editor-undo"
          >
            <UndoIcon />
          </button>
          <button
            type="button"
            className="bar-btn"
            onClick={handleRedo}
            disabled={hasImageEditSession || history.future.length === 0}
            aria-label={t('重做')}
            data-testid="canvas-editor-redo"
          >
            <RedoIcon />
          </button>

          {onSave && (
            <>
              <div className="toolbar-divider" aria-hidden="true" />
              <button
                type="button"
                className="toolbar-primary"
                onClick={() => { void handleSave() }}
                disabled={saving || hasImageEditSession}
                data-testid="canvas-editor-save"
              >
                {saving ? t('保存中…') : t('保存')}
              </button>
            </>
          )}
        </div>

        {(imageCropSession || framingSession) && (
          <div className="freeform-stage-head is-session">
            {imageCropSession ? (
              <div
                className="freeform-framing-head freeform-crop-head"
                role="toolbar"
                aria-label={t('图片裁剪')}
              >
                <div
                  className="freeform-toolbar"
                  data-image-crop-control=""
                  style={{ position: 'relative', zIndex: 70 }}
                >
                  <FreeformInsertMenu
                    isActive={isActive}
                    testId="freeform-image-crop-aspect"
                    label={t('比例')}
                    options={IMAGE_CROP_ASPECTS}
                    onSelect={(aspect) => {
                      imageCropSessionApi.applyAspectRatio(IMAGE_CROP_ASPECT_RATIOS[aspect])
                    }}
                    onEscape={() => {
                      finishImageCrop('done')
                    }}
                  />
                </div>
                <strong>{t('裁剪')}</strong>
                <button
                  className="toolbar-primary"
                  type="button"
                  data-testid="freeform-image-crop-done"
                  onClick={() => {
                    finishImageCrop('done')
                  }}
                >
                  {t('完成')}
                </button>
              </div>
            ) : (
              <div className="freeform-framing-head" role="toolbar" aria-label={t('图片取景')}>
                <button
                  className="ghost"
                  type="button"
                  data-testid="freeform-framing-cancel"
                  onClick={cancelImageFraming}
                >
                  {t('取消')}
                </button>
                <strong>{t('调整取景')}</strong>
                {framingRenderTarget && (
                  <label className="freeform-framing-zoom">
                    <span>{t('缩放')}</span>
                    <input
                      type="range"
                      aria-label={t('缩放')}
                      min={MIN_IMAGE_ZOOM}
                      max={MAX_IMAGE_ZOOM}
                      step={0.05}
                      value={framingRenderTarget.target.framing.zoom}
                      onChange={(event) => {
                        updateImageFramingZoom(Number(event.currentTarget.value))
                      }}
                    />
                    <output>{Math.round(framingRenderTarget.target.framing.zoom * 100)}%</output>
                  </label>
                )}
                <button
                  className="toolbar-primary"
                  type="button"
                  data-testid="freeform-framing-done"
                  onClick={finishImageFraming}
                >
                  {t('完成')}
                </button>
              </div>
            )}
          </div>
        )}

        <FreeformContextToolbar
          suspended={hasImageEditSession}
          isActive={isActive}
          subject={contextSubject}
          resetKey={`${slide.id}:${selectionPaths.map(scenePathKey).join(',')}`}
          canAlign={selectionPaths.length >= 1}
          canDistribute={selectionPaths.length >= 3}
          canGroup={selectionPaths.length >= 2}
          onStyle={(patch) => { updateSelectedStyle(patch) }}
          onProperty={commitSceneProperty}
          onFontFamily={(fontFamily) => { updateSelectedStyle({ fontFamily }) }}
          onShapeFill={(fill) => { updateSelectedStyle({ fill }) }}
          onAlign={alignSelection}
          onDistribute={distributeSelection}
          onOrder={reorderSelection}
          onGroup={() => { groupSelection() }}
          onUngroup={() => { ungroupSelection() }}
          onCrop={() => {
            if (singleSelectedPath) startImageCrop(singleSelectedPath)
          }}
          onAdjustFraming={() => {
            if (singleSelectedPath) startImageFraming(singleSelectedPath)
          }}
          onDuplicate={duplicateSelection}
          onToggleLock={toggleSelectionLock}
          onDelete={deleteSelection}
          panelOpen={panelOpen && panelTab === 'properties'}
          onTogglePanel={() => {
            if (panelOpen && panelTab === 'properties') setPanelOpen(false)
            else {
              setPanelTab('properties')
              setPanelOpen(true)
            }
          }}
        />

        <div className="freeform-editor-body">
          <section className="freeform-stage-column">
            <div
              ref={stageViewportRef}
              className="freeform-stage-viewport"
              onDragOver={(e) => e.preventDefault()}
              onDrop={onStageDrop}
              onPointerDown={() => {
                if (imageCropSessionRef.current) {
                  finishImageCrop('outside')
                  return
                }
                if (framingSessionRef.current) {
                  finishImageFraming()
                  return
                }
                setSelectedIds([])
              }}
            >
              <div
                className="freeform-stage-frame"
                style={{
                  width: slide.width * renderScale,
                  height: slide.height * renderScale,
                }}
              >
                <div
                  className="freeform-artboard"
                  data-testid="freeform-canvas"
                  data-active-group-path={resolvedParentPath.join('/')}
                  style={{
                    width: slide.width,
                    height: slide.height,
                    transform: `scale(${renderScale})`,
                    background: slideBackgroundToCss(slide.background),
                    '--freeform-artboard-inverse-scale': 1 / renderScale,
                  } as CSSProperties}
                >
                  <div className="freeform-artwork-clip">
                    <FreeformPageBackground
                      slide={slide}
                      resolveImageSrc={resolveImageSrc}
                    />
                    <FreeformSceneNodeView
                      nodes={slide.nodes}
                      slideId={slide.id}
                      scopeGeneration={scopeGenerationRef.current}
                      onImageDecodeReport={handleImageDecodeReport}
                      hiddenImageContentPathKey={imageCropPathKey}
                      resolveImageSrc={resolveImageSrc}
                      activeParentPath={resolvedParentPath}
                      selectedPaths={selectionPaths}
                      onNodePointerDown={onSceneNodePointerDown}
                      onNodeDoubleClick={onSceneNodeDoubleClick}
                      onTextChange={(path, text) => {
                        commitAction({
                          type: 'node/update-content',
                          slideId: slide.id,
                          updates: [{ path, patch: { text } }],
                        })
                      }}
                      onTextFocus={(path) => {
                        if (blockDocumentMutationDuringInteraction()) return
                        const directPath = directChildPathForScope(slide.nodes, resolvedParentPath, path)
                        const directId = directPath?.[directPath.length - 1]
                        if (directId) setSelectedIds([directId])
                      }}
                    />
                    {snapLines.map((line) => (
                      <div
                        key={`${line.axis}-${line.position}-${line.source}`}
                        className={`freeform-ui-only freeform-snap-line freeform-snap-line-${line.axis} freeform-snap-source-${line.source}`}
                        style={line.axis === 'x' ? { left: line.position } : { top: line.position }}
                      />
                    ))}
                  </div>

                  {safeAreaOverlay && (
                    <div
                      className="freeform-ui-only"
                      data-testid="safe-area-overlay"
                      style={{
                        position: 'absolute',
                        left: safeAreaOverlay.x,
                        top: safeAreaOverlay.y,
                        width: safeAreaOverlay.width,
                        height: safeAreaOverlay.height,
                        border: '1px dashed rgba(255, 59, 48, 0.8)',
                        pointerEvents: 'none',
                        boxSizing: 'border-box',
                      }}
                    >
                      {safeAreaOverlay.label && (
                        <span
                          style={{
                            position: 'absolute',
                            top: 4,
                            left: 6,
                            fontSize: 12,
                            color: 'rgba(255, 59, 48, 0.9)',
                            background: 'rgba(255, 255, 255, 0.85)',
                            padding: '1px 4px',
                            borderRadius: 3,
                          }}
                        >
                          {safeAreaOverlay.label}
                        </span>
                      )}
                    </div>
                  )}

                  {imageCropSession
                    && imageCropRenderTarget
                    && imageCropRenderScale
                    && imageCropSessionApi.renderDraft && (
                    <ImageCropOverlay
                      ref={imageCropSessionApi.overlayRef}
                      draft={imageCropSessionApi.renderDraft}
                      worldMatrix={imageCropSession.startWorldMatrix}
                      screenScale={imageCropRenderScale}
                      resolvedSrc={imageCropSession.resolvedSrc}
                      alt={imageCropSession.startNode.alt}
                      onImagePointerDown={imageCropSessionApi.panPointerDown}
                      onImageError={() => {
                        imageCropSessionApi.invalidate()
                        imageCropSessionRef.current = null
                      }}
                      onHandlePointerDown={(event, handle) => (
                        imageCropSessionApi.handlePointerDown(handle, event)
                      )}
                      onHandleKeyDown={(event, handle) => (
                        imageCropSessionApi.handleKeyDown(handle, event)
                      )}
                      onKeyDown={imageCropSessionApi.overlayKeyDown}
                    />
                  )}

                  {framingSession && framingRenderTarget && framingOverlayStyle && (
                    <div
                      ref={framingSurfaceRef}
                      className={`freeform-ui-only freeform-framing-surface${framingShapeClass}`}
                      data-testid="freeform-framing-surface"
                      data-framing-focus-x={framingRenderTarget.target.framing.focusX}
                      data-framing-focus-y={framingRenderTarget.target.framing.focusY}
                      data-framing-zoom={framingRenderTarget.target.framing.zoom}
                      role="application"
                      aria-label={t('调整图片取景')}
                      tabIndex={0}
                      style={{
                        ...framingOverlayStyle,
                        ...(framingRenderTarget.target.clipPath
                          ? { clipPath: framingRenderTarget.target.clipPath }
                          : {}),
                      }}
                      onPointerDown={onImageFramingPointerDown}
                    >
                      <span className="freeform-framing-third freeform-framing-third-v first" aria-hidden="true" />
                      <span className="freeform-framing-third freeform-framing-third-v second" aria-hidden="true" />
                      <span className="freeform-framing-third freeform-framing-third-h first" aria-hidden="true" />
                      <span className="freeform-framing-third freeform-framing-third-h second" aria-hidden="true" />
                    </div>
                  )}

                  {!hasImageEditSession && (
                    <FreeformSelectionOverlay
                      nodes={slide.nodes}
                      selectedPaths={selectionPaths}
                      renderScale={renderScale}
                      activeInteraction={activeInteraction}
                      interactive={!selectedLocked}
                      badge={interactionBadge}
                      onMovePointerDown={(event, target) => {
                        beginMovePointerDown(event, target.nodeIds)
                      }}
                      onResizePointerDown={onResizePointerDown}
                      onRotatePointerDown={onRotatePointerDown}
                    />
                  )}
                </div>
              </div>
            </div>

            <FreeformZoomControl
              zoomPercent={zoomPercent}
              canZoomOut={zoomPercent > MIN_ZOOM_PERCENT}
              canZoomIn={zoomPercent < MAX_ZOOM_PERCENT}
              onZoomOut={() => setZoomPercent((v) => clampZoomPercent(v - ZOOM_STEP))}
              onZoomIn={() => setZoomPercent((v) => clampZoomPercent(v + ZOOM_STEP))}
              onFit={() => setZoomPercent(DEFAULT_ZOOM_PERCENT)}
            />
          </section>

          {panelOpen && (
            <FreeformRightPanel
              propertiesTabRef={propertiesTabRef}
              disabled={hasImageEditSession}
              activeTab={panelTab}
              onTabChange={setPanelTab}
              onClose={() => setPanelOpen(false)}
              layers={
                <FreeformLayersPanel
                  nodes={slide.nodes}
                  selectedPaths={selectionPaths}
                  hasStructuralLockedSelection={selectedLocked}
                  onSelect={(path, options) => {
                    if (blockDocumentMutationDuringInteraction()) return false
                    const parent = path.slice(0, -1)
                    const id = path[path.length - 1]
                    if (!id) return false
                    setActiveGroupPath(parent)
                    setSelectedIds((prev) =>
                      options.toggle
                        ? prev.includes(id)
                          ? prev.filter((item) => item !== id)
                          : [...prev, id]
                        : [id],
                    )
                    return true
                  }}
                  onRename={(path, name) => {
                    if (blockDocumentMutationDuringInteraction()) return false
                    commitAction({ type: 'node/rename', slideId: slide.id, path, name })
                    return true
                  }}
                  onReorder={(parentPath, nodeIds, direction) => {
                    if (blockDocumentMutationDuringInteraction()) return false
                    commitAction({
                      type: 'node/reorder',
                      slideId: slide.id,
                      parentPath,
                      nodeIds: [...nodeIds],
                      direction,
                    })
                    return true
                  }}
                  onDropReorder={(parentPath, nodeIds, targetNodeId) => {
                    if (blockDocumentMutationDuringInteraction()) return false
                    commitAction({
                      type: 'node/reorder-above',
                      slideId: slide.id,
                      parentPath,
                      nodeIds: [...nodeIds],
                      targetNodeId,
                    })
                    return true
                  }}
                  onSetLocked={(path, locked) => {
                    if (blockDocumentMutationDuringInteraction()) return false
                    commitAction({ type: 'node/set-locked', slideId: slide.id, path, locked })
                    return true
                  }}
                  onSetHidden={(path, hidden) => {
                    if (blockDocumentMutationDuringInteraction()) return false
                    commitAction({ type: 'node/set-hidden', slideId: slide.id, path, hidden })
                    return true
                  }}
                  onGroup={groupSelection}
                  onUngroup={ungroupSelection}
                />
              }
              history={
                <div className="freeform-history-panel" data-testid="freeform-history-panel">
                  <ol className="freeform-history-list" aria-label={t('编辑历史')}>
                    <li key="current">
                      <div className="freeform-history-item is-current">
                        <span className="freeform-history-label">{t('当前状态')}</span>
                        <span className="freeform-history-state">{history.past.length}</span>
                      </div>
                    </li>
                    {[...history.past].reverse().map((entry, idx) => {
                      const targetIndex = history.past.length - 1 - idx
                      return (
                        <li key={idx}>
                          <button
                            type="button"
                            className="freeform-history-item"
                            disabled={hasImageEditSession}
                            onClick={() => {
                              const current = historyRef.current
                              const jumped = applyGuardedJumpHistory(
                                current,
                                { kind: 'past', index: targetIndex },
                                {
                                  imageCropSession: imageCropSessionRef.current,
                                  framingSession: framingSessionRef.current,
                                },
                              )
                              if (jumped === current) return
                              historyRef.current = jumped
                              setHistory(jumped)
                              onChange?.(jumped.current)
                            }}
                          >
                            <span className="freeform-history-label">{entry.label}</span>
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                </div>
              }
            >
              <div className="freeform-inspector">
                {!singleSelectedLeaf ? (
                  <InspectorSection title={t('画布背景')} testId="inspector-background">
                    <PaintField
                      label={t('背景填充')}
                      value={slide.background}
                      modes={['solid', 'linear-gradient', 'radial-gradient']}
                      onChange={(value) => {
                        commitAction({
                          type: 'slide/update',
                          slideId: slide.id,
                          patch: { background: value as SlideBackground },
                        })
                      }}
                    />
                  </InspectorSection>
                ) : (
                  <>
                    <InspectorSection title={t('位置与尺寸')} testId="inspector-geometry">
                      <div className="freeform-inspector-grid">
                        <InspectorNumberInput
                          ariaLabel="X"
                          value={singleSelectedLeaf.x}
                          resetKey={singleSelectedLeaf.id}
                          onCommit={(x) => {
                            if (singleSelectedPath) {
                              commitAction({
                                type: 'node/update-geometry',
                                slideId: slide.id,
                                updates: [{ path: singleSelectedPath, patch: { x } }],
                              })
                            }
                          }}
                        />
                        <InspectorNumberInput
                          ariaLabel="Y"
                          value={singleSelectedLeaf.y}
                          resetKey={singleSelectedLeaf.id}
                          onCommit={(y) => {
                            if (singleSelectedPath) {
                              commitAction({
                                type: 'node/update-geometry',
                                slideId: slide.id,
                                updates: [{ path: singleSelectedPath, patch: { y } }],
                              })
                            }
                          }}
                        />
                        <InspectorNumberInput
                          ariaLabel={t('宽度')}
                          value={singleSelectedLeaf.width}
                          min={8}
                          resetKey={singleSelectedLeaf.id}
                          onCommit={(width) => {
                            if (singleSelectedPath) {
                              commitAction({
                                type: 'node/update-geometry',
                                slideId: slide.id,
                                updates: [{ path: singleSelectedPath, patch: { width } }],
                              })
                            }
                          }}
                        />
                        <InspectorNumberInput
                          ariaLabel={t('高度')}
                          value={singleSelectedLeaf.height}
                          min={8}
                          resetKey={singleSelectedLeaf.id}
                          onCommit={(height) => {
                            if (singleSelectedPath) {
                              commitAction({
                                type: 'node/update-geometry',
                                slideId: slide.id,
                                updates: [{ path: singleSelectedPath, patch: { height } }],
                              })
                            }
                          }}
                        />
                        <InspectorNumberInput
                          ariaLabel={t('旋转')}
                          value={singleSelectedLeaf.rotation}
                          resetKey={singleSelectedLeaf.id}
                          onCommit={(rotation) => {
                            if (singleSelectedPath) {
                              commitAction({
                                type: 'node/update-geometry',
                                slideId: slide.id,
                                updates: [{ path: singleSelectedPath, patch: { rotation } }],
                              })
                            }
                          }}
                        />
                        <InspectorNumberInput
                          ariaLabel={t('不透明度')}
                          value={Math.round((singleSelectedLeaf.opacity ?? 1) * 100)}
                          min={0}
                          max={100}
                          resetKey={singleSelectedLeaf.id}
                          onCommit={(pct) => {
                            updateSelectedStyle({ opacity: Math.min(1, Math.max(0, pct / 100)) })
                          }}
                        />
                      </div>
                    </InspectorSection>

                    {singleSelectedLeaf.type === 'text' && (
                      <>
                        <InspectorSection title={t('文字颜色与样式')} testId="inspector-text-style">
                          <PaintField
                            label={t('文字颜色')}
                            value={singleSelectedLeaf.textFill}
                            modes={['solid', 'linear-gradient']}
                            onChange={(value) => {
                              updateSelectedStyle({ textFill: value as ColorPaint })
                            }}
                          />
                        </InspectorSection>
                        <InspectorSection title={t('花字效果')} testId="inspector-text-effect">
                          <TextEffectField
                            effect={singleSelectedLeaf.effect}
                            textColor={paintFallbackColor(singleSelectedLeaf.textFill)}
                            resetKey={singleSelectedLeaf.id}
                            onChange={(effect) => {
                              updateSelectedStyle({ effect })
                            }}
                          />
                        </InspectorSection>
                      </>
                    )}

                    {singleSelectedLeaf.type === 'shape' && (
                      <InspectorSection title={t('填充与描边')} testId="inspector-shape-paint">
                        <PaintField
                          label={t('填充')}
                          value={singleSelectedLeaf.fill}
                          modes={['solid', 'linear-gradient', 'radial-gradient', 'transparent']}
                          onChange={(value) => {
                            updateSelectedStyle({ fill: value as ShapeFill })
                          }}
                        />
                        <PaintField
                          label={t('描边')}
                          value={
                            singleSelectedLeaf.stroke !== undefined
                              ? { type: 'solid', color: singleSelectedLeaf.stroke }
                              : DEFAULT_PAGE_PAINT
                          }
                          modes={['solid']}
                          onChange={(value) => {
                            if (value.type === 'solid') updateSelectedStyle({ stroke: value.color })
                          }}
                        />
                      </InspectorSection>
                    )}
                  </>
                )}
              </div>
            </FreeformRightPanel>
          )}
        </div>
      </div>
    </DeckColorsContext.Provider>
  )
}
