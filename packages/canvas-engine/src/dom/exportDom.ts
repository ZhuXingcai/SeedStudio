import { GRID_SIZE, gridCells } from '../core/exportGrid'
import { longImageLayout, type PageSize } from '../core/exportLongImage'

export function sliceIntoGrid(source: HTMLCanvasElement, size = GRID_SIZE): HTMLCanvasElement[] {
  return gridCells(source.width, source.height, size).map((cell) => {
    const canvas = document.createElement('canvas')
    canvas.width = cell.width
    canvas.height = cell.height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('grid canvas unavailable')
    context.drawImage(source, cell.x, cell.y, cell.width, cell.height, 0, 0, cell.width, cell.height)
    return canvas
  })
}

export function createLongImage(pages: readonly PageSize[], scale: number, background?: string): {
  canvas: HTMLCanvasElement
  draw: (index: number, page: CanvasImageSource) => void
} {
  const layout = longImageLayout(pages, scale)
  const canvas = document.createElement('canvas')
  canvas.width = layout.width
  canvas.height = layout.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('long image canvas unavailable')
  if (background) {
    context.fillStyle = background
    context.fillRect(0, 0, canvas.width, canvas.height)
  }
  return {
    canvas,
    draw: (index, page) => {
      const place = layout.places[index]
      if (!place) return
      context.drawImage(page, place.x, place.y, place.width, place.height)
    },
  }
}

export function onWhite(canvas: HTMLCanvasElement): HTMLCanvasElement {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('export canvas unavailable')
  context.save()
  context.globalCompositeOperation = 'destination-over'
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.restore()
  return canvas
}
