/** 计算指定高度的场景截面与路径交点，供站位平面检查。 */
import type { BlockingLayout } from '@/shared/schema/blocking'

import { placedStage, sameStage, type StageSource } from './stage-model'

// 在腰部高度取截面，避免屋顶、路面和高处拱门干扰平面站位。
export const sectionHeight = 0.6
type Point = { x: number; y: number }
type Segment = [Point, Point]

/**
 * 计算场景剖切得到的平面轮廓线段。
 * @example stageSection(source)
 */
export const stageSection = (source: StageSource) => {
  const geometry = placedStage(source)
  const span = source.stage?.span
  const segments: Segment[] = []
  if (!geometry || !span) return segments
  const { indices, points } = geometry
  for (let i = 0; i < indices.length; i += 3) {
    let start: Point | undefined
    for (let j = 0; j < 3; j++) {
      const a = points[indices[i + j]]
      const b = points[indices[i + ((j + 1) % 3)]]
      if (a[1] < sectionHeight === b[1] < sectionHeight) {
        continue
      }
      const t = (sectionHeight - a[1]) / (b[1] - a[1])
      const map = (axis: number) => 0.5 + (a[axis] + (b[axis] - a[axis]) * t) / span
      const point = { x: map(0), y: map(2) }
      if (start && (point.x !== start.x || point.y !== start.y)) {
        segments.push([start, point])
      }
      start = point
    }
  }
  return segments
}

// 姿势之间的直线只是建议路径。遇到第一面墙时请作者核对，避免擅自改动走位。
/**
 * 检查角色在两次站位之间的移动路线是否穿越场景结构。
 * @example pathCrossings(before, after)
 */
export const pathCrossings = (before: BlockingLayout, after: BlockingLayout) => {
  const hits = new Map<number, Point>()
  if (
    !after.stage ||
    !sameStage(before, after) ||
    before.lens?.backgroundOnly ||
    after.lens?.backgroundOnly
  )
    return hits
  const lines = stageSection(after)
  for (const to of after.actors) {
    const from = before.actors.find((a) => a.slot === to.slot)
    if (!from) {
      continue
    }
    const dx = to.x - from.x
    const dy = to.y - from.y
    if (Math.hypot(dx, dy) * after.stage.span < 0.01) {
      continue
    }
    let first = 1
    for (const [a, b] of lines) {
      const ex = b.x - a.x
      const ey = b.y - a.y
      const divisor = dx * ey - dy * ex
      if (Math.abs(divisor) < 1e-10) {
        continue
      }
      const x = a.x - from.x
      const y = a.y - from.y
      const t = (x * ey - y * ex) / divisor
      const u = (x * dy - y * dx) / divisor
      if (t > 0.00001 && t < first && u >= 0 && u <= 1) {
        first = t
      }
    }
    if (first < 1) {
      hits.set(to.slot, { x: from.x + first * dx, y: from.y + first * dy })
    }
  }
  return hits
}
