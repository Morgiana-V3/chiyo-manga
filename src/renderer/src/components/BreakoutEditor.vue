<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, useId } from 'vue'
import LayerVisual from './LayerVisual.vue'
import type { Layer, Page } from '../../../shared/model'
import { area, localPoint, panelVertices, type Point } from '../../../shared/panel-geometry'
import { composition } from '../board/composition-context'
import { annotationHitPanel } from '../../../shared/annotations'
import { paperPolygon, toggleBreakoutTarget } from '../../../shared/breakout'
import { execute, notice, state, error } from '../editor'
const props = defineProps<{ page: Page; layer: Layer; zoom: number }>()
const draft = ref<Point[]>([])
const busy = ref(false)
const outsideId = 'breakout-source-' + useId()
const parent = computed(() => props.page.layers.find((p) => p.id === props.layer.parentId))
const panelOutline = computed(() =>
  parent.value
    ? paperPolygon(parent.value, panelVertices(parent.value))
        .map((p) => p.join(','))
        .join(' ')
    : '',
)
const outline = (p: Point[]) =>
  paperPolygon(props.layer, p)
    .map((v) => v.join(','))
    .join(' ')
const polygons = computed(() => props.layer.breakoutMask?.polygons ?? [])
async function close() {
  if (
    composition.pickingBreakoutTargets ||
    busy.value ||
    draft.value.length < 3 ||
    !area(draft.value)
  )
    return
  if (polygons.value.length >= 16) {
    notice.value = '每层最多圈选 16 块'
    return
  }
  busy.value = true
  try {
    await execute({
      type: 'layer.update',
      pageId: props.page.id,
      id: props.layer.id,
      patch: {
        breakout: false,
        breakoutMask: { ...props.layer.breakoutMask, polygons: [...polygons.value, draft.value] },
      },
    })
    if (!error.value) draft.value = []
  } finally {
    busy.value = false
  }
}
function undoPoint(e: KeyboardEvent) {
  if (
    draft.value.length &&
    !e.shiftKey &&
    (e.ctrlKey || e.metaKey) &&
    e.key.toLowerCase() === 'z' &&
    !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)
  ) {
    e.preventDefault()
    e.stopImmediatePropagation()
    draft.value.pop()
  }
}
onMounted(() => window.addEventListener('keydown', undoPoint, true))
onUnmounted(() => window.removeEventListener('keydown', undoPoint, true))
function add(e: MouseEvent) {
  if (e.detail > 1 || busy.value || state.value?.busy) return
  const matrix = (e.currentTarget as SVGElement).ownerSVGElement?.getScreenCTM()
  if (!matrix) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
  if (composition.pickingBreakoutTargets) {
    const hit = annotationHitPanel(props.page, p.x, p.y)?.panel
    if (hit && hit.id !== props.layer.parentId && props.layer.breakoutMask) {
      try {
        void execute({
          type: 'layer.update',
          pageId: props.page.id,
          id: props.layer.id,
          patch: { breakoutMask: toggleBreakoutTarget(props.layer, hit.id) },
        })
      } catch (e) {
        notice.value = String(e)
      }
    }
    return
  }
  const [x, y] = localPoint(props.layer, [p.x, p.y])
  const first = draft.value[0]
  if (
    first &&
    draft.value.length >= 3 &&
    Math.hypot(x - first[0] * props.layer.width, y - first[1] * props.layer.height) * props.zoom < 8
  ) {
    void close()
    return
  }
  if (x < 0 || y < 0 || x > props.layer.width || y > props.layer.height) {
    notice.value = '请在图片范围内圈选'
    return
  }
  if (draft.value.length < 128) draft.value.push([x / props.layer.width, y / props.layer.height])
}
</script>
<template>
  <g
    data-editor-only="true"
    @pointerdown.stop
    @pointerup.stop
    @click.stop="add"
    @dblclick.stop.prevent="close"
  >
    <g
      v-if="!composition.pickingBreakoutTargets"
      pointer-events="none"
    >
      <defs
        ><mask
          :id="outsideId"
          maskUnits="userSpaceOnUse"
          x="0"
          y="0"
          :width="page.width"
          :height="page.height"
        >
          <rect
            :width="page.width"
            :height="page.height"
            fill="white"
          />
          <polygon
            :points="panelOutline"
            fill="black"
          /> </mask
      ></defs>
      <g
        :mask="`url(#${outsideId})`"
        opacity=".45"
        ><LayerVisual :layer="layer"
      /></g>
    </g>
    <rect
      :width="page.width"
      :height="page.height"
      fill="transparent"
      cursor="crosshair"
    />
    <g
      pointer-events="none"
      fill="#edb26c"
      fill-opacity=".16"
      stroke="#edb26c"
      :stroke-width="1.5 / zoom"
    >
      <polygon
        v-for="(p, i) in polygons"
        :key="i"
        :points="outline(p)"
      />
      <polygon
        v-for="panel in page.layers.filter(
          (l) =>
            composition.pickingBreakoutTargets && layer.breakoutMask?.abovePanelIds?.includes(l.id),
        )"
        :key="panel.id"
        :points="
          paperPolygon(panel, panelVertices(panel))
            .map((p) => p.join(','))
            .join(' ')
        "
      />
      <polyline :points="outline(draft)" />
      <circle
        v-for="([x, y], i) in paperPolygon(layer, draft)"
        :key="i"
        :cx="x"
        :cy="y"
        :r="3 / zoom"
      />
    </g>
  </g>
</template>
