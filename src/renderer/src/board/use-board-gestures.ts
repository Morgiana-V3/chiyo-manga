import { draggedPortalTarget, portalDragType } from './portal-options'
import { portalFrame, type PortalTarget } from '../../../shared/board-portals'
import { exceedsEditLimit } from './use-board-commands'
import { computed, onMounted, onBeforeUnmount, ref, type Ref } from 'vue'
import { techniqueImageDragType } from '../../../shared/technique-reference'
import { outputAsset } from '../../../shared/board'
import type { useCardTreeDrop } from './card-tree-drop'
import { state } from '../editor'
import { contextMenu } from '../context-menu'
import { useViewToggle } from './use-view-toggle'
import { useBoardGroups } from './use-board-groups'
import { defaultGroupSize } from './board-items'
import type { BoardGroup } from '../../../shared/board'
import type { BoardLayout } from './use-board-layout'
import type { BoardCamera } from './use-board-camera'
import type { BoardSelection } from './use-board-selection'
import type { BoardItems, CanvasItem, Point, Placement, PlacementKind } from './board-items'
import {
  constrainMove,
  snapMove,
  snapResize,
  edgePanSeconds,
  edgePanVelocity,
  intersects,
  marqueeBounds,
  type BoardBox as Bounds,
  type SnapGuide,
} from './geometry'
type PointerPosition = { clientX: number; clientY: number; altKey: boolean }
type DragGesture = {
  pointerId: number
  item: CanvasItem
  mode: 'move' | 'resize'
  screen: Point
  origin: Point
  starts: Map<string, Bounds>
  boxes: Bounds[]
  targets: Bounds[]
  assetId?: string
  moved: boolean
  extend: boolean
  activate: boolean
}

export function emptyImageTarget(target: EventTarget | null) {
  if (target instanceof Element) {
    return target.closest<HTMLElement>('[data-empty-image]')?.dataset.elementId
  }
}

export function inputTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    !!target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
  )
}

export function useBoardGestures(
  stage: Ref<HTMLElement | undefined>,
  model: BoardItems,
  layout: BoardLayout,
  camera: BoardCamera,
  selection: BoardSelection,
  placement: Ref<Placement | undefined>,
  actions: {
    placePortal: (point: Point, initial: PortalTarget) => void
    placeElement: (
      kind: Exclude<PlacementKind, 'group'>,
      point: Point,
      assetId?: string,
    ) => Promise<void>
    openItem: (item: CanvasItem, focus: boolean) => Promise<void>
    exportArea: (bounds: Bounds) => Promise<void>
    tree: ReturnType<typeof useCardTreeDrop>
    editingImage: (item: CanvasItem) => boolean
    hoverImage: (x?: number, y?: number) => void
    placeImage: (item: CanvasItem, x: number, y: number) => Promise<boolean>
    fillImage: (id: string, file: File) => Promise<void>
    importImages: (point: Point, source: File[] | { techniqueId: string }) => Promise<void>
  },
) {
  const { items, mediaRatio } = model
  const { preview, displayBounds, itemBounds } = layout
  const { zoom, pan, screenPoint, visibleSize, stopCameraMotion, persistCamera } = camera
  const { selectedIds, selectedSet, setSelection, selectElement } = selection
  const { placeElement, openItem, exportArea, importImages } = actions
  const panReady = ref(false)
  const grouping = useBoardGroups(stage, model, layout, selection, camera)
  const selectMode = useViewToggle('selectMode', false)
  const dropDepth = ref(0)
  const dropTargetId = ref<string>()
  const areaMode = ref(false)
  let dragFrame = 0
  let dragPointer: PointerPosition | undefined
  let edgePanned = false
  let lastEdgeTime: number | undefined
  type PanGesture = { kind: 'pan'; pointerId: number; screen: Point; pan: Point }
  type AreaGesture = {
    kind: 'area'
    pointerId: number
    screen: Point
    start: Point
    end: Point
    extend?: string[]
    createGroup: boolean
  }
  type GroupGesture = {
    kind: 'group'
    pointerId: number
    screen: Point
    origin: Point
    group: BoardGroup
    corner?: string
  }
  const active = ref<PanGesture | AreaGesture | GroupGesture | (DragGesture & { kind: 'item' })>()
  const groupDrag = computed(() => (active.value?.kind === 'group' ? active.value : undefined))
  const panning = computed(() => (active.value?.kind === 'pan' ? active.value : undefined))
  const drag = computed(() => (active.value?.kind === 'item' ? active.value : undefined))
  const area = computed(() => (active.value?.kind === 'area' ? active.value : undefined))
  const guides = ref<SnapGuide[]>([])
  const areaBounds = computed(() => area.value && marqueeBounds(area.value.start, area.value.end))

  function onStageDown(event: PointerEvent): void {
    const target = event.target as Element
    if (!event.isPrimary || active.value) {
      return
    }
    if (
      target.closest(
        '.board-element-tools, [data-canvas-control], .canvas-start, .board-text-editor, .board-title-input, .composition-controls, .group-title-input',
      )
    ) {
      return
    }
    const groupElement = target.closest<HTMLElement>('[data-board-group]')
    const blank = event.target === stage.value || !!groupElement
    if (event.button === 1 || (event.button === 0 && panReady.value)) {
      beginPan(event)
      return
    }
    if (event.button !== 0) {
      return
    }
    if (placement.value && placement.value.kind !== 'group' && !state.value?.busy) {
      event.preventDefault()
      event.stopPropagation()
      stopCameraMotion()
      const { kind, assetId } = placement.value
      const point = screenPoint(event.clientX, event.clientY)
      placement.value = undefined
      void placeElement(kind, point, assetId)
      return
    }
    if (target.closest('.board-composition-editor')) {
      return
    }
    const additive = event.shiftKey || event.ctrlKey || event.metaKey
    const drawGroup = placement.value?.kind === 'group'
    const createGroup =
      (drawGroup || (blank && event.altKey)) && !areaMode.value && !state.value?.busy
    if (groupElement && !areaMode.value && !createGroup && !additive && !state.value?.busy) {
      const group = grouping.groups.value.find((g) => g.id === groupElement.dataset.boardGroup)
      if (!group) return
      event.preventDefault()
      event.stopPropagation()
      stopCameraMotion()
      grouping.select(group.id)
      active.value = {
        kind: 'group',
        group,
        pointerId: event.pointerId,
        screen: [event.clientX, event.clientY],
        origin: screenPoint(event.clientX, event.clientY),
        corner: target.closest<HTMLElement>('[data-corner]')?.dataset.corner,
      }
      target.setPointerCapture(event.pointerId)
      return
    }
    grouping.selectedId.value = undefined
    if (
      (areaMode.value && !target.closest('button, input')) ||
      createGroup ||
      (blank && (selectMode.value || additive))
    ) {
      event.preventDefault()
      event.stopPropagation()
      stopCameraMotion()
      stage.value?.focus({ preventScroll: true })
      const point = screenPoint(event.clientX, event.clientY)
      const initialSelection = additive ? [...selectedIds.value] : []
      active.value = {
        kind: 'area',
        pointerId: event.pointerId,
        screen: [event.clientX, event.clientY],
        start: point,
        end: point,
        createGroup,
        extend: areaMode.value ? undefined : initialSelection,
      }
      stage.value?.setPointerCapture(event.pointerId)
      return
    }
    if (blank) {
      setSelection([])
      beginPan(event)
    }
  }

  function beginPan(event: PointerEvent): void {
    event.preventDefault()
    event.stopPropagation()
    stopCameraMotion()
    stage.value?.focus({ preventScroll: true })
    active.value = {
      kind: 'pan',
      pointerId: event.pointerId,
      screen: [event.clientX, event.clientY],
      pan: [pan.value.x, pan.value.y],
    }
    stage.value?.setPointerCapture(event.pointerId)
  }

  function captureItem(event: PointerEvent, item: CanvasItem, mode: 'move' | 'resize'): void {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      active.value ||
      state.value?.busy ||
      areaMode.value ||
      placement.value ||
      (event.target as Element).closest(
        '.board-composition-editor, .board-text-editor, .board-title-input',
      )
    ) {
      return
    }
    event.preventDefault()
    stopCameraMotion()
    stage.value?.focus({ preventScroll: true })
    if (event.detail > 1) {
      return
    }
    if (item.locked) {
      if (event.shiftKey)
        setSelection(
          selectedSet.value.has(item.id)
            ? selectedIds.value.filter((id) => id !== item.id)
            : [...selectedIds.value, item.id],
        )
      else selectElement(item.id)
      return
    }
    const starts = new Map<string, Bounds>()
    const boxes: Bounds[] = []
    const targets: Bounds[] = []
    for (const entry of items.value) {
      const bounds = itemBounds(entry)
      const displayed = displayBounds(entry, bounds)
      if (
        entry.id === item.id ||
        (!entry.locked &&
          mode === 'move' &&
          selectedSet.value.has(item.id) &&
          selectedSet.value.has(entry.id))
      ) {
        starts.set(entry.id, {
          x: bounds.x,
          y: bounds.y,
          width: mode === 'resize' ? displayed.width : bounds.width,
          height: mode === 'resize' ? displayed.height : bounds.height,
        })
        boxes.push(displayed)
      } else {
        targets.push(displayed)
      }
    }
    ;(event.target as Element).setPointerCapture(event.pointerId)
    active.value = {
      kind: 'item',
      pointerId: event.pointerId,
      item,
      mode,
      screen: [event.clientX, event.clientY],
      origin: screenPoint(event.clientX, event.clientY),
      starts,
      boxes,
      targets,
      assetId: mode === 'move' ? outputAsset(item) : undefined,
      moved: false,
      extend: event.shiftKey,
      activate: mode === 'move' && !!(event.target as Element).closest('.board-artwork'),
    }
  }

  function onStageMove(event: PointerEvent): void {
    if (panning.value?.pointerId === event.pointerId) {
      pan.value = {
        x: panning.value.pan[0] + event.clientX - panning.value.screen[0],
        y: panning.value.pan[1] + event.clientY - panning.value.screen[1],
      }
      return
    }
    const box = area.value ?? groupDrag.value
    if (box?.pointerId === event.pointerId) {
      const [x, y] = box.screen
      if (!dragPointer && Math.hypot(event.clientX - x, event.clientY - y) < 3) {
        return
      }
      trackGesturePointer(event)
      return
    }
    const gesture = drag.value
    if (!gesture || gesture.pointerId !== event.pointerId) {
      return
    }
    if (!gesture.moved) {
      if (Math.hypot(event.clientX - gesture.screen[0], event.clientY - gesture.screen[1]) < 4) {
        return
      }
      stage.value?.setPointerCapture(event.pointerId)
      gesture.moved = true
      if (!actions.editingImage(gesture.item) && !selectedSet.value.has(gesture.item.id)) {
        setSelection([gesture.item.id])
      }
    }
    trackGesturePointer(event)
  }

  function trackGesturePointer(event: PointerEvent): void {
    dragPointer = { clientX: event.clientX, clientY: event.clientY, altKey: event.altKey }
    scheduleDragFrame()
  }

  function scheduleDragFrame(): void {
    if (!dragFrame) {
      dragFrame = requestAnimationFrame(updateDragFrame)
    }
  }

  function updateDragFrame(timestamp: number): void {
    dragFrame = 0
    const pointer = dragPointer
    const previous = lastEdgeTime
    lastEdgeTime = undefined
    if (!pointer || overTree(pointer)) {
      return
    }
    const rect = stage.value?.getBoundingClientRect()
    const view = visibleSize()
    if (rect && view) {
      const velocity = edgePanVelocity(
        { x: pointer.clientX - rect.left, y: pointer.clientY - rect.top },
        view,
      )
      if (velocity.x || velocity.y) {
        const seconds = edgePanSeconds(timestamp, previous)
        lastEdgeTime = timestamp
        if (seconds) {
          edgePanned = true
          pan.value = {
            x: pan.value.x + velocity.x * seconds,
            y: pan.value.y + velocity.y * seconds,
          }
        }
        scheduleDragFrame()
      }
    }
    updatePointerBounds(pointer)
  }

  function overTree(pointer: PointerPosition) {
    const id = drag.value?.assetId
    if (!id || !actions.tree.hover(pointer.clientX, pointer.clientY, id)) return false
    preview.clear()
    guides.value = []
    actions.hoverImage()
    return true
  }

  function updatePointerBounds(pointer: PointerPosition): void {
    const point = screenPoint(pointer.clientX, pointer.clientY)
    if (groupDrag.value) {
      const { group, origin, corner } = groupDrag.value
      grouping.move(group, origin, point, corner)
      return
    }
    if (area.value) {
      area.value.end = point
      return
    }
    const gesture = drag.value
    if (!gesture?.moved) {
      return
    }
    if (gesture.mode === 'move' && actions.editingImage(gesture.item))
      actions.hoverImage(pointer.clientX, pointer.clientY)
    const dx = point[0] - gesture.origin[0]
    const dy = point[1] - gesture.origin[1]
    const targets = pointer.altKey ? [] : gesture.targets
    if (gesture.mode === 'resize') {
      const start = gesture.boxes[0]
      const {
        width,
        height,
        guides: aligned,
      } = snapResize(
        start,
        targets,
        start.width + dx,
        start.height + dy,
        zoom.value,
        mediaRatio(gesture.item),
        gesture.item.kind === 'portal' ? portalFrame : undefined,
      )
      preview.set(gesture.item.id, { x: start.x, y: start.y, width, height })
      guides.value = aligned
      return
    }
    const move = snapMove(gesture.boxes, targets, dx, dy, zoom.value)
    const { offsetX, offsetY } = constrainMove([...gesture.starts.values()], move.dx, move.dy)
    for (const [id, start] of gesture.starts) {
      preview.set(id, { ...start, x: start.x + offsetX, y: start.y + offsetY })
    }
    guides.value = move.guides.filter((guide) =>
      guide.axis === 'x' ? offsetX === move.dx : offsetY === move.dy,
    )
  }

  function finishEdgePan(): void {
    cancelAnimationFrame(dragFrame)
    dragFrame = 0
    dragPointer = undefined
    lastEdgeTime = undefined
    guides.value = []
    actions.hoverImage()
    actions.tree.clear()
    if (edgePanned) {
      edgePanned = false
      persistCamera()
    }
  }

  async function onStageUp(event: PointerEvent): Promise<void> {
    if (groupDrag.value?.pointerId === event.pointerId) {
      const { group, corner } = groupDrag.value
      if (dragPointer) updatePointerBounds(event)
      active.value = undefined
      finishEdgePan()
      await grouping.commit(group, corner)
      return
    }
    if (area.value?.pointerId === event.pointerId) {
      updatePointerBounds(event)
      const { extend, createGroup } = area.value
      const bounds = areaBounds.value
      active.value = undefined
      areaMode.value = false
      finishEdgePan()
      if (createGroup && bounds) {
        const armed = placement.value?.kind === 'group'
        placement.value = undefined
        if (bounds.width >= 2 && bounds.height >= 2) await grouping.create(bounds)
        else if (armed) await grouping.create({ ...bounds, ...defaultGroupSize })
      } else if (bounds && bounds.width >= 2 && bounds.height >= 2) {
        if (extend) {
          const overlaps = items.value.filter((item) => intersects(bounds, displayBounds(item)))
          setSelection([...new Set([...extend, ...overlaps.map((item) => item.id)])])
        } else {
          await exportArea(bounds)
        }
      } else if (extend) {
        setSelection(extend)
      }
      return
    }
    if (panning.value?.pointerId === event.pointerId) {
      active.value = undefined
      persistCamera()
      return
    }
    const gesture = drag.value
    if (gesture?.pointerId !== event.pointerId) {
      return
    }
    if (gesture.moved) {
      if (overTree(event)) {
        const inserted = actions.tree.drop(gesture.item)
        active.value = undefined
        finishEdgePan()
        await inserted
        return
      }
      if (
        gesture.assetId &&
        !stage.value?.contains(document.elementFromPoint(event.clientX, event.clientY))
      ) {
        cancelStageInteraction(event.pointerId)
        return
      }
      updatePointerBounds(event)
      finishEdgePan()
      active.value = undefined
      if (
        gesture.mode === 'move' &&
        actions.editingImage(gesture.item) &&
        (await actions.placeImage(gesture.item, event.clientX, event.clientY))
      ) {
        preview.clear()
        return
      }
      if (!selectedSet.value.has(gesture.item.id)) setSelection([gesture.item.id])
      if (exceedsEditLimit(gesture.starts.size)) {
        preview.clear()
        return
      }
      await layout.commit(gesture.starts)
      return
    }
    active.value = undefined
    if (gesture.extend) {
      const id = gesture.item.id
      setSelection(
        selectedSet.value.has(id)
          ? selectedIds.value.filter((entry) => entry !== id)
          : [...selectedIds.value, id],
      )
    } else if (gesture.mode === 'move') {
      if (gesture.activate && gesture.item.kind === 'text' && selectedIds.value.length < 2) {
        await openItem(gesture.item, false)
      } else {
        selectElement(gesture.item.id)
      }
    }
  }

  function onStageCancel(event: PointerEvent): void {
    if (event.type !== 'lostpointercapture' || event.target === stage.value) {
      cancelStageInteraction(event.pointerId)
    }
  }

  function onWindowPointerUp(event: PointerEvent): void {
    if (active.value?.pointerId === event.pointerId) {
      cancelStageInteraction(event.pointerId)
    }
  }

  function cancelStageInteraction(pointerId?: number): void {
    const current = active.value
    if (!current || (pointerId !== undefined && pointerId !== current.pointerId)) {
      return
    }
    active.value = undefined
    if (current.kind === 'group') grouping.cancel()
    if (stage.value?.hasPointerCapture(current.pointerId)) {
      stage.value.releasePointerCapture(current.pointerId)
    }
    if (current.kind === 'pan') {
      persistCamera()
    } else {
      preview.clear()
      finishEdgePan()
    }
  }

  function onWindowBlur(): void {
    panReady.value = false
    dropDepth.value = 0
    dropTargetId.value = undefined
    cancelStageInteraction()
  }

  function isFileDrag(event: DragEvent): boolean {
    return event.dataTransfer?.types.includes('Files') ?? false
  }

  function canDropBoard(event: DragEvent) {
    return (
      event.dataTransfer?.types.includes(portalDragType) &&
      event.target instanceof Element &&
      !event.target.closest(
        '[data-canvas-control], .board-element-tools, .board-composition-editor, .composition-controls',
      )
    )
  }
  function canPlaceExample(event: DragEvent) {
    return (
      event.dataTransfer?.types.includes(techniqueImageDragType) &&
      event.target instanceof Element &&
      !event.target.closest(
        '.board-card, .board-element-tools, [data-canvas-control], .board-composition-toolbar, .wire-label',
      )
    )
  }
  function onDragEnter(event: DragEvent): void {
    if (isFileDrag(event)) {
      dropDepth.value++
    }
  }

  function onDragLeave(): void {
    dropDepth.value = Math.max(0, dropDepth.value - 1)
    if (!dropDepth.value) {
      dropTargetId.value = undefined
    }
  }

  function onDragOver(event: DragEvent): void {
    if (event.dataTransfer) {
      const fromBoard = canDropBoard(event)
      const canDrop =
        (isFileDrag(event) || canPlaceExample(event) || fromBoard) && !state.value?.busy
      event.dataTransfer.dropEffect = canDrop ? 'copy' : 'none'
      dropTargetId.value = canDrop && !fromBoard ? emptyImageTarget(event.target) : undefined
    }
  }

  async function onDrop(event: DragEvent): Promise<void> {
    dropDepth.value = 0
    dropTargetId.value = undefined
    if (!event.dataTransfer || state.value?.busy) return
    if (event.dataTransfer.types.includes(portalDragType)) {
      if (!canDropBoard(event) || !model.project.value) return
      const source = draggedPortalTarget(
        event.dataTransfer.getData(portalDragType),
        model.project.value,
        model.boardId,
      )
      if (source) {
        stopCameraMotion()
        placement.value = undefined
        actions.placePortal(screenPoint(event.clientX, event.clientY), source)
      }
      return
    }
    if (canPlaceExample(event)) {
      stopCameraMotion()
      placement.value = undefined
      await importImages(screenPoint(event.clientX, event.clientY), {
        techniqueId: event.dataTransfer.getData(techniqueImageDragType),
      })
      return
    }
    if (!event.dataTransfer.files.length) {
      return
    }
    stopCameraMotion()
    placement.value = undefined
    const point = screenPoint(event.clientX, event.clientY)
    const id = emptyImageTarget(event.target)
    if (id) {
      selectElement(id)
      await actions.fillImage(id, event.dataTransfer.files[0])
    } else {
      await importImages(point, Array.from(event.dataTransfer.files))
    }
  }

  function onWindowKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Alt' && dragPointer) {
      dragPointer.altKey = true
      scheduleDragFrame()
    }
    if (
      event.defaultPrevented ||
      event.isComposing ||
      event.keyCode === 229 ||
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      inputTarget(event.target) ||
      contextMenu.value ||
      document.querySelector('dialog[open]')
    )
      return
    if (
      event.key.toLowerCase() === 'v' &&
      !event.shiftKey &&
      !event.repeat &&
      !active.value &&
      !placement.value &&
      !areaMode.value
    ) {
      event.preventDefault()
      selectMode.value = !selectMode.value
    }
    if (
      event.code === 'Space' &&
      !(
        event.target instanceof Element &&
        event.target.closest('button, [role="button"], .board-view-bar')
      )
    ) {
      event.preventDefault()
      panReady.value = true
    }
  }

  function onWindowKeyUp(event: KeyboardEvent): void {
    if (event.code === 'Space') {
      panReady.value = false
    }
    if (event.key === 'Alt' && dragPointer) {
      dragPointer.altKey = false
      scheduleDragFrame()
    }
  }

  function cancelArea() {
    if (placement.value?.kind === 'group') placement.value = undefined
    if (area.value) {
      cancelStageInteraction(area.value.pointerId)
    }
    areaMode.value = false
  }

  onMounted(() => {
    window.addEventListener('blur', onWindowBlur)
    window.addEventListener('keydown', onWindowKeyDown)
    window.addEventListener('keyup', onWindowKeyUp)
    window.addEventListener('pointerup', onWindowPointerUp)
    window.addEventListener('pointercancel', onWindowPointerUp)
  })
  onBeforeUnmount(() => {
    window.removeEventListener('blur', onWindowBlur)
    window.removeEventListener('keydown', onWindowKeyDown)
    window.removeEventListener('keyup', onWindowKeyUp)
    window.removeEventListener('pointerup', onWindowPointerUp)
    window.removeEventListener('pointercancel', onWindowPointerUp)

    onWindowBlur()
    finishEdgePan()
  })
  return {
    grouping,
    groupDrag,
    selectMode,
    areaMode,
    area,
    areaBounds,
    drag,
    panning,
    panReady,
    guides,
    dropDepth,
    dropTargetId,
    onStageDown,
    captureItem,
    onStageMove,
    onStageUp,
    onStageCancel,
    cancelStageInteraction,
    cancelArea,
    onDragEnter,
    onDragLeave,
    onDragOver,
    onDrop,
  }
}
