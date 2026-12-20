/** 从手势起点和原始图层快照计算移动、旋转与缩放结果，按确认后的变换生成编辑动作。 */
import type { Layer } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import type { Action } from '@/shared/model'
import { layerPaperPoint } from '@/shared/panel/panel-geometry'

import { alignedPatches, isLayerLocked, subtreeIds } from './layers'

type Box = Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation'>
const box = ({ x, y, width, height, rotation }: Box): Box => {
  return { x, y, width, height, rotation }
}

/**
 * 为指定图层建立变换起点，图层不存在或被锁定时返回 undefined。
 * @example startTransform(layers, id)
 */
export const startTransform = (layers: Layer[], id: string) => {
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

/**
 * 将变换草稿应用到临时图层集合，用于实时预览。
 * @example const preview = transformedLayers(session, draft)
 */
export const transformedLayers = (session: TransformSession, draft: Layer) => {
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

// 手势只更新草稿，放弃时保留原图和撤销历史。
/**
 * 将一次图层变换整理为可提交的工程动作。
 * @example transformAction(session, pageId)
 */
export const transformAction = (session: TransformSession, pageId: string): Action | undefined => {
  if (JSON.stringify(box(session.original)) === JSON.stringify(box(session.draft))) return
  return { type: 'layer.transform', pageId, id: session.original.id, box: box(session.draft) }
}
