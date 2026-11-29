import type { Layer } from './model'
import { panelVertices, validPanel, visibleLocalBounds } from './panel-geometry'
import { isLayerLocked, isLayerVisible } from './layers'

export interface SharedGutter {
  axis: 'x' | 'y'
  before: string
  after: string
  middle: number
  start: number
  end: number
}
export function sharedGutters(layers: Layer[]): SharedGutter[] {
  const panels = layers.filter(
    (p) => p.kind === 'panel' && !p.rotation && isLayerVisible(layers, p),
  )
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
    for (const a of edges.filter((e) => e.high))
      for (const b of edges.filter((e) => !e.high)) {
        const gap = b.value - a.value
        const start = Math.max(a.start, b.start)
        const end = Math.min(a.end, b.end)
        if (
          a.id === b.id ||
          gap < -0.01 ||
          gap > Math.max(100, (end - start) * 0.3) ||
          end - start < 8
        )
          continue
        if (
          edges.some(
            (e) =>
              e.value > a.value + 0.01 &&
              e.value < b.value - 0.01 &&
              e.start < end &&
              e.end > start,
          )
        )
          continue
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
  return result
}
export function adjustGutter(
  layers: Layer[],
  before: string,
  after: string,
  axis: 'x' | 'y',
  delta: number,
  candidates = sharedGutters(layers),
): Layer[] {
  const gutter = candidates.find((g) => g.axis === axis && g.before === before && g.after === after)
  if (!gutter) throw new Error('公共沟槽已变化')
  const sides = new Map<string, number>([
    [before, 1],
    [after, -1],
  ])
  for (let size = 0; size !== sides.size;) {
    size = sides.size
    for (const g of candidates)
      if (
        g.axis === axis &&
        Math.abs(g.middle - gutter.middle) < 0.1 &&
        (sides.has(g.before) || sides.has(g.after))
      ) {
        sides.set(g.before, 1)
        sides.set(g.after, -1)
      }
  }
  const dimension = axis === 'x' ? 'width' : 'height'
  const frames = new Map<string, Layer>()
  const updated = layers.map((layer) => {
    const side = sides.get(layer.id)
    if (!side) return layer
    if (isLayerLocked(layers, layer)) throw new Error('相邻画格已锁定')
    const bounds = visibleLocalBounds(layer)
    const visible = bounds[dimension]
    const size = visible + side * delta
    if (size < 8) throw new Error('画格最短边须保留 8 px')
    const edge = side === 1 ? [bounds.minX, bounds.minY] : [bounds.maxX, bounds.maxY]
    const anchor = edge[axis === 'x' ? 0 : 1]
    const next = {
      ...layer,
      [axis]: layer[axis] + anchor * (1 - size / visible),
      [dimension]: (layer[dimension] * size) / visible,
    }
    if (!validPanel(panelVertices(next)) || next[dimension] > 10000 || Math.abs(next[axis]) > 10000)
      throw new Error('画格超出有效范围')
    frames.set(layer.id, next)
    return next
  })
  // Artwork placed flush with a panel stays fitted as the two frame edges move.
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
    if (isLayerLocked(layers, layer)) throw new Error('请先解锁随格缩放的画稿')
    const next = visibleLocalBounds(frame)
    return {
      ...layer,
      [axis]: frame[axis] + (axis === 'x' ? next.minX : next.minY),
      [dimension]: next[dimension],
    }
  })
}
