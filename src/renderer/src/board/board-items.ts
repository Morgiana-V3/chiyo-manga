import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { findCanvasBoard, type BoardElement } from '../../../shared/board'
import type { Asset, Page } from '../../../shared/model'
import { outputAsset, statusLabel } from './nai-v5'
import { assetUrl, state } from '../editor'
import { portalMedia, resolvePortal } from '../../../shared/board-portals'
export const elementTypeLabels = {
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
  'text' | 'image' | 'composition' | 'nai-v5' | 'gpt-image' | 'group' | 'portal'
export const defaultGroupSize = { width: 320, height: 200 }
export type Placement = { kind: PlacementKind; assetId?: string }
export interface OutlineEntry {
  id: string
  title: string
  kind: BoardElement['kind']
  meta: string
  pageIndex?: number
  locked?: boolean
  thumbnail?: string
}
export type EditingComposition = { itemId: string; pageId: string; title: string }
export const emptyImageSize = { width: 320, height: 240 }
export const textSize = { width: 240, height: 102 }
export const defaultCompositionSize = { width: 1200, height: 1800 }
export function useBoardItems(id?: MaybeRefOrGetter<string | undefined>) {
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
  function assetById(id?: string): Asset | undefined {
    return id ? assetsById.value.get(id) : undefined
  }

  function pageById(id: string): Page | undefined {
    return pagesById.value.get(id)
  }

  function itemCrop(item: CanvasItem) {
    if (item.kind === 'image' && item.viewId) {
      return assetById(item.assetId)?.referenceViews?.find((view) => view.id === item.viewId)
    }
    return undefined
  }

  function itemTitle(item: CanvasItem): string {
    if (item.title) {
      return item.title
    }
    if (item.kind === 'portal')
      return (project.value && resolvePortal(project.value, item.target)?.name) || '联动目标已移除'
    if (item.kind === 'image') {
      return assetById(item.assetId)?.name ?? '图片'
    }
    if (item.kind === 'text') {
      return '文字'
    }
    if (item.kind === 'nai-v5') {
      return 'V5 生图'
    }
    if (item.kind === 'gpt-image') {
      return 'GPT 生图'
    }
    return pageById(item.pageId)?.name ?? '构图'
  }

  function mediaSource(item: CanvasItem) {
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

  function itemMeta(item: CanvasItem) {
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

  function mediaRatio(item: CanvasItem) {
    const source = mediaSource(item)
    return source?.width && source.height ? source.width / source.height : undefined
  }

  function nextZ(): number {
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
