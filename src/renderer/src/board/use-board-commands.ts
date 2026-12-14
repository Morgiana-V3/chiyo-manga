import { emptyShotPanels, planPanelShots } from './panel-shots'
import { selectionLayout, type LayoutAxis, type LayoutMode } from './selection-layout'
import { toRaw } from 'vue'
import { defaultBinding } from '../../../shared/book-spreads'
import { duplicateVariant } from '../../../shared/page-variants'
import { boardSlot, initialSheet, pageSlot } from '../../../shared/page-workspaces'
import {
  boardImageFillPatch,
  boardRemovalPlan,
  gptImageRecipeSchema,
  type GptImageCard,
  naiV5RecipeSchema,
  nextShotRecipe,
  type NaiV5Card,
} from '../../../shared/board'
import { nodeSize, defaultReference, outputAsset } from './nai-v5'
import { makeLayer, maxPageVersions, type Asset, type Page } from '../../../shared/model'
import { execute, state, error, run, notice, notifyUndo, duplicatePageVariant } from '../editor'
import {
  compositionSize,
  constrainMove,
  imageSize,
  limitCoordinate,
  pasteOffset,
  enclosingBox,
  type BoardBox,
} from './geometry'
import {
  defaultCompositionSize,
  emptyImageSize,
  textSize,
  type CanvasItem,
  type BoardItems,
  type Point,
  type PlacementKind,
} from './board-items'
import type { BoardSelection } from './use-board-selection'
import type { BoardCamera } from './use-board-camera'
export function exceedsEditLimit(count: number) {
  if (count > 120) {
    notice.value = '单次编辑最多可修改 120 个画布元素，请缩小选区'
    return true
  }
  return false
}

type ClipboardItem = CanvasItem & { pageSnapshot?: Page }
export function useBoardCommands(
  model: BoardItems,
  selection: BoardSelection,
  camera: BoardCamera,
  displayBounds: (item: CanvasItem, bounds?: BoardBox) => BoardBox,
  openItem: (item: CanvasItem, focus: boolean) => Promise<void>,
  beginText: (item: Extract<CanvasItem, { kind: 'text' }>) => void,
) {
  const { items, board, boardId, project, nextZ, assetById } = model
  const { selectedItems, setSelection } = selection
  const { pan, zoom, visibleSize } = camera
  function draftTarget(preferred?: string) {
    const book = project.value
    if (!book) return 'standalone'
    return (
      (preferred && pageSlot(book, preferred)?.id) ||
      boardSlot(book, board.value)?.id ||
      'standalone'
    )
  }
  let clipboard: ClipboardItem[] = []
  function insertionPoint(): Point {
    const view = visibleSize() ?? { left: 0, width: 400, height: 400 }
    const nudge = ((items.value.length % 6) * 26) / zoom.value
    return [
      limitCoordinate((view.left + view.width * 0.14 - pan.value.x) / zoom.value + nudge),
      limitCoordinate((view.height * 0.16 - pan.value.y) / zoom.value + nudge),
    ]
  }

  async function addAsset(
    assetId: string,
    point = insertionPoint(),
    viewId?: string,
  ): Promise<void> {
    const asset = assetById(assetId)
    if (!asset) {
      error.value = '找不到这张素材'
      return
    }
    const crop = asset.referenceViews?.find((view) => view.id === viewId)
    const id = crypto.randomUUID()
    await execute({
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

  async function addEmptyImage(point = insertionPoint()) {
    const id = crypto.randomUUID()
    await execute({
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

  async function fillImage(id: string, file?: File) {
    await run(async () => {
      state.value = await window.chiyo.fillBoardImage(id, boardId, file)
    })
  }

  async function fillFromAsset(id: string, assetId: string) {
    const item = items.value.find((entry) => entry.id === id)
    const asset = assetById(assetId)
    if (item?.kind !== 'image' || item.assetId || !asset) {
      return
    }
    await execute({
      type: 'board.item.update',
      boardId,
      id,
      patch: boardImageFillPatch(item, asset),
    })
    if (!error.value) {
      setSelection([id])
    }
  }

  async function addText(point = insertionPoint()): Promise<void> {
    const id = crypto.randomUUID()
    await execute({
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

  function clipboardItems(entries = selectedItems.value): ClipboardItem[] {
    return entries.map((item) => {
      const page = item.kind === 'page' ? model.pageById(item.pageId) : undefined
      return { ...item, pageSnapshot: page ? structuredClone(toRaw(page)) : undefined }
    })
  }

  function copyItems(): void {
    clipboard = clipboardItems()
  }

  function viewportCenter(): Point {
    const view = visibleSize()
    if (!view) {
      return insertionPoint()
    }
    return [
      (view.left + view.width / 2 - pan.value.x) / zoom.value,
      (view.height / 2 - pan.value.y) / zoom.value,
    ]
  }

  async function pasteItems(point?: Point): Promise<void> {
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
      await insertCopies(
        available,
        x - bounds.x - (point ? 0 : bounds.width / 2),
        y - bounds.y - (point ? 0 : bounds.height / 2),
      )
    }
  }

  async function duplicateItems(entries = selectedItems.value): Promise<void> {
    const source = entries[0]
    if (entries.length === 1 && source.kind === 'page') {
      const id = await duplicatePageVariant(source.pageId, source.id)
      const card = id && items.value.find((i) => i.kind === 'page' && i.pageId === id)
      if (card) {
        setSelection([card.id])
        camera.focusBox(enclosingBox([displayBounds(source), displayBounds(card)])!, 56, 1.35)
        notifyUndo('已保留原版，新方案暂不计入书稿')
      }
      return
    }
    return insertCopies(clipboardItems(entries), 28, 28, true)
  }

  async function insertCopies(
    entries: ClipboardItem[],
    dx: number,
    dy: number,
    duplicate = false,
  ): Promise<void> {
    if (!entries.length || state.value?.busy) {
      return
    }
    const pageCount = entries.filter((entry) => entry.kind === 'page').length
    if ((project.value?.pages.length ?? 0) + pageCount > maxPageVersions) {
      notice.value = '工程最多保留 300 个页面版本'
      return
    }
    if ((board.value?.items.length ?? 0) + entries.length > 300) {
      notice.value = '画布最多可容纳 300 项'
      return
    }
    // Duplicates are deliberately staggered over the originals. Pasted groups need
    // room for their full displayed artwork at the pointer or viewport center.
    function footprint(item: CanvasItem): BoardBox {
      if (duplicate) {
        return { x: item.x, y: item.y, width: 1, height: 1 }
      }
      return displayBounds(item, item)
    }
    const { offsetX, offsetY } = pasteOffset(
      entries.map(footprint),
      items.value.map(footprint),
      dx,
      dy,
    )
    const z = nextZ()
    const copies = entries.map((item, index) => ({
      ...item,
      id: crypto.randomUUID(),
      x: item.x + offsetX,
      y: item.y + offsetY,
      z: Math.min(z + index, 100000),
    }))
    const elements = copies.filter((item) => item.kind !== 'page')
    if (exceedsEditLimit(elements.length)) {
      return
    }
    if (elements.length) {
      await execute({
        type: 'board.edit',
        boardId,
        actions: elements.map((item) => ({ type: 'board.item.add', item })),
      })
      if (error.value) {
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
      // Reuse the page cloner to remap layer, annotation, and anchor IDs.
      const page = duplicateVariant(
        { ...current, pages },
        source,
        crypto.randomUUID(),
        source.name.slice(0, 195) + ' 副本',
      )
      delete page.variantGroupId
      delete page.adopted
      const { id, x, y, width, height, z, title } = item
      await execute({
        type: 'page.add',
        draftOf: draftTarget(source.id),
        page,
        boardPlacement: { boardId, id, x, y, width, height, z, title },
      })
      if (error.value) {
        break
      }
    }
    const placed = new Set(items.value.map((item) => item.id))
    const ids = copies.map((item) => item.id).filter((id) => placed.has(id))
    if (ids.length) {
      setSelection(ids)
    }
  }

  async function importImages(
    point = insertionPoint(),
    source?: File[] | { techniqueId: string },
  ): Promise<void> {
    const previous = new Set(items.value.map((item) => item.id))
    const x = limitCoordinate(point[0])
    const y = limitCoordinate(point[1])
    await run(async () => {
      if (source && !Array.isArray(source)) {
        const projectId = project.value?.id
        if (!projectId) return
        state.value = await window.chiyo.importBoardTechnique(
          projectId,
          source.techniqueId,
          x,
          y,
          boardId,
        )
      } else if (source?.length) {
        state.value = await window.chiyo.importBoardFiles(source, x, y, boardId)
      } else {
        state.value = await window.chiyo.importBoardImage(x, y, boardId)
      }
      const added = items.value.find((item) => !previous.has(item.id))
      if (added) {
        setSelection([added.id])
      }
    })
  }

  async function placeElement(
    kind: Exclude<PlacementKind, 'group' | 'portal'>,
    point: Point,
    assetId?: string,
  ): Promise<void> {
    if (kind === 'text') {
      await addText(point)
    } else if (kind === 'composition') {
      await addComposition(point, undefined, false)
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

  async function addGpt(point?: Point, source?: CanvasItem, libraryAssetId?: string) {
    const assetId = source ? outputAsset(source) : libraryAssetId
    const position = point ?? (source ? beside(source) : insertionPoint())
    const settings = await window.chiyo.aiSettingsGet()
    const card: GptImageCard = {
      id: crypto.randomUUID(),
      kind: 'gpt-image',
      title: 'GPT 生图',
      x: limitCoordinate(position[0]),
      y: limitCoordinate(position[1]),
      ...nodeSize,
      z: nextZ(),
      status: 'idle',
      runAssetIds: [],
      recipe: gptImageRecipeSchema.parse({
        model: settings.gptImageModel,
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
    await execute({ type: 'board.item.add', boardId, item: card })
    if (items.value.some((item) => item.id === card.id)) {
      setSelection([card.id])
      if (source && card.recipe.references[0]) {
        camera.focusBox(enclosingBox([displayBounds(source), card])!, 0, zoom.value)
      }
    }
  }
  function beside(source: CanvasItem): Point {
    const bounds = displayBounds(source)
    return [bounds.x + bounds.width + 100, bounds.y]
  }

  async function addV5(point?: Point, source?: CanvasItem, libraryAssetId?: string): Promise<void> {
    const assetId = source ? outputAsset(source) : libraryAssetId
    const insertion = point ?? insertionPoint()
    const asset = assetId ? assetById(assetId) : undefined
    let image = source
    const includeImage = !source && !!asset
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
    const position = image && (!point || includeImage) ? beside(image) : insertion
    const card: NaiV5Card = {
      id: crypto.randomUUID(),
      kind: 'nai-v5',
      title: 'V5 生图',
      x: limitCoordinate(position[0]),
      y: limitCoordinate(position[1]),
      ...nodeSize,
      z: Math.min(100000, nextZ() + Number(includeImage)),
      recipe: naiV5RecipeSchema.parse({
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
    const nodes = includeImage && image ? [image, card] : [card]
    await execute({
      type: 'board.edit',
      boardId,
      actions: nodes.map((item) => ({ type: 'board.item.add', item })),
    })
    if (items.value.some((item) => item.id === card.id)) {
      setSelection([card.id])
      if (image && card.recipe.references[0]) {
        const preview = camera.projectBounds(card)
        const view = visibleSize()
        if (view && (preview.x + preview.width > view.left + view.width || preview.x < view.left)) {
          camera.focusBox(enclosingBox([displayBounds(image), card])!, 0, zoom.value)
        }
      }
    }
  }

  function pendingPanels(item: CanvasItem) {
    const current = project.value
    if (!current || item.kind !== 'page' || item.locked) return []
    const page = current.pages.find((p) => p.id === item.pageId)
    return page ? emptyShotPanels(current, page) : []
  }
  async function preparePanelShots(item: CanvasItem) {
    const current = project.value
    if (!current || state.value?.busy) return
    const panels = pendingPanels(item)
    if (!panels.length || exceedsEditLimit(panels.length)) return
    if (panels.length + items.value.length > 300) {
      notice.value = '当前画布空间不足，请先清理一些节点'
      return
    }
    const shots = planPanelShots(current, boardId, item.id, panels)
    if (!shots.length) return
    await execute(
      {
        type: 'board.edit',
        boardId,
        actions: shots.map((shot) => ({ type: 'board.item.add', item: shot })),
      },
      current.revision,
    )
    if (error.value || !items.value.some((i) => i.id === shots[0].id)) return
    setSelection(shots.map((s) => s.id))
    const bounds = enclosingBox([displayBounds(item), ...shots])
    if (bounds) camera.focusBox(bounds, 56, 1)
    notifyUndo('已为 ' + shots.length + ' 个画格创建 V5 节点，尚未生成图片')
  }

  async function continueShot(source: NaiV5Card, keepPositions = false) {
    const row = displayBounds(source)
    const rtl = (project.value?.binding ?? defaultBinding).direction === 'rtl'
    const start = {
      x: limitCoordinate(rtl ? row.x - nodeSize.width - 88 : row.x + row.width + 88),
      y: row.y,
      ...nodeSize,
    }
    const occupied = [
      ...items.value.map((item) => displayBounds(item)),
      ...(board.value?.groups ?? []),
    ]
    const { offsetX, offsetY } = pasteOffset([start], occupied, 0, 0)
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
      recipe: nextShotRecipe(source.recipe, keepPositions),
    }
    await execute({ type: 'board.item.add', boardId, item: card })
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
    )
      camera.focusBox(displayBounds(created), 0, Math.max(zoom.value, 0.65))
    await openItem(created, false)
  }

  async function reorder(front: boolean) {
    const selected = new Set(selectedItems.value.map((item) => item.id))
    const rest = items.value.filter((item) => !selected.has(item.id))
    const ordered = front ? [...rest, ...selectedItems.value] : [...selectedItems.value, ...rest]
    const updates = ordered.flatMap((item, index) =>
      item.z === index + 1
        ? []
        : [{ type: 'board.item.update' as const, id: item.id, patch: { z: index + 1 } }],
    )
    for (let index = 0; index < updates.length; index += 30) {
      await execute({ type: 'board.edit', boardId, actions: updates.slice(index, index + 30) })
      if (error.value) {
        break
      }
    }
  }

  async function addComposition(
    point = insertionPoint(),
    asset?: Asset,
    focus = true,
  ): Promise<void> {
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
    await execute({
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
    if (item && focus) {
      await openItem(item, true)
    } else if (item) {
      selection.selectElement(item.id)
    }
  }

  function editImage(item: Extract<CanvasItem, { kind: 'image' }>): Promise<void> | undefined {
    const asset = assetById(item.assetId)
    if (asset) {
      return addComposition([item.x + displayBounds(item).width + 22, item.y], asset)
    }
    return undefined
  }

  function saveAsReference(item: Extract<CanvasItem, { kind: 'image' }>): void {
    if (!item.assetId) {
      return
    }
    void execute({
      type: 'asset.update',
      id: item.assetId,
      patch: { libraryRole: 'reference' },
    })
  }

  function removeItem(item: CanvasItem): void {
    removeItems([item.id])
  }

  async function removeItems(ids: string[]) {
    const { removable, skipped } = boardRemovalPlan(items.value, ids)
    const skipMessage = `已跳过 ${skipped} 个锁定元素`
    if (!removable.length) {
      if (skipped) notice.value = ids.length === 1 ? '请先解锁画布元素' : skipMessage
      return
    }
    if (exceedsEditLimit(removable.length)) {
      return
    }
    await execute({
      type: 'board.edit',
      boardId,
      actions: removable.map(({ id }) => ({ type: 'board.item.remove', id })),
    })
    if (!error.value) {
      const deleted =
        removable.length === 1 && removable[0].kind === 'page'
          ? '构图已移出当前画布'
          : `已删除 ${removable.length} 个画布元素`
      notifyUndo(skipped ? deleted + '，' + skipMessage : deleted)
    }
  }

  function updateSelection(
    build: (
      entries: CanvasItem[],
    ) => { id: string; patch: { x?: number; y?: number; locked?: boolean } }[],
  ) {
    const projectId = project.value?.id
    const ids = new Set(selection.selectedIds.value)
    return execute(() => {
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

  function arrange(axis: LayoutAxis, mode: LayoutMode) {
    return updateSelection((entries) =>
      selectionLayout(
        entries.map((item) => ({ ...displayBounds(item), id: item.id, locked: item.locked })),
        axis,
        mode,
      ),
    )
  }

  function nudge(dx: number, dy: number) {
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

  function setLocked(locked: boolean) {
    return updateSelection((entries) =>
      entries
        .filter((item) => !!item.locked !== locked)
        .map(({ id }) => ({ id, patch: { locked } })),
    )
  }

  function toggleLock(item: CanvasItem) {
    return execute({
      type: 'board.item.update',
      boardId,
      id: item.id,
      patch: { locked: !item.locked },
    })
  }

  return {
    addEmptyImage,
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
    addText,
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
