export { fitAspect } from '../../../shared/board'

// The floating rail occupies the first 58 px of the stage, with a 6 px gutter.
export const railSafeLeft = 64

export interface BoardBox {
  x: number
  y: number
  width: number
  height: number
}

// Keep labels on the curve. Parallel references share sockets but separate in the middle.
export function referenceWireRoute(source: BoardBox, target: BoardBox, lane = 0) {
  const start = source.x + source.width
  const end = target.x
  const startY = source.y + source.height / 2
  const endY = target.y + target.height / 2
  const x = (start + end) / 2
  if (end - start >= 48) {
    const handle = Math.min(150, (end - start) / 4)
    const y = (startY + endY) / 2 + lane
    return {
      x,
      y,
      path: `M ${start} ${startY} C ${start + handle} ${startY}, ${x - handle} ${y}, ${x} ${y} S ${end - handle} ${endY}, ${end} ${endY}`,
    }
  }
  const gapTop = Math.min(source.y + source.height, target.y + target.height)
  const gapBottom = Math.max(source.y, target.y)
  const bottom = Math.max(source.y + source.height, target.y + target.height)
  const y = gapBottom - gapTop >= 80 ? (gapTop + gapBottom) / 2 + lane : bottom + 56 + lane
  const clearance = 44
  return {
    x,
    y,
    path: `M ${start} ${startY} C ${start + clearance} ${startY}, ${start + clearance} ${y}, ${start} ${y} H ${end} C ${end - clearance} ${y}, ${end - clearance} ${endY}, ${end} ${endY}`,
  }
}

export interface SnapGuide {
  axis: 'x' | 'y'
  at: number
  from: number
  to: number
}

export function guideCoordinates(guide: SnapGuide) {
  if (guide.axis === 'x') {
    return { x1: guide.at, x2: guide.at, y1: guide.from, y2: guide.to }
  }
  return { x1: guide.from, x2: guide.to, y1: guide.at, y2: guide.at }
}

interface Alignment {
  offset: number
  at: number
  boxes: BoardBox[]
}

const minSize = 80
const maxSize = 8000

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(value, max))
}

export function gridStyleForViewport(pan: { x: number; y: number }, zoom: number, spacing = 24) {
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

export function enclosingBox(boxes: readonly BoardBox[]): BoardBox | undefined {
  if (!boxes.length) {
    return undefined
  }
  const x = Math.min(...boxes.map((box) => box.x))
  const y = Math.min(...boxes.map((box) => box.y))
  const right = Math.max(...boxes.map((box) => box.x + box.width))
  const bottom = Math.max(...boxes.map((box) => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

function lines(box: BoardBox, axis: SnapGuide['axis']): number[] {
  const start = axis === 'x' ? box.x : box.y
  const size = axis === 'x' ? box.width : box.height
  return [start, start + size / 2, start + size]
}

function bestAlignment(
  box: BoardBox,
  others: readonly BoardBox[],
  axis: SnapGuide['axis'],
  threshold: number,
  resizing = false,
  min = -Infinity,
  max = Infinity,
): Alignment | undefined {
  const source = lines(box, axis)
  let best: Alignment | undefined
  for (const other of others) {
    for (const [index, at] of lines(other, axis).entries()) {
      const offset = at - source[resizing ? 2 : index]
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

function guideFor(axis: SnapGuide['axis'], alignment: Alignment, moving: BoardBox): SnapGuide {
  const span = enclosingBox([moving, ...alignment.boxes])!
  const from = axis === 'x' ? span.y : span.x
  const length = axis === 'x' ? span.height : span.width
  return { axis, at: alignment.at, from, to: from + length }
}

export function snapMove(
  moving: readonly BoardBox[],
  others: readonly BoardBox[],
  dx: number,
  dy: number,
  zoom: number,
): { dx: number; dy: number; guides: SnapGuide[] } {
  const box = enclosingBox(moving)
  const guides: SnapGuide[] = []
  if (!box) {
    return { dx, dy, guides }
  }
  const proposed = { ...box, x: box.x + dx, y: box.y + dy }
  const snapX = bestAlignment(proposed, others, 'x', 6 / zoom)
  const snapY = bestAlignment(proposed, others, 'y', 6 / zoom)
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

export function snapResize(
  box: BoardBox,
  others: readonly BoardBox[],
  width: number,
  height: number,
  zoom: number,
  aspectRatio?: number,
): { width: number; height: number; guides: SnapGuide[] } {
  const ratio = aspectRatio ?? 0
  const minWidth = Math.max(minSize, minSize * ratio)
  const maxWidth = Math.min(maxSize, maxSize * ratio)
  const lockRatio = Number.isFinite(ratio) && ratio > 0 && minWidth <= maxWidth
  if (lockRatio) {
    const diagonal = Math.hypot(ratio, 1)
    const unitX = ratio / diagonal
    const unitY = 1 / diagonal
    width = clamp((width * unitX + height * unitY) * unitX, minWidth, maxWidth)
    height = width / ratio
  } else {
    width = clamp(width, minSize, maxSize)
    height = clamp(height, minSize, maxSize)
  }

  const proposed = { ...box, width, height }
  const threshold = 6 / zoom
  let right = bestAlignment(
    proposed,
    others,
    'x',
    threshold,
    true,
    (lockRatio ? minWidth : minSize) - width,
    (lockRatio ? maxWidth : maxSize) - width,
  )
  let bottom = bestAlignment(
    proposed,
    others,
    'y',
    threshold,
    true,
    (lockRatio ? minWidth / ratio : minSize) - height,
    (lockRatio ? maxWidth / ratio : maxSize) - height,
  )
  if (lockRatio && right && bottom && Math.abs(right.offset / ratio - bottom.offset) > 1e-9) {
    if (Math.abs(right.offset / ratio) <= Math.abs(bottom.offset)) {
      bottom = undefined
    } else {
      right = undefined
    }
  }
  if (right) {
    width = right.at - box.x
    if (lockRatio) {
      height = width / ratio
    }
  }
  if (bottom && (!lockRatio || !right)) {
    height = bottom.at - box.y
    if (lockRatio) {
      width = height * ratio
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

export function edgePanVelocity(
  point: { x: number; y: number },
  view: { left: number; width: number; height: number },
) {
  const x = point.x - view.left
  if (
    view.width <= 0 ||
    view.height <= 0 ||
    x < 0 ||
    x > view.width ||
    point.y < 0 ||
    point.y > view.height
  ) {
    return { x: 0, y: 0 }
  }

  function speed(position: number, size: number): number {
    const distance = Math.min(position, size - position)
    const progress = clamp(1 - distance / Math.min(40, size / 2), 0, 1)
    return (position <= size / 2 ? 1 : -1) * 14 * progress ** 2 || 0
  }
  return { x: speed(x, view.width), y: speed(point.y, view.height) }
}

export function computeFloatingBarStyle(
  anchor: BoardBox,
  barSize: { width: number; height: number },
  bounds: { left: number; right: number; top: number; bottom: number },
  captionHeight = 0,
): { left?: string; top?: string; visibility?: 'hidden'; maxWidth: string; maxHeight: string } {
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
    // When the artwork reaches the viewport edge, keep actions above its lower edge.
    preferred = Math.min(bounds.bottom, anchor.y + anchor.height) - height
    if (preferred < Math.max(bounds.top, anchor.y)) {
      return { ...limits, visibility: 'hidden' }
    }
  }
  const top = clamp(Math.round(preferred), bounds.top, bounds.bottom - height)
  return { ...limits, left: `${left}px`, top: `${top}px` }
}

export function limitCoordinate(value: number): number {
  return Math.max(-50000, Math.min(50000, Math.round(value)))
}

export function limitSize(value: number): number {
  return Math.max(80, Math.min(8000, Math.round(value)))
}

export function intersects(first: BoardBox, second: BoardBox): boolean {
  return (
    first.x < second.x + second.width &&
    first.x + first.width > second.x &&
    first.y < second.y + second.height &&
    first.y + first.height > second.y
  )
}

export function boxStyle({ x, y, width, height }: BoardBox) {
  return { left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` }
}

export function imageSize(source: { width: number; height: number }) {
  const preferredScale = Math.min(1, 440 / source.width, 458 / source.height)
  const scale = Math.max(preferredScale, minSize / Math.min(source.width, source.height))
  return {
    width: limitSize(source.width * scale),
    height: limitSize(source.height * scale),
  }
}

export function compositionSize(width: number, height: number) {
  const scale = Math.min(440 / width, 530 / height)
  return { width: limitSize(width * scale), height: limitSize(height * scale) }
}

// Keep the group together. Only the requested row and the outer edges of occupied
// rows can yield a closer free position than the overlapping candidate.
export function pasteOffset(
  entries: readonly BoardBox[],
  existing: readonly BoardBox[],
  dx: number,
  dy: number,
) {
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
    // Leftward scanning uses right edges because widths can differ.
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

export function marqueeBounds(
  start: readonly [number, number],
  end: readonly [number, number],
): BoardBox {
  return {
    x: Math.min(start[0], end[0]),
    y: Math.min(start[1], end[1]),
    width: Math.abs(end[0] - start[0]),
    height: Math.abs(end[1] - start[1]),
  }
}

function moveLimits(entries: readonly BoardBox[]) {
  return {
    minX: -50000 - Math.min(...entries.map((box) => box.x)),
    maxX: 50000 - Math.max(...entries.map((box) => box.x)),
    minY: -50000 - Math.min(...entries.map((box) => box.y)),
    maxY: 50000 - Math.max(...entries.map((box) => box.y)),
  }
}

export function constrainMove(entries: readonly BoardBox[], dx: number, dy: number) {
  const { minX, maxX, minY, maxY } = moveLimits(entries)
  return { offsetX: clamp(dx, minX, maxX), offsetY: clamp(dy, minY, maxY) }
}
