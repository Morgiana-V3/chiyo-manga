import { computed, nextTick, onMounted, onBeforeUnmount, ref, type Ref } from 'vue'
import { getViewport, saveViewport } from '../session'
import { documentKey } from '../editor'
import {
  railSafeLeft,
  gridStyleForViewport,
  fitBoardViewport,
  type BoardBox as Bounds,
} from './geometry'
import type { Point } from './board-items'

export function useBoardCamera(
  stage: Ref<HTMLElement | undefined>,
  boardId: string | undefined,
  getBoxes: () => Bounds[],
  rightInset = () => 0,
  pixelScale = () => 1,
  initialBoxes?: () => Bounds[] | undefined,
) {
  let stageObserver: ResizeObserver | undefined
  const stageSize = ref({ width: 0, height: 0 })
  const zoom = ref(0.85)
  const pan = ref({ x: 90, y: 78 })
  let cameraFrame = 0
  const viewportKey = `board:${boardId ?? 'default'}`
  const session = documentKey.value
  function screenPoint(clientX: number, clientY: number): Point {
    const rect = stage.value?.getBoundingClientRect()
    return [
      (clientX - (rect?.left ?? 0) - pan.value.x) / zoom.value,
      (clientY - (rect?.top ?? 0) - pan.value.y) / zoom.value,
    ]
  }

  // Store the origin relative to the stage so the canvas moves with the left dock.
  function persistCamera(): void {
    if (session !== documentKey.value) return
    saveViewport(viewportKey, {
      zoom: zoom.value,
      offsetX: pan.value.x,
      offsetY: pan.value.y,
    })
  }

  function stopCameraMotion(): void {
    if (cameraFrame) {
      cancelAnimationFrame(cameraFrame)
      cameraFrame = 0
    }
  }

  function applyCamera(
    nextZoom: number,
    nextPan: { x: number; y: number },
    animate: boolean,
    onFinish?: () => void,
  ): void {
    stopCameraMotion()
    if (!animate || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      zoom.value = nextZoom
      pan.value = nextPan
      persistCamera()
      onFinish?.()
      return
    }
    const previousPan = pan.value
    const previousZoom = zoom.value
    const started = performance.now()
    function step(time: number): void {
      const timeRatio = Math.min(1, Math.max(0, (time - started) / 220))
      const progress = 1 - (1 - timeRatio) ** 3
      zoom.value = previousZoom + (nextZoom - previousZoom) * progress
      pan.value = {
        x: previousPan.x + (nextPan.x - previousPan.x) * progress,
        y: previousPan.y + (nextPan.y - previousPan.y) * progress,
      }
      if (timeRatio < 1) {
        cameraFrame = requestAnimationFrame(step)
      } else {
        cameraFrame = 0
        persistCamera()
        onFinish?.()
      }
    }
    cameraFrame = requestAnimationFrame(step)
  }

  function visibleSize() {
    const width = Math.max(0, stageSize.value.width - rightInset())
    const height = stageSize.value.height
    if (!width || !height) {
      return undefined
    }
    const left = Math.min(railSafeLeft, width)
    return { left, width: width - left, height }
  }

  const viewport = computed(() => {
    const view = visibleSize()
    if (!view || !view.width) return
    return {
      x: (view.left - pan.value.x) / zoom.value,
      y: -pan.value.y / zoom.value,
      width: view.width / zoom.value,
      height: view.height / zoom.value,
    }
  })

  function centerOn(point: { x: number; y: number }) {
    const view = visibleSize()
    if (!view) return
    applyCamera(
      zoom.value,
      {
        x: view.left + view.width / 2 - point.x * zoom.value,
        y: view.height / 2 - point.y * zoom.value,
      },
      false,
    )
  }

  function setZoom(value: number, point?: Point, animate = false): void {
    const ratioToPage = pixelScale()
    const minimum = ratioToPage === 1 ? 0.1 : 0.05
    const next = Math.max(minimum, Math.min(4, value * ratioToPage)) / ratioToPage
    const rect = stage.value?.getBoundingClientRect()
    const view = visibleSize()
    let nextPan = pan.value
    if (rect && view) {
      const x = point ? point[0] - rect.left : view.left + view.width / 2
      const y = point ? point[1] - rect.top : view.height / 2
      const ratio = next / zoom.value
      nextPan = { x: x - (x - pan.value.x) * ratio, y: y - (y - pan.value.y) * ratio }
    }
    applyCamera(next, nextPan, animate)
  }

  function controlBounds() {
    const element = stage.value
    if (!element) return []
    const rect = element.getBoundingClientRect()
    return Array.from(element.querySelectorAll(':scope > [data-canvas-control]'), (control) => {
      const box = control.getBoundingClientRect()
      return { right: box.right - rect.left, top: box.top - rect.top }
    })
  }

  function fit(animate = true, boxes = getBoxes()): void {
    const view = visibleSize()
    if (!view) return
    const fitted = fitBoardViewport(boxes, view, controlBounds())
    if (!fitted) {
      applyCamera(0.85, { x: 90, y: 78 }, animate)
      return
    }
    applyCamera(fitted.zoom, fitted.pan, animate)
  }

  function focusBox(
    bounds: Bounds,
    topInset: number,
    maximumZoom: number,
    onFinish?: () => void,
  ): void {
    const view = visibleSize()
    if (!view) {
      return
    }
    const scale = Math.max(
      0.1,
      Math.min(
        maximumZoom,
        (view.width - 112) / bounds.width,
        (view.height - topInset - 120) / bounds.height,
      ),
    )
    applyCamera(
      scale,
      {
        x: view.left + view.width / 2 - (bounds.x + bounds.width / 2) * scale,
        y: (view.height + topInset) / 2 - (bounds.y + bounds.height / 2) * scale,
      },
      true,
      onFinish,
    )
  }

  function onWheel(event: WheelEvent): void {
    stopCameraMotion()
    if (event.shiftKey) {
      pan.value.x -= event.deltaY || event.deltaX
      persistCamera()
      return
    }
    const delta = Math.max(-150, Math.min(150, event.deltaY))
    setZoom(zoom.value * Math.exp(-delta * 0.0014), [event.clientX, event.clientY])
  }

  function projectBounds(bounds: Bounds): Bounds {
    return {
      x: bounds.x * zoom.value + pan.value.x,
      y: bounds.y * zoom.value + pan.value.y,
      width: bounds.width * zoom.value,
      height: bounds.height * zoom.value,
    }
  }

  const gridStyle = computed(() => gridStyleForViewport(pan.value, zoom.value))
  onMounted(() => {
    const element = stage.value
    if (element) {
      const measure = (): void => {
        stageSize.value = { width: element.clientWidth, height: element.clientHeight }
      }
      measure()
      stageObserver = new ResizeObserver(([entry]) => {
        stageSize.value = { width: entry.contentRect.width, height: entry.contentRect.height }
      })
      stageObserver.observe(element)
    }
    const saved = getViewport(viewportKey)
    if (saved) {
      zoom.value = saved.zoom
      pan.value = { x: saved.offsetX, y: saved.offsetY }
    } else if (getBoxes().length) {
      // The minimap mounts once the stage has been measured.
      void nextTick(() => {
        if (stage.value && !cameraFrame && !getViewport(viewportKey)) fit(false, initialBoxes?.())
      })
    }
  })
  onBeforeUnmount(() => {
    stageObserver?.disconnect()
    stopCameraMotion()
  })
  return {
    pan,
    zoom,
    gridStyle,
    visibleSize,
    controlBounds,
    stageSize,
    screenPoint,
    projectBounds,
    viewport,
    centerOn,
    persistCamera,
    stopCameraMotion,
    onWheel,
    fit,
    applyCamera,
    focusBox,
    setZoom,
  }
}

export type BoardCamera = ReturnType<typeof useBoardCamera>
