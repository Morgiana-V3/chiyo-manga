import { computed, toValue, type MaybeRefOrGetter } from 'vue'
import { findBoard, type BoardItem } from '../../../shared/board'
import type { Asset, Page } from '../../../shared/model'
import { assetUrl, state } from '../editor'
export type CanvasItem = Exclude<BoardItem, { kind: 'nai-v5' }>
export type Point = [number, number]
export type PlacementKind = 'text' | 'image' | 'composition'
export type Placement = { kind: PlacementKind; assetId?: string }
export type EditingComposition = { itemId: string; pageId: string; title: string }
export const captionHeight = 28
export const textSize = { width: 240, height: 102 }
export const defaultCompositionSize = { width: 1200, height: 1800 }
export function useBoardItems(id?: MaybeRefOrGetter<string | undefined>) {
  const project = computed(() => state.value?.project)
  const board = computed(() => {
    if (project.value) {
      return findBoard(project.value, toValue(id))
    }
    return undefined
  })
  const items = computed(() =>
    (board.value?.items ?? [])
      .filter((item): item is CanvasItem => item.kind !== 'nai-v5')
      .sort((left, right) => left.z - right.z),
  )
  const elementList = computed(() =>
    items.value.map((item) => ({
      id: item.id,
      kind: item.kind,
      name: itemTitle(item),
      thumbnailUrl: item.kind === 'image' ? assetUrl(item.assetId) : undefined,
      meta: itemMeta(item),
    })),
  )
  function assetById(id: string): Asset | undefined {
    return project.value?.assets.find((asset) => asset.id === id)
  }

  function pageById(id: string): Page | undefined {
    return project.value?.pages.find((page) => page.id === id)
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
    if (item.kind === 'image') {
      return assetById(item.assetId)?.name ?? '图片'
    }
    if (item.kind === 'text') {
      return '文字'
    }
    return pageById(item.pageId)?.name ?? '构图'
  }

  function mediaSource(item: CanvasItem) {
    if (item.kind === 'page') {
      return pageById(item.pageId)
    }
    if (item.kind === 'image') {
      return itemCrop(item) ?? assetById(item.assetId)
    }
  }

  function itemMeta(item: CanvasItem) {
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
    mediaRatio,
    nextZ,
  }
}

export type BoardItems = ReturnType<typeof useBoardItems>
