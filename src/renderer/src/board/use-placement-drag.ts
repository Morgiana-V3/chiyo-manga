import { onBeforeUnmount, type Ref } from 'vue'
import { state } from '../editor'
import type { PlacementKind } from './board-items'
type PlacementTarget = {
  placementPreview: (x: number, y: number, kind?: PlacementKind, assetId?: string) => void
  dropPlacement: (kind: PlacementKind, x: number, y: number, assetId?: string) => Promise<void>
}

export function usePlacementDrag(board: Ref<PlacementTarget | undefined>, onDrop: () => void) {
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
  function startElementDrag(
    event: PointerEvent,
    kind: PlacementKind,
    assetId?: string,
    onStart?: () => void,
  ): void {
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

  function moveElementDrag(event: PointerEvent): void {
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
      board.value?.placementPreview(event.clientX, event.clientY, drag.kind, drag.assetId)
    })
  }

  function finishElementDrag(event: PointerEvent): void {
    const drag = toolDrag
    if (!drag || event.pointerId !== drag.pointerId) {
      return
    }
    cancelElementDrag()
    if (drag.active) {
      onDrop()
      void board.value?.dropPlacement(drag.kind, event.clientX, event.clientY, drag.assetId)
    }
  }

  function abortElementPointer(event: PointerEvent): void {
    if (toolDrag?.pointerId === event.pointerId) {
      cancelElementDrag()
    }
  }

  function cancelDragOnEscape(event: KeyboardEvent): void {
    if (event.key === 'Escape' && toolDrag?.active) {
      event.stopPropagation()
      event.preventDefault()
      cancelElementDrag()
    }
  }

  function cancelElementDrag(): void {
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
      board.value?.placementPreview(0, 0)
    }
  }

  function suppressDragClick(event: MouseEvent): void {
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

  function startAssetDrag(event: PointerEvent, assetId: string, onStart?: () => void): void {
    startElementDrag(event, 'image', assetId, onStart)
  }

  onBeforeUnmount(cancelElementDrag)
  return { startElementDrag, startAssetDrag, suppressDragClick, cancelElementDrag }
}
