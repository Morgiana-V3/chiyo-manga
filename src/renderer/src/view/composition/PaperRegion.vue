<template>
  <g
    class="view--paper-region"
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
        v-if="activeRegion && (!isDrawing || isErasing)"
        :layer="layer"
        :points="activeRegion.points"
        :holes="activeRegion.holes"
        :inverted="activeRegion.inverted"
        :zoom="zoom"
      />
      <g
        v-if="isDrawing"
        :stroke-width="1.3 / zoom"
      >
        <polygon
          :points="sketch.join(' ')"
          stroke="#161619"
          :fill="isErasing ? '#ffffff' : '#18181a'"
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
        @pointerdown.stop.prevent="handleOutsidePointerDown"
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
        @pointermove.stop="move({ event: $event })"
        @pointerup.stop="finish"
        @pointercancel.stop="cancel"
        @lostpointercapture="cancel"
      />
    </template>
  </g>
</template>

<script lang="ts" setup>
/** 把纸面手势换算为画稿选区，在结束、取消或离开时处理临时轮廓。 */
import { computed, onUnmounted, ref, shallowRef, useId, watch } from 'vue'

import { outcome } from '@/shared/outcome'
import type { Layer, Page } from '@/shared/model'
import type { Point } from '@/shared/panel/panel-geometry'
import type { Region } from '@/shared/artwork/regions'
import {
  addLassoSample,
  drawRegion,
  rectangle,
  regionBoundary,
  type RegionTool,
} from '@/renderer/src/service/artwork'
import {
  editorFeedback,
  editorSelection,
  activeRegion,
  activeRegionId,
  documentKey,
  selected,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import RegionOverlay from '@/renderer/src/view/artwork/RegionOverlay.vue'

const props = defineProps<{ paper: Page; layer: Layer; tool?: RegionTool; zoom: number }>()
const asset = computed(() => state.value?.project.assets.find((a) => a.id === props.layer.assetId))
const clipId = 'mark-area-' + useId().replaceAll(':', '')
const surface = ref<SVGPathElement>()
const boundary = computed(() => regionBoundary(props.paper, props.layer))
const outline = computed(() =>
  boundary.value.flatMap((poly) => poly.map((ring) => 'M' + ring.join('L') + 'Z')).join(' '),
)
const sketch = shallowRef<Point[]>([])
const isErasing = ref(false)
const isSaving = ref(false)
let raf = 0
let active:
  | { id: number; revision: number; points: Point[]; box: boolean; last: Point; existing?: Region }
  | undefined
const isDrawing = computed(() => !!sketch.value.length)
const location = (e: PointerEvent, inverse: DOMMatrix): Point => {
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse)
  return [p.x, p.y]
}
const start = (e: PointerEvent) => {
  const path = surface.value
  const m = path?.getScreenCTM()
  if (
    active ||
    isSaving.value ||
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
  const isErase = e.altKey || props.tool === 'region-erase'
  if (isErase && (!activeRegion.value || activeRegion.value.inverted)) {
    editorFeedback.notify('请先选择一个正选区域再挖空')
    return
  }
  if (!isErase && (props.layer.regions?.length ?? 0) >= 32) {
    editorFeedback.notify('此画稿已保存 32 个选区，请先整理选区')
    return
  }
  path.setPointerCapture(e.pointerId)
  window.chiyo.setEditing({ isEditing: true })
  const p = location(e, m.inverse())
  isErasing.value = isErase
  active = {
    id: e.pointerId,
    points: [p],
    box: e.shiftKey,
    last: p,
    revision: state.value.project.revision,
    existing: isErase ? activeRegion.value : undefined,
  }
  sketch.value = [p]
}
const refresh = () => {
  raf = 0
  if (!active) return
  sketch.value = active.box ? rectangle(active.points[0], active.last) : [...active.points]
}
const move = ({ event: e, isFinal = false }: { event: PointerEvent; isFinal?: boolean }) => {
  if (!active || active.id !== e.pointerId) return
  const inverse = surface.value?.getScreenCTM()?.inverse()
  if (!inverse) return
  active.last = location(e, inverse)
  if (!active.box) {
    for (const sample of e.getCoalescedEvents?.() ?? []) {
      addLassoSample(active.points, location(sample, inverse), props.zoom)
    }
    addLassoSample(active.points, active.last, props.zoom)
  }
  if (isFinal) {
    cancelAnimationFrame(raf)
    refresh()
  } else if (!raf) {
    raf = requestAnimationFrame(refresh)
  }
}
const cancel = (e?: PointerEvent) => {
  if (!active || (e && active.id !== e.pointerId)) return false
  const { id } = active
  active = undefined
  cancelAnimationFrame(raf)
  raf = 0
  sketch.value = []
  if (surface.value?.hasPointerCapture(id)) {
    surface.value.releasePointerCapture(id)
  }
  window.chiyo.setEditing({ isEditing: false })
  return true
}
const finish = async (e: PointerEvent) => {
  if (!active || active.id !== e.pointerId) return
  const { existing, revision } = active
  move({ event: e, isFinal: true })
  const points = sketch.value
  cancel()
  if (!asset.value || !props.tool) return
  const id = props.layer.id
  const pageId = props.paper.id
  const session = documentKey.value
  isSaving.value = true
  try {
    const region = drawRegion({
      layer: props.layer,
      asset: asset.value,
      boundary: boundary.value,
      points,
      zoom: props.zoom,
      existing,
    })
    const operationResult = await commandService.execute(
      { type: 'region.set', id, pageId, region },
      revision,
    )
    if (
      operationResult.success &&
      props.tool &&
      session === documentKey.value &&
      selected.value?.id === id &&
      selected.value.regions?.some((r) => r.id === region.id)
    ) {
      editorSelection.selectRegion(region.id)
    }
  } catch (cause) {
    editorFeedback.notify(outcome.fromIssue(cause, '请重新圈选轮廓').message)
  } finally {
    isSaving.value = false
  }
}
watch([() => props.layer.assetId, () => props.tool, activeRegionId], () => cancel())
onUnmounted(() => cancel())
defineExpose({ cancel, drawing: isDrawing })
const handleOutsidePointerDown = (event: PointerEvent) => {
  if (event.button !== 0) return
  editorFeedback.notify('请从所选画稿内起笔')
}
</script>
