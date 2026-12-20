/** 根据拖动起点和相邻格边推演分镜布局，生成键盘微调和预览提示。 */
import {
  moveDivider,
  shiftedDivider,
  type LayoutDivider,
  type LayoutHandle,
} from '@/shared/storyboard-layout'
import type { Point } from '@/shared/panel-geometry'
import type { Layer } from '@/shared/model'

export type LayoutDrag = {
  /** 按下指针时命中的分隔线。 */
  divider: LayoutDivider
  /** 移动中段或调整起止端点的手柄。 */
  handle: LayoutHandle
  /** 距离落点最近的画格标识。 */
  panelId: string
  /** 命中边在画格轮廓中的下标，从零开始。 */
  edge: number
  /** 是否只移动目标格的一条边，默认联动相邻格。 */
  solo: boolean
  /** 相对按下位置的纸面像素位移，初始为零。 */
  delta: Point
  /** 画格达到调整极限时给出的说明。 */
  limit?: string
}

// 按住 Alt 时优先选择接触该线的已选画格，否则取距离最近的实际线段，兼顾短边交点。
/**
 * 记录分隔线、拖动手柄和受影响的画格，作为本次调整的起点。
 * @example layoutDrag({ divider, handle: 'middle', point, isSolo: false })
 */
export const layoutDrag = ({
  divider,
  handle,
  point,
  isSolo,
  selectedId,
}: {
  divider: LayoutDivider
  handle: LayoutHandle
  point: Point
  isSolo: boolean
  selectedId?: string | null
}): LayoutDrag => {
  let nearest = divider.edges[0]
  let closest = Infinity
  for (const edge of divider.edges) {
    if (selectedId === edge.panelId) {
      nearest = edge
      break
    }
    const [x, y] = edge.start
    const u = edge.end[0] - x
    const v = edge.end[1] - y
    const t = Math.max(0, Math.min(1, ((point[0] - x) * u + (point[1] - y) * v) / (u * u + v * v)))
    const distance = Math.hypot(point[0] - x - t * u, point[1] - y - t * v)
    if (distance < closest) {
      closest = distance
      nearest = edge
    }
  }
  return {
    divider,
    handle,
    panelId: nearest.panelId,
    edge: nearest.index,
    solo: isSolo,
    delta: [0, 0],
  }
}

/**
 * 根据拖动位移生成新的画格布局预览。
 * @example previewLayout(layers, drag, delta)
 */
export const previewLayout = (layers: Layer[], drag: LayoutDrag, delta: Point) => {
  const updated = moveDivider({
    layers,
    divider: drag.divider,
    handle: drag.handle,
    delta,
    only: drag.solo ? drag.panelId : undefined,
  })
  drag.limit = undefined
  drag.delta = updated.some((l, i) => l !== layers[i]) ? delta : [0, 0]
  return updated
}

// 按斜线法向移动，步长使用纸面像素，避免缩放影响微调距离。
/**
 * 将键盘方向和步长转换为沿分隔线法线的位移。
 * @example layoutStep(line, 'ArrowDown', 1)
 */
export const layoutStep = (line: LayoutDivider, key: string, step: number): Point => {
  const x = line.end[0] - line.start[0]
  const y = line.end[1] - line.start[1]
  const length = Math.hypot(x, y)
  if (!length) return [0, 0]
  const sign = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
  const amount = (sign * step * Math.sign(Math.abs(y) > Math.abs(x) ? -y : x)) / length
  return [-y * amount, x * amount]
}

/**
 * 为分隔线调整生成对应的交互提示。
 * @example layoutFeedback(drag)
 */
export const layoutFeedback = (drag: LayoutDrag) => {
  if (drag.limit) return drag.limit + '，已停在上一个有效位置'
  const count = drag.solo ? 1 : drag.divider.edges.length
  const edge = drag.divider.edges.find((e) => e.panelId === drag.panelId)
  const line =
    drag.solo && edge ? { ...drag.divider, start: edge.start, end: edge.end } : drag.divider
  const { start, end } = shiftedDivider(line, drag.handle, drag.delta)
  const prefix = count > 1 ? '联动 ' + count + ' 格' : '单格'
  if (drag.handle === 'middle') {
    const distance = Math.hypot(start[0] - line.start[0], start[1] - line.start[1])
    return prefix + ' · 平移 ' + Math.round(distance) + ' px'
  }
  const angle = (Math.atan2(end[1] - start[1], end[0] - start[0]) * 180) / Math.PI
  return prefix + ' · 倾角 ' + (((angle + 270) % 180) - 90).toFixed(1) + '°'
}
