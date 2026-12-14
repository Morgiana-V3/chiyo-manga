import { buildTemplatePanels } from './panel-templates'
import { letteringOutline } from './lettering'
import { isBlankPage, makeLayer } from './model'
import { remapTailAnchors, paperPoint } from './tail-anchor'
import { draftFrameSchema } from './draft-schema'
import type { DraftFrame } from './draft-schema'
import type { AnnotationRegion } from './annotations'
import type { Action, Layer, Page } from './model'
import { childrenOf, isLayerLocked, orderedLayers } from './layers'
import { splitPanel, localPoint, layerPaperPoint, type Point } from './panel-geometry'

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

type SplitAction = Extract<Action, { type: 'panel.split' }>

function splitDistance(action: SplitAction, [x, y]: Point) {
  const [ax, ay] = action.from
  const dx = action.to[0] - ax
  const dy = action.to[1] - ay
  return (dx * (y - ay) - dy * (x - ax)) / Math.hypot(dx, dy)
}

function keepLettering(child: Layer, action: SplitAction) {
  const center = layerPaperPoint(child, [child.width / 2, child.height / 2])
  const side = splitDistance(action, center) < 0 ? -1 : 1
  if (side < 0) child.parentId = action.newPanelId
  // A single block spanning the new cut stays readable, including lobes and tails.
  if (
    letteringOutline(child).some((point) => side * splitDistance(action, point) < action.gap / 2)
  ) {
    child.breakout = true
  }
  for (const tail of child.tails ?? []) {
    if (!tail.anchor) continue
    const copyId = action.childIds[tail.anchor.layerId]
    const tip = layerPaperPoint(child, [tail.tip[0] * child.width, tail.tip[1] * child.height])
    if (copyId && splitDistance(action, tip) < 0) tail.anchor.layerId = copyId
  }
}

function insertReadingOrder(layers: Layer[], layer: Layer, next: Layer) {
  if (!layer.readingOrder) return
  // Only shift consecutive occupied slots. Ties still sort by layer order when
  // the range is locked or exhausted.
  const adjacent: Layer[] = []
  for (let order = layer.readingOrder + 1; order <= 500; order++) {
    const occupants = layers.filter(
      (entry) => entry.kind === 'panel' && entry.readingOrder === order,
    )
    if (!occupants.length) {
      for (const entry of adjacent) entry.readingOrder = entry.readingOrder! + 1
      next.readingOrder = layer.readingOrder + 1
      return
    }
    if (occupants.some((entry) => isLayerLocked(layers, entry))) return
    adjacent.push(...occupants)
  }
}

export function applyPanelSplit(page: Page, action: SplitAction): void {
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
    name: `${layer.name.slice(0, 195)} · 分格`,
    shape: 'polygon' as const,
    vertices: second,
  }
  const original = structuredClone(layer)
  delete next.panelStatus
  layer.shape = 'polygon'
  layer.vertices = first
  if (action.keepLettering) insertReadingOrder(page.layers, layer, next)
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
    const target = splitDistance(action, position) < 0 ? next : layer
    annotation.panelId = target.id
    if (frame) rebaseRegion(annotation.region, original, target)
  }
  // Insert next to each original so relative artwork stacking remains unchanged.
  for (const child of children) {
    if (action.keepLettering && (child.kind === 'balloon' || child.kind === 'text')) {
      keepLettering(child, action)
      continue
    }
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
    if (copy.patchSourceId) copy.patchSourceId = action.childIds[copy.patchSourceId]
    page.layers.splice(page.layers.indexOf(child) + 1, 0, {
      ...copy,
      id: action.childIds[child.id],
      parentId: next.id,
    })
  }
  if (page.layers.length > 500) throw new Error('分格后将超过每页 500 个图层的上限')
}

export function hasTemplateContent(page: Page) {
  return !isBlankPage({ ...page, layers: page.layers.filter((l) => l.kind !== 'group') })
}

function remapArtwork(child: Layer, old: Layer, target: Layer) {
  const [cx, cy] = localPoint(old, [child.x + child.width / 2, child.y + child.height / 2])
  const sx = target.width / old.width
  const sy = target.height / old.height
  let x = cx * sx
  let y = cy * sy
  if (child.kind === 'image') {
    const scale = Math.max(
      8 / Math.min(child.width, child.height),
      Math.min(Math.max(sx, sy), 10000 / Math.max(child.width, child.height)),
    )
    x = target.width / 2 + (cx - old.width / 2) * scale
    y = target.height / 2 + (cy - old.height / 2) * scale
    child.width *= scale
    child.height *= scale
  } else if (child.kind !== 'text' && child.kind !== 'balloon') {
    const width = Math.max(8, Math.min(10000, child.width * sx))
    const height = Math.max(8, Math.min(10000, child.height * sy))
    if (child.kind === 'stroke')
      child.points = child.points.map(([px, py]) => [
        (px * width) / child.width,
        (py * height) / child.height,
      ])
    Object.assign(child, { width, height })
  }
  const [paperX, paperY] = layerPaperPoint(target, [x, y])
  child.x = paperX - child.width / 2
  child.y = paperY - child.height / 2
  child.rotation =
    ((((child.rotation - old.rotation + target.rotation + 180) % 360) + 360) % 360) - 180
}

// Keep a remapped frame and the ink clipped to it at the same depth relative
// to the other remapped frames. Unrelated siblings keep their own positions.
function stackRemappedFrames(page: Page, backToFront: Layer[]) {
  const rank = new Map(backToFront.map((panel, index) => [panel.id, index]))
  const layers = orderedLayers(page.layers)
  for (const layer of [...layers].reverse()) {
    if (rank.has(layer.id)) continue
    const clip = rank.get(layer.parentId ?? '')
    if (clip !== undefined) rank.set(layer.id, clip)
    else if (layer.kind === 'group') {
      const children = childrenOf(layers, layer.id)
      const first = rank.get(children[0]?.id ?? '')
      if (first !== undefined && children.every((child) => rank.get(child.id) === first))
        rank.set(layer.id, first)
    }
  }
  const slots = new Map<string | null, number[]>()
  for (const [index, layer] of layers.entries()) {
    if (!rank.has(layer.id)) continue
    const folder = layer.folderId ?? null
    const group = slots.get(folder)
    if (group) group.push(index)
    else slots.set(folder, [index])
  }
  for (const group of slots.values()) {
    const sorted = group.map((i) => layers[i]).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
    group.forEach((slot, i) => {
      layers[slot] = sorted[i]
    })
  }
  page.layers = orderedLayers(layers)
}

export function applyTemplate(
  page: Page,
  action: Extract<Action, { type: 'panel.apply-template' }>,
) {
  const frames = buildTemplatePanels(page, action.templateId, { ...action, order: 'reading' })
  const overlay = action.mode !== 'remap'
  const transparent =
    (overlay && hasTemplateContent(page)) ||
    !!page.approvedDraft ||
    page.layers.some((l) => l.kind === 'image' && !l.parentId)
  const originals = overlay
    ? []
    : page.layers
        .filter((l) => l.kind === 'panel')
        .sort(
          (a, b) =>
            (a.readingOrder ?? Infinity) - (b.readingOrder ?? Infinity) || a.y - b.y || b.x - a.x,
        )
  // Coordinates are page-relative even inside folders. Use the nearest clipping owner.
  const artworkByClip = new Map<string, Layer[]>()
  if (!overlay) {
    const byId = new Map(page.layers.map((l) => [l.id, l]))
    for (const layer of page.layers) {
      let ancestor: Layer | undefined = layer
      while (ancestor && !ancestor.parentId) ancestor = byId.get(ancestor.folderId ?? '')
      if (!ancestor) continue
      const members = artworkByClip.get(ancestor.id) ?? []
      members.push(layer)
      artworkByClip.set(ancestor.id, members)
    }
  }
  const added: Layer[] = []
  const targets = frames.map((frame, index) => {
    const old = originals[index]
    const children = old ? page.layers.filter((l) => l.parentId === old.id) : []
    const locked = old && isLayerLocked(page.layers, old)
    const clipped = children.map((child) => {
      const members = artworkByClip.get(child.id) ?? []
      return {
        child,
        members,
        frozen: members.some((l) => isLayerLocked(page.layers, l) || l.kind === 'panel'),
      }
    })
    // Keep the original clip for every protected subtree.
    const reuse = old && !locked && !clipped.some((c) => c.frozen)
    const target = makeLayer('panel', {
      ...(reuse ? old : { id: action.newPanelIds?.[added.length] ?? crypto.randomUUID() }),
      ...frame,
      name: reuse ? old.name : '漫画格 ' + (index + 1),
      rotation: frame.rotation ?? 0,
      bleedRestore: undefined,
      fill: transparent || (old && !reuse) ? 'none' : frame.fill,
    })
    if (!locked && old) {
      for (const { child, members, frozen } of clipped) {
        if (frozen) continue
        for (const member of members) remapArtwork(member, old, target)
        child.parentId = target.id
      }
    }
    if (reuse) Object.assign(old, target)
    else added.push(target)
    return target
  })
  if (action.newPanelIds && added.length !== action.newPanelIds.length)
    throw new Error('模板新增画格编号数量不匹配')
  const stackOrder =
    typeof action.templateId === 'string' ? undefined : action.templateId.stackOrder
  if (stackOrder && overlay) page.layers.push(...stackOrder.map((index) => targets[index]))
  else {
    page.layers.push(...added)
    if (stackOrder)
      stackRemappedFrames(
        page,
        stackOrder.map((index) => targets[index]),
      )
  }
  return targets[0].id
}
