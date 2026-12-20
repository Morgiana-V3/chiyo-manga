/** 在画格本地与纸面坐标之间换算，计算旋转轮廓、交点和画格内外关系。 */
import type { Layer } from '@/shared/schema/project'
import { type Point, area, validPanel } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'

/**
 * 取得画格轮廓的归一化顶点，兼容矩形、斜格和自定义多边形。
 * @example const vertices = panelVertices(panel)
 */
export const panelVertices = (layer: Layer): Point[] => {
  if (layer.shape === 'polygon' && layer.vertices) return layer.vertices
  if (layer.shape === 'slant') {
    const inset = Math.min(0.4, 24 / layer.width)
    return [
      [inset, 0],
      [1, 0],
      [1 - inset, 1],
      [0, 1],
    ]
  }
  return [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
}

/**
 * 将画格顶点换算为 SVG 点串，可选用带页面偏移的坐标。
 * @example panelPoints({ layer: panel, hasOffset: true })
 */
export const panelPoints = ({
  layer,
  hasOffset = false,
}: {
  layer: Layer
  hasOffset?: boolean
}): string => {
  return panelVertices(layer)
    .map(
      ([x, y]) =>
        `${x * layer.width + (hasOffset ? layer.x : 0)},${y * layer.height + (hasOffset ? layer.y : 0)}`,
    )
    .join(' ')
}

/**
 * 把页面坐标转换为图层局部坐标。
 * @example localPoint(layer, point)
 */
export const localPoint = (layer: Layer, point: Point): Point => {
  const angle = (-layer.rotation * Math.PI) / 180
  const x = point[0] - layer.x - layer.width / 2
  const y = point[1] - layer.y - layer.height / 2
  return [
    x * Math.cos(angle) - y * Math.sin(angle) + layer.width / 2,
    x * Math.sin(angle) + y * Math.cos(angle) + layer.height / 2,
  ]
}

/**
 * 把图层局部坐标转换到页面。
 * @example layerPaperPoint(layer, local)
 */
export const layerPaperPoint = (layer: Layer, local: Point): Point => {
  const angle = (layer.rotation * Math.PI) / 180
  const x = local[0] - layer.width / 2
  const y = local[1] - layer.height / 2
  return [
    layer.x + layer.width / 2 + x * Math.cos(angle) - y * Math.sin(angle),
    layer.y + layer.height / 2 + x * Math.sin(angle) + y * Math.cos(angle),
  ]
}

/**
 * 计算图层实际可见轮廓在局部坐标中的包围框。
 * @example visibleLocalBounds(layer)
 */
export const visibleLocalBounds = (layer: Layer) => {
  const { width, height } = layer
  if (layer.kind !== 'panel') return { minX: 0, minY: 0, maxX: width, maxY: height, width, height }
  const vertices = panelVertices(layer)
  const xs = vertices.map(([x]) => x * width)
  const ys = vertices.map(([, y]) => y * height)
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY }
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

/**
 * 按拖动手柄和目标纸面坐标换算新的图层尺寸及位置。
 * @example resizeLayerFromVisibleHandle(options)
 */
export const resizeLayerFromVisibleHandle = ({
  layer,
  handle,
  targetPagePoint,
  isProportional = false,
  maxWidth = 10000,
}: {
  layer: Layer
  handle: ResizeHandle
  targetPagePoint: Point
  isProportional?: boolean
  maxWidth?: number
}): Pick<Layer, 'x' | 'y' | 'width' | 'height'> => {
  const bounds = visibleLocalBounds(layer)
  const isEast = handle.endsWith('e')
  const isSouth = handle.startsWith('s')
  const isHorizontal = handle.includes('e') || handle.includes('w')
  const isVertical = handle.includes('n') || handle.includes('s')
  const anchor: Point = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2]
  if (isHorizontal) {
    anchor[0] = isEast ? bounds.minX : bounds.maxX
  }
  if (isVertical) {
    anchor[1] = isSouth ? bounds.minY : bounds.maxY
  }
  const anchorPage = layerPaperPoint(layer, anchor)
  const target = localPoint(layer, targetPagePoint)
  const extent = ({
    full,
    visible,
    distance,
    limit,
  }: {
    full: number
    visible: number
    distance: number
    limit: number
  }) => {
    return Math.min(limit, Math.max(8, (Math.max(8, distance) * full) / visible))
  }
  let width = !isHorizontal
    ? layer.width
    : extent({
        full: layer.width,
        visible: bounds.width,
        distance: (target[0] - anchor[0]) * (isEast ? 1 : -1),
        limit: maxWidth,
      })
  let height = !isVertical
    ? layer.height
    : extent({
        full: layer.height,
        visible: bounds.height,
        distance: (target[1] - anchor[1]) * (isSouth ? 1 : -1),
        limit: 10000,
      })
  if (isProportional) {
    const factorX = width / layer.width
    const factorY = height / layer.height
    const factor = Math.abs(factorX - 1) > Math.abs(factorY - 1) ? factorX : factorY
    const scale = Math.max(
      8 / Math.min(layer.width, layer.height),
      Math.min(maxWidth / layer.width, 10000 / layer.height, factor),
    )
    width = layer.width * scale
    height = layer.height * scale
  }
  // 以新外框为原点时，这里计算锚点旋转后相对左上角的偏移。
  const offset = layerPaperPoint({ ...layer, x: 0, y: 0, width, height }, [
    (anchor[0] / layer.width) * width,
    (anchor[1] / layer.height) * height,
  ])
  return { x: anchorPage[0] - offset[0], y: anchorPage[1] - offset[1], width, height }
}

// 单刀和连续等分均按最终可见面积排序。浮点误差内按原阅读顺序保留第一格。
const areaTolerance = 1e-9

/**
 * 返回面积最大的画格索引，面积用相同单位，误差范围内按阅读顺序优先。
 * @example largestShotPanel([50, 50]) // 返回 0，等面积时由第一格继承
 */
export const largestShotPanel = (areas: readonly number[]) => {
  if (!areas.length) {
    throw new UserIssue('没有可继承镜头的画格', 'INVALID_INPUT')
  }
  const tolerance = Math.max(...areas) * areaTolerance
  return areas.reduce((best, size, index) => (size > areas[best] + tolerance ? index : best), 0)
}

/**
 * 选择分割后承接镜头的一格，返回 original 或 new，指定换边时取另一格。
 * @example splitShotTarget({ pieces, isSwap: true })
 */
export const splitShotTarget = ({
  pieces,
  isSwap = false,
}: {
  pieces: [Point[], Point[]]
  isSwap?: boolean
}) => {
  const isSecond = largestShotPanel(pieces.map(area)) === 1
  return isSecond !== isSwap ? 'new' : 'original'
}

// 三角画格的外接框中心可能落在边线上。凸多边形的顶点均值位于内部，旋转后仍适用。
/**
 * 根据画格轮廓求适合放置内容的内部参考点。
 * @example panelInterior(layer, vertices)
 */
export const panelInterior = (layer: Layer, vertices = panelVertices(layer)): Point => {
  const center: Point = [0, 0]
  for (const [x, y] of vertices) {
    center[0] += (x * layer.width) / vertices.length
    center[1] += (y * layer.height) / vertices.length
  }
  return center
}

/**
 * 按切线和以画稿像素计的格间距分割画格，无效切线会提示重新拖动。
 * @example splitPanel({ layer: panel, from, to, gapPx: 12 })
 */
export const splitPanel = ({
  layer,
  from,
  to,
  gapPx: gap,
}: {
  layer: Layer
  from: Point
  to: Point
  gapPx: number
}): [Point[], Point[]] => {
  const a = localPoint(layer, from)
  const b = localPoint(layer, to)
  const length = Math.hypot(b[0] - a[0], b[1] - a[1])
  if (length < 8) {
    throw new UserIssue('切线太短，请拖过格框的两条边')
  }
  const nx = -(b[1] - a[1]) / length
  const ny = (b[0] - a[0]) / length
  const polygon: Point[] = panelVertices(layer).map(([x, y]) => [x * layer.width, y * layer.height])
  const clip = (sign: number): Point[] => {
    const distance = (p: Point) => sign * ((p[0] - a[0]) * nx + (p[1] - a[1]) * ny) - gap / 2
    const result: Point[] = []
    for (let i = 0; i < polygon.length; i++) {
      const p = polygon[i]
      const q = polygon[(i + 1) % polygon.length]
      const dp = distance(p)
      const dq = distance(q)
      if (dp >= 0) {
        result.push(p)
      }
      if ((dp > 0 && dq < 0) || (dp < 0 && dq > 0)) {
        const t = dp / (dp - dq)
        result.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t])
      }
    }
    const normalized: Point[] = result.map(([x, y]) => [
      Math.max(0, Math.min(1, x / layer.width)),
      Math.max(0, Math.min(1, y / layer.height)),
    ])
    if (!validPanel(normalized) || area(result) < 64) {
      throw new UserIssue('切线未穿过格框，或格间距过大', 'INVALID_INPUT')
    }
    return normalized
  }
  return [clip(1), clip(-1)]
}

/**
 * 考虑像素容差后判断指定点是否位于画格之外。
 * @example outsidePanel(panel, point, tolerancePx)
 */
export const outsidePanel = (panel: Layer, point: Point, tolerancePx = 0.5): boolean => {
  const [x, y] = localPoint(panel, point)
  const vertices = panelVertices(panel)
  let isPositive = false
  let isNegative = false
  for (let i = 0; i < vertices.length; i++) {
    const [ax, ay] = vertices[i]
    const [bx, by] = vertices[(i + 1) % vertices.length]
    const dx = (bx - ax) * panel.width
    const dy = (by - ay) * panel.height
    const cross = dx * (y - ay * panel.height) - dy * (x - ax * panel.width)
    const tolerance = Math.hypot(dx, dy) * tolerancePx
    if (cross > tolerance) {
      isPositive = true
    }
    if (cross < -tolerance) {
      isNegative = true
    }
  }
  return isPositive && isNegative
}

export { type Point, area, validPanel } from '@/shared/polygon'
