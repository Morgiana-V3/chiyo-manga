/** 根据每格轮廓计算可连接镜头的端口，保留与目标图层的对应关系。 */
import type { BoardElement } from '@/shared/board/element'
import { isLayerLocked } from '@/shared/layer/layers'
import type { Page } from '@/shared/model'
import { panelVertices, layerPaperPoint, type Point } from '@/shared/panel/panel-geometry'
import { readingPanels, type Direction } from '@/shared/panel/panel-order'
import { frameAt } from '@/shared/book/reader-frames'
import type { BoardBox } from '@/renderer/src/service/board'

type PageCard = Extract<BoardElement, { kind: 'page' }>

// 沿用画布预览居中等比适配的算法，在画布坐标中判定落点，避免缩放和平移改变目标格。
/**
 * 为分镜稿各格计算连线端口，提供按画布位置查找目标的方法。
 * @example storyboardPorts({ target, page, box, direction })
 */
export const storyboardPorts = ({
  target,
  page,
  box,
  direction,
}: {
  target: PageCard
  page: Page
  box: BoardBox
  direction: Direction
}) => {
  const scale = Math.min(box.width / page.width, box.height / page.height)
  const x = box.x + (box.width - page.width * scale) / 2
  const y = box.y + (box.height - page.height * scale) / 2
  const panels = readingPanels(page, direction)
  const ports = panels.map((panel, index) => {
    const points = panelVertices(panel).map(([u, v]) => {
      const [px, py] = layerPaperPoint(panel, [u * panel.width, v * panel.height])
      return [x + px * scale, y + py * scale] as Point
    })
    const anchorY = points.reduce((sum, p) => sum + p[1], 0) / points.length
    const anchor = {
      x: box.x,
      y: Math.max(y, Math.min(y + page.height * scale, anchorY)),
      width: 0,
      height: 0,
    }
    return {
      target,
      panel,
      rank: index + 1,
      points: points.join(' '),
      box,
      anchor,
      locked: target.locked || isLayerLocked(page.layers, panel),
    }
  })
  const at = ([worldX, worldY]: Point) => {
    const u = (worldX - x) / scale
    const v = (worldY - y) / scale
    if (u < 0 || v < 0 || u > page.width || v > page.height) return
    const top = frameAt({ page, frames: panels, x: u, y: v })
    return top && ports.find((port) => port.panel.id === top.id)
  }
  return { ports, at }
}

export type StoryboardPort = ReturnType<typeof storyboardPorts>['ports'][number]
