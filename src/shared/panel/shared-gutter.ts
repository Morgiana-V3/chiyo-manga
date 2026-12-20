/** 识别相邻画格共用的格缝，联动调整两侧格边并保持间距约束。 */
import type { Layer } from '@/shared/schema/project'
import { validPanel } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'
import { isLayerLocked, visiblePrintLayers } from '@/shared/layer/layers'

import { panelVertices, visibleLocalBounds } from './panel-geometry'

export type SharedGutter = {
  /** 格缝允许移动的坐标轴。 */
  axis: 'x' | 'y'
  /** 格缝较小坐标一侧的画格标识。 */
  before: string
  /** 格缝较大坐标一侧的画格标识。 */
  after: string
  /** 格缝中心在移动轴上的坐标，单位为纸面像素。 */
  middle: number
  /** 共用边在另一轴上的起始坐标，单位为纸面像素。 */
  start: number
  /** 共用边在另一轴上的终止坐标，单位为纸面像素。 */
  end: number
}

/**
 * 找出相邻画格之间可以一起调整的间隙。
 * @example sharedGutters(layers)
 */
export const sharedGutters = (layers: Layer[]): SharedGutter[] => {
  const panels = visiblePrintLayers({ layers }).filter((p) => p.kind === 'panel' && !p.rotation)
  const result: SharedGutter[] = []
  for (const axis of ['x', 'y'] as const) {
    const i = axis === 'x' ? 0 : 1
    const j = 1 - i
    const edges = panels.flatMap((p) => {
      const ring = panelVertices(p).map(([x, y]) => [p.x + x * p.width, p.y + y * p.height])
      const center = ring.reduce((n, v) => n + v[i], 0) / ring.length
      return ring.flatMap((a, k) => {
        const b = ring[(k + 1) % ring.length]
        return Math.abs(a[i] - b[i]) < 0.01
          ? [
              {
                id: p.id,
                value: a[i],
                high: a[i] > center,
                start: Math.min(a[j], b[j]),
                end: Math.max(a[j], b[j]),
              },
            ]
          : []
      })
    })
    for (const a of edges.filter((e) => e.high)) {
      for (const b of edges.filter((e) => !e.high)) {
        const gap = b.value - a.value
        const start = Math.max(a.start, b.start)
        const end = Math.min(a.end, b.end)
        if (
          a.id === b.id ||
          gap < -0.01 ||
          gap > Math.max(100, (end - start) * 0.3) ||
          end - start < 8
        ) {
          continue
        }
        if (
          edges.some(
            (e) =>
              e.value > a.value + 0.01 &&
              e.value < b.value - 0.01 &&
              e.start < end &&
              e.end > start,
          )
        ) {
          continue
        }
        result.push({
          axis,
          before: a.id,
          after: b.id,
          middle: (a.value + b.value) / 2,
          start,
          end,
        })
      }
    }
  }
  return result
}

/**
 * 按指定轴和位移调整共享格间距，限制受影响的画格范围。
 * @example adjustGutter({ layers, before, after, axis, delta, candidates })
 */
export const adjustGutter = ({
  layers,
  before,
  after,
  axis,
  delta,
  candidates = sharedGutters(layers),
}: {
  layers: Layer[]
  before: string
  after: string
  axis: 'x' | 'y'
  delta: number
  candidates?: SharedGutter[]
}): Layer[] => {
  const gutter = candidates.find((g) => g.axis === axis && g.before === before && g.after === after)
  if (!gutter) {
    throw new UserIssue('公共沟槽已变化', 'PROJECT_CHANGED')
  }
  const sides = new Map<string, number>([
    [before, 1],
    [after, -1],
  ])
  for (let size = 0; size !== sides.size;) {
    size = sides.size
    for (const g of candidates) {
      if (
        g.axis === axis &&
        Math.abs(g.middle - gutter.middle) < 0.1 &&
        (sides.has(g.before) || sides.has(g.after))
      ) {
        sides.set(g.before, 1)
        sides.set(g.after, -1)
      }
    }
  }
  const dimension = axis === 'x' ? 'width' : 'height'
  const frames = new Map<string, Layer>()
  const updated = layers.map((layer) => {
    const side = sides.get(layer.id)
    if (!side) return layer
    if (isLayerLocked(layers, layer)) {
      throw new UserIssue('相邻画格已锁定')
    }
    const bounds = visibleLocalBounds(layer)
    const visible = bounds[dimension]
    const size = visible + side * delta
    if (size < 8) {
      throw new UserIssue('画格最短边须保留 8 px')
    }
    const edge = side === 1 ? [bounds.minX, bounds.minY] : [bounds.maxX, bounds.maxY]
    const anchor = edge[axis === 'x' ? 0 : 1]
    const next = {
      ...layer,
      [axis]: layer[axis] + anchor * (1 - size / visible),
      [dimension]: (layer[dimension] * size) / visible,
    }
    if (
      !validPanel(panelVertices(next)) ||
      next[dimension] > 10000 ||
      Math.abs(next[axis]) > 10000
    ) {
      throw new UserIssue('画格超出有效范围')
    }
    frames.set(layer.id, next)
    return next
  })
  // 两侧格边移动时，原先贴合画格的画稿也要保持贴合。
  return updated.map((layer) => {
    if (layer.kind !== 'image' || layer.breakout || !layer.parentId) return layer
    const frame = frames.get(layer.parentId)
    if (!frame) return layer
    const old = layers.find((l) => l.id === frame.id)!
    const bounds = visibleLocalBounds(old)
    const origin = old[axis] + (axis === 'x' ? bounds.minX : bounds.minY)
    if (
      layer.rotation !== old.rotation ||
      Math.abs(layer[axis] - origin) > 0.01 ||
      Math.abs(layer[dimension] - bounds[dimension]) > 0.01
    )
      return layer
    if (isLayerLocked(layers, layer)) {
      throw new UserIssue('请先解锁随格缩放的画稿')
    }
    const next = visibleLocalBounds(frame)
    return {
      ...layer,
      [axis]: frame[axis] + (axis === 'x' ? next.minX : next.minY),
      [dimension]: next[dimension],
    }
  })
}
