/** 为画布 AI 和 MCP 提供一致的节点术语、画布摘要和单个节点的详细信息。 */
import { UserIssue } from '@/shared/outcome'
import { surfaceCaption } from '@/shared/artwork/surface-text'
import { visiblePrintLayers } from '@/shared/layer/layers'
import { resolvePortal } from '@/shared/board/board-portals'
import { blockingDescription, blockingPositions } from '@/shared/blocking/scene-blocking'
import { cameraComposition } from '@/shared/camera/camera-composition'
import { motionDescription } from '@/shared/blocking/scene-motion'
import {
  findCanvasBoard,
  resolveBlocking,
  cameraScene,
  isGenerationCard,
  type BoardElement as CanvasItem,
} from '@/shared/board/element'
import { defaultBinding } from '@/shared/book/book-spreads'
import { readingPanels } from '@/shared/panel/panel-order'
import { panelVertices, layerPaperPoint } from '@/shared/panel/panel-geometry'
import type { Layer, Project } from '@/shared/model'

import { storyboardSubjects } from './storyboard-lettering'
import { reviewInfo } from './review-inspection'

export const canvasVocabulary =
  '画布 boardId 下有节点 item.id。page 节点的 pageId 对应纸页，storyboard=true 表示分镜稿。panels 按实际阅读顺序排列，id 是画格图层 ID。storyboardShot.cameraId 指向 3D 镜头节点，subjectsOnly 为仅显示人物。图层的 shotSubjects.paperBounds 是人物经该格实际投影与裁切后在纸页上的估计范围。节点坐标在无限画布上，图层、轮廓与切线坐标在纸页上，从左上角向右下以像素计。无框格仍沿轮廓裁切。切格默认让面积较大的一格保留镜头，同面积按阅读方向取第一格。'

const panelInfo = (layer: Layer) => {
  return {
    id: layer.id,
    borderless: layer.stroke === 'none' || layer.strokeWidth === 0,
    storyboardShot: layer.storyboardShot
      ? {
          cameraId: layer.storyboardShot.cameraId,
          subjectsOnly: !!layer.storyboardShot.subjectsOnly,
        }
      : null,
  }
}

/**
 * 列出指定画布可供操作的节点。
 * @example boardItems(project, boardId)
 */
export const boardItems = (project: Project, boardId?: string): CanvasItem[] => {
  const board = findCanvasBoard(project, boardId)
  if (boardId && !board) {
    throw new UserIssue('当前画布不存在')
  }
  return board?.items ?? []
}

const summarize = (item: CanvasItem, project: Project, boardId?: string) => {
  const common = {
    id: item.id,
    kind: item.kind,
    title: item.title,
    x: item.x,
    y: item.y,
    width: item.width,
    height: item.height,
    order: item.z,
    locked: !!item.locked,
  }
  if (isGenerationCard(item)) {
    const layout = resolveBlocking(project, item.blocking)
    return {
      ...common,
      title: item.title ?? (item.kind === 'nai-v5' ? 'V5 生图' : 'GPT 生图'),
      status: item.status,
      recipe: item.recipe,
      blocking: layout && blockingDescription(layout),
      blockingSource:
        item.blocking &&
        ('sourceCardId' in item.blocking ? item.blocking.sourceCardId : 'snapshot'),
      versionCount: item.runAssetIds.length,
      runAssetIds: item.runAssetIds,
      displayedAssetId: item.displayedAssetId,
      targetPanel: item.targetPanel,
    }
  }
  if (item.kind === 'review') {
    const info = reviewInfo(project, boardId, item)
    return {
      ...common,
      title: item.title ?? '验收单',
      ...info,
      checks: info.checks.map(({ key, status, reason, by }) => ({ key, status, reason, by })),
    }
  }
  if (item.kind === 'camera') {
    const shot = cameraComposition(cameraScene(project, item))
    return {
      ...common,
      title: item.title ?? '3D 镜头',
      lens: item.lens,
      setup: item.setup,
      blockingSource:
        item.blocking &&
        ('sourceCardId' in item.blocking ? item.blocking.sourceCardId : 'snapshot'),
      blocking: shot.description,
      subjects: shot.visible.map(({ actor, center, instruction }) => ({
        slot: actor.slot,
        name: actor.name,
        appearance: actor.appearance,
        center,
        direction: instruction,
      })),
    }
  }
  if (item.kind === 'blocking') {
    const previous = resolveBlocking(project, item.previous)
    return {
      ...common,
      title: item.title ?? '站位图',
      cameraEdge: item.layout.camera,
      previous:
        item.previous &&
        ('sourceCardId' in item.previous ? item.previous.sourceCardId : 'snapshot'),
      layout: item.layout,
      blocking: blockingDescription(item.layout),
      movement: previous && motionDescription(previous, item.layout),
      subjects: blockingPositions(item.layout).map(({ actor, center, instruction }) => ({
        slot: actor.slot,
        name: actor.name,
        appearance: actor.appearance,
        center,
        direction: instruction,
      })),
    }
  }
  if (item.kind === 'text') {
    return { ...common, text: item.text, ...(item.note && { note: item.note }) }
  }
  if (item.kind === 'image') {
    if (!item.assetId) {
      return { ...common, title: item.title ?? '图片', description: '空图片容器' }
    }
    const asset = project.assets.find((asset) => asset.id === item.assetId)
    const view = asset?.referenceViews?.find((view) => view.id === item.viewId)
    return { ...common, assetId: item.assetId, title: item.title ?? asset?.name, crop: view?.name }
  }
  if (item.kind === 'portal') {
    const target = resolvePortal(project, item.target)
    return {
      ...common,
      title: item.title ?? target?.name ?? '联动目标已移除',
      linkedBoard: target?.boardName,
      target: item.target,
      readOnly: true,
    }
  }
  const page = project.pages.find((page) => page.id === item.pageId)
  return {
    ...common,
    title: item.title ?? page?.name,
    size: page ? [page.width, page.height] : undefined,
    pageId: item.pageId,
    storyboard: !!page?.storyboard,
    panels: page
      ? readingPanels(page, (project.binding ?? defaultBinding).direction).map(panelInfo)
      : [],
    layers: page?.layers.length,
  }
}

const compositionDetails = (item: CanvasItem, project: Project) => {
  if (item.kind !== 'page') {
    return undefined
  }
  const page = project.pages.find((page) => page.id === item.pageId)
  if (!page) return
  const visible = new Set(visiblePrintLayers(page).map((l) => l.id))
  return page.layers.map((layer) => ({
    ...(layer.kind === 'panel'
      ? {
          ...panelInfo(layer),
          shotSubjects:
            page.storyboard && layer.storyboardShot && visible.has(layer.id)
              ? storyboardSubjects(project, layer).map(({ slot, name, paperBounds }) => ({
                  slot,
                  name,
                  paperBounds,
                }))
              : undefined,
          shape: layer.shape,
          // 椭圆由外接框和旋转角描述，按四条直边处理会改变实际形状。
          paperVertices:
            layer.shape === 'ellipse'
              ? undefined
              : panelVertices(layer).map(([x, y]) =>
                  layerPaperPoint(layer, [x * layer.width, y * layer.height]),
                ),
          stroke: layer.stroke,
          strokeWidth: layer.strokeWidth,
        }
      : {}),
    id: layer.id,
    assetId: layer.assetId,
    kind: layer.kind,
    name: layer.name,
    x: layer.x,
    y: layer.y,
    width: layer.width,
    height: layer.height,
    rotation: layer.rotation,
    fontSize: layer.fontSize,
    vertical: layer.vertical,
    opacity: layer.opacity,
    visible: layer.visible,
    locked: layer.locked,
    parentId: layer.parentId,
    prompt: layer.prompt,
    notes: layer.notes,
    readingOrder: layer.readingOrder,
    storyboardTechniques: layer.storyboardTechniques,
    speaker: layer.speaker,
    text: layer.text,
    printed: visible.has(layer.id),
    surfaceText:
      layer.kind === 'image' && visible.has(layer.id) && layer.surfaceText
        ? surfaceCaption(
            layer.surfaceText,
            project.assets.find((a) => a.id === layer.assetId)?.sha256,
          )
        : undefined,
  }))
}

/**
 * 提取单个节点的内容和关联信息，供助理判断下一步操作。
 * @example inspectCanvasItem(item, project, boardId)
 */
export const inspectCanvasItem = (item: CanvasItem, project: Project, boardId?: string) => {
  const link = item.kind === 'portal' && item.target.itemId ? item.target : undefined
  const source = link ? resolvePortal(project, link)?.item : undefined
  return {
    source,
    detail: {
      item: summarize(item, project, boardId),
      linkedReference: source ? summarize(source, project, link?.boardId) : undefined,
      layers: compositionDetails(source ?? item, project),
    },
  }
}

type Selection = {
  selectedId?: string
  selectedIds?: string[]
  editingItemId?: string
  contextIds?: string[]
}

/**
 * 汇总指定画布及关注节点的上下文。
 * @example canvasSummary(project, boardId, focus)
 */
export const canvasSummary = (project: Project, boardId?: string, focus: Selection = {}) => {
  const items = boardItems(project, boardId)
  const ids = new Set(items.map((item) => item.id))
  const selection = focus.selectedId && ids.has(focus.selectedId) ? focus.selectedId : undefined
  const selectedIds = [
    ...new Set([...(focus.selectedIds ?? []), ...(selection ? [selection] : [])]),
  ].filter((id) => ids.has(id))
  const editing = items.find((item) => item.id === focus.editingItemId)
  const page =
    editing?.kind === 'page' ? project.pages.find((p) => p.id === editing.pageId) : undefined
  const layer =
    page?.id === project.activePageId
      ? page.layers.find((l) => l.id === project.selectedId)
      : undefined
  return {
    projectId: project.id,
    revision: project.revision,
    boardId: boardId ?? null,
    name: findCanvasBoard(project, boardId)?.name ?? '画布 1',
    direction: (project.binding ?? defaultBinding).direction,
    selection,
    selectedIds,
    editing:
      page && editing
        ? {
            itemId: editing.id,
            pageId: page.id,
            layerId: layer?.id,
            panelId: layer?.kind === 'panel' ? layer.id : layer?.parentId,
          }
        : undefined,
    context: focus.contextIds ?? [],
    items: items.map((item) => summarize(item, project, boardId)),
  }
}
