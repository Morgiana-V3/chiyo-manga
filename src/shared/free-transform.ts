import type { Action, Layer } from './model'
import { alignedPatches, isLayerLocked, subtreeIds } from './layers'
import { layerPaperPoint, type Point } from './panel-geometry'

type Box = Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>
function box({ x, y, width, height, rotation }: Box): Box {
  return { x, y, width, height, rotation }
}

export function startTransform(layers: Layer[], id: string) {
  const layer = layers.find((l) => l.id === id)
  if (!layer || isLayerLocked(layers, layer)) return
  const ids = subtreeIds(layers, id)
  for (const patch of alignedPatches(layers, layer)) {
    if (isLayerLocked(layers, patch)) return
    ids.add(patch.id)
  }
  const members = structuredClone(layers.filter((l) => ids.has(l.id) && !isLayerLocked(layers, l)))
  const original = structuredClone(layer)
  const children = members.filter((l) => l.kind !== 'group')
  if (layer.kind === 'group' && children.length) {
    const corners = children.flatMap((l) =>
      (
        [
          [0, 0],
          [l.width, 0],
          [0, l.height],
          [l.width, l.height],
        ] as Point[]
      ).map((p) => layerPaperPoint(l, p)),
    )
    const xs = corners.map((p) => p[0])
    const ys = corners.map((p) => p[1])
    original.x = Math.min(...xs)
    original.y = Math.min(...ys)
    original.width = Math.max(...xs) - original.x
    original.height = Math.max(...ys) - original.y
    original.rotation = 0
  }
  return { original, members, draft: structuredClone(original) }
}
export type TransformSession = NonNullable<ReturnType<typeof startTransform>>

export function transformedLayers(session: TransformSession, draft: Layer) {
  const original = session.original
  const sx = draft.width / original.width
  const sy = draft.height / original.height
  return session.members.map((layer) => {
    let geometry = box(draft)
    if (layer.id !== original.id && layer.patchSourceId !== original.id) {
      const [cx, cy] = layerPaperPoint(draft, [
        (layer.x + layer.width / 2 - original.x) * sx,
        (layer.y + layer.height / 2 - original.y) * sy,
      ])
      const width = layer.width * sx
      const height = layer.height * sy
      geometry = {
        x: cx - width / 2,
        y: cy - height / 2,
        width,
        height,
        rotation: (layer.rotation + draft.rotation) % 360,
      }
    }
    return {
      ...layer,
      ...geometry,
      ...(layer.id === original.id && layer.patchSourceId ? { patchSourceId: undefined } : {}),
      points:
        layer.kind === 'stroke'
          ? layer.points.map(([x, y]): Point => [x * sx, y * sy])
          : layer.points,
    }
  })
}

// Pointer gestures only replace the draft. Discarding it leaves the source and history untouched.
export function transformAction(session: TransformSession, pageId: string): Action | undefined {
  if (JSON.stringify(box(session.original)) === JSON.stringify(box(session.draft))) return
  return { type: 'layer.transform', pageId, id: session.original.id, box: box(session.draft) }
}
