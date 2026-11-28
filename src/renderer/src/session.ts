import { computed, ref, watch } from 'vue'
import { adoptedPages, isAdoptedPage, type Page } from '../../shared/model'
import { execute, page, state } from './editor'

export type ViewTab =
  | { id: 'overview'; kind: 'overview' }
  | { id: string; kind: 'board'; boardId?: string; name: string }
  | { id: string; kind: 'page'; pageId: string }
  | { id: string; kind: 'asset'; assetId: string }

export interface ViewportSnapshot {
  zoom: number
  offsetX: number
  offsetY: number
}

const openedTabs = ref<Exclude<ViewTab, { kind: 'board' }>[]>([])
const defaultBoardId = 'board:default'
const boardPreferenceKey = 'chiyo:last-canvas'
let lastBoardTabId = defaultBoardId
export const activeTabId = ref(defaultBoardId)
export const tabs = computed<ViewTab[]>(() => {
  const project = state.value?.project
  return [
    { id: defaultBoardId, kind: 'board', name: project?.board?.name ?? '画布 1' },
    ...(project?.boards ?? []).map((board): ViewTab => ({
      id: `board:${board.id}`,
      kind: 'board',
      boardId: board.id,
      name: board.name,
    })),
    ...openedTabs.value,
  ]
})
export const viewports = ref<Record<string, ViewportSnapshot>>({})
export const pinnedReference = ref<{ assetId: string; viewId?: string } | null>(null)

export const activeTab = computed(
  () => tabs.value.find((tab) => tab.id === activeTabId.value) ?? tabs.value[0],
)

export function tabIdForPage(pageId: string): string {
  return `page:${pageId}`
}

export function tabIdForAsset(assetId: string): string {
  return `asset:${assetId}`
}

export function saveViewport(tabId: string, snapshot: ViewportSnapshot): void {
  viewports.value[tabId] = { ...snapshot }
}

export function getViewport(tabId: string): ViewportSnapshot | undefined {
  return viewports.value[tabId]
}

export function openOverviewTab(): void {
  pendingPageId = null
  if (!openedTabs.value.some((tab) => tab.kind === 'overview')) {
    openedTabs.value.push({ id: 'overview', kind: 'overview' })
  }
  activeTabId.value = 'overview'
}

export function openBoardTab(boardId?: string): void {
  selectBoardTab(boardId ? `board:${boardId}` : defaultBoardId)
}

export function returnToBoard(): void {
  selectBoardTab(lastBoardTabId)
}

function selectBoardTab(id: string): void {
  pendingPageId = null
  lastBoardTabId = tabs.value.some((tab) => tab.id === id) ? id : defaultBoardId
  activeTabId.value = lastBoardTabId
  if (state.value) {
    localStorage.setItem(boardPreferenceKey, `${state.value.project.id}:${lastBoardTabId}`)
  }
}

let pendingPageId: string | null = null
let selectionChain: Promise<void> = Promise.resolve()

function requestPageSelection(pageId: string): void {
  pendingPageId = pageId
  selectionChain = selectionChain.then(async () => {
    if (pendingPageId !== pageId) {
      return
    }
    if (state.value && !state.value.busy && state.value.project.activePageId !== pageId) {
      await execute({ type: 'page.select', id: pageId })
    }
    if (pendingPageId === pageId) {
      pendingPageId = null
      if (state.value?.project.activePageId === pageId) {
        activeTabId.value = tabIdForPage(pageId)
      }
    }
  })
}

export function openPageTab(pageId: string): void {
  if (!state.value?.project.pages.some((page) => page.id === pageId) || state.value.busy) {
    return
  }
  const id = tabIdForPage(pageId)
  if (!openedTabs.value.some((tab) => tab.id === id)) {
    openedTabs.value.push({ id, kind: 'page', pageId })
  }
  if (state.value.project.activePageId !== pageId || pendingPageId !== null) {
    requestPageSelection(pageId)
  } else {
    activeTabId.value = id
  }
}

export function openAssetTab(assetId: string): void {
  pendingPageId = null
  const id = tabIdForAsset(assetId)
  if (!openedTabs.value.some((tab) => tab.id === id)) {
    openedTabs.value.push({ id, kind: 'asset', assetId })
  }
  activeTabId.value = id
}

export function closeTab(id: string): void {
  const index = openedTabs.value.findIndex((tab) => tab.id === id)
  if (index === -1) {
    return
  }
  const removed = openedTabs.value[index]
  openedTabs.value.splice(index, 1)
  delete viewports.value[id]
  if (removed.kind === 'page' && pendingPageId === removed.pageId) {
    pendingPageId = null
  }
  if (activeTabId.value === id) {
    returnToBoard()
  }
}

export function pinReference(assetId: string, viewId?: string): void {
  pinnedReference.value = { assetId, viewId }
}

export function unpinReference(): void {
  pinnedReference.value = null
}

export function adoptedPageNumber(entry: Page): number | null {
  const project = state.value?.project
  if (!project || !isAdoptedPage(entry)) {
    return null
  }
  const index = adoptedPages(project).findIndex((item) => item.id === entry.id)
  return index === -1 ? null : index + 1
}

watch(
  () => state.value?.project.id,
  (projectId) => {
    if (!projectId || !state.value) {
      return
    }
    openedTabs.value = []
    const saved = localStorage.getItem(boardPreferenceKey)
    const prefix = `${projectId}:`
    selectBoardTab(saved?.startsWith(prefix) ? saved.slice(prefix.length) : defaultBoardId)
    viewports.value = {}
    pinnedReference.value = null
  },
  { immediate: true },
)

watch(
  () => {
    const project = state.value?.project
    if (!project) {
      return ''
    }
    const pagesKey = project.pages.map((p) => p.id).join(',')
    const assetsKey = project.assets
      .map((a) => `${a.id}:${(a.referenceViews ?? []).map((v) => v.id).join('.')}`)
      .join(',')
    const boardsKey = project.boards?.map((board) => board.id).join(',')
    return `${pagesKey}|${assetsKey}|${boardsKey}`
  },
  () => {
    const project = state.value?.project
    if (!project) {
      return
    }
    const pageIds = new Set(project.pages.map((p) => p.id))
    const assetsById = new Map(project.assets.map((a) => [a.id, a]))
    const keptTabs: typeof openedTabs.value = []
    for (const tab of openedTabs.value) {
      const keep =
        tab.kind === 'overview' ||
        (tab.kind === 'page' ? pageIds.has(tab.pageId) : assetsById.has(tab.assetId))
      if (keep) {
        keptTabs.push(tab)
      } else {
        delete viewports.value[tab.id]
      }
    }
    openedTabs.value = keptTabs
    if (!tabs.value.some((tab) => tab.id === activeTabId.value)) {
      returnToBoard()
    }
    if (pinnedReference.value) {
      const pinnedAsset = assetsById.get(pinnedReference.value.assetId)
      if (!pinnedAsset) {
        pinnedReference.value = null
      } else if (
        pinnedReference.value.viewId &&
        !pinnedAsset.referenceViews?.some((v) => v.id === pinnedReference.value?.viewId)
      ) {
        pinnedReference.value = { assetId: pinnedAsset.id }
      }
    }
  },
)

watch(
  () => page.value?.id,
  (nextPageId) => {
    if (!nextPageId) {
      return
    }
    if (pendingPageId && nextPageId !== pendingPageId) {
      return
    }
    if (pendingPageId === nextPageId) {
      pendingPageId = null
    }
    if (activeTab.value?.kind === 'page' && activeTab.value.pageId !== nextPageId) {
      openPageTab(nextPageId)
    }
  },
)
