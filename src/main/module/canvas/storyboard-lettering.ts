/** 从分镜提取人物位置并估算气泡落点，优先避开主体和已有对白。 */
import type { Layer, Page, Project } from '@/shared/model'
import { defaultBinding } from '@/shared/book/book-spreads'
import { allBoardItems, cameraScene } from '@/shared/board/element'
import { storyboardProjection } from '@/shared/storyboard'
import { rasterCamera, visibleBounds } from '@/shared/camera/camera-raster'
import {
  layerPaperPoint,
  localPoint,
  panelVertices,
  visibleLocalBounds,
  type Point,
} from '@/shared/panel/panel-geometry'
import { visiblePrintLayers } from '@/shared/layer/layers'

type Box = { left: number; top: number; right: number; bottom: number }

const panelTest = (panel: Layer) => {
  const vertices = panelVertices(panel)
  if (panel.shape === 'ellipse')
    return (x: number, y: number) =>
      (x / panel.width - 0.5) ** 2 + (y / panel.height - 0.5) ** 2 <= 0.25
  // 画格为凸多边形，顶点可以顺时针或逆时针排列。
  return (px: number, py: number) => {
    const x = px / panel.width
    const y = py / panel.height
    let side = 0
    for (let i = 0; i < vertices.length; i++) {
      const [ax, ay] = vertices[i]
      const [bx, by] = vertices[(i + 1) % vertices.length]
      const cross = (bx - ax) * (y - ay) - (by - ay) * (x - ax)
      if (Math.abs(cross) < 1e-8) {
        continue
      }
      if (side * cross < 0) return false
      side = Math.sign(cross)
    }
    return true
  }
}

const corners = (b: Box): Point[] => {
  return [
    [b.left, b.top],
    [b.right, b.top],
    [b.right, b.bottom],
    [b.left, b.bottom],
  ]
}

const enclosing = (points: Point[]): Box => {
  const xs = points.map(([x]) => x)
  const ys = points.map(([, y]) => y)
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  }
}

// 独立镜头和目标画格可能比例悬殊。按画格实际投影计算，并保留裁切和仅显示人物的选项。
/**
 * 找出分镜格中可用来安排对白的角色。
 * @example storyboardSubjects(project, panel)
 */
export const storyboardSubjects = (project: Project, panel: Layer) => {
  const shot = panel.storyboardShot
  if (!shot) return []
  const camera = allBoardItems(project).find((c) => c.id === shot.cameraId)
  if (camera?.kind !== 'camera') return []
  const scene = cameraScene(project, camera)
  if (scene.lens.backgroundOnly) return []
  const box = visibleLocalBounds(panel)
  if (!box.width || !box.height) return []
  const { mesh, view, width, height } = storyboardProjection({
    scene,
    aspect: box.width / box.height,
    edge: 192,
    isSubjectsOnly: !!shot.subjectsOnly,
  })
  const frame = rasterCamera({ mesh, view, width, height })
  const inside = panelTest(panel)
  const x = (value: number) => box.minX + (value * box.width) / width
  const y = (value: number) => box.minY + (value * box.height) / height
  if (panel.shape !== 'rectangle') {
    for (let i = 0; i < frame.surfaces.length; i++) {
      if (frame.surfaces[i] > 0 && !inside(x((i % width) + 0.5), y(Math.floor(i / width) + 0.5))) {
        frame.surfaces[i] = 0
      }
    }
  }
  const bounds = visibleBounds(frame)
  return scene.actors.flatMap((actor) => {
    const b = bounds.get(actor.slot)
    if (!b) return []
    const local = { left: x(b.left), top: y(b.top), right: x(b.right + 1), bottom: y(b.bottom + 1) }
    const paperBounds = enclosing(corners(local).map((p) => layerPaperPoint(panel, p)))
    return [{ slot: actor.slot, name: actor.name, local, paperBounds }]
  })
}

const overlap = (a: Box, b: Box) => {
  const x = Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left))
  const y = Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
  return x * y
}

// 自动放置仅补足缺失的位置，尊重作者给定的坐标、尾尖锚点和跨格安排。
/**
 * 按分镜格范围和说话人位置安排气泡。
 * @example placeStoryboardBalloon({ project, page, panel, item })
 */
export const placeStoryboardBalloon = ({
  project,
  page,
  panel,
  item,
}: {
  project: Project
  page: Page
  panel: Layer
  item: Layer
}) => {
  const { minX, minY, width, height } = visibleLocalBounds(panel)
  const inside = panelTest(panel)
  const actors = storyboardSubjects(project, panel).map((s) => s.local)
  const speech = visiblePrintLayers(page)
    .filter((l) => l.parentId === panel.id && (l.kind === 'balloon' || l.kind === 'text'))
    .map((l) =>
      enclosing(
        corners({ left: 0, top: 0, right: l.width, bottom: l.height }).map((p) =>
          localPoint(panel, layerPaperPoint(l, p)),
        ),
      ),
    )
  const isRtl = (project.binding ?? defaultBinding).direction === 'rtl'
  const pad = Math.min(16, Math.min(width, height) * 0.035)
  const dx = width - 2 * pad - item.width
  const dy = height - 2 * pad - item.height
  if (dx < 0 || dy < 0) return
  let best: { score: number; center: Point } | undefined
  for (let row = 0; row <= 8; row++) {
    for (let col = 0; col <= 8; col++) {
      const u = col / 8
      const v = row / 8
      const left = minX + pad + dx * (isRtl ? 1 - u : u)
      const top = minY + pad + dy * v
      const body = { left, top, right: left + item.width, bottom: top + item.height }
      const points = corners(body)
      for (const { tip } of item.tails ?? []) {
        points.push([left + tip[0] * item.width, top + tip[1] * item.height])
      }
      if (points.some(([x, y]) => !inside(x, y))) {
        continue
      }
      const center = layerPaperPoint(panel, [left + item.width / 2, top + item.height / 2])
      const padded = {
        left: left - pad,
        top: top - pad,
        right: body.right + pad,
        bottom: body.bottom + pad,
      }
      let score = 2 * v + u
      for (const box of [...actors, ...speech]) {
        const coverage = overlap(padded, box)
        score += (1000 * coverage) / Math.max(1, (box.right - box.left) * (box.bottom - box.top))
        for (const tail of points.slice(4)) {
          // 即使气泡主体已经避开脸部，向下的尾巴仍可能遮挡人脸。
          for (const t of [0.6, 0.8, 1]) {
            const x = left + item.width / 2 + (tail[0] - left - item.width / 2) * t
            const y = top + item.height / 2 + (tail[1] - top - item.height / 2) * t
            if (
              x > box.left - pad &&
              x < box.right + pad &&
              y > box.top - pad &&
              y < box.bottom + pad
            ) {
              score += 8
            }
          }
        }
      }
      if (!best || score < best.score) {
        best = { score, center }
      }
    }
  }
  if (best) {
    item.x = best.center[0] - item.width / 2
    item.y = best.center[1] - item.height / 2
  }
}
