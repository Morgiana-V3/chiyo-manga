import type { BoardElement } from '../../../shared/board'
import { isLayerLocked } from '../../../shared/layers'
import type { Page } from '../../../shared/model'
import { panelVertices, layerPaperPoint, type Point } from '../../../shared/panel-geometry'
import { readingPanels, type Direction } from '../../../shared/panel-order'
import { frameAt } from '../../../shared/reader-frames'
import type { BoardBox } from './geometry'

type PageCard = Extract<BoardElement, { kind: 'page' }>

// Match the board preview's SVG xMidYMid meet. Work in board coordinates so
// panning and zooming never change which panel a pointer is over.
export function storyboardPorts(target: PageCard, page: Page, box: BoardBox, direction: Direction) {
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
  function at([worldX, worldY]: Point) {
    const u = (worldX - x) / scale
    const v = (worldY - y) / scale
    if (u < 0 || v < 0 || u > page.width || v > page.height) return
    const top = frameAt(page, panels, u, v)
    return top && ports.find((port) => port.panel.id === top.id)
  }
  return { ports, at }
}

export type StoryboardPort = ReturnType<typeof storyboardPorts>['ports'][number]
