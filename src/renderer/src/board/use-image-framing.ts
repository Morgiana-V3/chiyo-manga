import { computed, onUnmounted, ref, shallowRef } from 'vue'
import type { Layer, Asset } from '../../../shared/model'
import type { Point } from '../../../shared/panel-geometry'
import { imageFraming, placedArtwork, sameFraming, type Framing } from './image-framing'

type Drag = {
  id: number
  mode: 'pan' | 'zoom' | 'source'
  start: Point
  before: Framing
  origin: Framing
  inverse: DOMMatrix
}
function point(event: MouseEvent, inverse: DOMMatrix): Point {
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse)
  return [p.x, p.y]
}

export function useImageFraming(layer: Layer, asset: Asset, panel: Layer) {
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
  const changed = computed(() => !sameFraming(current.value, model.initial))
  const comparing = ref(false)
  const drag = shallowRef<Drag>()
  const undo = shallowRef<Framing[]>([])
  const redo = shallowRef<Framing[]>([])
  let coalesce: { key: string; time: number } | undefined
  let moveFrame = 0
  function remember(before: Framing, key?: string) {
    if (sameFraming(before, current.value)) return
    const now = performance.now()
    if (!key || key !== coalesce?.key || now - coalesce.time > 400)
      undo.value = [...undo.value.slice(-99), before]
    coalesce = key ? { key, time: now } : undefined
    redo.value = []
  }
  function step(back: boolean) {
    if (drag.value || comparing.value) return
    const from = back ? undo : redo
    const to = back ? redo : undo
    const next = from.value.at(-1)
    if (!next) return
    coalesce = undefined
    to.value = [...to.value, current.value]
    current.value = next
    from.value = from.value.slice(0, -1)
  }
  function set(next: Framing, key?: string) {
    if (drag.value || comparing.value) return
    const before = current.value
    current.value = model.constrain(next)
    remember(before, key)
  }
  function zoom(value: number, key?: string, anchor?: Point) {
    set(model.resize(current.value, value, anchor), key)
  }
  function wheel(event: WheelEvent) {
    const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM()
    if (!matrix) return
    const unit = event.deltaMode === 0 ? 1 : 32
    const delta = Math.max(-300, Math.min(300, event.deltaY * unit))
    zoom(current.value.zoom * Math.exp(-delta / 600), 'wheel', point(event, matrix.inverse()))
  }
  function begin(event: PointerEvent, source = false) {
    if (event.button || !event.isPrimary || drag.value || comparing.value) return
    const svg = event.currentTarget as SVGSVGElement
    const inverse = svg.getScreenCTM()?.inverse()
    if (!inverse) return
    const start = point(event, inverse)
    const before = current.value
    if (source) {
      const cx = start[0] / asset.width
      const cy = start[1] / asset.height
      if (cx < 0 || cy < 0 || cx > 1 || cy > 1) return
      const [l, t, r, b] = crop.value
      if (cx < l || cx > r || cy < t || cy > b)
        current.value = model.constrain({ ...before, cx, cy })
    }
    const mode = event.shiftKey ? 'zoom' : 'pan'
    drag.value = {
      id: event.pointerId,
      mode: source ? 'source' : mode,
      start,
      before,
      origin: current.value,
      inverse,
    }
    svg.setPointerCapture(event.pointerId)
    svg.closest('dialog')?.focus({ preventScroll: true })
  }
  function move(event: PointerEvent, finish = false) {
    const active = drag.value
    if (!active || active.id !== event.pointerId) return
    cancelAnimationFrame(moveFrame)
    function apply() {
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
      } else current.value = model.pan(origin, start, end)
    }
    if (finish) {
      apply()
      remember(active.before)
      drag.value = undefined
    } else moveFrame = requestAnimationFrame(apply)
  }
  function cancel() {
    cancelAnimationFrame(moveFrame)
    if (drag.value) current.value = drag.value.before
    drag.value = undefined
  }
  function blur() {
    comparing.value = false
    cancel()
  }
  window.addEventListener('blur', blur)
  onUnmounted(() => {
    window.removeEventListener('blur', blur)
    cancelAnimationFrame(moveFrame)
  })
  function shortcut(event: KeyboardEvent) {
    if (event.metaKey || event.ctrlKey) {
      const key = event.key.toLowerCase()
      if (key !== 'z' && key !== 'y') return false
      step(key === 'z' && !event.shiftKey)
    } else if (event.code === 'Space') {
      if (!drag.value) comparing.value = true
    } else if (event.key === 'Escape' && drag.value) cancel()
    else if (event.key === '+' || event.key === '=') zoom(current.value.zoom * 1.1, 'keys')
    else if (event.key === '-') zoom(current.value.zoom / 1.1, 'keys')
    else if (/^Arrow(Left|Right|Up|Down)$/u.test(event.key)) {
      const distance = event.shiftKey ? 10 : 1
      const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
      const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
      set(model.pan(current.value, [0, 0], [dx * distance, dy * distance]), 'nudge')
    } else return false
    return true
  }
  return {
    box,
    current,
    crop,
    changed,
    comparing,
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
