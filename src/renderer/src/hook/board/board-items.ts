/** 汇总当前画布的可见节点、类型与外框，用于大纲、放置预览和选择操作。 */
import { computed, toValue, type MaybeRefOrGetter } from 'vue'

import {
  findCanvasBoard,
  resolveBlocking,
  lensSize,
  blockingSize,
  type BoardElement,
} from '@/shared/board/element'
import { compareBlocking } from '@/shared/blocking/scene-motion'
import type { Asset, Page } from '@/shared/model'
import { assetUrl, state } from '@/renderer/src/service/editor'
import { portalMedia, resolvePortal } from '@/shared/board/board-portals'
import { reviewSummary, reviewSize, reviewTarget } from '@/shared/review/page-review'
import { cameraAngle } from '@/shared/camera/camera-stage'
import { cameraEdges } from '@/shared/blocking/scene-blocking'
import { outputAsset, statusLabel } from '@/renderer/src/service/agent'

export const elementTypeLabels = {
  blocking: '站位图',
  camera: '3D 镜头',
  review: '验收单',
  portal: '联动',
  image: '图片',
  page: '构图',
  text: '文字',
  'nai-v5': 'V5 生图',
  'gpt-image': 'GPT 生图',
} as const
export type CanvasItem = BoardElement
export type Point = [number, number]
export type PlacementKind =
  Exclude<BoardElement['kind'], 'page'> | 'composition' | 'storyboard' | 'group' | 'note'
export const defaultGroupSize = { width: 320, height: 200 }
export type Placement = {
  /** 拖入画布的素材或元素类型。 */
  kind: PlacementKind
  /** 来源素材标识，创建空元素时可以省略。 */
  assetId?: string
}
export type OutlineEntry = {
  /** 列表项对应的画布节点标识。 */
  id: string
  /** 大纲中显示的节点名称。 */
  title: string
  /** 决定节点图标和可用操作的类型。 */
  kind: BoardElement['kind']
  /** 说明尺寸、页码或任务进度的辅助文字。 */
  meta: string
  /** 在书稿侧栏中的序号，从零开始，非页面节点可省略。 */
  pageIndex?: number
  /** 是否禁止移动和编辑，未设置时允许操作。 */
  locked?: boolean
  /** 节点缩略图地址，没有预览时省略。 */
  thumbnail?: string
}
export type EditingComposition = {
  /** 正在编辑的构图节点标识。 */
  itemId: string
  /** 节点所引用的漫画页标识。 */
  pageId: string
  /** 编辑区显示的构图标题。 */
  title: string
}
export const emptyImageSize = { width: 320, height: 240 }
export const textSize = { width: 240, height: 102 }
export const noteSize = { width: 324, height: 196 }
export { lensSize, blockingSize }
export const defaultCompositionSize = { width: 1200, height: 1800 }

/**
 * 跟随画布标识和当前工程生成可显示的节点列表。
 * @example const model = useBoardItems(boardId)
 */
export const useBoardItems = (id?: MaybeRefOrGetter<string | undefined>) => {
  const project = computed(() => state.value?.project)
  const board = computed(() => {
    if (project.value) {
      return findCanvasBoard(project.value, toValue(id))
    }
    return undefined
  })
  const items = computed(() =>
    [...(board.value?.items ?? [])].sort((left, right) => left.z - right.z),
  )

  const assetById = (id?: string): Asset | undefined => {
    return id ? assetsById.value.get(id) : undefined
  }

  const pageById = (id: string): Page | undefined => {
    return pagesById.value.get(id)
  }

  const itemCrop = (item: CanvasItem) => {
    if (item.kind === 'image' && item.viewId) {
      return assetById(item.assetId)?.referenceViews?.find((view) => view.id === item.viewId)
    }
    return undefined
  }

  const itemTitle = (item: CanvasItem): string => {
    if (item.title) {
      return item.title
    }
    if (item.kind === 'review') return '验收单'
    if (item.kind === 'camera') return '3D 镜头'
    if (item.kind === 'blocking') {
      return '站位图'
    }
    if (item.kind === 'portal')
      return (project.value && resolvePortal(project.value, item.target)?.name) || '联动目标已移除'
    if (item.kind === 'image') {
      return assetById(item.assetId)?.name ?? '图片'
    }
    if (item.kind === 'text') {
      return item.note ? '备注' : '文字'
    }
    if (item.kind === 'nai-v5') {
      return 'V5 生图'
    }
    if (item.kind === 'gpt-image') {
      return 'GPT 生图'
    }
    return pageById(item.pageId)?.name ?? '构图'
  }

  const mediaSource = (item: CanvasItem) => {
    if (item.kind === 'review') return reviewSize
    if (item.kind === 'blocking') {
      return blockingSize
    }
    if (item.kind === 'portal' && project.value) {
      return portalMedia(resolvePortal(project.value, item.target))
    }
    if ('recipe' in item) {
      const id = outputAsset(item)
      if (id) {
        return assetById(id)
      }
      if (item.kind === 'nai-v5') {
        return item.recipe
      }
    }
    if (item.kind === 'page') {
      return pageById(item.pageId)
    }
    if (item.kind === 'image') {
      return itemCrop(item) ?? assetById(item.assetId)
    }
  }

  const itemMeta = (item: CanvasItem) => {
    if (item.kind === 'review') {
      if (item.review.pageId && !reviewTarget(board.value, item.review.pageId)) return '构图已移出'
      return reviewSummary(item.review)
    }
    if (item.kind === 'text' && item.note) return item.note.done ? '已处理' : '待修改'
    if (item.kind === 'camera') {
      return [cameraAngle(item.lens.pitch), item.lens.focalMm + ' mm', item.lens.ratio].join(' · ')
    }
    if (item.kind === 'blocking') {
      const previous =
        item.previous && project.value && resolveBlocking(project.value, item.previous)
      if (previous) {
        return compareBlocking(previous, item.layout).summary
      }
      const objects = item.layout.obstacles?.length
      return (
        item.layout.actors.length +
        ' 人 · ' +
        (objects ? objects + ' 个阻挡物 · ' : '') +
        '机位在' +
        cameraEdges[item.layout.camera].label
      )
    }
    if (item.kind === 'portal') return ''
    if (item.kind === 'nai-v5') {
      return `${item.recipe.width}×${item.recipe.height} · ${statusLabel(item)}`
    }
    if (item.kind === 'gpt-image') {
      return statusLabel(item)
    }
    const source = mediaSource(item)
    return source ? `${source.width}×${source.height}` : undefined
  }

  const elementList = computed(() =>
    items.value.map((item) => ({
      id: item.id,
      kind: item.kind,
      name: itemTitle(item),
      thumbnailUrl: outputAsset(item) ? assetUrl(outputAsset(item)!) : undefined,
      meta: itemMeta(item),
    })),
  )
  const assetsById = computed(
    () => new Map(project.value?.assets.map((asset) => [asset.id, asset])),
  )
  const pagesById = computed(() => new Map(project.value?.pages.map((page) => [page.id, page])))

  const mediaRatio = (item: CanvasItem) => {
    const source = mediaSource(item)
    return source?.width && source.height ? source.width / source.height : undefined
  }

  const nextZ = (): number => {
    return Math.min(100000, 1 + Math.max(0, ...(board.value?.items ?? []).map((item) => item.z)))
  }

  return {
    get boardId() {
      return toValue(id)
    },
    project,
    board,
    items,
    elementList,
    assetById,
    pageById,
    itemTitle,
    itemMeta,
    itemCrop,
    mediaSource,
    mediaRatio,
    nextZ,
  }
}

export type BoardItems = ReturnType<typeof useBoardItems>
