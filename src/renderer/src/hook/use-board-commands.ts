/** 把当前画布的选择、创建与编辑意图组装成命令，按工程限制提交。 */
import { toRaw } from 'vue'

import { outcome } from '@/shared/outcome'
import { newStoryboardPage } from '@/shared/storyboard-page'
import { cameraOutput, initialLens, planLens } from '@/shared/camera-stage'
import { continuedShot, stageShots, stageStart } from '@/shared/stage-shots'
import { defaultBinding } from '@/shared/book-spreads'
import { initialBlocking, type BlockingLayout, type BlockingLink } from '@/shared/scene-blocking'
import { reviewSize } from '@/shared/page-review'
import { duplicateVariant } from '@/shared/page-variants'
import { boardSlot, initialSheet, pageSlot } from '@/shared/page-workspaces'
import {
  boardImageFillPatch,
  boardRemovalPlan,
  gptImageRecipeSchema,
  type GptImageCard,
  naiV5RecipeSchema,
  nextShotRecipe,
  resolveBlocking,
  type NaiV5Card,
} from '@/shared/board'
import { makeLayer, maxPageVersions, type Asset, type Page } from '@/shared/model'
import {
  editorFeedback,
  editorSession,
  state,
  commandService,
  pageService,
} from '@/renderer/src/service/editor'
import { emptyShotPanels, planPanelShots } from '@/renderer/src/service/panel-shots'
import {
  selectionLayout,
  type LayoutAxis,
  type LayoutMode,
} from '@/renderer/src/service/selection-layout'
import { nodeSize, defaultReference, outputAsset } from '@/renderer/src/service/nai-v5'
import {
  compositionSize,
  constrainMove,
  imageSize,
  limitCoordinate,
  pasteOffset,
  enclosingBox,
  type BoardBox,
} from '@/renderer/src/service/board-geometry'

import {
  defaultCompositionSize,
  blockingSize,
  lensSize,
  emptyImageSize,
  noteSize,
  textSize,
  type CanvasItem,
  type BoardItems,
  type Point,
  type PlacementKind,
} from './board-items'
import type { BoardSelection } from './use-board-selection'
import type { BoardCamera } from './use-board-camera'

/**
 * 判断一次选中或编辑的节点数是否超出上限。
 * @example exceedsEditLimit(count)
 */
export const exceedsEditLimit = (count: number) => {
  if (count > 120) {
    editorFeedback.notify('单次编辑最多可修改 120 个画布元素，请缩小选区')
    return true
  }
  return false
}

type ClipboardItem = CanvasItem & { pageSnapshot?: Page; blockingSnapshot?: BlockingLayout }

/**
 * 为画布选择集提供编辑、定位和打开节点等命令。
 * @example const commands = useBoardCommands(options)
 */
export const useBoardCommands = ({
  model,
  selection,
  camera,
  displayBounds,
  openItem,
  beginText,
}: {
  model: BoardItems
  selection: BoardSelection
  camera: BoardCamera
  displayBounds: (item: CanvasItem, bounds?: BoardBox) => BoardBox
  openItem: (options: { item: CanvasItem; isFocusRequested?: boolean }) => Promise<void>
  beginText: (item: Extract<CanvasItem, { kind: 'text' }>) => void
}) => {
  const { items, board, boardId, project, nextZ, assetById } = model
  const { selectedItems, setSelection } = selection
  const { pan, zoom, visibleSize } = camera
  const draftTarget = (preferred?: string) => {
    const book = project.value
    if (!book) return 'standalone'
    return (
      (preferred && pageSlot(book, preferred)?.id) ||
      boardSlot(book, board.value)?.id ||
      'standalone'
    )
  }
  let clipboard: ClipboardItem[] = []
  const insertionPoint = (): Point => {
    const view = visibleSize() ?? { left: 0, width: 400, height: 400 }
    const nudge = ((items.value.length % 6) * 26) / zoom.value
    return [
      limitCoordinate((view.left + view.width * 0.14 - pan.value.x) / zoom.value + nudge),
      limitCoordinate((view.height * 0.16 - pan.value.y) / zoom.value + nudge),
    ]
  }

  const addAsset = async (
    assetId: string,
    point = insertionPoint(),
    viewId?: string,
  ): Promise<void> => {
    const asset = assetById(assetId)
    if (!asset) {
      editorFeedback.reportError('找不到这张素材')
      return
    }
    const crop = asset.referenceViews?.find((view) => view.id === viewId)
    const id = crypto.randomUUID()
    await commandService.execute({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'image',
        assetId: asset.id,
        viewId: crop?.id,
        title: crop ? `${asset.name} · ${crop.name}`.slice(0, 200) : asset.name,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...imageSize(crop ?? asset),
        z: nextZ(),
      },
    })
    if (items.value.some((item) => item.id === id)) {
      setSelection([id])
    }
  }

  const addEmptyImage = async (point = insertionPoint()) => {
    const id = crypto.randomUUID()
    await commandService.execute({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'image',
        title: '图片',
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...emptyImageSize,
        z: nextZ(),
      },
    })
    if (items.value.some((item) => item.id === id)) {
      setSelection([id])
    }
  }

  const fillImage = async (id: string, file?: File) => {
    await commandService.run(async () => {
      editorSession.applyReply(await window.chiyo.fillBoardImage(id, boardId, file))
    })
  }

  const fillFromAsset = async (id: string, assetId: string) => {
    const item = items.value.find((entry) => entry.id === id)
    const asset = assetById(assetId)
    if (item?.kind !== 'image' || item.assetId || !asset) {
      return
    }
    const operationResult = await commandService.execute({
      type: 'board.item.update',
      boardId,
      id,
      patch: boardImageFillPatch(item, asset),
    })
    if (operationResult.success) {
      setSelection([id])
    }
  }

  const addStage = async (modelId: string, sourceId?: string) => {
    const model = project.value?.stageModels?.find((m) => m.id === modelId)
    if (!model || state.value?.busy) return
    const source =
      sourceId && project.value
        ? stageShots(project.value).find((s) => s.value === sourceId)?.scene
        : undefined
    if (sourceId && source?.stage?.modelId !== modelId) {
      editorFeedback.notify('来源镜头已改变，请重新选择')
      return
    }
    await insertShotPair(model.name, stageStart(model, source))
  }

  const insertShotPair = async (
    title: string,
    start: ReturnType<typeof stageStart> | NonNullable<ReturnType<typeof continuedShot>>,
    point?: Point,
  ) => {
    const next = 'previous' in start ? start : undefined
    if (items.value.length > 298) {
      editorFeedback.notify('请给站位图和镜头留出两个节点')
      return
    }
    const lensBox = { x: blockingSize.width + 68, y: 0, width: 520, height: 336 }
    const [dx, dy] = point ?? next?.position ?? insertionPoint()
    const { offsetX: x, offsetY: y } = pasteOffset({
      entries: [{ x: 0, y: 0, ...blockingSize }, lensBox],
      existing: items.value.map((item) => {
        const box = displayBounds(item)
        return { x: box.x - 36, y: box.y - 46, width: box.width + 72, height: box.height + 92 }
      }),
      dx,
      dy,
    })
    const plan = {
      kind: 'blocking' as const,
      id: crypto.randomUUID(),
      x,
      y,
      z: nextZ(),
      ...blockingSize,
      title: title + ' · 站位',
      layout: start.layout,
      previous: next?.previous,
    }
    const lens = {
      kind: 'camera' as const,
      id: crypto.randomUUID(),
      x: x + lensBox.x,
      y,
      z: Math.min(100000, plan.z + 1),
      width: lensBox.width,
      height: lensBox.height,
      title: title + ' · 取景',
      setup: next?.setup ?? ('single' as const),
      lens: start.lens,
      blocking: { sourceCardId: plan.id },
    }
    const operationResult = await commandService.execute({
      type: 'board.edit',
      boardId,
      actions: [
        { type: 'board.item.add', item: plan },
        { type: 'board.item.add', item: lens },
      ],
    })
    if (operationResult.success) {
      setSelection([plan.id, lens.id])
      focusPair(plan, lens)
    }
  }

  const addCamera = async (point?: Point, source?: CanvasItem) => {
    if (state.value?.busy || (source && source.kind !== 'blocking')) return
    if (items.value.length >= 300) {
      editorFeedback.notify('当前画布空间不足，请先清理一些节点')
      return
    }
    const position = source ? beside(source, lensSize, point) : (point ?? insertionPoint())
    const id = crypto.randomUUID()
    const item = {
      id,
      kind: 'camera' as const,
      setup: 'dialogue' as const,
      lens: source?.kind === 'blocking' ? planLens(source.layout) : initialLens(),
      blocking: source ? { sourceCardId: source.id } : undefined,
      x: limitCoordinate(position[0]),
      y: limitCoordinate(position[1]),
      ...lensSize,
      z: nextZ(),
    }
    await commandService.execute({ type: 'board.item.add', boardId, item })
    if (items.value.some((entry) => entry.id === id)) {
      setSelection([id])
      if (source) {
        focusPair(source, item)
      }
    }
  }

  const addBlocking = async (
    point = insertionPoint(),
    source?: Extract<CanvasItem, { kind: 'blocking' }>,
  ) => {
    const id = crypto.randomUUID()
    const { width, height } = source ?? blockingSize
    const created = await commandService.execute({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'blocking',
        layout: source ? structuredClone(toRaw(source.layout)) : initialBlocking(),
        previous: source ? { sourceCardId: source.id } : undefined,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        width,
        height,
        z: nextZ(),
      },
    })
    if (items.value.some((item) => item.id === id)) {
      setSelection([id])
    }
    return created
  }

  const continueBlocking = async (source: CanvasItem, point?: Point) => {
    if (
      (source.kind !== 'blocking' && source.kind !== 'camera') ||
      state.value?.busy ||
      !project.value
    )
      return
    try {
      const next = continuedShot(project.value, boardId, source)
      if (next) return await insertShotPair('下一格', next, point)
    } catch (e) {
      editorFeedback.notify(outcome.fromIssue(e, '无法沿用此镜头').message)
      return
    }
    if (source.kind !== 'blocking') {
      editorFeedback.notify('请先把镜头连接到当前画布的站位图')
      return
    }
    if (items.value.length >= 300) {
      editorFeedback.notify('当前画布空间不足，请先清理一些节点')
      return
    }
    const { width, height } = source
    const position = beside(source, { width, height }, point)
    const added = await addBlocking(position, source)
    if (!added.success) return
    focusPair(source, { x: position[0], y: position[1], width, height })
  }
  const focusPair = (source: CanvasItem, next: BoardBox) => {
    const preview = camera.projectBounds(next)
    const view = visibleSize()
    if (
      view &&
      (preview.x < view.left ||
        preview.x + preview.width > view.left + view.width ||
        preview.y < 28 ||
        preview.y + preview.height > view.height)
    ) {
      const pair = enclosingBox([displayBounds(source), next])
      if (pair) {
        camera.focusBox({ bounds: pair, topInset: 0, maximumZoom: zoom.value })
      }
    }
  }

  const addReview = async (source?: CanvasItem, point?: Point) => {
    if (state.value?.busy) return
    const pageId = source?.kind === 'page' ? source.pageId : undefined
    const near = source && displayBounds(source)
    const existing =
      pageId && items.value.find((i) => i.kind === 'review' && i.review.pageId === pageId)
    if (existing) {
      setSelection([existing.id])
      const bounds = displayBounds(existing)
      const pair = near && enclosingBox([near, bounds])
      const together =
        near &&
        pair &&
        pair.width <= near.width + bounds.width + 240 &&
        pair.height <= Math.max(near.height, bounds.height) * 1.5
      camera.focusBox({ bounds: together ? pair : bounds, topInset: 64, maximumZoom: 1.2 })
      return
    }
    const id = crypto.randomUUID()
    let [x, y] = point ?? insertionPoint()
    if (near) {
      const { offsetX, offsetY } = pasteOffset({
        entries: [{ x: 0, y: 0, ...reviewSize }],
        existing: items.value.map((item) => {
          const b = displayBounds(item)
          return { x: b.x - 26, y: b.y - 48, width: b.width + 52, height: b.height + 96 }
        }),
        dx: near.x + near.width + 56,
        dy: near.y,
      })
      x = offsetX
      y = offsetY
    }
    await commandService.execute({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'review',
        title: '验收单',
        review: { pageId },
        x: limitCoordinate(x),
        y: limitCoordinate(y),
        ...reviewSize,
        z: nextZ(),
      },
    })
    const added = items.value.find((item) => item.id === id)
    if (!added) return
    setSelection([id])
    if (near) {
      camera.focusBox({ bounds: enclosingBox([near, added])!, topInset: 56, maximumZoom: 1.2 })
    }
  }

  const addNote = async (source?: CanvasItem, point?: Point) => {
    if (state.value?.busy) return
    const pageId = source?.kind === 'page' ? source.pageId : undefined
    const pageTarget = pageId ? { pageId } : undefined
    const target = source && 'recipe' in source ? source.targetPanel : pageTarget
    const near = source && displayBounds(source)
    const [x, y] = point ?? (near ? [near.x + near.width + 56, near.y] : insertionPoint())
    const { offsetX, offsetY } = pasteOffset({
      entries: [{ x: 0, y: 0, ...noteSize }],
      existing: items.value.map((i) => {
        const box = displayBounds(i)
        return { x: box.x - 32, y: box.y - 58, width: box.width + 64, height: box.height + 116 }
      }),
      dx: x,
      dy: y,
    })
    const id = crypto.randomUUID()
    await commandService.execute({
      type: 'board.item.add',
      boardId,
      item: {
        kind: 'text',
        id,
        title: '备注',
        text: '',
        note: { done: false, target },
        x: limitCoordinate(offsetX),
        y: limitCoordinate(offsetY),
        ...noteSize,
        z: nextZ(),
      },
    })
    const item = items.value.find((entry) => entry.id === id)
    if (item?.kind !== 'text') return
    setSelection([id])
    if (near) {
      camera.focusBox({ bounds: enclosingBox([near, item])!, topInset: 56, maximumZoom: 1.25 })
    } else if (!point) {
      camera.focusBox({ bounds: item, topInset: 56, maximumZoom: 1.25 })
    }
    beginText(item)
  }

  const addText = async (point = insertionPoint()): Promise<void> => {
    const id = crypto.randomUUID()
    await commandService.execute({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'text',
        title: '文字',
        text: '',
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...textSize,
        z: nextZ(),
      },
    })
    const item = items.value.find((entry) => entry.id === id)
    if (item?.kind === 'text') {
      beginText(item)
    }
  }

  const clipboardItems = (entries = selectedItems.value): ClipboardItem[] => {
    return entries.map((item) => {
      const page = item.kind === 'page' ? model.pageById(item.pageId) : undefined
      let blockingSnapshot: BlockingLayout | undefined
      if (project.value && item.kind === 'blocking') {
        blockingSnapshot = resolveBlocking(project.value, item.previous)
      } else if (project.value && ('recipe' in item || item.kind === 'camera')) {
        blockingSnapshot = resolveBlocking(project.value, item.blocking)
      }
      return {
        ...item,
        pageSnapshot: page ? structuredClone(toRaw(page)) : undefined,
        blockingSnapshot,
      }
    })
  }

  const copyItems = (): void => {
    clipboard = clipboardItems()
  }

  const viewportCenter = (): Point => {
    const view = visibleSize()
    if (!view) {
      return insertionPoint()
    }
    return [
      (view.left + view.width / 2 - pan.value.x) / zoom.value,
      (view.height / 2 - pan.value.y) / zoom.value,
    ]
  }

  const pasteItems = async (point?: Point): Promise<void> => {
    const available = clipboard.filter((item) => {
      if (item.kind !== 'image' || !item.assetId) {
        return true
      }
      const asset = assetById(item.assetId)
      return (
        asset && (!item.viewId || asset.referenceViews?.some((view) => view.id === item.viewId))
      )
    })
    const bounds = enclosingBox(available.map((item) => displayBounds(item, item)))
    if (bounds) {
      const [x, y] = point ?? viewportCenter()
      await insertCopies({
        entries: available,
        dx: x - bounds.x - (point ? 0 : bounds.width / 2),
        dy: y - bounds.y - (point ? 0 : bounds.height / 2),
      })
    }
  }

  const duplicateItems = async (entries = selectedItems.value): Promise<void> => {
    const source = entries[0]
    if (entries.length === 1 && source.kind === 'page') {
      const id = await pageService.duplicatePageVariant(source.pageId, source.id)
      const card = id && items.value.find((i) => i.kind === 'page' && i.pageId === id)
      if (card) {
        setSelection([card.id])
        camera.focusBox({
          bounds: enclosingBox([displayBounds(source), displayBounds(card)])!,
          topInset: 56,
          maximumZoom: 1.35,
        })
        editorFeedback.notifyUndo('已保留原版，新方案暂不计入书稿')
      }
      return
    }
    return insertCopies({ entries: clipboardItems(entries), dx: 28, dy: 28, isDuplicate: true })
  }

  const insertCopies = async ({
    entries,
    dx,
    dy,
    isDuplicate = false,
  }: {
    entries: ClipboardItem[]
    dx: number
    dy: number
    isDuplicate?: boolean
  }): Promise<void> => {
    if (!entries.length || state.value?.busy) {
      return
    }
    const pageCount = entries.filter((entry) => entry.kind === 'page').length
    if ((project.value?.pages.length ?? 0) + pageCount > maxPageVersions) {
      editorFeedback.notify(`工程最多保留 ${maxPageVersions} 个页面版本`)
      return
    }
    if ((board.value?.items.length ?? 0) + entries.length > 300) {
      editorFeedback.notify('画布最多可容纳 300 项')
      return
    }
    // 就地复制时与原节点错开放置。粘贴整组内容时，要在指针或视口中心为所有画面预留空间。
    const footprint = (item: CanvasItem): BoardBox => {
      if (isDuplicate) {
        return { x: item.x, y: item.y, width: 1, height: 1 }
      }
      return displayBounds(item, item)
    }
    const { offsetX, offsetY } = pasteOffset({
      entries: entries.map(footprint),
      existing: items.value.map(footprint),
      dx,
      dy,
    })
    const z = nextZ()
    const copies = entries.map((item, index) => ({
      ...item,
      id: crypto.randomUUID(),
      x: item.x + offsetX,
      y: item.y + offsetY,
      z: Math.min(z + index, 100000),
    }))
    const planIds = new Map(entries.map((item, index) => [item.id, copies[index].id]))
    for (const copy of copies) {
      if (copy.kind === 'review') {
        copy.review = {}
      }
      if (copy.kind === 'blocking' || copy.kind === 'camera' || 'recipe' in copy) {
        const link = copy.kind === 'blocking' ? copy.previous : copy.blocking
        if (link && 'sourceCardId' in link) {
          const newSource = planIds.get(link.sourceCardId)
          let next: BlockingLink = link
          if (newSource) {
            next = { ...link, sourceCardId: newSource }
          } else if (
            copy.blockingSnapshot &&
            project.value &&
            !resolveBlocking(project.value, link)
          ) {
            next = { snapshot: copy.blockingSnapshot, sceneGuide: link.sceneGuide }
          }
          if (copy.kind === 'blocking') {
            copy.previous = next
          } else {
            copy.blocking = next
          }
        }
      }
      delete copy.blockingSnapshot
    }
    const elements = copies.filter((item) => item.kind !== 'page')
    if (exceedsEditLimit(elements.length)) {
      return
    }
    if (elements.length) {
      const operationResult = await commandService.execute({
        type: 'board.edit',
        boardId,
        actions: elements.map((item) => ({ type: 'board.item.add', item })),
      })
      if (!operationResult.success) {
        return
      }
    }
    for (const item of copies) {
      if (!item.pageSnapshot || !project.value) {
        continue
      }
      const source = structuredClone(toRaw(item.pageSnapshot))
      const current = toRaw(project.value)
      const pages = [...current.pages.filter((entry) => entry.id !== source.id), source]
      // 复用画页复制规则，让图层、批注和锚点的编号同时更新。
      const page = duplicateVariant({
        project: { ...current, pages },
        source,
        newPageId: crypto.randomUUID(),
        name: source.name.slice(0, 195) + ' 副本',
      })
      delete page.variantGroupId
      delete page.adopted
      for (const panel of page.layers) {
        const shot = panel.storyboardShot
        if (!shot) {
          continue
        }
        const cameraId = planIds.get(shot.cameraId) ?? shot.cameraId
        panel.storyboardShot = items.value.some((c) => c.kind === 'camera' && c.id === cameraId)
          ? { ...shot, cameraId }
          : null
      }
      const { id, x, y, width, height, z, title } = item
      const operationResult = await commandService.execute({
        type: 'page.add',
        draftOf: draftTarget(source.id),
        page,
        boardPlacement: { boardId, id, x, y, width, height, z, title },
      })
      if (!operationResult.success) {
        break
      }
    }
    const placed = new Set(items.value.map((item) => item.id))
    const ids = copies.map((item) => item.id).filter((id) => placed.has(id))
    if (ids.length) {
      setSelection(ids)
    }
  }

  const importImages = async (
    point = insertionPoint(),
    source?: File[] | { techniqueId: string },
  ): Promise<void> => {
    const previous = new Set(items.value.map((item) => item.id))
    const x = limitCoordinate(point[0])
    const y = limitCoordinate(point[1])
    await commandService.run(async () => {
      if (source && !Array.isArray(source)) {
        const projectId = project.value?.id
        if (!projectId) return
        editorSession.applyReply(
          await window.chiyo.importBoardTechnique({
            projectId,
            techniqueId: source.techniqueId,
            x,
            y,
            boardId,
          }),
        )
      } else if (source?.length) {
        editorSession.applyReply(
          await window.chiyo.importBoardFiles({ files: source, x, y, boardId }),
        )
      } else {
        editorSession.applyReply(await window.chiyo.importBoardImage(x, y, boardId))
      }
      const added = items.value.find((item) => !previous.has(item.id))
      if (added) {
        setSelection([added.id])
      }
    })
  }

  const placeElement = async (
    kind: Exclude<PlacementKind, 'group' | 'portal'>,
    point: Point,
    assetId?: string,
  ): Promise<void> => {
    if (kind === 'text') {
      await addText(point)
    } else if (kind === 'note') {
      const source = [...items.value].reverse().find((item) => {
        const { x, y, width, height } = displayBounds(item)
        return point[0] >= x && point[0] <= x + width && point[1] >= y && point[1] <= y + height
      })
      if (source && (source.kind === 'page' || ('recipe' in source && source.targetPanel))) {
        await addNote(source)
      } else {
        await addNote(undefined, point)
      }
    } else if (kind === 'review') {
      await addReview(undefined, point)
    } else if (kind === 'blocking') {
      await addBlocking(point)
    } else if (kind === 'camera') {
      await addCamera(point)
    } else if (kind === 'storyboard') {
      await addStoryboard(point)
    } else if (kind === 'composition') {
      await addComposition({ point, asset: undefined, isFocusRequested: false })
    } else if (kind === 'gpt-image') {
      await addGpt(point)
    } else if (kind === 'nai-v5') {
      await addV5(point)
    } else if (assetId) {
      await addAsset(assetId, point)
    } else {
      await addEmptyImage(point)
    }
  }

  const addGpt = async (point?: Point, source?: CanvasItem, libraryAssetId?: string) => {
    const assetId = source ? outputAsset(source) : libraryAssetId
    const position = point ?? (source ? beside(source) : insertionPoint())
    const settings = await window.chiyo.aiSettingsGet()
    const card: GptImageCard = {
      id: crypto.randomUUID(),
      kind: 'gpt-image',
      blocking:
        source?.kind === 'blocking' || source?.kind === 'camera'
          ? { sourceCardId: source.id }
          : undefined,
      title: 'GPT 生图',
      x: limitCoordinate(position[0]),
      y: limitCoordinate(position[1]),
      ...nodeSize,
      z: nextZ(),
      status: 'idle',
      runAssetIds: [],
      recipe: gptImageRecipeSchema.parse({
        model: settings.gptImageModel,
        size: source?.kind === 'camera' ? cameraOutput(source.lens.ratio).gpt : undefined,
        references: assetId
          ? [
              {
                assetId,
                viewId: source?.kind === 'image' ? source.viewId : undefined,
                sourceCardId: source?.id,
              },
            ]
          : [],
      }),
    }
    await commandService.execute({ type: 'board.item.add', boardId, item: card })
    if (items.value.some((item) => item.id === card.id)) {
      setSelection([card.id])
      if (source && (card.blocking || card.recipe.references[0])) {
        camera.focusBox({
          bounds: enclosingBox([displayBounds(source), card])!,
          topInset: 0,
          maximumZoom: zoom.value,
        })
      }
    }
  }
  const beside = (source: CanvasItem, size = nodeSize, point?: Point): Point => {
    const bounds = displayBounds(source)
    const x = bounds.x + bounds.width + 100
    if (source.kind !== 'blocking' && source.kind !== 'camera') {
      return [x, bounds.y]
    }
    // 一个平面站位常对应多个镜头。连续添加节点时保留标题和两侧端口的操作空间。
    const occupied = items.value.map((item) => {
      const box = displayBounds(item)
      return { x: box.x - 72, y: box.y - 44, width: box.width + 144, height: box.height + 88 }
    })
    const { offsetX, offsetY } = pasteOffset({
      entries: [{ x: 0, y: 0, ...size }],
      existing: occupied,
      dx: point?.[0] ?? x,
      dy: point?.[1] ?? bounds.y,
    })
    return [offsetX, offsetY]
  }

  const addV5 = async (
    point?: Point,
    source?: CanvasItem,
    libraryAssetId?: string,
  ): Promise<void> => {
    const assetId = source ? outputAsset(source) : libraryAssetId
    const insertion = point ?? insertionPoint()
    const asset = assetId ? assetById(assetId) : undefined
    let image = source
    const hasImage = !source && !!asset
    if (!image && asset) {
      image = {
        id: crypto.randomUUID(),
        kind: 'image',
        assetId: asset.id,
        title: asset.name,
        x: limitCoordinate(insertion[0]),
        y: limitCoordinate(insertion[1]),
        ...imageSize(asset),
        z: nextZ(),
      }
    }
    const position = image && (!point || hasImage) ? beside(image) : insertion
    const card: NaiV5Card = {
      id: crypto.randomUUID(),
      kind: 'nai-v5',
      title: 'V5 生图',
      blocking:
        source?.kind === 'blocking' || source?.kind === 'camera'
          ? { sourceCardId: source.id }
          : undefined,
      x: limitCoordinate(position[0]),
      y: limitCoordinate(position[1]),
      ...nodeSize,
      z: Math.min(100000, nextZ() + Number(hasImage)),
      recipe: naiV5RecipeSchema.parse({
        ...(source?.kind === 'camera' ? cameraOutput(source.lens.ratio).resolution : {}),
        prompt: '',
        references: asset
          ? [
              {
                ...defaultReference(asset, image?.kind === 'image' ? image.viewId : undefined),
                sourceCardId: image?.id,
              },
            ]
          : [],
      }),
      runAssetIds: [],
      status: 'idle',
    }
    const nodes = hasImage && image ? [image, card] : [card]
    await commandService.execute({
      type: 'board.edit',
      boardId,
      actions: nodes.map((item) => ({ type: 'board.item.add', item })),
    })
    if (items.value.some((item) => item.id === card.id)) {
      setSelection([card.id])
      if (image && (card.blocking || card.recipe.references[0])) {
        const preview = camera.projectBounds(card)
        const view = visibleSize()
        if (
          view &&
          (preview.x + preview.width > view.left + view.width ||
            preview.x < view.left ||
            (card.blocking && (preview.y < 28 || preview.y + preview.height > view.height)))
        ) {
          camera.focusBox({
            bounds: enclosingBox([displayBounds(image), card])!,
            topInset: 0,
            maximumZoom: zoom.value,
          })
        }
      }
    }
  }

  const pendingPanels = (item: CanvasItem) => {
    const current = project.value
    if (!current || item.kind !== 'page' || item.locked) return []
    const page = current.pages.find((p) => p.id === item.pageId)
    return page ? emptyShotPanels(current, page) : []
  }
  const preparePanelShots = async (item: CanvasItem) => {
    const current = project.value
    if (!current || state.value?.busy) return
    const panels = pendingPanels(item)
    if (!panels.length || exceedsEditLimit(panels.length)) return
    if (panels.length + items.value.length > 300) {
      editorFeedback.notify('当前画布空间不足，请先清理一些节点')
      return
    }
    const shots = planPanelShots({ project: current, boardId, itemId: item.id, panels })
    if (!shots.length) return
    const operationResult = await commandService.execute(
      {
        type: 'board.edit',
        boardId,
        actions: shots.map((shot) => ({ type: 'board.item.add', item: shot })),
      },
      current.revision,
    )
    if (!operationResult.success || !items.value.some((i) => i.id === shots[0].id)) return
    setSelection(shots.map((s) => s.id))
    const bounds = enclosingBox([displayBounds(item), ...shots])
    if (bounds) {
      camera.focusBox({ bounds, topInset: 56, maximumZoom: 1 })
    }
    editorFeedback.notifyUndo('已为 ' + shots.length + ' 个画格创建 V5 节点，尚未生成图片')
  }

  const continueShot = async ({
    source,
    isPositionPreserved = false,
  }: {
    source: NaiV5Card
    isPositionPreserved?: boolean
  }) => {
    const row = displayBounds(source)
    const isRtl = (project.value?.binding ?? defaultBinding).direction === 'rtl'
    const start = {
      x: limitCoordinate(isRtl ? row.x - nodeSize.width - 88 : row.x + row.width + 88),
      y: row.y,
      ...nodeSize,
    }
    const occupied = [
      ...items.value.map((item) => displayBounds(item)),
      ...(board.value?.groups ?? []),
    ]
    const { offsetX, offsetY } = pasteOffset({ entries: [start], existing: occupied, dx: 0, dy: 0 })
    const card: NaiV5Card = {
      id: crypto.randomUUID(),
      kind: 'nai-v5',
      title: '下一格',
      x: limitCoordinate(start.x + offsetX),
      y: limitCoordinate(start.y + offsetY),
      ...nodeSize,
      z: nextZ(),
      status: 'idle',
      runAssetIds: [],
      recipe: nextShotRecipe({ source: source.recipe, isPositionPreserved: isPositionPreserved }),
      blocking: isPositionPreserved ? source.blocking : undefined,
    }
    await commandService.execute({ type: 'board.item.add', boardId, item: card })
    const created = items.value.find((item) => item.id === card.id)
    if (!created) return
    setSelection([created.id])
    const box = camera.projectBounds(created)
    const view = visibleSize()
    if (
      view &&
      (box.x < view.left ||
        box.x + box.width > view.left + view.width ||
        box.y < 0 ||
        box.y + box.height > view.height)
    ) {
      camera.focusBox({
        bounds: displayBounds(created),
        topInset: 0,
        maximumZoom: Math.max(zoom.value, 0.65),
      })
    }
    await openItem({ item: created, isFocusRequested: false })
  }

  const reorder = async ({ isFront }: { isFront: boolean }) => {
    const selected = new Set(selectedItems.value.map((item) => item.id))
    const rest = items.value.filter((item) => !selected.has(item.id))
    const ordered = isFront ? [...rest, ...selectedItems.value] : [...selectedItems.value, ...rest]
    const updates = ordered.flatMap((item, index) =>
      item.z === index + 1
        ? []
        : [{ type: 'board.item.update' as const, id: item.id, patch: { z: index + 1 } }],
    )
    for (let index = 0; index < updates.length; index += 30) {
      const operationResult = await commandService.execute({
        type: 'board.edit',
        boardId,
        actions: updates.slice(index, index + 30),
      })
      if (!operationResult.success) {
        break
      }
    }
  }

  const addStoryboard = async (point = insertionPoint(), source?: Page) => {
    if (!project.value || state.value?.busy) return
    const page = newStoryboardPage(source)
    const id = crypto.randomUUID()
    await commandService.execute({
      type: 'page.add',
      draftOf: 'standalone',
      activate: false,
      page,
      boardPlacement: {
        boardId,
        id,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...compositionSize(page.width, page.height),
        z: nextZ(),
      },
    })
    const item = items.value.find((c) => c.id === id)
    if (!item) return
    selection.selectElement(id)
    camera.focusBox({ bounds: displayBounds(item), topInset: 68, maximumZoom: 1.25 })
    editorFeedback.notifyUndo(
      page.layers.length
        ? '已复制格框。将 3D 镜头的输出端拖到画格上。'
        : '双击分镜稿绘制画格，再从 3D 镜头连线到格内。',
    )
  }

  const addComposition = async ({
    point = insertionPoint(),
    asset,
    isFocusRequested = true,
  }: { point?: Point; asset?: Asset; isFocusRequested?: boolean } = {}): Promise<void> => {
    if (!project.value) {
      return
    }
    const first = !asset && !boardId ? initialSheet(project.value) : undefined
    const id = first?.id ?? crypto.randomUUID()
    const width = Math.max(
      256,
      Math.min(6000, asset?.width ?? first?.width ?? defaultCompositionSize.width),
    )
    const height = Math.max(
      256,
      Math.min(6000, asset?.height ?? first?.height ?? defaultCompositionSize.height),
    )
    const scale = Math.min(width / (asset?.width ?? width), height / (asset?.height ?? height))
    const itemId = crypto.randomUUID()
    const imageWidth = Math.round((asset?.width ?? width) * scale)
    const imageHeight = Math.round((asset?.height ?? height) * scale)
    await commandService.execute({
      type: 'page.add',
      ...(first
        ? { pageBoards: true, anchor: { side: 'use-blank' as const, id } }
        : { draftOf: draftTarget() }),
      boardPlacement: {
        id: itemId,
        boardId,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...compositionSize(width, height),
        z: nextZ(),
      },
      page: first ?? {
        id,
        name: asset ? `${asset.name.slice(0, 190)} · 构图` : '未命名构图',
        width,
        height,
        dpi: 300,
        margin: 0,
        printRenderer: 'software-v1',
        ...(asset
          ? {
              approvedDraft: {
                assetId: asset.id,
                sha256: asset.sha256,
                confirmedAt: new Date().toISOString(),
              },
            }
          : {}),
        layers: asset
          ? [
              makeLayer('image', {
                name: asset.name,
                assetId: asset.id,
                locked: true,
                x: Math.round((width - imageWidth) / 2),
                y: Math.round((height - imageHeight) / 2),
                width: imageWidth,
                height: imageHeight,
                strokeWidth: 0,
              }),
            ]
          : [],
      },
    })
    const item = items.value.find((entry) => entry.id === itemId)
    if (item && isFocusRequested) {
      await openItem({ item: item, isFocusRequested: true })
    } else if (item) {
      selection.selectElement(item.id)
    }
  }

  const editImage = (item: Extract<CanvasItem, { kind: 'image' }>): Promise<void> | undefined => {
    const asset = assetById(item.assetId)
    if (asset) {
      return addComposition({ point: [item.x + displayBounds(item).width + 22, item.y], asset })
    }
    return undefined
  }

  const saveAsReference = (item: Extract<CanvasItem, { kind: 'image' }>): void => {
    if (!item.assetId) {
      return
    }
    void commandService.execute({
      type: 'asset.update',
      id: item.assetId,
      patch: { libraryRole: 'reference' },
    })
  }

  const removeItem = (item: CanvasItem): void => {
    removeItems([item.id])
  }

  const removeItems = async (ids: string[]) => {
    const { removable, skipped } = boardRemovalPlan(items.value, ids)
    const skipMessage = `已跳过 ${skipped} 个锁定元素`
    if (!removable.length) {
      if (skipped) {
        editorFeedback.notify(ids.length === 1 ? '请先解锁画布元素' : skipMessage)
      }
      return
    }
    if (exceedsEditLimit(removable.length)) {
      return
    }
    const operationResult = await commandService.execute({
      type: 'board.edit',
      boardId,
      actions: removable.map(({ id }) => ({ type: 'board.item.remove', id })),
    })
    if (operationResult.success) {
      const deleted =
        removable.length === 1 && removable[0].kind === 'page'
          ? '构图已移出当前画布'
          : `已删除 ${removable.length} 个画布元素`
      editorFeedback.notifyUndo(skipped ? deleted + '，' + skipMessage : deleted)
    }
  }

  const updateSelection = (
    build: (
      entries: CanvasItem[],
    ) => { id: string; patch: { x?: number; y?: number; locked?: boolean } }[],
  ) => {
    const projectId = project.value?.id
    const ids = new Set(selection.selectedIds.value)
    return commandService.execute(() => {
      if (project.value?.id !== projectId || state.value?.busy) {
        return
      }
      const updates = build(items.value.filter((item) => ids.has(item.id)))
      if (!updates.length || exceedsEditLimit(updates.length)) {
        return
      }
      return {
        type: 'board.edit',
        boardId,
        actions: updates.map(({ id, patch }) => ({ type: 'board.item.update', id, patch })),
      }
    })
  }

  const arrange = (axis: LayoutAxis, mode: LayoutMode) => {
    return updateSelection((entries) =>
      selectionLayout(
        entries.map((item) => ({ ...displayBounds(item), id: item.id, locked: item.locked })),
        axis,
        mode,
      ),
    )
  }

  const nudge = (dx: number, dy: number) => {
    return updateSelection((entries) => {
      const movable = entries.filter((item) => !item.locked)
      if (!movable.length) {
        return []
      }
      const { offsetX, offsetY } = constrainMove(movable, dx, dy)
      if (!offsetX && !offsetY) {
        return []
      }
      return movable.map(({ id, x, y }) => ({ id, patch: { x: x + offsetX, y: y + offsetY } }))
    })
  }

  const setLocked = ({ isLocked }: { isLocked: boolean }) => {
    return updateSelection((entries) =>
      entries
        .filter((item) => !!item.locked !== isLocked)
        .map(({ id }) => ({ id, patch: { locked: isLocked } })),
    )
  }

  const toggleLock = (item: CanvasItem) => {
    return commandService.execute({
      type: 'board.item.update',
      boardId,
      id: item.id,
      patch: { locked: !item.locked },
    })
  }

  return {
    addEmptyImage,
    addBlocking,
    addStage,
    addCamera,
    continueBlocking,
    fillImage,
    fillFromAsset,
    addAsset,
    addV5,
    pendingPanels,
    preparePanelShots,
    continueShot,
    addGpt,
    reorder,
    addComposition,
    addStoryboard,
    addText,
    addNote,
    addReview,
    placeElement,
    importImages,
    copyItems,
    pasteItems,
    duplicateItems,
    hasClipboard: () => !!clipboard.length,
    toggleLock,
    arrange,
    nudge,
    setLocked,
    removeItems,
    removeItem,
    saveAsReference,
    editImage,
  }
}
