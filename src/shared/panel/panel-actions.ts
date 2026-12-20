/** 执行画格切分和版式套用，维护格框、内容裁切与镜头继承关系。 */
import type { AnnotationRegion } from '@/shared/schema/annotation'
import type { Layer, Page } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { UserIssue } from '@/shared/outcome'
import { letteringOutline } from '@/shared/lettering/dialogue'
import { isBlankPage, makeLayer, type Action } from '@/shared/model'
import { remapTailAnchors, paperPoint } from '@/shared/lettering/tail-anchor'
import { draftFrameSchema, type DraftFrame } from '@/shared/script/draft-schema'
import { childrenOf, isLayerLocked, orderedLayers } from '@/shared/layer/layers'

import { buildTemplatePanels } from './panel-templates'
import { splitPanel, splitShotTarget, localPoint, layerPaperPoint } from './panel-geometry'

const fitDraftPanel = ({
  original,
  panel,
  frame,
  vertices,
  imageId,
}: {
  original: Layer
  panel: Layer
  frame: DraftFrame
  vertices: Point[]
  imageId: string
}) => {
  // 像素裁片边界必须取整，精确的小数切边保留在多边形里。
  const pixels: Point[] = vertices.map(([x, y]) => [
    frame.left + x * frame.width,
    frame.top + y * frame.height,
  ])
  const bounds = ({
    axis,
    start,
    size,
    panelSize,
  }: {
    axis: 0 | 1
    start: number
    size: number
    panelSize: number
  }) => {
    const coords = pixels.map((p) => p[axis])
    const min = Math.floor(Math.min(...coords))
    const max = Math.ceil(Math.max(...coords))
    const extent = Math.min(size, Math.max(8, Math.ceil((8 * size) / panelSize), max - min))
    return [Math.min(min, start + size - extent), extent]
  }
  const [left, w] = bounds({
    axis: 0,
    start: frame.left,
    size: frame.width,
    panelSize: original.width,
  })
  const [top, h] = bounds({
    axis: 1,
    start: frame.top,
    size: frame.height,
    panelSize: original.height,
  })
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

const rebaseRegion = (region: AnnotationRegion, original: Layer, panel: Layer) => {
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
  // 逐点限制越界顶点会让斜边侵入已确认画稿，需要与裁切框四条边分别求真实交点。
  const clip = (points: Point[]) => {
    let ring = points.map(project)
    for (const axis of [0, 1] as const) {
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
          if (inside(b)) {
            ring.push(b)
          }
        }
      }
    }
    return ring.map(bounded)
  }
  region.center = map(region.center)
  if (region.points) {
    const points = clip(region.points)
    region.points = points.length >= 3 ? points : [region.center, region.center, region.center]
  }
  if (region.holes) {
    region.holes = region.holes.map(clip).filter((h) => h.length >= 3)
  }
  if (region.rect) {
    const [x, y, w, h] = region.rect
    const [left, top] = map([x, y])
    const [right, bottom] = map([x + w, y + h])
    region.rect = [left, top, Math.max(0.01, right - left), Math.max(0.01, bottom - top)]
  }
  if (region.radius) {
    region.radius = Math.max(
      0.01,
      Math.min(
        1,
        (region.radius * Math.min(original.width, original.height)) /
          Math.min(panel.width, panel.height),
      ),
    )
  }
}

type SplitAction = Extract<Action, { type: 'panel.split' }>

const splitDistance = (action: SplitAction, [x, y]: Point) => {
  const [ax, ay] = action.from
  const dx = action.to[0] - ax
  const dy = action.to[1] - ay
  return (dx * (y - ay) - dy * (x - ax)) / Math.hypot(dx, dy)
}

const keepLettering = (child: Layer, action: SplitAction) => {
  const center = layerPaperPoint(child, [child.width / 2, child.height / 2])
  const side = splitDistance(action, center) < 0 ? -1 : 1
  if (side < 0) {
    child.parentId = action.newPanelId
  }
  // 跨过新切线的整块台词及相连气泡和尾巴仍要完整可读。
  if (
    letteringOutline(child).some((point) => side * splitDistance(action, point) < action.gap / 2)
  ) {
    child.breakout = true
  }
  for (const tail of child.tails ?? []) {
    if (!tail.anchor) {
      continue
    }
    const copyId = action.childIds[tail.anchor.layerId]
    const tip = layerPaperPoint(child, [tail.tip[0] * child.width, tail.tip[1] * child.height])
    if (copyId && splitDistance(action, tip) < 0) {
      tail.anchor.layerId = copyId
    }
  }
}

const insertReadingOrder = (layers: Layer[], layer: Layer, next: Layer) => {
  if (!layer.readingOrder) return
  // 只顺移连续被占用的读序号。范围锁定或耗尽时以图层顺序处理同号情况。
  const adjacent: Layer[] = []
  for (let order = layer.readingOrder + 1; order <= 500; order++) {
    const occupants = layers.filter(
      (entry) => entry.kind === 'panel' && entry.readingOrder === order,
    )
    if (!occupants.length) {
      for (const entry of adjacent) {
        entry.readingOrder = entry.readingOrder! + 1
      }
      next.readingOrder = layer.readingOrder + 1
      return
    }
    if (occupants.some((entry) => isLayerLocked(layers, entry))) return
    adjacent.push(...occupants)
  }
}

/**
 * 在页面上执行一次分格，按规则分配镜头及所属内容。
 * @example applyPanelSplit(page, action)
 */
export const applyPanelSplit = (page: Page, action: SplitAction): void => {
  const layer = page.layers.find((entry) => entry.id === action.id && entry.kind === 'panel')
  if (!layer || isLayerLocked(page.layers, layer)) {
    throw new UserIssue('格框不存在或已锁定')
  }
  const children = page.layers.filter((entry) => entry.parentId === layer.id)
  if (children.some((entry) => entry.kind === 'group' || isLayerLocked(page.layers, entry))) {
    throw new UserIssue('请先解锁格内内容；带裁切的文件夹暂不支持切分')
  }
  if (
    children.length !== Object.keys(action.childIds).length ||
    children.some((entry) => !action.childIds[entry.id])
  ) {
    throw new UserIssue('裁切内容已变化，请重新读取页面', 'PROJECT_CHANGED')
  }
  const [first, second] = splitPanel({ layer, from: action.from, to: action.to, gapPx: action.gap })
  const next = {
    ...structuredClone(layer),
    id: action.newPanelId,
    name: `${layer.name.slice(0, 195)} · 分格`,
    shape: 'polygon' as const,
    vertices: second,
  }
  const original = structuredClone(layer)
  delete next.panelStatus
  // 镜头属于实时关联，切分后只能由一个新格继承。其余画格主动复用同一镜头的关系保持原样。
  if (layer.storyboardShot) {
    const owner = action.shotTarget ?? splitShotTarget({ pieces: [first, second] })
    if (owner === 'original') {
      delete next.storyboardShot
    } else {
      delete layer.storyboardShot
    }
  }
  layer.shape = 'polygon'
  layer.vertices = first
  if (action.keepLettering) {
    insertReadingOrder(page.layers, layer, next)
  }
  page.layers.splice(page.layers.indexOf(layer) + 1, 0, next)
  const frame = original.draftFrame
  if (frame) {
    if (!action.childIds[frame.imageId]) {
      throw new UserIssue('底稿取景图层已移除')
    }
    fitDraftPanel({ original, panel: layer, frame, vertices: first, imageId: frame.imageId })
    fitDraftPanel({
      original,
      panel: next,
      frame,
      vertices: second,
      imageId: action.childIds[frame.imageId],
    })
  }
  for (const annotation of page.annotations ?? []) {
    if (annotation.panelId !== original.id) {
      continue
    }
    const [nx, ny] = annotation.region.center
    const position = paperPoint(original, [nx * original.width, ny * original.height])
    // 中心落在新增格缝内时，利用相对切线的有符号距离分配给最近的子格。
    const target = splitDistance(action, position) < 0 ? next : layer
    annotation.panelId = target.id
    if (frame) {
      rebaseRegion(annotation.region, original, target)
    }
  }
  // 新图层插到各自原图层旁，保持原来的相对叠放顺序。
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
    if (copy.patchSourceId) {
      copy.patchSourceId = action.childIds[copy.patchSourceId]
    }
    page.layers.splice(page.layers.indexOf(child) + 1, 0, {
      ...copy,
      id: action.childIds[child.id],
      parentId: next.id,
    })
  }
  if (page.layers.length > 500) {
    throw new UserIssue('分格后将超过每页 500 个图层的上限')
  }
}

const hasTemplateContent = (page: Page) => {
  return !isBlankPage({ ...page, layers: page.layers.filter((l) => l.kind !== 'group') })
}

const remapArtwork = (child: Layer, old: Layer, target: Layer) => {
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
    if (child.kind === 'stroke') {
      child.points = child.points.map(([px, py]) => [
        (px * width) / child.width,
        (py * height) / child.height,
      ])
    }
    Object.assign(child, { width, height })
  }
  const [paperX, paperY] = layerPaperPoint(target, [x, y])
  child.x = paperX - child.width / 2
  child.y = paperY - child.height / 2
  child.rotation =
    ((((child.rotation - old.rotation + target.rotation + 180) % 360) + 360) % 360) - 180
}

// 重映射画格及其内部画稿时，在其他重映射格框之间保持原有深度，保留无关同级图层的位置。
const stackRemappedFrames = (page: Page, backToFront: Layer[]) => {
  const rank = new Map(backToFront.map((panel, index) => [panel.id, index]))
  const layers = orderedLayers(page.layers)
  for (const layer of [...layers].reverse()) {
    if (rank.has(layer.id)) {
      continue
    }
    const clip = rank.get(layer.parentId ?? '')
    if (clip !== undefined) {
      rank.set(layer.id, clip)
    } else if (layer.kind === 'group') {
      const children = childrenOf(layers, layer.id)
      const first = rank.get(children[0]?.id ?? '')
      if (first !== undefined && children.every((child) => rank.get(child.id) === first)) {
        rank.set(layer.id, first)
      }
    }
  }
  const slots = new Map<string | null, number[]>()
  for (const [index, layer] of layers.entries()) {
    if (!rank.has(layer.id)) {
      continue
    }
    const folder = layer.folderId ?? null
    const group = slots.get(folder)
    if (group) {
      group.push(index)
    } else {
      slots.set(folder, [index])
    }
  }
  for (const group of slots.values()) {
    const sorted = group.map((i) => layers[i]).sort((a, b) => rank.get(a.id)! - rank.get(b.id)!)
    group.forEach((slot, i) => {
      layers[slot] = sorted[i]
    })
  }
  page.layers = orderedLayers(layers)
}

/**
 * 将指定分格模板应用到页面并更新关联内容。
 * @example applyTemplate(page, action)
 */
export const applyTemplate = (
  page: Page,
  action: Extract<Action, { type: 'panel.apply-template' }>,
) => {
  const frames = buildTemplatePanels(page, action.templateId, { ...action, order: 'reading' })
  const isOverlay = action.mode !== 'remap'
  const isTransparent =
    (isOverlay && hasTemplateContent(page)) ||
    !!page.approvedDraft ||
    page.layers.some((l) => l.kind === 'image' && !l.parentId)
  const originals = isOverlay
    ? []
    : page.layers
        .filter((l) => l.kind === 'panel')
        .sort(
          (a, b) =>
            (a.readingOrder ?? Infinity) - (b.readingOrder ?? Infinity) || a.y - b.y || b.x - a.x,
        )
  // 文件夹内部也使用纸面坐标，裁切范围由最近的所属格框确定。
  const artworkByClip = new Map<string, Layer[]>()
  if (!isOverlay) {
    const byId = new Map(page.layers.map((l) => [l.id, l]))
    for (const layer of page.layers) {
      let ancestor: Layer | undefined = layer
      while (ancestor && !ancestor.parentId) {
        ancestor = byId.get(ancestor.folderId ?? '')
      }
      if (!ancestor) {
        continue
      }
      const members = artworkByClip.get(ancestor.id) ?? []
      members.push(layer)
      artworkByClip.set(ancestor.id, members)
    }
  }
  const added: Layer[] = []
  const targets = frames.map((frame, index) => {
    const old = originals[index]
    const children = old ? page.layers.filter((l) => l.parentId === old.id) : []
    const isLocked = old && isLayerLocked(page.layers, old)
    const clipped = children.map((child) => {
      const members = artworkByClip.get(child.id) ?? []
      return {
        child,
        members,
        frozen: members.some((l) => isLayerLocked(page.layers, l) || l.kind === 'panel'),
      }
    })
    // 受保护的子树逐一保留当前裁切关系。
    const isReuse = old && !isLocked && !clipped.some((c) => c.frozen)
    const target = makeLayer('panel', {
      ...(isReuse ? old : { id: action.newPanelIds?.[added.length] ?? crypto.randomUUID() }),
      ...frame,
      name: isReuse ? old.name : '漫画格 ' + (index + 1),
      rotation: frame.rotation ?? 0,
      bleedRestore: undefined,
      fill: isTransparent || (old && !isReuse) ? 'none' : frame.fill,
    })
    if (!isLocked && old) {
      for (const { child, members, frozen: isFrozen } of clipped) {
        if (isFrozen) {
          continue
        }
        for (const member of members) {
          remapArtwork(member, old, target)
        }
        child.parentId = target.id
      }
    }
    if (isReuse) {
      Object.assign(old, target)
    } else {
      added.push(target)
    }
    return target
  })
  if (action.newPanelIds && added.length !== action.newPanelIds.length) {
    throw new UserIssue('模板新增画格编号数量不匹配')
  }
  const stackOrder =
    typeof action.templateId === 'string' ? undefined : action.templateId.stackOrder
  if (stackOrder && isOverlay) {
    page.layers.push(...stackOrder.map((index) => targets[index]))
  } else {
    page.layers.push(...added)
    if (stackOrder) {
      stackRemappedFrames(
        page,
        stackOrder.map((index) => targets[index]),
      )
    }
  }
  return targets[0].id
}
