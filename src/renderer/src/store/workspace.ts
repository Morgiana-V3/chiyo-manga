/** 管理画布标签、阅读位置、视口和待定位目标，协调总览与编辑区的来回切换。 */
import { readonly, computed, ref, watch, onScopeDispose } from 'vue'

import { pageCardSize, folioLabel } from '@/shared/book/book-spreads'
import { manuscriptPageRows } from '@/shared/model'
import { pageSlot, isPageHome, beside, canvasVersionChoice } from '@/shared/book/page-workspaces'
import { findCanvasBoard } from '@/shared/board/element'
import {
  editorSession,
  documentKey,
  state,
  commandService,
  editorFeedback,
} from '@/renderer/src/service/editor'

export type ViewTab =
  | {
      /** 画布总览标签的固定标识。 */
      id: 'boards-overview'
      /** 标明该标签对应画布总览。 */
      kind: 'boards-overview'
    }
  | {
      /** 工作台内唯一的画布标签标识。 */
      id: string
      /** 标明该标签对应一张可编辑画布。 */
      kind: 'board'
      /** 目标画布标识，省略时使用默认画布。 */
      boardId?: string
      /** 标签栏显示的画布名称。 */
      name: string
      /** 关联的书稿页码说明，无页码时省略。 */
      folio?: string
      /** 画布主页标识，未绑定书稿时可省略。 */
      homePageId?: string
    }
  | {
      /** 工作台内唯一的素材标签标识。 */
      id: string
      /** 标明该标签对应素材查看器。 */
      kind: 'asset'
      /** 当前查看的原始素材标识。 */
      assetId: string
    }

type ViewportSnapshot = {
  zoom: number
  offsetX: number
  offsetY: number
}

const isReading = ref(false)
const bookmark = ref<{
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
const currentTabId = ref(defaultBoardId)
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
const pinnedAssetView = ref<{ assetId: string; viewId?: string } | null>(null)

export const activeTab = computed(() => {
  if (currentTabId.value === 'boards-overview') {
    return { kind: 'boards-overview' as const, id: 'boards-overview' }
  }
  return tabs.value.find((tab) => tab.id === currentTabId.value) ?? tabs.value[0]
})
const currentOverview = ref<'boards' | 'manuscript' | 'library'>('boards')

/**
 * 计算加入书稿或替换正稿所需的动作、标签和版本。
 * @example workspaceService.getBoardVersionCommand(pageId, boardId)
 */
const boardVersionCommand = (pageId: string, boardId?: string) => {
  const p = state.value?.project
  if (!p) return
  const action = canvasVersionChoice(p, findCanvasBoard(p, boardId), pageId)
  if (!action) return
  const folio =
    action.type === 'page.assign' ? pageNumbers.value.get(action.slotId)?.folio : undefined
  return { action, label: folio ? '设为 ' + folio + ' 正稿' : '加入书稿', revision: p.revision }
}

/**
 * 按指定模式打开画布总览。
 * @example workspaceService.openBoardsOverview(mode)
 */
const openBoardsOverview = (mode: typeof currentOverview.value = 'boards') => {
  currentOverview.value = mode
  currentTabId.value = 'boards-overview'
}
const storyBatchProject = ref<string>()

/**
 * 请求打开脚本批量创建流程。
 * @example workspaceService.openStoryBatch()
 */
const openStoryBatch = () => {
  if (state.value && !state.value.busy) {
    storyBatchProject.value = state.value.project.id
    openBoardsOverview('manuscript')
  }
}

/**
 * 创建并打开一个新画布。
 * @example await workspaceService.createBoard()
 */
const createBoard = async () => {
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
  await commandService.execute({ type: 'board.add', id, name: '画布 ' + index })
  return tabs.value.find((tab) => tab.kind === 'board' && tab.boardId === id)
}
const pendingDeletion = ref<{ projectId: string; id: string; name: string }>()

/**
 * 登记待删除的画布并向用户展示确认信息。
 * @example await workspaceService.deleteBoard(id, name)
 */
const deleteBoard = async (id: string, name: string) => {
  const project = state.value?.project
  const board = project?.boards?.find((entry) => entry.id === id)
  if (!project || !board || state.value?.busy) {
    return
  }
  if (board.items.length) {
    pendingDeletion.value = { projectId: project.id, id, name }
    return
  }
  await removeBoard(id, name, project.revision)
}

/**
 * 确认后提交删除画布的操作。
 * @example await workspaceService.confirmBoardDeletion()
 */
const confirmBoardDeletion = async () => {
  const target = pendingDeletion.value
  pendingDeletion.value = undefined
  const project = state.value?.project
  if (!target || project?.id !== target.projectId || state.value?.busy) {
    return
  }
  if (project.boards?.some((entry) => entry.id === target.id)) {
    await removeBoard(target.id, target.name, project.revision)
  }
}

const removeBoard = async (id: string, name: string, revision: number) => {
  const operationResult = await commandService.execute(
    { type: 'board.remove', boardId: id },
    revision,
  )
  if (operationResult.success && !state.value?.project.boards?.some((board) => board.id === id)) {
    editorFeedback.notifyUndo('已删除画布「' + name + '」')
  }
}

const tabIdForAsset = (assetId: string): string => {
  return `asset:${assetId}`
}

/**
 * 按标签页标识保存当前视口快照。
 * @example workspaceService.saveViewport(tabId, snapshot)
 */
const saveViewport = (tabId: string, snapshot: ViewportSnapshot): void => {
  viewports.value[tabId] = { ...snapshot }
}

/**
 * 取得标签页视口的独立副本，尚未记录时返回 undefined。
 * @example workspaceService.getViewport(tabId)
 */
const getViewport = (tabId: string): ViewportSnapshot | undefined => {
  const saved = viewports.value[tabId]
  return saved ? { ...saved } : undefined
}

/**
 * 打开或激活指定画布的标签页。
 * @example workspaceService.openBoardTab(boardId)
 */
const openBoardTab = (boardId?: string): void => {
  selectBoardTab(boardId ? `board:${boardId}` : defaultBoardId)
}

const quotedTechnique = ref<{ projectId: string; id: string }>()

/**
 * 将资料库中的技法引用带回画布。
 * @example workspaceService.quoteLibraryTechnique(id)
 */
const quoteLibraryTechnique = (id: string) => {
  if (!state.value) return
  quotedTechnique.value = { projectId: state.value.project.id, id }
  returnToBoard()
}

/**
 * 从当前查看内容返回画布。
 * @example workspaceService.returnToBoard()
 */
const returnToBoard = (): void => {
  selectBoardTab(lastBoardTabId)
}

const selectBoardTab = (id: string): void => {
  lastBoardTabId = tabs.value.some((tab) => tab.id === id) ? id : defaultBoardId
  currentTabId.value = lastBoardTabId
  if (state.value) {
    localStorage.setItem(boardPreferenceKey, `${state.value.project.id}:${lastBoardTabId}`)
  }
}

const pendingLocation = ref<{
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

/**
 * 在画布中定位需要批注的卡片。
 * @example workspaceService.locateAnnotationCard(itemId)
 */
const locateAnnotationCard = (itemId: string) => {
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
    pendingLocation.value = {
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
    boards.find((tab) => tab.id === currentTabId.value) ??
    boards.find((tab) => tab.id === lastBoardTabId)
  for (const tab of preferred ? [preferred, ...boards.filter((b) => b !== preferred)] : boards) {
    const board = findCanvasBoard(project, tab.boardId)
    if (!board) {
      continue
    }
    for (const item of board.items) {
      if (item.kind !== 'page') {
        continue
      }
      const placed = placements.get(item.pageId)
      const isHome = isPageHome(project, board, item.pageId)
      if (placed && (placed.home !== isHome ? placed.home : !placed.locked || item.locked)) {
        continue
      }
      placements.set(item.pageId, {
        home: isHome,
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

/**
 * 查询页面在画布中的位置，未放置时返回 undefined。
 * @example workspaceService.getPagePlacement(pageId)
 */
const pagePlacement = (pageId: string) => {
  return pagePlacements.value.get(pageId)
}

/**
 * 将选定的书稿跨页放到画布。
 * @example await workspaceService.placeBookSpread(pageIds)
 */
const placeBookSpread = async (pageIds: [string, string]) => {
  const session = documentKey.value
  const project = state.value?.project
  const tab = tabs.value.find((entry) => entry.id === lastBoardTabId)
  if (!project || state.value?.busy || tab?.kind !== 'board') return
  const boardId = tab.boardId
  const operationResult = await commandService.execute(
    {
      type: 'board.place-spread',
      boardId,
      pageIds,
      newItemIds: [crypto.randomUUID(), crypto.randomUUID()],
    },
    project.revision,
  )
  if (
    !operationResult.success ||
    session !== documentKey.value ||
    state.value?.project.id !== project.id
  )
    return
  const items = findCanvasBoard(state.value.project, boardId)?.items
  const [left, right] = pageIds.map((id) =>
    items?.find((item) => item.kind === 'page' && item.pageId === id),
  )
  if (left && right) {
    pendingLocation.value = {
      projectId: project.id,
      boardId,
      itemId: left.id,
      companionId: right.id,
    }
    openBoardTab(boardId)
    editorFeedback.notifyUndo('已并排放置书稿对页')
  }
}

const placingPages = new Set<string>()

/**
 * 按页面及可选的批注目标定位构图。
 * @example await workspaceService.locateComposition({ pageId: page.id })
 */
const locateComposition = async ({
  pageId,
  annotationId,
  layerId,
  isOpenTechniques: openTechniques,
}: {
  pageId: string
  annotationId?: string
  layerId?: string
  isOpenTechniques?: boolean
}) => {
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
        await commandService.execute(
          { type: 'board.organize-pages', pageIds: [pageId] },
          project.revision,
        )
      } else {
        await commandService.execute({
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
      }
    } finally {
      placingPages.delete(key)
    }
    if (session !== documentKey.value) return
    placement = pagePlacement(pageId)
  }
  if (placement) {
    pendingLocation.value = {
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

/**
 * 在工作台打开或激活素材标签页。
 * @example workspaceService.openAssetTab(assetId)
 */
const openAssetTab = (assetId: string): void => {
  const id = tabIdForAsset(assetId)
  if (!openedTabs.value.some((tab) => tab.id === id)) {
    openedTabs.value.push({ id, kind: 'asset', assetId })
  }
  currentTabId.value = id
}

/**
 * 关闭指定标签页并同步当前选择。
 * @example workspaceService.closeTab(id)
 */
const closeTab = (id: string): void => {
  const index = openedTabs.value.findIndex((tab) => tab.id === id)
  if (index === -1) {
    return
  }
  openedTabs.value.splice(index, 1)
  if (currentTabId.value === id) {
    returnToBoard()
  }
}

/**
 * 固定整张参考图或局部取景，便于跨标签页查看。
 * @example workspaceService.pinReference(asset.id, view.id)
 */
const pinReference = (assetId: string, viewId?: string): void => {
  pinnedAssetView.value = { assetId, viewId }
}

/**
 * 解除固定的参考图。
 * @example workspaceService.unpinReference()
 */
const unpinReference = (): void => {
  pinnedAssetView.value = null
}

const isReaderOpen = readonly(isReading)
const readerBookmark = readonly(bookmark)
const activeTabId = readonly(currentTabId)
const pinnedReference = readonly(pinnedAssetView)
const overviewMode = readonly(currentOverview)
const requestedStoryBatch = readonly(storyBatchProject)
const boardDeletion = readonly(pendingDeletion)
const pendingTechnique = readonly(quotedTechnique)
const compositionLocation = readonly(pendingLocation)

export {
  isReaderOpen,
  readerBookmark,
  activeTabId,
  pinnedReference,
  overviewMode,
  requestedStoryBatch,
  boardDeletion,
  pendingTechnique,
  compositionLocation,
}

/**
 * 进入书稿阅读模式。
 * @example workspaceService.openReader()
 */
const openReader = () => {
  isReading.value = true
}

/**
 * 关闭书稿阅读模式。
 * @example workspaceService.closeReader()
 */
const closeReader = () => {
  isReading.value = false
}

/**
 * 保存当前阅读书签的副本。
 * @example workspaceService.saveBookmark(next)
 */
const saveBookmark = (next: NonNullable<typeof bookmark.value>) => {
  if (next.projectId !== state.value?.project.id) return
  bookmark.value = { ...next }
}

/**
 * 取消待确认的画布删除操作。
 * @example workspaceService.cancelBoardDeletion()
 */
const cancelBoardDeletion = () => {
  pendingDeletion.value = undefined
}

/**
 * 标记脚本批量创建请求已处理。
 * @example workspaceService.finishStoryBatchRequest()
 */
const finishStoryBatchRequest = () => {
  storyBatchProject.value = undefined
}

/**
 * 标记资料库技法引用请求已处理。
 * @example workspaceService.finishTechniqueRequest()
 */
const finishTechniqueRequest = () => {
  quotedTechnique.value = undefined
}

/**
 * 登记需要工作台定位的目标。
 * @example workspaceService.requestLocation(target)
 */
const requestLocation = (target: NonNullable<typeof pendingLocation.value>) => {
  if (target.projectId !== state.value?.project.id) return
  pendingLocation.value = { ...target }
}

/**
 * 在定位完成后清除待定位目标。
 * @example workspaceService.finishLocationRequest()
 */
const finishLocationRequest = () => {
  pendingLocation.value = undefined
}

/**
 * 将指定工作台标签页设为活动页。
 * @example workspaceService.activateTab(id)
 */
const activateTab = (id: string) => {
  if (id === 'boards-overview') {
    openBoardsOverview(currentOverview.value)
    return
  }
  const target = tabs.value.find((tab) => tab.id === id)
  if (!target) return
  if (target.kind === 'board') {
    selectBoardTab(target.id)
    return
  }
  currentTabId.value = target.id
}

/**
 * 协调画布和素材标签页、页面定位及书稿阅读。
 * @example workspaceService.openBoardTab(boardId)
 */
const workspaceService = {
  openStoryBatch,
  createBoard,
  deleteBoard,
  confirmBoardDeletion,
  saveViewport,
  getViewport,
  openBoardTab,
  quoteLibraryTechnique,
  returnToBoard,
  locateAnnotationCard,
  placeBookSpread,
  locateComposition,
  openAssetTab,
  closeTab,
  unpinReference,
  getPagePlacement: pagePlacement,
  getBoardVersionCommand: boardVersionCommand,
  activateTab,
  openBoardsOverview,
  pinReference,
  openReader,
  closeReader,
  saveBookmark,
  cancelBoardDeletion,
  finishStoryBatchRequest,
  finishTechniqueRequest,
  requestLocation,
  finishLocationRequest,
}

editorSession.registerEffects(() => {
  watch(
    documentKey,
    (_current, previous) => {
      const projectId = state.value?.project.id
      if (!projectId || !state.value) return
      quotedTechnique.value = undefined
      pendingDeletion.value = undefined
      storyBatchProject.value = undefined
      pendingLocation.value = undefined
      // 同步其他实例的修改时只使旧编辑失效，保留阅读位置、画布页签和取景。
      if (previous === projectId + ':' + state.value.syncedFromSession) return
      isReading.value = false
      bookmark.value = undefined
      currentOverview.value =
        state.value.project.pages.length > 1 || state.value.project.board?.homePageId
          ? 'manuscript'
          : 'boards'
      openedTabs.value = []
      const saved = localStorage.getItem(boardPreferenceKey)
      const prefix = `${projectId}:`
      selectBoardTab(saved?.startsWith(prefix) ? saved.slice(prefix.length) : defaultBoardId)
      viewports.value = {}
      pinnedAssetView.value = null
    },
    { immediate: true },
  )

  // 分离单页后若沿用整册缩放，页面会小到无法查看。
  watch(
    () => tabs.value.flatMap((t) => (t.kind === 'board' && t.homePageId ? [t.id] : [])),
    (current, previous) => {
      const now = new Set(current)
      const before = new Set(previous)
      for (const id of new Set([...current, ...previous])) {
        if (now.has(id) !== before.has(id)) {
          delete viewports.value[id]
        }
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
        if (currentTabId.value === lastBoardTabId) {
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
        currentTabId.value !== 'boards-overview' &&
        !tabs.value.some((tab) => tab.id === currentTabId.value)
      ) {
        returnToBoard()
      }
      if (pinnedAssetView.value) {
        const pinnedAsset = assetsById.get(pinnedAssetView.value.assetId)
        if (!pinnedAsset) {
          pinnedAssetView.value = null
        } else if (
          pinnedAssetView.value.viewId &&
          !pinnedAsset.referenceViews?.some((v) => v.id === pinnedAssetView.value?.viewId)
        ) {
          pinnedAssetView.value = { assetId: pinnedAsset.id }
        }
      }
    },
  )
  onScopeDispose(() => {
    quotedTechnique.value = undefined
    pendingDeletion.value = undefined
    storyBatchProject.value = undefined
    pendingLocation.value = undefined
    isReading.value = false
    bookmark.value = undefined
    openedTabs.value = []
    lastBoardTabId = defaultBoardId
    currentTabId.value = defaultBoardId
    viewports.value = {}
    pinnedAssetView.value = null
    currentOverview.value = 'boards'
  })
})

export { workspaceService }
