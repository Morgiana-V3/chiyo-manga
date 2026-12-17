import { pageCardSize, folioLabel } from '../../shared/book-spreads'
import { manuscriptPageRows } from '../../shared/model'
import { pageSlot, isPageHome, beside, canvasVersionChoice } from '../../shared/page-workspaces'
import { computed, ref, watch } from 'vue'
import { findCanvasBoard } from '../../shared/board'
import { documentKey, error, execute, state, notifyUndo } from './editor'

export type ViewTab =
  | { id: 'boards-overview'; kind: 'boards-overview' }
  | {
      id: string
      kind: 'board'
      boardId?: string
      name: string
      folio?: string
      homePageId?: string
    }
  | { id: string; kind: 'asset'; assetId: string }

interface ViewportSnapshot {
  zoom: number
  offsetX: number
  offsetY: number
}

export const readerOpen = ref(false)
export const readerBookmark = ref<{
  projectId: string
  pageId: string
  mode: 'single' | 'spread' | 'scroll' | 'panels'
  frameId?: string
  fitWidth: boolean
  showMap: boolean
}>()
const openedTabs = ref<Extract<ViewTab, { kind: 'asset' }>[]>([])
const defaultBoardId = 'board:default'
const boardPreferenceKey = 'chiyo:last-canvas'
let lastBoardTabId = defaultBoardId
export const activeTabId = ref(defaultBoardId)
export const pageNumbers = computed(
  () =>
    new Map(
      (state.value ? manuscriptPageRows(state.value.project) : [])
        .filter((row) => row.number)
        .map(({ page, number, end }) => [
          page.id,
          { start: number, folio: folioLabel(number, end) },
        ]),
    ),
)
export const tabs = computed<Exclude<ViewTab, { kind: 'boards-overview' }>[]>(() => {
  const project = state.value?.project
  const label = (id?: string) => (id ? pageNumbers.value.get(id)?.folio : undefined)
  return [
    {
      id: defaultBoardId,
      kind: 'board',
      name: project?.board?.name ?? '画布 1',
      homePageId: project?.board?.homePageId,
      folio: label(project?.board?.homePageId),
    },
    ...(project?.boards ?? []).map((board): Extract<ViewTab, { kind: 'board' }> => ({
      id: `board:${board.id}`,
      kind: 'board',
      boardId: board.id,
      homePageId: board.homePageId,
      folio: label(board.homePageId),
      name: board.name,
    })),
    ...openedTabs.value,
  ]
})
const viewports = ref<Record<string, ViewportSnapshot>>({})
export const pinnedReference = ref<{ assetId: string; viewId?: string } | null>(null)

export const activeTab = computed(() => {
  if (activeTabId.value === 'boards-overview') {
    return { kind: 'boards-overview' as const, id: 'boards-overview' }
  }
  return tabs.value.find((tab) => tab.id === activeTabId.value) ?? tabs.value[0]
})
export const overviewMode = ref<'boards' | 'manuscript' | 'library'>('boards')
export function boardVersionCommand(pageId: string, boardId?: string) {
  const p = state.value?.project
  if (!p) return
  const action = canvasVersionChoice(p, findCanvasBoard(p, boardId), pageId)
  if (!action) return
  const folio =
    action.type === 'page.assign' ? pageNumbers.value.get(action.slotId)?.folio : undefined
  return { action, label: folio ? '设为 ' + folio + ' 正稿' : '加入书稿', revision: p.revision }
}
export function openBoardsOverview(mode: typeof overviewMode.value = 'boards') {
  overviewMode.value = mode
  activeTabId.value = 'boards-overview'
}
export const requestedStoryBatch = ref<string>()
export function openStoryBatch() {
  if (state.value && !state.value.busy) {
    requestedStoryBatch.value = state.value.project.id
    openBoardsOverview('manuscript')
  }
}

export async function createBoard() {
  const project = state.value?.project
  if (!project || state.value?.busy) {
    return
  }
  const names = new Set(tabs.value.filter((tab) => tab.kind === 'board').map((tab) => tab.name))
  let index = (project.boards?.length ?? 0) + 2
  while (names.has('画布 ' + index)) {
    index++
  }
  const id = crypto.randomUUID()
  await execute({ type: 'board.add', id, name: '画布 ' + index })
  return tabs.value.find((tab) => tab.kind === 'board' && tab.boardId === id)
}
export const boardDeletion = ref<{ projectId: string; id: string; name: string }>()
export async function deleteBoard(id: string, name: string) {
  const project = state.value?.project
  const board = project?.boards?.find((entry) => entry.id === id)
  if (!project || !board || state.value?.busy) {
    return
  }
  if (board.items.length) {
    boardDeletion.value = { projectId: project.id, id, name }
    return
  }
  await removeBoard(id, name, project.revision)
}

export async function confirmBoardDeletion() {
  const target = boardDeletion.value
  boardDeletion.value = undefined
  const project = state.value?.project
  if (!target || project?.id !== target.projectId || state.value?.busy) {
    return
  }
  if (project.boards?.some((entry) => entry.id === target.id)) {
    await removeBoard(target.id, target.name, project.revision)
  }
}

async function removeBoard(id: string, name: string, revision: number) {
  await execute({ type: 'board.remove', boardId: id }, revision)
  if (!error.value && !state.value?.project.boards?.some((board) => board.id === id)) {
    notifyUndo('已删除画布「' + name + '」')
  }
}

function tabIdForAsset(assetId: string): string {
  return `asset:${assetId}`
}

export function saveViewport(tabId: string, snapshot: ViewportSnapshot): void {
  viewports.value[tabId] = { ...snapshot }
}

export function getViewport(tabId: string): ViewportSnapshot | undefined {
  return viewports.value[tabId]
}

export function openBoardTab(boardId?: string): void {
  selectBoardTab(boardId ? `board:${boardId}` : defaultBoardId)
}

export const pendingTechnique = ref<{ projectId: string; id: string }>()
export function quoteLibraryTechnique(id: string) {
  if (!state.value) return
  pendingTechnique.value = { projectId: state.value.project.id, id }
  returnToBoard()
}

export function returnToBoard(): void {
  selectBoardTab(lastBoardTabId)
}

function selectBoardTab(id: string): void {
  lastBoardTabId = tabs.value.some((tab) => tab.id === id) ? id : defaultBoardId
  activeTabId.value = lastBoardTabId
  if (state.value) {
    localStorage.setItem(boardPreferenceKey, `${state.value.project.id}:${lastBoardTabId}`)
  }
}

export const compositionLocation = ref<{
  projectId: string
  boardId?: string
  itemId: string
  annotationId?: string
  layerId?: string
  focusCard?: boolean
  companionId?: string
  linkedPortals?: [string, string]
  openTechniques?: boolean
}>()
export function locateAnnotationCard(itemId: string) {
  const project = state.value?.project
  if (!project) {
    return
  }
  const tab = tabs.value.find(
    (tab) =>
      tab.kind === 'board' &&
      findCanvasBoard(project, tab.boardId)?.items.some((item) => item.id === itemId),
  )
  if (tab?.kind === 'board') {
    compositionLocation.value = {
      projectId: project.id,
      boardId: tab.boardId,
      itemId,
      focusCard: true,
    }
    openBoardTab(tab.boardId)
  }
}

type Placement = {
  boardId?: string
  itemId: string
  name: string
  title?: string
  locked: boolean
  home: boolean
}
const pagePlacements = computed(() => {
  const placements = new Map<string, Placement>()
  const project = state.value?.project
  if (!project) return placements
  const boards = tabs.value.filter((tab) => tab.kind === 'board')
  const preferred =
    boards.find((tab) => tab.id === activeTabId.value) ??
    boards.find((tab) => tab.id === lastBoardTabId)
  for (const tab of preferred ? [preferred, ...boards.filter((b) => b !== preferred)] : boards) {
    const board = findCanvasBoard(project, tab.boardId)
    if (!board) continue
    for (const item of board.items) {
      if (item.kind !== 'page') continue
      const placed = placements.get(item.pageId)
      const home = isPageHome(project, board, item.pageId)
      if (placed && (placed.home !== home ? placed.home : !placed.locked || item.locked)) continue
      placements.set(item.pageId, {
        home,
        boardId: tab.boardId,
        itemId: item.id,
        name: tab.name,
        title: item.title,
        locked: !!item.locked,
      })
    }
  }
  return placements
})
export function pagePlacement(pageId: string) {
  return pagePlacements.value.get(pageId)
}

export async function placeBookSpread(pageIds: [string, string]) {
  const session = documentKey.value
  const project = state.value?.project
  const tab = tabs.value.find((entry) => entry.id === lastBoardTabId)
  if (!project || state.value?.busy || tab?.kind !== 'board') return
  const boardId = tab.boardId
  await execute(
    {
      type: 'board.place-spread',
      boardId,
      pageIds,
      newItemIds: [crypto.randomUUID(), crypto.randomUUID()],
    },
    project.revision,
  )
  if (error.value || session !== documentKey.value || state.value?.project.id !== project.id) return
  const items = findCanvasBoard(state.value.project, boardId)?.items
  const [left, right] = pageIds.map((id) =>
    items?.find((item) => item.kind === 'page' && item.pageId === id),
  )
  if (left && right) {
    compositionLocation.value = {
      projectId: project.id,
      boardId,
      itemId: left.id,
      companionId: right.id,
    }
    openBoardTab(boardId)
    notifyUndo('已并排放置书稿对页')
  }
}

const placingPages = new Set<string>()
export async function locateComposition(
  pageId: string,
  annotationId?: string,
  layerId?: string,
  openTechniques?: boolean,
) {
  const session = documentKey.value
  const project = state.value?.project
  const page = project?.pages.find((entry) => entry.id === pageId)
  if (!project || !page || state.value?.busy) return
  let placement = pagePlacement(pageId)
  if (!placement) {
    const tab = tabs.value.find((tab) => tab.id === lastBoardTabId)
    if (tab?.kind !== 'board') return
    const canvas = findCanvasBoard(project, tab.boardId) ?? { items: [] }
    const itemId = crypto.randomUUID()
    const key = session + ':' + pageId
    if (placingPages.has(key)) return
    placingPages.add(key)
    try {
      if (pageSlot(project, pageId)) {
        await execute({ type: 'board.organize-pages', pageIds: [pageId] }, project.revision)
      } else
        await execute({
          type: 'board.item.add',
          boardId: tab.boardId,
          item: {
            id: itemId,
            kind: 'page',
            pageId,
            ...beside(canvas, pageCardSize(page)),
            ...pageCardSize(page),
          },
        })
    } finally {
      placingPages.delete(key)
    }
    if (session !== documentKey.value) return
    placement = pagePlacement(pageId)
  }
  if (placement) {
    compositionLocation.value = {
      projectId: project.id,
      boardId: placement.boardId,
      itemId: placement.itemId,
      focusCard: placement.locked,
      annotationId,
      layerId,
      openTechniques,
    }
    openBoardTab(placement.boardId)
  }
}

export function openAssetTab(assetId: string): void {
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
  openedTabs.value.splice(index, 1)
  if (activeTabId.value === id) returnToBoard()
}

export function pinReference(assetId: string, viewId?: string): void {
  pinnedReference.value = { assetId, viewId }
}

export function unpinReference(): void {
  pinnedReference.value = null
}

watch(
  documentKey,
  (_current, previous) => {
    const projectId = state.value?.project.id
    if (!projectId || !state.value) {
      return
    }
    pendingTechnique.value = undefined
    boardDeletion.value = undefined
    requestedStoryBatch.value = undefined
    compositionLocation.value = undefined
    // A sync invalidates stale edits, not the reader, tabs or current camera.
    // Existing tab watchers below handle removed boards and references.
    if (previous === projectId + ':' + state.value.syncedFromSession) return
    readerOpen.value = false
    readerBookmark.value = undefined
    overviewMode.value =
      state.value.project.pages.length > 1 || state.value.project.board?.homePageId
        ? 'manuscript'
        : 'boards'
    openedTabs.value = []
    const saved = localStorage.getItem(boardPreferenceKey)
    const prefix = `${projectId}:`
    selectBoardTab(saved?.startsWith(prefix) ? saved.slice(prefix.length) : defaultBoardId)
    viewports.value = {}
    pinnedReference.value = null
  },
  { immediate: true },
)

// A saved whole-book zoom would make a newly separated page almost invisible.
watch(
  () => tabs.value.flatMap((t) => (t.kind === 'board' && t.homePageId ? [t.id] : [])),
  (current, previous) => {
    const now = new Set(current)
    const before = new Set(previous)
    for (const id of new Set([...current, ...previous])) {
      if (now.has(id) !== before.has(id)) delete viewports.value[id]
    }
  },
)

watch(
  () => state.value?.project.boards?.map((board) => `board:${board.id}`) ?? [],
  (current, previous) => {
    for (const id of previous) {
      if (!current.includes(id)) {
        delete viewports.value[id]
      }
    }
    const index = previous.indexOf(lastBoardTabId)
    if (index >= 0 && !current.includes(lastBoardTabId)) {
      const neighbor =
        previous
          .slice(0, index)
          .reverse()
          .find((id) => current.includes(id)) ?? defaultBoardId
      if (activeTabId.value === lastBoardTabId) {
        selectBoardTab(neighbor)
      } else {
        lastBoardTabId = neighbor
      }
    }
  },
)

watch(
  () => {
    const project = state.value?.project
    if (!project) {
      return ''
    }
    const assetsKey = project.assets
      .map((a) => `${a.id}:${(a.referenceViews ?? []).map((v) => v.id).join('.')}`)
      .join(',')
    const boardsKey = project.boards?.map((board) => board.id).join(',')
    return `${assetsKey}|${boardsKey}`
  },
  () => {
    const project = state.value?.project
    if (!project) {
      return
    }
    const assetsById = new Map(project.assets.map((a) => [a.id, a]))
    const keptTabs: typeof openedTabs.value = []
    for (const tab of openedTabs.value) {
      if (assetsById.has(tab.assetId)) {
        keptTabs.push(tab)
      } else {
        delete viewports.value[tab.id]
      }
    }
    openedTabs.value = keptTabs
    if (
      activeTabId.value !== 'boards-overview' &&
      !tabs.value.some((tab) => tab.id === activeTabId.value)
    ) {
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
