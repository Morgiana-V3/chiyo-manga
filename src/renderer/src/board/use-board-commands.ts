import { makeLayer, type Asset, type Page } from '../../../shared/model'
import { execute, state, error, run, notice } from '../editor'
import {
  compositionSize,
  imageSize,
  limitCoordinate,
  pasteOffset,
  enclosingBox,
  type BoardBox,
} from './geometry'
import {
  defaultCompositionSize,
  textSize,
  type CanvasItem,
  type BoardItems,
  type Point,
  type PlacementKind,
} from './board-items'
import type { BoardSelection } from './use-board-selection'
import type { BoardCamera } from './use-board-camera'
type ClipboardItem = Exclude<CanvasItem, { kind: 'page' }>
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
    return entries.filter((item): item is ClipboardItem => item.kind !== 'page')
  }

  function copyItems(): void {
    clipboard = clipboardItems().map((item) => ({ ...item }))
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
      if (item.kind === 'text') {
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

  function duplicateItems(entries = selectedItems.value): Promise<void> {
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
    await execute({
      type: 'board.edit',
      boardId,
      actions: copies.map((item) => ({ type: 'board.item.add', item })),
    })
    const placed = new Set(items.value.map((item) => item.id))
    const ids = copies.map((item) => item.id).filter((id) => placed.has(id))
    if (ids.length) {
      setSelection(ids)
    }
  }

  async function importImages(point = insertionPoint(), files?: File[]): Promise<void> {
    const previous = new Set(items.value.map((item) => item.id))
    const x = limitCoordinate(point[0])
    const y = limitCoordinate(point[1])
    await run(async () => {
      if (files?.length) {
        state.value = await window.chiyo.importBoardFiles(files, x, y, boardId)
      } else {
        state.value = await window.chiyo.importBoardImage(x, y, boardId)
      }
      const added = items.value.find((item) => !previous.has(item.id))
      if (added) {
        setSelection([added.id])
      }
    })
  }

  async function placeElement(kind: PlacementKind, point: Point, assetId?: string): Promise<void> {
    if (kind === 'text') {
      await addText(point)
    } else if (kind === 'composition') {
      await addComposition(point, undefined, false)
    } else if (assetId) {
      await addAsset(assetId, point)
    } else {
      await importImages(point)
    }
  }

  async function addPageItem(page: Page, point: Point): Promise<void> {
    const id = crypto.randomUUID()
    await execute({
      type: 'board.item.add',
      boardId,
      item: {
        id,
        kind: 'page',
        pageId: page.id,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...compositionSize(page.width, page.height),
        z: nextZ(),
      },
    })
    if (items.value.some((item) => item.id === id)) {
      setSelection([id])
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
    const id = crypto.randomUUID()
    const width = Math.max(256, Math.min(6000, asset?.width ?? defaultCompositionSize.width))
    const height = Math.max(256, Math.min(6000, asset?.height ?? defaultCompositionSize.height))
    const scale = Math.min(width / (asset?.width ?? width), height / (asset?.height ?? height))
    const itemId = crypto.randomUUID()
    const imageWidth = Math.round((asset?.width ?? width) * scale)
    const imageHeight = Math.round((asset?.height ?? height) * scale)
    await execute({
      type: 'page.add',
      boardPlacement: {
        id: itemId,
        boardId,
        x: limitCoordinate(point[0]),
        y: limitCoordinate(point[1]),
        ...compositionSize(width, height),
        z: nextZ(),
      },
      page: {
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
    if (items.value.some((item) => item.id === itemId)) {
      const item = items.value.find((item) => item.id === itemId)
      if (item) {
        await openItem(item, focus)
      }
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
    void execute({
      type: 'asset.update',
      id: item.assetId,
      patch: { libraryRole: 'reference' },
    })
  }

  function removeItem(item: CanvasItem): void {
    removeItems([item.id])
  }

  function removeItems(ids: string[]): void {
    if (ids.length) {
      void execute({
        type: 'board.edit',
        boardId,
        actions: ids.map((id) => ({ type: 'board.item.remove', id })),
      })
    }
  }

  return {
    addAsset,
    addPageItem,
    addComposition,
    addText,
    placeElement,
    importImages,
    copyItems,
    pasteItems,
    duplicateItems,
    clipboardItems,
    hasClipboard: () => !!clipboard.length,
    removeItems,
    removeItem,
    saveAsReference,
    editImage,
  }
}
