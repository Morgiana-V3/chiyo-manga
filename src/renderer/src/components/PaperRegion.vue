<script setup lang="ts">
import { computed, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import type { Layer, Page } from '../../../shared/model'
import type { Point } from '../../../shared/panel-geometry'
import type { Region } from '../../../shared/regions'
import {
  addLassoSample,
  drawRegion,
  rectangle,
  regionBoundary,
  type RegionTool,
} from '../board/art-region'
import {
  activeRegion,
  activeRegionId,
  documentKey,
  error,
  execute,
  notice,
  selected,
  state,
} from '../editor'
import RegionOverlay from './RegionOverlay.vue'

const props = defineProps<{ paper: Page; layer: Layer; tool?: RegionTool; zoom: number }>()
const asset = computed(() => state.value?.project.assets.find((a) => a.id === props.layer.assetId))
const clipId = 'mark-area-' + useId().replaceAll(':', '')
const surface = ref<SVGPathElement>()
const boundary = computed(() => regionBoundary(props.paper, props.layer))
const outline = computed(() =>
  boundary.value.flatMap((poly) => poly.map((ring) => 'M' + ring.join('L') + 'Z')).join(' '),
)
const sketch = shallowRef<Point[]>([])
const erasing = ref(false)
const saving = ref(false)
let raf = 0
let active:
  | { id: number; revision: number; points: Point[]; box: boolean; last: Point; existing?: Region }
  | undefined
const drawing = computed(() => !!sketch.value.length)
function location(e: PointerEvent, inverse: DOMMatrix): Point {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse)
  return [p.x, p.y]
}
function start(e: PointerEvent) {
  const path = surface.value
  const m = path?.getScreenCTM()
  if (
    active ||
    saving.value ||
    !path ||
    !m ||
    !props.tool ||
    !asset.value ||
    !state.value ||
    state.value.busy ||
    e.button !== 0 ||
    !e.isPrimary
  )
    return
  path.closest<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
  const erase = e.altKey || props.tool === 'region-erase'
  if (erase && (!activeRegion.value || activeRegion.value.inverted)) {
    notice.value = '请先选择一个正选区域再挖空'
    return
  }
  if (!erase && (props.layer.regions?.length ?? 0) >= 32) {
    notice.value = '此画稿已保存 32 个选区，请先整理选区'
    return
  }
  path.setPointerCapture(e.pointerId)
  window.chiyo.setEditing(true)
  const p = location(e, m.inverse())
  erasing.value = erase
  active = {
    id: e.pointerId,
    points: [p],
    box: e.shiftKey,
    last: p,
    revision: state.value.project.revision,
    existing: erase ? activeRegion.value : undefined,
  }
  sketch.value = [p]
}
function refresh() {
  raf = 0
  if (!active) return
  sketch.value = active.box ? rectangle(active.points[0], active.last) : [...active.points]
}
function move(e: PointerEvent, final = false) {
  if (!active || active.id !== e.pointerId) return
  const inverse = surface.value?.getScreenCTM()?.inverse()
  if (!inverse) return
  active.last = location(e, inverse)
  if (!active.box) {
    for (const sample of e.getCoalescedEvents?.() ?? [])
      addLassoSample(active.points, location(sample, inverse), props.zoom)
    addLassoSample(active.points, active.last, props.zoom)
  }
  if (final) {
    cancelAnimationFrame(raf)
    refresh()
  } else if (!raf) raf = requestAnimationFrame(refresh)
}
function cancel(e?: PointerEvent) {
  if (!active || (e && active.id !== e.pointerId)) return false
  const { id } = active
  active = undefined
  cancelAnimationFrame(raf)
  raf = 0
  sketch.value = []
  if (surface.value?.hasPointerCapture(id)) surface.value.releasePointerCapture(id)
  window.chiyo.setEditing(false)
  return true
}
async function finish(e: PointerEvent) {
  if (!active || active.id !== e.pointerId) return
  const { existing, revision } = active
  move(e, true)
  const points = sketch.value
  cancel()
  if (!asset.value || !props.tool) return
  const id = props.layer.id
  const pageId = props.paper.id
  const session = documentKey.value
  saving.value = true
  try {
    const region = drawRegion(
      props.layer,
      asset.value,
      boundary.value,
      points,
      props.zoom,
      existing,
    )
    await execute({ type: 'region.set', id, pageId, region }, revision)
    if (
      !error.value &&
      props.tool &&
      session === documentKey.value &&
      selected.value?.id === id &&
      selected.value.regions?.some((r) => r.id === region.id)
    ) {
      activeRegionId.value = region.id
    }
  } catch (cause) {
    notice.value = cause instanceof Error ? cause.message : '请重新圈选轮廓'
  } finally {
    saving.value = false
  }
}
watch([() => props.layer.assetId, () => props.tool, activeRegionId], () => cancel())
onUnmounted(() => cancel())
defineExpose({ cancel, drawing })
</script>

<template>
  <g
    data-editor-only="true"
    @dblclick.stop
    @contextmenu.stop.prevent
  >
    <defs
      ><clipPath :id="clipId"
        ><path
          :d="outline"
          clip-rule="evenodd" /></clipPath
    ></defs>
    <g
      pointer-events="none"
      :clip-path="`url(#${clipId})`"
    >
      <RegionOverlay
        v-if="activeRegion && (!drawing || erasing)"
        :layer="layer"
        :points="activeRegion.points"
        :holes="activeRegion.holes"
        :inverted="activeRegion.inverted"
        :zoom="zoom"
      />
      <g
        v-if="drawing"
        :stroke-width="1.3 / zoom"
      >
        <polygon
          :points="sketch.join(' ')"
          stroke="#161619"
          :fill="erasing ? '#ffffff' : '#18181a'"
          :fill-opacity="0.24"
        />
        <polygon
          :points="sketch.join(' ')"
          fill="none"
          stroke="#fff"
          :stroke-dasharray="`${5 / zoom} ${4 / zoom}`"
        />
      </g>
    </g>
    <template v-if="tool">
      <rect
        :width="paper.width"
        :height="paper.height"
        fill="transparent"
        cursor="not-allowed"
        @pointerdown.stop.prevent="$event.button === 0 && (notice = '请从所选画稿内起笔')"
      />
      <path
        fill="#171719"
        fill-opacity=".17"
        fill-rule="evenodd"
        pointer-events="none"
        :d="`M0,0 H${paper.width} V${paper.height} H0 Z ${outline}`"
      />
      <path
        ref="surface"
        aria-label="圈选画稿区域"
        :d="outline"
        fill-rule="evenodd"
        fill="transparent"
        cursor="crosshair"
        @pointerdown.stop.prevent="start"
        @pointermove.stop="move($event)"
        @pointerup.stop="finish"
        @pointercancel.stop="cancel"
        @lostpointercapture="cancel"
      />
    </template>
  </g>
</template>
