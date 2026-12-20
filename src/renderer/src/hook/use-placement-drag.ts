/** 管理工具与素材拖入画布的定位、取消和落点，避免拖完再触发一次点击。 */
import { onBeforeUnmount, type Ref } from 'vue'

import { state } from '@/renderer/src/service/editor'

import type { PlacementKind } from './board-items'

type PlacementPosition = { clientX: number; clientY: number; assetId?: string }
type PlacementTarget = {
  placementPreview: (options: PlacementPosition & { kind?: PlacementKind }) => void
  dropPlacement: (options: PlacementPosition & { kind: PlacementKind }) => Promise<void>
}

/**
 * 跟踪从面板拖入画布的落点，并将放置交给调用方。
 * @example usePlacementDrag(board, onDrop)
 */
export const usePlacementDrag = (board: Ref<PlacementTarget | undefined>, onDrop: () => void) => {
  let toolDrag:
    | {
        kind: PlacementKind
        assetId?: string
        source: HTMLElement
        pointerId: number
        startX: number
        startY: number
        onStart?: () => void
        capture: HTMLElement
        active: boolean
        listeners: AbortController
      }
    | undefined
  let toolDragFrame = 0
  let suppressSourceClick: HTMLElement | undefined
  const startElementDrag = ({
    event,
    kind,
    assetId,
    onStart,
  }: {
    event: PointerEvent
    kind: PlacementKind
    assetId?: string
    onStart?: () => void
  }): void => {
    const source = event.currentTarget
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !(source instanceof HTMLElement) ||
      state.value?.busy
    ) {
      return
    }
    cancelElementDrag()
    suppressSourceClick = undefined
    const listeners = new AbortController()
    toolDrag = {
      kind,
      assetId,
      source,
      onStart,
      capture: onStart ? document.documentElement : source,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      listeners,
    }
    const options = { capture: true, signal: listeners.signal }
    window.addEventListener('pointermove', moveElementDrag, options)
    window.addEventListener('pointerup', finishElementDrag, options)
    window.addEventListener('pointercancel', abortElementPointer, options)
    toolDrag.capture.addEventListener('lostpointercapture', abortElementPointer, options)
    window.addEventListener('blur', cancelElementDrag, { signal: listeners.signal })
    window.addEventListener('keydown', cancelDragOnEscape, options)
  }

  const moveElementDrag = (event: PointerEvent): void => {
    const drag = toolDrag
    if (!drag || event.pointerId !== drag.pointerId) {
      return
    }
    if (!drag.active && !drag.source.isConnected) {
      cancelElementDrag()
      return
    }
    if (!drag.active) {
      if (
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <
        (drag.onStart ? 5 : 4)
      ) {
        return
      }
      drag.active = true
      drag.capture.setPointerCapture(event.pointerId)
      if (drag.onStart) {
        drag.capture.classList.add('dragging-version')
        drag.onStart()
      }
      suppressSourceClick = drag.source
    }
    event.preventDefault()
    cancelAnimationFrame(toolDragFrame)
    toolDragFrame = requestAnimationFrame(() => {
      toolDragFrame = 0
      board.value?.placementPreview({
        clientX: event.clientX,
        clientY: event.clientY,
        kind: drag.kind,
        assetId: drag.assetId,
      })
    })
  }

  const finishElementDrag = (event: PointerEvent): void => {
    const drag = toolDrag
    if (!drag || event.pointerId !== drag.pointerId) {
      return
    }
    cancelElementDrag()
    if (drag.active) {
      onDrop()
      void board.value?.dropPlacement({
        clientX: event.clientX,
        clientY: event.clientY,
        kind: drag.kind,
        assetId: drag.assetId,
      })
    }
  }

  const abortElementPointer = (event: PointerEvent): void => {
    if (toolDrag?.pointerId === event.pointerId) {
      cancelElementDrag()
    }
  }

  const cancelDragOnEscape = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && toolDrag?.active) {
      event.stopPropagation()
      event.preventDefault()
      cancelElementDrag()
    }
  }

  const cancelElementDrag = (): void => {
    const drag = toolDrag
    if (!drag) {
      return
    }
    toolDrag = undefined
    drag.listeners.abort()
    if (drag.onStart) {
      drag.capture.classList.remove('dragging-version')
    }
    if (drag.capture.hasPointerCapture(drag.pointerId)) {
      drag.capture.releasePointerCapture(drag.pointerId)
    }
    cancelAnimationFrame(toolDragFrame)
    toolDragFrame = 0
    if (drag.active) {
      board.value?.placementPreview({ clientX: 0, clientY: 0 })
    }
  }

  const suppressDragClick = (event: MouseEvent): void => {
    if (
      event.detail &&
      event.target instanceof Node &&
      suppressSourceClick?.contains(event.target)
    ) {
      suppressSourceClick = undefined
      event.preventDefault()
      event.stopPropagation()
    }
  }

  const startAssetDrag = (event: PointerEvent, assetId: string, onStart?: () => void): void => {
    startElementDrag({ event, kind: 'image', assetId, onStart })
  }

  onBeforeUnmount(cancelElementDrag)
  return { startElementDrag, startAssetDrag, suppressDragClick, cancelElementDrag }
}
