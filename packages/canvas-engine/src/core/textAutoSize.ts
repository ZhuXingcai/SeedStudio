import { walkScene } from './sceneTree'
import type { FreeformSceneNode } from './types'

export interface TextAutoSizeUpdate {
  path: readonly string[]
  /** Growth axis: horizontal text grows down, vertical text grows leftward. */
  dimension: 'width' | 'height'
  /** Needed box size in the node's local px, rounded up. */
  size: number
}

export function collectTextAutoSize(
  nodes: readonly FreeformSceneNode[],
  measure: (id: string, vertical: boolean) => number | null,
): TextAutoSizeUpdate[] {
  const updates: TextAutoSizeUpdate[] = []
  walkScene(nodes, (node, path) => {
    if (node.type !== 'text') return
    const vertical = node.vertical === true
    const needed = measure(node.id, vertical)
    if (needed === null || !Number.isFinite(needed) || needed <= 0) return
    const size = Math.ceil(needed)
    if (vertical) {
      if (size > node.width) updates.push({ path, size, dimension: 'width' })
    } else if (size > node.height) {
      updates.push({ path, size, dimension: 'height' })
    }
  })
  return updates
}
