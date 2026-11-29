import { buildTemplatePanels } from './panel-templates'
import { makeLayer } from './model'
import { annotationHitPanel } from './annotations'
import { outsidePanel } from './panel-geometry'
import { remapTailAnchors, paperPoint } from './tail-anchor'
import { draftFrameSchema } from './draft-schema'
import type { DraftFrame } from './draft-schema'
import type { AnnotationRegion } from './annotations'
import type { Action, Layer, Page } from './model'
import { isLayerLocked } from './layers'
import { splitPanel, localPoint, type Point } from './panel-geometry'

function fitDraftPanel(
  original: Layer,
  panel: Layer,
  frame: DraftFrame,
  vertices: Point[],
  imageId: string,
) {
  // Pixel crops need integer bounds. Keep fractional cut edges in the polygon.
  const pixels: Point[] = vertices.map(([x, y]) => [
    frame.left + x * frame.width,
    frame.top + y * frame.height,
  ])
  function bounds(axis: 0 | 1, start: number, size: number, panelSize: number) {
    const coords = pixels.map((p) => p[axis])
    const min = Math.floor(Math.min(...coords))
    const max = Math.ceil(Math.max(...coords))
    const extent = Math.min(size, Math.max(8, Math.ceil((8 * size) / panelSize), max - min))
    return [Math.min(min, start + size - extent), extent]
  }
  const [left, w] = bounds(0, frame.left, frame.width, original.width)
  const [top, h] = bounds(1, frame.top, frame.height, original.height)
  const crop = draftFrameSchema.parse({
    left,
    top,
    width: w,
    height: h,
    imageId,
    vertices: pixels.map(([x, y]) => [(x - left) / w, (y - top) / h]),
  })
  const width = (original.width * crop.width) / frame.width
  const height = (original.height * crop.height) / frame.height
  const [cx, cy] = paperPoint(original, [
    (original.width * (crop.left - frame.left + crop.width / 2)) / frame.width,
    (original.height * (crop.top - frame.top + crop.height / 2)) / frame.height,
  ])
  Object.assign(panel, {
    x: cx - width / 2,
    y: cy - height / 2,
    width,
    height,
    vertices: crop.vertices,
    draftFrame: crop,
  })
}

function rebaseRegion(region: AnnotationRegion, original: Layer, panel: Layer) {
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const project = ([x, y]: Point): Point => {
    const [px, py] = localPoint(
      panel,
      paperPoint(original, [x * original.width, y * original.height]),
    )
    return [px / panel.width, py / panel.height]
  }
  const bounded = ([x, y]: Point): Point => [clamp(x), clamp(y)]
  const map = (p: Point) => bounded(project(p))
  // Clamping crossing vertices individually would move diagonal edges into
  // approved ink. Insert the real intersections with all four crop edges.
  function clip(points: Point[]) {
    let ring = points.map(project)
    for (const axis of [0, 1] as const)
      for (const edge of [0, 1]) {
        const input = ring
        ring = []
        for (let i = 0; i < input.length; i++) {
          const a = input[(i + input.length - 1) % input.length]
          const b = input[i]
          const inside = (p: Point) => (edge === 0 ? p[axis] >= 0 : p[axis] <= 1)
          if (inside(a) !== inside(b)) {
            const t = (edge - a[axis]) / (b[axis] - a[axis])
            ring.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
          }
          if (inside(b)) ring.push(b)
        }
      }
    return ring.map(bounded)
  }
  region.center = map(region.center)
  if (region.points) {
    const points = clip(region.points)
    region.points = points.length >= 3 ? points : [region.center, region.center, region.center]
  }
  if (region.holes) region.holes = region.holes.map(clip).filter((h) => h.length >= 3)
  if (region.rect) {
    const [x, y, w, h] = region.rect
    const [left, top] = map([x, y])
    const [right, bottom] = map([x + w, y + h])
    region.rect = [left, top, Math.max(0.01, right - left), Math.max(0.01, bottom - top)]
  }
  if (region.radius)
    region.radius = Math.max(
      0.01,
      Math.min(
        1,
        (region.radius * Math.min(original.width, original.height)) /
          Math.min(panel.width, panel.height),
      ),
    )
}

export function applyPanelSplit(
  page: Page,
  action: Extract<Action, { type: 'panel.split' }>,
): void {
  const layer = page.layers.find((entry) => entry.id === action.id && entry.kind === 'panel')
  if (!layer || isLayerLocked(page.layers, layer)) throw new Error('格框不存在或已锁定')
  const children = page.layers.filter((entry) => entry.parentId === layer.id)
  if (children.some((entry) => entry.kind === 'group' || isLayerLocked(page.layers, entry)))
    throw new Error('请先解锁格内内容；带裁切的文件夹暂不支持切分')
  if (
    children.length !== Object.keys(action.childIds).length ||
    children.some((entry) => !action.childIds[entry.id])
  )
    throw new Error('裁切内容已变化，请重新读取页面')
  const [first, second] = splitPanel(layer, action.from, action.to, action.gap)
  const next = {
    ...structuredClone(layer),
    id: action.newPanelId,
    name: `${layer.name} · 分格`,
    shape: 'polygon' as const,
    vertices: second,
  }
  const original = structuredClone(layer)
  layer.shape = 'polygon'
  layer.vertices = first
  page.layers.splice(page.layers.indexOf(layer) + 1, 0, next)
  const frame = original.draftFrame
  if (frame) {
    if (!action.childIds[frame.imageId]) throw new Error('底稿取景图层已移除')
    fitDraftPanel(original, layer, frame, first, frame.imageId)
    fitDraftPanel(original, next, frame, second, action.childIds[frame.imageId])
  }
  for (const annotation of page.annotations ?? []) {
    if (annotation.panelId !== original.id) continue
    const [nx, ny] = annotation.region.center
    const position = paperPoint(original, [nx * original.width, ny * original.height])
    // The signed side also assigns a centre in the new gutter to its nearest piece.
    const [ax, ay] = action.from
    const [bx, by] = action.to
    const side = (bx - ax) * (position[1] - ay) - (by - ay) * (position[0] - ax)
    const target = side < 0 ? next : layer
    annotation.panelId = target.id
    if (frame) rebaseRegion(annotation.region, original, target)
  }
  // Insert next to each original so relative artwork stacking remains unchanged.
  for (const child of children) {
    const copy = structuredClone(child)
    if (
      frame &&
      child.id === frame.imageId &&
      child.assetId === page.approvedDraft?.assetId &&
      child.sourceCrop
    ) {
      const [left, top, right, bottom] = child.sourceCrop
      for (const [image, panel] of [
        [child, layer],
        [copy, next],
      ] as const) {
        const crop = panel.draftFrame!
        const x = left + ((right - left) * (crop.left - frame.left)) / frame.width
        const y = top + ((bottom - top) * (crop.top - frame.top)) / frame.height
        image.sourceCrop = [
          x,
          y,
          Math.min(1, x + ((right - left) * crop.width) / frame.width),
          Math.min(1, y + ((bottom - top) * crop.height) / frame.height),
        ]
        Object.assign(image, {
          x: panel.x,
          y: panel.y,
          width: panel.width,
          height: panel.height,
          rotation: panel.rotation,
        })
      }
    }
    remapTailAnchors(copy, (id) => action.childIds[id] ?? id)
    page.layers.splice(page.layers.indexOf(child) + 1, 0, {
      ...copy,
      id: action.childIds[child.id],
      parentId: next.id,
    })
  }
}

export function applyTemplate(
  page: Page,
  action: Extract<Action, { type: 'panel.apply-template' }>,
) {
  const originals = page.layers
    .filter((l) => l.kind === 'panel')
    .sort(
      (a, b) =>
        (a.readingOrder ?? Infinity) - (b.readingOrder ?? Infinity) || a.y - b.y || b.x - a.x,
    )
  const frames = buildTemplatePanels(page, action.templateId, action)
  if (
    action.newPanelIds &&
    action.newPanelIds.length !== Math.max(0, frames.length - originals.length)
  )
    throw new Error('模板新增画格编号数量不匹配')
  const underlayPresent = page.layers.some((l) => l.kind === 'image' && !l.parentId)
  const panels = frames.map((frame, i) =>
    makeLayer('panel', {
      ...(action.newPanelIds && i >= originals.length
        ? { id: action.newPanelIds[i - originals.length] }
        : {}),
      ...originals[i],
      name: originals[i]?.name ?? '漫画格 ' + (i + 1),
      ...frame,
      rotation: 0,
      bleedRestore: undefined,
      ...(action.templateId === 'inset-focus' && i === 1
        ? { stroke: '#171717', sceneCamera: null }
        : {}),
      fill:
        (page.approvedDraft || underlayPresent) && !(action.templateId === 'inset-focus' && i === 1)
          ? 'none'
          : frame.fill,
    }),
  )
  const destinations = new Map(
    originals.map((p, i) => [p.id, panels[Math.min(i, panels.length - 1)]]),
  )
  // When the new layout has fewer frames, keep the overflow artwork and dialogue
  // in separate reading-order bands within the final frame.
  const slots = new Map(
    originals.map((p, i) => {
      const target = destinations.get(p.id)!
      const count = Math.max(1, originals.length - panels.length + 1)
      if (i < panels.length - 1 || count === 1) return [p.id, target] as const
      const height = target.height / count
      return [p.id, { ...target, y: target.y + (i - panels.length + 1) * height, height }] as const
    }),
  )
  const unattachedDialogue = page.layers
    .filter((l) => l.kind === 'balloon' && !l.parentId)
    .sort(
      (a, b) =>
        (a.readingOrder ?? Infinity) - (b.readingOrder ?? Infinity) || a.y - b.y || b.x - a.x,
    )
  const mapped = new Map<string, Layer[]>()
  const loose: Layer[] = []
  for (const l of page.layers) {
    if (l.kind === 'panel') {
      if (isLayerLocked(page.layers, l)) throw new Error('请先解锁需要重新排版的画格')
      continue
    }
    const owner =
      originals.find((p) => p.id === l.parentId) ??
      (l.kind === 'balloon'
        ? originals.find((p) => !outsidePanel(p, [l.x + l.width / 2, l.y + l.height / 2]))
        : undefined)
    if (!owner && l.kind === 'balloon' && !isLayerLocked(page.layers, l)) {
      const center: [number, number] = [l.x + l.width / 2, l.y + l.height / 2]
      const hit = annotationHitPanel({ ...page, layers: panels }, ...center)
      const panel =
        hit?.panel ??
        panels[Math.min(panels.length - 1, Math.max(0, unattachedDialogue.indexOf(l)))]
      if (!hit) {
        l.x = panel.x + (panel.width - l.width) / 2
        l.y = panel.y + (panel.height - l.height) / 2
      }
      l.parentId = panel.id
      const children = mapped.get(panel.id) ?? []
      children.push(l)
      mapped.set(panel.id, children)
      continue
    }
    if (!owner) {
      loose.push(l)
      continue
    }
    if (isLayerLocked(page.layers, l)) throw new Error('请先解锁需要重新排版的格内图层')
    const dest = slots.get(owner.id)!
    const [cx, cy] = localPoint(owner, [l.x + l.width / 2, l.y + l.height / 2])
    const sx = dest.width / owner.width
    const sy = dest.height / owner.height
    l.width = Math.max(8, Math.min(10000, l.width * sx))
    l.height = Math.max(8, Math.min(10000, l.height * sy))
    if (l.kind === 'stroke') l.points = l.points.map(([x, y]) => [x * sx, y * sy])
    if (l.kind === 'balloon' || l.kind === 'text')
      l.fontSize = Math.max(8, Math.min(300, l.fontSize * Math.min(sx, sy)))
    l.x = dest.x + (cx / owner.width) * dest.width - l.width / 2
    l.y = dest.y + (cy / owner.height) * dest.height - l.height / 2
    l.rotation = ((l.rotation - owner.rotation + 540) % 360) - 180
    l.parentId = dest.id
    const list = mapped.get(dest.id) ?? []
    list.push(l)
    mapped.set(dest.id, list)
  }
  for (const a of page.annotations ?? []) {
    if (a.panelId) {
      const target = destinations.get(a.panelId)
      const slot = slots.get(a.panelId)
      if (target && slot) {
        if (slot !== target) rebaseRegion(a.region, slot, target)
        a.panelId = target.id
      }
    } else {
      const hit = annotationHitPanel(
        { ...page, layers: panels },
        a.region.center[0] * page.width,
        a.region.center[1] * page.height,
      )
      if (hit) {
        rebaseRegion(
          a.region,
          makeLayer('panel', { x: 0, y: 0, width: page.width, height: page.height }),
          hit.panel,
        )
        a.panelId = hit.panel.id
      }
    }
  }
  const underlay = loose.filter((l) => l.kind === 'image')
  page.layers = [
    ...underlay,
    ...panels.flatMap((p) => [p, ...(mapped.get(p.id) ?? [])]),
    ...loose.filter((l) => l.kind !== 'image'),
  ]
  for (const link of page.storyLinks ?? [])
    link.targetId = destinations.get(link.targetId)?.id ?? link.targetId
  return panels[0].id
}
