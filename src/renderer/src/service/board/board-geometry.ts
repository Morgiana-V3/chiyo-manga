/** 计算画布节点边界、连线走向和吸附参考线，统一移动与缩放的几何约束。 */
import { limitSize } from '@/shared/board/element'

export { fitAspect, compositionSize } from '@/shared/board/element'

// 左侧工具条占用画布前 58 像素，另留 6 像素间距。
export const railSafeLeft = 64
// 节点标题高 22 个画布单位，标题和画面之间留 6 个单位。
export const captionHeight = 28

export type BoardBox = {
  /** 左边缘的画布横坐标，不含视口缩放。 */
  x: number
  /** 上边缘的画布纵坐标，不含视口缩放。 */
  y: number
  /** 画布坐标系中的宽度。 */
  width: number
  /** 画布坐标系中的高度。 */
  height: number
}

// 预览和已保存连线都从端口水平引出。并行引用在曲线中点拆分，连接点与两侧控制柄一起移动。
/**
 * 根据两端位置和连线通道生成曲线路径。
 * @example wireCurve({ sourceX, sourceY, targetX, targetY, lane })
 */
export const wireCurve = ({
  sourceX: sx,
  sourceY: sy,
  targetX: tx,
  targetY: ty,
  lane = 0,
}: {
  sourceX: number
  sourceY: number
  targetX: number
  targetY: number
  lane?: number
}) => {
  const dx = tx - sx
  const dy = ty - sy
  const bend = Math.min(200, Math.max(Math.abs(dx) * 0.45, Math.min(40, Math.abs(dy) * 0.35)))
  const shift = Math.min(Math.abs(lane), Math.abs(dx) * 0.18)
  const x = (sx + tx) / 2 - (Math.sign(lane) * shift * dy) / Math.max(1, Math.hypot(dx, dy))
  const y = (sy + ty) / 2 + lane
  const hx = (dx - bend) / 4
  const hy = dy / 4
  const path = lane
    ? `M ${sx} ${sy} C ${sx + bend / 2} ${sy}, ${x - hx} ${y - hy}, ${x} ${y} S ${tx - bend / 2} ${ty}, ${tx} ${ty}`
    : `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`
  return { x, y, path, length: Math.hypot(dx, dy) + Math.abs(lane), detour: undefined }
}

// 先尝试附近没有遮挡的行，必要时再绕远路。画面上方还要避开卡片标题。
const returnRow = ({
  left,
  right,
  preferred,
  occupied,
}: {
  left: number
  right: number
  preferred: number
  occupied: readonly BoardBox[]
}) => {
  const ranges = occupied
    .filter((box) => box.x < right && box.x + box.width > left)
    .map((box) => ({
      top: box.y - (box.height ? 48 : 26),
      bottom: box.y + box.height + 26,
    }))
  if (!ranges.some(({ top, bottom }) => top < preferred && preferred < bottom)) return preferred
  ranges.sort((a, b) => a.top - b.top)
  let band = ranges[0]
  for (const range of ranges) {
    if (range.top >= band.bottom) {
      if (preferred < band.bottom) {
        break
      }
      band = range
    } else {
      band.bottom = Math.max(band.bottom, range.bottom)
    }
  }
  return preferred - band.top < band.bottom - preferred ? band.top : band.bottom
}

/**
 * 为参考图连线选择避开已占位置的路径。
 * @example referenceWireRoute({ source, target, lane, occupied })
 */
export const referenceWireRoute = ({
  source,
  target,
  lane = 0,
  occupied = [],
}: {
  source: BoardBox
  target: BoardBox
  lane?: number
  occupied?: readonly BoardBox[]
}) => {
  const start = source.x + source.width
  const end = target.x
  const startY = source.y + source.height / 2
  const endY = target.y + target.height / 2
  if (end > start)
    return wireCurve({ sourceX: start, sourceY: startY, targetX: end, targetY: endY, lane })
  const x = (start + end) / 2
  const gapTop = Math.min(source.y + source.height, target.y + target.height)
  const gapBottom = Math.max(source.y, target.y)
  const bottom = Math.max(source.y + source.height, target.y + target.height)
  const preferred = gapBottom - gapTop >= 80 ? (gapTop + gapBottom) / 2 + lane : bottom + 56 + lane
  const y = returnRow({ left: end, right: start, preferred, occupied })
  const outgoing = clamp(Math.abs(y - startY) * 0.48, 36, 150)
  const incoming = clamp(Math.abs(y - endY) * 0.48, 36, 150)
  return {
    x,
    y,
    // 同一侧两个控制点的横坐标相同，曲线中点的偏移等于控制柄长度的四分之三。
    detour: {
      x: end - incoming * 0.75,
      y,
      width: start - end + (incoming + outgoing) * 0.75,
      height: 0,
    },
    length: start - end + Math.abs(y - startY) + Math.abs(y - endY) + outgoing + incoming,
    path: `M ${start} ${startY} C ${start + outgoing} ${startY}, ${start + outgoing} ${y}, ${start} ${y} H ${end} C ${end - incoming} ${y}, ${end - incoming} ${endY}, ${end} ${endY}`,
  }
}

export type SnapGuide = {
  /** 对齐坐标所属的轴。 */
  axis: 'x' | 'y'
  /** 在对齐轴上的画布坐标。 */
  at: number
  /** 辅助线在另一轴上的起始坐标。 */
  from: number
  /** 辅助线在另一轴上的终止坐标。 */
  to: number
}

/**
 * 将水平或垂直对齐线换算为绘制端点。
 * @example guideCoordinates(guide)
 */
export const guideCoordinates = (guide: SnapGuide) => {
  if (guide.axis === 'x') {
    return { x1: guide.at, x2: guide.at, y1: guide.from, y2: guide.to }
  }
  return { x1: guide.from, x2: guide.to, y1: guide.at, y2: guide.at }
}

type Alignment = {
  offset: number
  at: number
  boxes: BoardBox[]
}

const minSize = 80
const maxSize = 8000

const clamp = (value: number, min: number, max: number): number => {
  return Math.max(min, Math.min(value, max))
}

/**
 * 按平移和缩放计算画布网格的间隔及偏移。
 * @example gridStyleForViewport(pan, zoom, spacing)
 */
export const gridStyleForViewport = (pan: { x: number; y: number }, zoom: number, spacing = 24) => {
  const step = spacing * zoom
  const fade = clamp((zoom - 0.3) / (0.62 - 0.3), 0, 1)
  const opacity = fade * fade * (3 - 2 * fade)
  let dot = 'transparent'
  if (opacity === 1) {
    dot = 'var(--board-grid-color)'
  } else if (opacity > 0) {
    dot = `color-mix(in srgb, var(--board-grid-color) ${opacity * 100}%, transparent)`
  }
  return {
    backgroundSize: `${step}px ${step}px`,
    backgroundPosition: `${pan.x % step}px ${pan.y % step}px`,
    '--board-grid-dot': dot,
  }
}

/**
 * 求给定矩形的外包围框，输入为空时返回 undefined。
 * @example enclosingBox(boxes)
 */
export const enclosingBox = (boxes: readonly BoardBox[]): BoardBox | undefined => {
  if (!boxes.length) {
    return undefined
  }
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

// 只在小地图和视图控件与画稿重叠时预留空间。
type ViewportControl = { left?: number; right: number; top: number }

/**
 * 计算能容纳目标节点并避让工具栏的画布缩放和平移。
 * @example const viewport = fitBoardViewport(boxes, view, controls)
 */
export const fitBoardViewport = (
  boxes: BoardBox[],
  view: { left: number; width: number; height: number },
  controls: ViewportControl[],
) => {
  const bounds = enclosingBox(boxes)
  if (!bounds) return
  const { x, y, width, height } = bounds
  const scale = Math.max(0.1, Math.min(1, (view.width - 64) / width, (view.height - 70) / height))
  const centerX = view.left + view.width / 2
  const originX = (zoom: number) => centerX - (x + width / 2) * zoom
  let bottom = view.height
  for (;;) {
    const zoom = Math.max(0.1, Math.min(scale, (bottom - 35) / height))
    const top = Math.max(35, Math.min((view.height - height * zoom) / 2, bottom - height * zoom))
    const pan = { x: originX(zoom), y: top - y * zoom }
    const before = bottom
    for (const control of controls) {
      if (control.top - 12 >= bottom) {
        continue
      }
      if (
        boxes.some(
          (box) =>
            pan.x + box.x * zoom < control.right + 12 &&
            pan.x + (box.x + box.width) * zoom > (control.left ?? -Infinity) - 12 &&
            pan.y + (box.y + box.height) * zoom > control.top - 12,
        )
      ) {
        bottom = control.top - 12
      }
    }
    if (before === bottom) return { zoom, pan }
  }
}

// 画页卡片边框占一个画布单位，编辑缩放以原始像素为基准。
/**
 * 计算漫画页原始像素在节点内部的等比显示比例。
 * @example pagePixelScale(bounds, page)
 */
export const pagePixelScale = (
  bounds: Pick<BoardBox, 'width' | 'height'>,
  page: Pick<BoardBox, 'width' | 'height'>,
) => {
  return Math.min((bounds.width - 2) / page.width, (bounds.height - 2) / page.height)
}

/**
 * 按可用区域计算整页适配或实际像素显示所需的视口。
 * @example fitPageViewport({ bounds, view, toolbarBottom, controls, actualZoom })
 */
export const fitPageViewport = ({
  bounds,
  view,
  toolbarBottom,
  controls,
  actualZoom,
}: {
  bounds: BoardBox
  view: { left: number; width: number; height: number }
  toolbarBottom: number
  controls: ViewportControl[]
  actualZoom?: number
}) => {
  const left = view.left + 12
  const right = view.left + view.width - 12
  const top = toolbarBottom + 32
  const bottom = view.height - 16
  const center = (left + right) / 2
  // 在底部工具和右侧 AI 按钮之间或上方寻找空位。缩放比例相同时优先让纸面居中。
  const starts = [left, ...controls.map((c) => Math.max(left, c.right + 12))]
  const stops = [
    right,
    ...controls.flatMap((c) => (c.left === undefined ? [] : [Math.min(right, c.left - 12)])),
  ]
  const candidates = starts.flatMap((start) =>
    stops.map((stop) => {
      const end = Math.min(
        bottom,
        ...controls
          .filter((c) => c.right + 12 > start && (c.left ?? -Infinity) - 12 < stop)
          .map((c) => c.top - 12),
      )
      const zoom = Math.min((stop - start) / bounds.width, (end - top) / bounds.height)
      const half = (bounds.width * zoom) / 2
      const x = Math.min(stop - half, Math.max(center, start + half))
      return { zoom, x, y: (top + end) / 2 }
    }),
  )
  const best = candidates.sort(
    (a, b) => b.zoom - a.zoom || Math.abs(a.x - center) - Math.abs(b.x - center),
  )[0]
  if (best.zoom <= 0) return
  const zoom = actualZoom ?? best.zoom
  return {
    zoom,
    pan: {
      x: (actualZoom ? center : best.x) - (bounds.x + bounds.width / 2) * zoom,
      y: (actualZoom ? (top + bottom) / 2 : best.y) - (bounds.y + bounds.height / 2) * zoom,
    },
  }
}

const lines = (box: BoardBox, axis: SnapGuide['axis']): number[] => {
  const start = axis === 'x' ? box.x : box.y
  const size = axis === 'x' ? box.width : box.height
  return [start, start + size / 2, start + size]
}

const bestAlignment = ({
  box,
  others,
  axis,
  threshold,
  isResizing = false,
  min = -Infinity,
  max = Infinity,
}: {
  box: BoardBox
  others: readonly BoardBox[]
  axis: SnapGuide['axis']
  threshold: number
  isResizing?: boolean
  min?: number
  max?: number
}): Alignment | undefined => {
  const source = lines(box, axis)
  let best: Alignment | undefined
  for (const other of others) {
    for (const [index, at] of lines(other, axis).entries()) {
      const offset = at - source[isResizing ? 2 : index]
      if (Math.abs(offset) > threshold || offset < min || offset > max) {
        continue
      }
      if (!best || Math.abs(offset) < Math.abs(best.offset)) {
        best = { offset, at, boxes: [other] }
      } else if (offset === best.offset && at === best.at) {
        best.boxes.push(other)
      }
    }
  }
  return best
}

const guideFor = (axis: SnapGuide['axis'], alignment: Alignment, moving: BoardBox): SnapGuide => {
  const span = enclosingBox([moving, ...alignment.boxes])!
  const from = axis === 'x' ? span.y : span.x
  const length = axis === 'x' ? span.height : span.width
  return { axis, at: alignment.at, from, to: from + length }
}

/**
 * 对齐拖动中的选框与相邻节点，返回位移和辅助线。
 * @example snapMove({ moving, others, dx: 10, dy: 0, zoom })
 */
export const snapMove = ({
  moving,
  others,
  dx,
  dy,
  zoom,
}: {
  moving: readonly BoardBox[]
  others: readonly BoardBox[]
  dx: number
  dy: number
  zoom: number
}): { dx: number; dy: number; guides: SnapGuide[] } => {
  const box = enclosingBox(moving)
  const guides: SnapGuide[] = []
  if (!box) {
    return { dx, dy, guides }
  }
  const proposed = { ...box, x: box.x + dx, y: box.y + dy }
  const snapX = bestAlignment({ box: proposed, others, axis: 'x', threshold: 6 / zoom })
  const snapY = bestAlignment({ box: proposed, others, axis: 'y', threshold: 6 / zoom })
  const offsetX = snapX?.offset ?? 0
  const offsetY = snapY?.offset ?? 0
  const aligned = { ...proposed, x: proposed.x + offsetX, y: proposed.y + offsetY }
  if (snapX) {
    guides.push(guideFor('x', snapX, aligned))
  }
  if (snapY) {
    guides.push(guideFor('y', snapY, aligned))
  }
  return { dx: dx + offsetX, dy: dy + offsetY, guides }
}

/**
 * 调整缩放中的尺寸并匹配邻近边缘，可保留指定宽高比。
 * @example snapResize({ box, others, width, height, zoom, aspectRatio, frame })
 */
export const snapResize = ({
  box,
  others,
  width,
  height,
  zoom,
  aspectRatio,
  frame,
}: {
  box: BoardBox
  others: readonly BoardBox[]
  width: number
  height: number
  zoom: number
  aspectRatio?: number
  frame?: Pick<BoardBox, 'width' | 'height'>
}): { width: number; height: number; guides: SnapGuide[] } => {
  const ratio = aspectRatio ?? 0
  // 内图沿自身对角线缩放，外框连同固定标题和内边距一起与其他卡片边缘吸附。
  const dx = frame?.width ?? 0
  const dy = frame?.height ?? 0
  const widthFor = (h: number) => (h - dy) * ratio + dx
  const heightFor = (w: number) => (w - dx) / ratio + dy
  const minWidth = Math.max(minSize, widthFor(minSize))
  const maxWidth = Math.min(maxSize, widthFor(maxSize))
  const isLockRatio = Number.isFinite(ratio) && ratio > 0 && minWidth <= maxWidth
  if (isLockRatio) {
    const diagonal = Math.hypot(ratio, 1)
    const unitX = ratio / diagonal
    const unitY = 1 / diagonal
    width = clamp(((width - dx) * unitX + (height - dy) * unitY) * unitX + dx, minWidth, maxWidth)
    height = heightFor(width)
  } else {
    width = clamp(width, minSize, maxSize)
    height = clamp(height, minSize, maxSize)
  }

  const proposed = { ...box, width, height }
  const threshold = 6 / zoom
  let right = bestAlignment({
    box: proposed,
    others,
    axis: 'x',
    threshold,
    isResizing: true,
    min: (isLockRatio ? minWidth : minSize) - width,
    max: (isLockRatio ? maxWidth : maxSize) - width,
  })
  let bottom = bestAlignment({
    box: proposed,
    others,
    axis: 'y',
    threshold,
    isResizing: true,
    min: (isLockRatio ? heightFor(minWidth) : minSize) - height,
    max: (isLockRatio ? heightFor(maxWidth) : maxSize) - height,
  })
  if (isLockRatio && right && bottom && Math.abs(right.offset / ratio - bottom.offset) > 1e-9) {
    if (Math.abs(right.offset / ratio) <= Math.abs(bottom.offset)) {
      bottom = undefined
    } else {
      right = undefined
    }
  }
  if (right) {
    width = right.at - box.x
    if (isLockRatio) {
      height = heightFor(width)
    }
  }
  if (bottom && (!isLockRatio || !right)) {
    height = bottom.at - box.y
    if (isLockRatio) {
      width = widthFor(height)
    }
  }
  const aligned = {
    ...box,
    width: clamp(width, minSize, maxSize),
    height: clamp(height, minSize, maxSize),
  }
  const guides: SnapGuide[] = []
  if (right) {
    guides.push(guideFor('x', right, aligned))
  }
  if (bottom) {
    guides.push(guideFor('y', bottom, aligned))
  }
  return { width: aligned.width, height: aligned.height, guides }
}

// 按未被遮挡的可视矩形计算速度，单位为屏幕像素每秒。
/**
 * 根据指针靠近视口边缘的距离计算每秒平移量。
 * @example edgePanVelocity(point, view)
 */
export const edgePanVelocity = (
  point: { x: number; y: number },
  view: { left: number; width: number; height: number },
) => {
  const axis = (value: number, size: number) => {
    const margin = Math.min(48, size / 2)
    const depth = Math.min(1, 1 - Math.min(value, size - value) / margin)
    if (depth <= 0) return 0
    return Math.sign(size / 2 - value) * (120 + 520 * depth ** 2)
  }
  if (view.width <= 0 || view.height <= 0) return { x: 0, y: 0 }
  return { x: axis(point.x - view.left, view.width), y: axis(point.y, view.height) }
}

/**
 * 将相邻帧的毫秒差换算为秒，首帧返回零，每帧最多计入 0.05 秒。
 * @example edgePanSeconds(1016, 1000)
 */
export const edgePanSeconds = (timestamp: number, previous?: number) => {
  return previous === undefined ? 0 : Math.min(0.05, Math.max(0, (timestamp - previous) / 1000))
}

/**
 * 将浮动工具栏放在可用区域内，空间不足时隐藏。
 * @example computeFloatingBarStyle({ anchor, barSize, bounds, captionHeight })
 */
export const computeFloatingBarStyle = ({
  anchor,
  barSize,
  bounds,
  captionHeight = 0,
}: {
  anchor: BoardBox
  barSize: { width: number; height: number }
  bounds: { left: number; right: number; top: number; bottom: number }
  captionHeight?: number
}): { left?: string; top?: string; visibility?: 'hidden'; maxWidth: string; maxHeight: string } => {
  const safeWidth = Math.max(0, bounds.right - bounds.left)
  const safeHeight = Math.max(0, bounds.bottom - bounds.top)
  const limits = { maxWidth: `${safeWidth}px`, maxHeight: `${safeHeight}px` }
  if (
    !safeWidth ||
    !safeHeight ||
    anchor.x + anchor.width <= bounds.left ||
    anchor.x >= bounds.right ||
    anchor.y + anchor.height <= bounds.top ||
    anchor.y >= bounds.bottom
  ) {
    return { ...limits, visibility: 'hidden' }
  }
  const width = Math.min(barSize.width, safeWidth)
  const height = Math.min(barSize.height, safeHeight)
  const left = clamp(
    Math.round(anchor.x + (anchor.width - width) / 2),
    bounds.left,
    bounds.right - width,
  )
  const above = anchor.y - captionHeight - height - 8
  const below = anchor.y + anchor.height + 8
  let preferred = above < bounds.top && below + height <= bounds.bottom ? below : above
  if (captionHeight && above < bounds.top && below + height > bounds.bottom) {
    // 画面抵达视口边缘时，操作栏仍需留在可见区域的下沿以内。
    preferred = Math.min(bounds.bottom, anchor.y + anchor.height) - height
    if (preferred < Math.max(bounds.top, anchor.y)) {
      return { ...limits, visibility: 'hidden' }
    }
  }
  const top = clamp(Math.round(preferred), bounds.top, bounds.bottom - height)
  return { ...limits, left: `${left}px`, top: `${top}px` }
}

/**
 * 将画布坐标限制在工程允许的范围内。
 * @example limitCoordinate(120)
 */
export const limitCoordinate = (value: number): number => {
  return Math.max(-50000, Math.min(50000, Math.round(value)))
}

/**
 * 判断两个画布矩形是否相交。
 * @example intersects(first, second)
 */
export const intersects = (first: BoardBox, second: BoardBox): boolean => {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  )
}

/**
 * 将画布矩形换算为定位和尺寸样式。
 * @example boxStyle({ x: 20, y: 40, width: 600, height: 900 })
 */
export const boxStyle = ({ x, y, width, height }: BoardBox) => {
  return { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` }
}

/**
 * 根据图像来源计算节点显示尺寸。
 * @example imageSize(source)
 */
export const imageSize = (source: { width: number; height: number }) => {
  const preferredScale = Math.min(1, 440 / source.width, 458 / source.height)
  const scale = Math.max(preferredScale, minSize / Math.min(source.width, source.height))
  return {
    width: limitSize(source.width * scale),
    height: limitSize(source.height * scale),
  }
}

// 整组节点共同移动。只有目标行和已占行的外缘可能提供比当前位置更近的空位。
/**
 * 计算整组粘贴的共同偏移，减少与已有节点重叠。
 * @example pasteOffset({ entries, existing, dx, dy })
 */
export const pasteOffset = ({
  entries,
  existing,
  dx,
  dy,
}: {
  entries: readonly BoardBox[]
  existing: readonly BoardBox[]
  dx: number
  dy: number
}) => {
  const group = enclosingBox(entries)
  if (!group) {
    return { offsetX: dx, offsetY: dy }
  }
  const limits = moveLimits(entries)
  const preferred = constrainMove(entries, dx, dy)
  const gap = 12
  const startX = group.x + preferred.offsetX
  const startY = group.y + preferred.offsetY
  const rows = new Set([startY])
  for (const other of existing) {
    rows.add(clamp(other.y + other.height + gap, group.y + limits.minY, group.y + limits.maxY))
    rows.add(clamp(other.y - group.height - gap, group.y + limits.minY, group.y + limits.maxY))
  }
  const byX = [...existing].sort((a, b) => a.x - b.x)
  let bestDistance = Infinity
  let best = preferred
  for (const y of [...rows].sort((a, b) => Math.abs(a - startY) - Math.abs(b - startY))) {
    if (Math.abs(y - startY) >= bestDistance) {
      break
    }
    const row = byX.filter((box) => box.y < y + group.height && box.y + box.height > y)
    let right = startX
    let left = startX
    for (const box of row) {
      if (box.x < right + group.width && box.x + box.width > right) {
        right = box.x + box.width + gap
      }
    }
    // 节点宽度可能不同，向左搜索时以右边缘为准。
    for (const box of row.sort((a, b) => b.x + b.width - a.x - a.width)) {
      if (box.x < left + group.width && box.x + box.width > left) {
        left = box.x - group.width - gap
      }
    }
    for (const x of [right, left]) {
      const offsetX = x - group.x
      const distance = Math.hypot(x - startX, y - startY)
      if (offsetX >= limits.minX && offsetX <= limits.maxX && distance < bestDistance) {
        best = { offsetX, offsetY: y - group.y }
        bestDistance = distance
      }
    }
  }
  return best
}

/**
 * 根据拖动起止点计算任意方向的框选区域。
 * @example marqueeBounds(start, end)
 */
export const marqueeBounds = (
  start: readonly [number, number],
  end: readonly [number, number],
): BoardBox => {
  return {
    x: Math.min(start[0], end[0]),
    y: Math.min(start[1], end[1]),
    width: Math.abs(end[0] - start[0]),
    height: Math.abs(end[1] - start[1]),
  }
}

const moveLimits = (entries: readonly BoardBox[]) => {
  return {
    minX: -50000 - Math.min(...entries.map((box) => box.x)),
    maxX: 50000 - Math.max(...entries.map((box) => box.x)),
    minY: -50000 - Math.min(...entries.map((box) => box.y)),
    maxY: 50000 - Math.max(...entries.map((box) => box.y)),
  }
}

/**
 * 限制所选节点的整体位移，保持节点之间的相对位置。
 * @example constrainMove(entries, dx, dy)
 */
export const constrainMove = (entries: readonly BoardBox[], dx: number, dy: number) => {
  const { minX, maxX, minY, maxY } = moveLimits(entries)
  return { offsetX: clamp(dx, minX, maxX), offsetY: clamp(dy, minY, maxY) }
}
