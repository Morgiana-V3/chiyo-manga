/** 将图片取景手势转换为平移、缩放和裁切参数，保留确认前的预览状态。 */
import { computed, onUnmounted, ref, shallowRef } from 'vue'

import type { Layer, Asset } from '@/shared/model'
import type { Point } from '@/shared/panel-geometry'
import {
  imageFraming,
  placedArtwork,
  sameFraming,
  type Framing,
} from '@/renderer/src/service/image-framing'

type Drag = {
  id: number
  mode: 'pan' | 'zoom' | 'source'
  start: Point
  before: Framing
  origin: Framing
  inverse: DOMMatrix
}
const point = (event: MouseEvent, inverse: DOMMatrix): Point => {
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse)
  return [p.x, p.y]
}

/**
 * 根据图片图层和所属画格计算取景调整所需的几何信息。
 * @example useImageFraming(layer, asset, panel)
 */
export const useImageFraming = (layer: Layer, asset: Asset, panel: Layer) => {
  const original = imageFraming(layer, asset)
  const geometry = (f: Framing) => f.placement && placedArtwork(panel, asset, f.placement)
  const models = new Map<Framing['placement'], ReturnType<typeof imageFraming>>([
    [undefined, original],
  ])
  const modelFor = (f: Framing) => {
    let cached = models.get(f.placement)
    if (!cached) {
      cached = imageFraming({ ...layer, ...geometry(f) }, asset)
      models.set(f.placement, cached)
    }
    return cached
  }
  const current = shallowRef<Framing>(original.initial)
  const box = computed(() => geometry(current.value))
  const model = {
    ...original,
    crop: (f: Framing) => modelFor(f).crop(f),
    constrain: (f: Framing) => modelFor(f).constrain(f),
    pan: (f: Framing, a: Point, b: Point) => modelFor(f).pan(f, a, b),
    resize: (f: Framing, n: number, anchor?: Point) => modelFor(f).resize(f, n, anchor),
  }
  const crop = computed(() => model.crop(current.value))
  const hasChanged = computed(() => !sameFraming(current.value, model.initial))
  const isComparing = ref(false)
  const drag = shallowRef<Drag>()
  const undo = shallowRef<Framing[]>([])
  const redo = shallowRef<Framing[]>([])
  let coalesce: { key: string; time: number } | undefined
  let moveFrame = 0
  const remember = (before: Framing, key?: string) => {
    if (sameFraming(before, current.value)) return
    const now = performance.now()
    if (!key || key !== coalesce?.key || now - coalesce.time > 400) {
      undo.value = [...undo.value.slice(-99), before]
    }
    coalesce = key ? { key, time: now } : undefined
    redo.value = []
  }
  const step = ({ isBack }: { isBack: boolean }) => {
    if (drag.value || isComparing.value) return
    const from = isBack ? undo : redo
    const to = isBack ? redo : undo
    const next = from.value.at(-1)
    if (!next) return
    coalesce = undefined
    to.value = [...to.value, current.value]
    current.value = next
    from.value = from.value.slice(0, -1)
  }
  const set = (next: Framing, key?: string) => {
    if (drag.value || isComparing.value) return
    const before = current.value
    current.value = model.constrain(next)
    remember(before, key)
  }
  const zoom = (value: number, key?: string, anchor?: Point) => {
    set(model.resize(current.value, value, anchor), key)
  }
  const wheel = (event: WheelEvent) => {
    const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM()
    if (!matrix) return
    const unit = event.deltaMode === 0 ? 1 : 32
    const delta = Math.max(-300, Math.min(300, event.deltaY * unit))
    zoom(current.value.zoom * Math.exp(-delta / 600), 'wheel', point(event, matrix.inverse()))
  }
  const begin = ({ event, isSource = false }: { event: PointerEvent; isSource?: boolean }) => {
    if (event.button || !event.isPrimary || drag.value || isComparing.value) return
    const svg = event.currentTarget as SVGSVGElement
    const inverse = svg.getScreenCTM()?.inverse()
    if (!inverse) return
    const start = point(event, inverse)
    const before = current.value
    if (isSource) {
      const cx = start[0] / asset.width
      const cy = start[1] / asset.height
      if (cx < 0 || cy < 0 || cx > 1 || cy > 1) return
      const [l, t, r, b] = crop.value
      if (cx < l || cx > r || cy < t || cy > b) {
        current.value = model.constrain({ ...before, cx, cy })
      }
    }
    const mode = event.shiftKey ? 'zoom' : 'pan'
    drag.value = {
      id: event.pointerId,
      mode: isSource ? 'source' : mode,
      start,
      before,
      origin: current.value,
      inverse,
    }
    svg.setPointerCapture(event.pointerId)
    svg.closest('dialog')?.focus({ preventScroll: true })
  }
  const move = ({ event, isFinished = false }: { event: PointerEvent; isFinished?: boolean }) => {
    const active = drag.value
    if (!active || active.id !== event.pointerId) return
    cancelAnimationFrame(moveFrame)
    const apply = () => {
      if (!active) return
      const { start, mode, inverse, origin } = active
      const end = point(event, inverse)
      const dy = end[1] - start[1]
      if (mode === 'source') {
        current.value = model.constrain({
          ...origin,
          cx: origin.cx + (end[0] - start[0]) / asset.width,
          cy: origin.cy + dy / asset.height,
          zoom: origin.zoom,
        })
      } else if (mode === 'zoom') {
        current.value = model.resize(
          origin,
          origin.zoom * Math.exp((-2 * dy) / layer.height),
          start,
        )
      } else {
        current.value = model.pan(origin, start, end)
      }
    }
    if (isFinished) {
      apply()
      remember(active.before)
      drag.value = undefined
    } else {
      moveFrame = requestAnimationFrame(apply)
    }
  }
  const cancel = () => {
    cancelAnimationFrame(moveFrame)
    if (drag.value) {
      current.value = drag.value.before
    }
    drag.value = undefined
  }
  const blur = () => {
    isComparing.value = false
    cancel()
  }
  window.addEventListener('blur', blur)
  onUnmounted(() => {
    window.removeEventListener('blur', blur)
    cancelAnimationFrame(moveFrame)
  })
  const shortcut = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey) {
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return false
      step({ isBack: key === 'z' && !event.shiftKey })
    } else if (event.code === 'Space') {
      if (!drag.value) {
        isComparing.value = true
      }
    } else if (event.key === 'Escape' && drag.value) {
      cancel()
    } else if (event.key === '+' || event.key === '=') {
      zoom(current.value.zoom * 1.1, 'keys')
    } else if (event.key === '-') {
      zoom(current.value.zoom / 1.1, 'keys')
    } else if (/^Arrow(Left|Right|Up|Down)$/u.test(event.key)) {
      const distance = event.shiftKey ? 10 : 1
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
      const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
      set(model.pan(current.value, [0, 0], [dx * distance, dy * distance]), 'nudge')
    } else {
      return false
    }
    return true
  }
  return {
    box,
    current,
    crop,
    changed: hasChanged,
    comparing: isComparing,
    drag,
    undo,
    redo,
    step,
    set,
    zoom,
    wheel,
    begin,
    move,
    cancel,
    shortcut,
    initial: model.initial,
    maxZoom: model.maxZoom,
  }
}
