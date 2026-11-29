<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { cardImageId, isAnnotationCard, allBoardItems } from '../../../shared/board'
import type { AnnotationRegion, PageAnnotation } from '../../../shared/annotations'
import type { Point } from '../../../shared/panel-geometry'
import { area } from '../../../shared/panel-geometry'
import { assetUrl, execute, enqueueAnnotations, error, state } from '../editor'
import { useAnimatedDialog } from '../backdrop-close'
import AppSelect from './AppSelect.vue'
const props = defineProps<{ cardId: string }>()
const emit = defineEmits<{ close: [] }>()
const project = state.value!.project
const card = allBoardItems(project).find((i) => i.id === props.cardId)!
const asset = project.assets.find((a) => a.id === cardImageId(card))!
const view =
  card.kind === 'image' ? asset.referenceViews?.find((v) => v.id === card.viewId) : undefined
const frame = view ?? { left: 0, top: 0, width: asset.width, height: asset.height }
const dialog = ref<HTMLDialogElement>()
const svg = ref<SVGSVGElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const shape = ref<AnnotationRegion['shape']>('circle')
const whole = ref(false)
const prompt = ref('')
const reference = ref('')
const start = ref<Point>()
const cursor = ref<Point>()
const points = ref<Point[]>([])
const radius = ref(0.1)
const saving = ref(false)
const options = computed(() => [
  { label: '无参考图', value: '' },
  ...(state.value?.project.assets ?? []).map((a) => ({ label: a.name, value: a.id })),
])
const region = computed((): AnnotationRegion | undefined => {
  const a = start.value
  const b = cursor.value
  if (whole.value) return { shape: 'rect', center: [0.5, 0.5], rect: [0, 0, 1, 1] }
  if (shape.value === 'polygon') {
    const ring = points.value
    if (ring.length < 3 || area(ring) < 0.00001) return
    return {
      shape: 'polygon',
      points: ring,
      center: [
        ring.reduce((n, p) => n + p[0], 0) / ring.length,
        ring.reduce((n, p) => n + p[1], 0) / ring.length,
      ],
    }
  }
  if (!a) return
  if (shape.value === 'circle') return { shape: 'circle', center: a, radius: radius.value }
  if (!b) return
  const w = Math.abs(a[0] - b[0])
  const h = Math.abs(a[1] - b[1])
  if (w < 0.01 || h < 0.01) return
  return {
    shape: 'rect',
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), w, h],
  }
})
function selectShape(next: AnnotationRegion['shape']) {
  whole.value = false
  shape.value = next
  start.value = undefined
  points.value = []
}
function position(event: PointerEvent): Point {
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(
    svg.value!.getScreenCTM()!.inverse(),
  )
  return [Math.max(0, Math.min(1, p.x / frame.width)), Math.max(0, Math.min(1, p.y / frame.height))]
}
function down(e: PointerEvent) {
  if (e.button || whole.value) return
  const p = position(e)
  if (shape.value === 'polygon') {
    if (points.value.length < 128) points.value.push(p)
    return
  }
  start.value = p
  cursor.value = p
  svg.value?.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (svg.value?.hasPointerCapture(e.pointerId)) cursor.value = position(e)
}
async function submit() {
  if (!region.value || !prompt.value.trim() || saving.value || !isAnnotationCard(card)) return
  saving.value = true
  try {
    const now = new Date().toISOString()
    const annotation: PageAnnotation = {
      id: crypto.randomUUID(),
      index: 1 + Math.max(0, ...(card.annotations ?? []).map((a) => a.index)),
      cardSource: { assetId: asset.id, view },
      panelId: null,
      region: region.value,
      mode: whole.value ? 'whole-panel' : 'local',
      sourceMode: 'canvas',
      status: 'draft',
      prompt: prompt.value.trim(),
      references: reference.value ? [{ assetId: reference.value, role: 'style' }] : [],
      createdAt: now,
      updatedAt: now,
      candidateAssetIds: [],
    }
    await execute({ type: 'board.annotation.add', cardId: card.id, annotation })
    if (error.value) return
    close()
    await enqueueAnnotations([annotation.id], card.id)
  } finally {
    saving.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="card-annotation"
    aria-label="卡片批注修图"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <header>
      <strong>批注修图 · {{ card.title || asset.name }}</strong
      ><button @click="close()">关闭</button>
    </header>
    <div class="annotation-tools">
      <button
        v-for="(label, key) in { circle: '圆形 Pin', rect: '矩形框', polygon: '多边形' }"
        :key="key"
        :aria-pressed="!whole && shape === key"
        @click="selectShape(key)"
      >
        {{ label }}</button
      ><button
        :aria-pressed="whole"
        @click="whole = true"
      >
        整图
      </button>
    </div>
    <svg
      ref="svg"
      :viewBox="`0 0 ${frame.width} ${frame.height}`"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="move"
    >
      <svg
        :width="frame.width"
        :height="frame.height"
        overflow="hidden"
      >
        <image
          :x="-frame.left"
          :y="-frame.top"
          :width="asset.width"
          :height="asset.height"
          :href="assetUrl(asset.id)"
        />
      </svg>
      <g
        fill="#e87ca045"
        stroke="#e87ca0"
        :stroke-width="Math.min(frame.width, frame.height) * 0.005"
      >
        <rect
          v-if="region?.rect"
          :x="region.rect[0] * frame.width"
          :y="region.rect[1] * frame.height"
          :width="region.rect[2] * frame.width"
          :height="region.rect[3] * frame.height"
        />
        <circle
          v-else-if="shape === 'circle' && start"
          :cx="start[0] * frame.width"
          :cy="start[1] * frame.height"
          :r="radius * Math.min(frame.width, frame.height)"
        />
        <polygon
          v-else-if="shape === 'polygon'"
          :points="points.map((p) => [p[0] * frame.width, p[1] * frame.height].join(',')).join(' ')"
        />
      </g>
    </svg>
    <label v-if="!whole && shape === 'circle'"
      >Pin 半径<input
        v-model.number="radius"
        type="range"
        min=".01"
        max=".5"
        step=".01"
    /></label>
    <button
      v-if="!whole && shape === 'polygon' && points.length"
      @click="points.pop()"
    >
      撤回顶点
    </button>
    <label
      >修改指令<textarea
        v-model="prompt"
        rows="2"
        maxlength="4000"
      />
    </label>
    <label
      >参考图<AppSelect
        v-model="reference"
        :options="options"
    /></label>
    <button
      class="primary"
      :disabled="saving || !region || !prompt.trim()"
      @click="submit"
    >
      提交修图
    </button>
  </dialog>
</template>
<style scoped lang="less">
.card-annotation {
  width: min(520px, 90vw);
  max-height: 90vh;
  overflow: auto;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.card-annotation::backdrop {
  background: rgb(0 0 0 / 32%);
}

header,
.annotation-tools {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
}

header {
  justify-content: space-between;
}

.card-annotation > svg {
  display: block;
  width: 100%;
  height: min(44vh, 420px);
  background: #16171b;
  touch-action: none;
  cursor: crosshair;
}

button[aria-pressed='true'] {
  color: var(--accent);
}
</style>
