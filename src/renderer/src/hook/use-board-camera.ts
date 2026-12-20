/** 维护画布的平移与缩放，将窗口坐标转换到画布并恢复标签的视口。 */
import { computed, nextTick, onMounted, onBeforeUnmount, ref, type Ref } from 'vue'

import { workspaceService } from '@/renderer/src/store/workspace'
import { documentKey } from '@/renderer/src/service/editor'
import {
  railSafeLeft,
  gridStyleForViewport,
  fitBoardViewport,
  type BoardBox as Bounds,
} from '@/renderer/src/service/board-geometry'

import type { Point } from './board-items'

/**
 * 管理画布的缩放和平移，按可见宽度避让侧栏。
 * @example const camera = useBoardCamera(options)
 */
export const useBoardCamera = ({
  stage,
  boardId,
  getBoxes,
  rightInset = () => 0,
  pixelScale = () => 1,
  initialBoxes,
}: {
  stage: Ref<HTMLElement | undefined>
  boardId: string | undefined
  getBoxes: () => Bounds[]
  rightInset?: () => number
  pixelScale?: () => number
  initialBoxes?: () => Bounds[] | undefined
}) => {
  let stageObserver: ResizeObserver | undefined
  const stageSize = ref({ width: 0, height: 0 })
  const zoom = ref(0.85)
  const pan = ref({ x: 90, y: 78 })
  let cameraFrame = 0
  const viewportKey = `board:${boardId ?? 'default'}`
  const session = documentKey.value
  const screenPoint = (clientX: number, clientY: number): Point => {
    const rect = stage.value?.getBoundingClientRect()
    return [
      (clientX - (rect?.left ?? 0) - pan.value.x) / zoom.value,
      (clientY - (rect?.top ?? 0) - pan.value.y) / zoom.value,
    ]
  }

  // 视口原点相对于画布记录，让左栏开合时画布一起移动。
  const persistCamera = (): void => {
    if (session !== documentKey.value) return
    workspaceService.saveViewport(viewportKey, {
      zoom: zoom.value,
      offsetX: pan.value.x,
      offsetY: pan.value.y,
    })
  }

  const stopCameraMotion = (): void => {
    if (cameraFrame) {
      cancelAnimationFrame(cameraFrame)
      cameraFrame = 0
    }
  }

  const applyCamera = ({
    nextZoom,
    nextPan,
    isAnimated,
    onFinish,
  }: {
    nextZoom: number
    nextPan: { x: number; y: number }
    isAnimated: boolean
    onFinish?: () => void
  }): void => {
    stopCameraMotion()
    if (!isAnimated || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      zoom.value = nextZoom
      pan.value = nextPan
      persistCamera()
      onFinish?.()
      return
    }
    const previousPan = pan.value
    const previousZoom = zoom.value
    const started = performance.now()
    const step = (time: number): void => {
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

  const visibleSize = () => {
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

  const centerOn = (point: { x: number; y: number }) => {
    const view = visibleSize()
    if (!view) return
    applyCamera({
      nextZoom: zoom.value,
      nextPan: {
        x: view.left + view.width / 2 - point.x * zoom.value,
        y: view.height / 2 - point.y * zoom.value,
      },
      isAnimated: false,
    })
  }

  const setZoom = ({
    value,
    point,
    isAnimated = false,
  }: {
    value: number
    point?: Point
    isAnimated?: boolean
  }): void => {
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
    applyCamera({ nextZoom: next, nextPan, isAnimated: isAnimated })
  }

  const controlBounds = () => {
    const element = stage.value
    if (!element) return []
    const rect = element.getBoundingClientRect()
    const controls = [...element.querySelectorAll(':scope > [data-canvas-control]')]
    const toggle = element
      .closest('.canvas-surface')
      ?.querySelector(':scope > .canvas-agent-toggle')
    if (toggle && !rightInset()) {
      controls.push(toggle)
    }
    return controls.flatMap((control) => {
      const box = control.getBoundingClientRect()
      if (!box.width || !box.height) return []
      return [{ left: box.left - rect.left, right: box.right - rect.left, top: box.top - rect.top }]
    })
  }

  const fit = ({
    isAnimated = true,
    boxes = getBoxes(),
  }: { isAnimated?: boolean; boxes?: Bounds[] } = {}): void => {
    const view = visibleSize()
    if (!view) return
    const fitted = fitBoardViewport(boxes, view, controlBounds())
    if (!fitted) {
      applyCamera({ nextZoom: 0.85, nextPan: { x: 90, y: 78 }, isAnimated: isAnimated })
      return
    }
    applyCamera({ nextZoom: fitted.zoom, nextPan: fitted.pan, isAnimated: isAnimated })
  }

  const focusBox = ({
    bounds,
    topInset,
    maximumZoom,
    onFinish,
  }: {
    bounds: Bounds
    topInset: number
    maximumZoom: number
    onFinish?: () => void
  }): void => {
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
    applyCamera({
      nextZoom: scale,
      nextPan: {
        x: view.left + view.width / 2 - (bounds.x + bounds.width / 2) * scale,
        y: (view.height + topInset) / 2 - (bounds.y + bounds.height / 2) * scale,
      },
      isAnimated: true,
      onFinish,
    })
  }

  const handleWheel = (event: WheelEvent): void => {
    stopCameraMotion()
    if (event.shiftKey) {
      pan.value.x -= event.deltaY || event.deltaX
      persistCamera()
      return
    }
    const delta = Math.max(-150, Math.min(150, event.deltaY))
    setZoom({
      value: zoom.value * Math.exp(-delta * 0.0014),
      point: [event.clientX, event.clientY],
    })
  }

  const projectBounds = (bounds: Bounds): Bounds => {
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
    const saved = workspaceService.getViewport(viewportKey)
    if (saved) {
      zoom.value = saved.zoom
      pan.value = { x: saved.offsetX, y: saved.offsetY }
    } else if (getBoxes().length) {
      // 小地图在画布尺寸可用后才挂载。
      void nextTick(() => {
        if (stage.value && !cameraFrame && !workspaceService.getViewport(viewportKey)) {
          fit({ isAnimated: false, boxes: initialBoxes?.() })
        }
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
    onWheel: handleWheel,
    fit,
    applyCamera,
    focusBox,
    setZoom,
  }
}

export type BoardCamera = ReturnType<typeof useBoardCamera>
