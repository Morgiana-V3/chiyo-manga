<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import { makeLayer, type Layer } from '../../../shared/model'
import { defaultMotion, motionSchema, type MotionLines } from '../../../shared/motion-lines'
import { state, page, execute, error } from '../editor'
import { renderPrintPage } from '../print-page'
const props = defineProps<{ layer: Layer }>()
const dialog = ref<HTMLDialogElement>()
const svg = ref<SVGSVGElement>()
const active = ref(false)
const guides = ref(true)
const target = ref<'contact' | 'end'>('contact')
const spec = ref<MotionLines>(defaultMotion())
const width = ref(3)
const ink = ref('#171717')
const adding = computed(() => props.layer.kind === 'panel')
const draftId = ref('')
const object = computed(() => {
  const p = props.layer
  const common = { motion: spec.value, strokeWidth: width.value, fill: ink.value }
  return adding.value
    ? makeLayer('effect', {
        id: draftId.value,
        effect: 'action',
        name: spec.value.mode === 'tap' ? '敲击动作线' : '平移动作线',
        x: p.x,
        y: p.y,
        width: p.width,
        height: p.height,
        rotation: p.rotation,
        parentId: p.id,
        folderId: p.folderId,
        ...common,
      })
    : { ...p, ...common }
})
const valid = computed(
  () =>
    motionSchema.safeParse(spec.value).success &&
    Number.isFinite(width.value) &&
    width.value > 0 &&
    width.value <= 40,
)
const key = computed(() =>
  active.value && valid.value ? JSON.stringify([object.value, state.value?.project.revision]) : '',
)
const image = ref('')
const printed = ref('')
const problem = ref('')
let timer: ReturnType<typeof setTimeout>
let running = false
let again = false
async function preview() {
  const p = page.value
  const request = key.value
  if (!p || !request) return
  if (running) {
    again = true
    return
  }
  running = true
  try {
    const layer: Layer = JSON.parse(JSON.stringify(object.value))
    const layers = adding.value
      ? [...p.layers, layer]
      : p.layers.map((l) => (l.id === layer.id ? layer : l))
    const frame = { ...layer, shape: 'rectangle' as const }
    const result = await renderPrintPage({ ...p, layers }, frame)
    if (key.value === request) {
      image.value = result
      printed.value = request
      problem.value = ''
    }
  } catch (e) {
    if (key.value === request) problem.value = String(e)
  } finally {
    running = false
    if (again) {
      again = false
      void preview()
    }
  }
}
watch(key, () => {
  clearTimeout(timer)
  if (key.value) timer = setTimeout(preview, 80)
})
onBeforeUnmount(() => {
  active.value = false
  clearTimeout(timer)
})
function open() {
  spec.value = props.layer.motion ? JSON.parse(JSON.stringify(props.layer.motion)) : defaultMotion()
  width.value = adding.value ? 3 : props.layer.strokeWidth || 3
  ink.value = adding.value || props.layer.fill === 'none' ? '#171717' : props.layer.fill
  draftId.value = crypto.randomUUID()
  guides.value = true
  target.value = 'contact'
  printed.value = ''
  image.value = ''
  problem.value = ''
  active.value = true
  dialog.value?.showModal()
}
let drag: number | undefined
function setPoint(x: number, y: number) {
  spec.value[target.value] = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]
}
function place(e: PointerEvent) {
  const m = svg.value?.getScreenCTM()
  if (!m) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
  setPoint(p.x / props.layer.width, p.y / props.layer.height)
}
function down(e: PointerEvent) {
  if (!guides.value || e.button !== 0) return
  const handle = (e.target as Element).getAttribute('data-point')
  if (handle === 'end' || handle === 'contact') target.value = handle
  drag = e.pointerId
  svg.value?.setPointerCapture(drag)
  place(e)
}
function nudge(e: KeyboardEvent) {
  if (!guides.value || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  const [x, y] = spec.value[target.value]
  const step = e.shiftKey ? 10 : 1
  setPoint(
    x +
      (step * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft'))) / props.layer.width,
    y + (step * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'))) / props.layer.height,
  )
}
async function apply() {
  if (!key.value || key.value !== printed.value) return
  const layer: Layer = JSON.parse(JSON.stringify(object.value))
  if (adding.value) await execute({ type: 'layer.add', layer })
  else
    await execute({
      type: 'layer.update',
      id: layer.id,
      patch: { motion: layer.motion, strokeWidth: layer.strokeWidth, fill: layer.fill },
    })
  if (error.value) problem.value = error.value
  else dialog.value?.close()
}
const handles = ['contact', 'end'] as const
</script>
<template>
  <button @click="open">{{ adding ? '在本格画动作线' : '编辑动作线' }}</button>
  <dialog
    ref="dialog"
    aria-label="局部动作线"
    class="motion-dialog"
    @close="active = false"
  >
    <header class="section-heading">
      <h2>局部动作线</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div
      v-if="active"
      class="motion-layout"
    >
      <svg
        ref="svg"
        :viewBox="`0 0 ${layer.width} ${layer.height}`"
        tabindex="0"
        aria-label="动作线定位"
        @pointerdown="down"
        @pointermove="
          (e) => {
            if (drag === e.pointerId) place(e)
          }
        "
        @pointerup="drag = undefined"
        @lostpointercapture="drag = undefined"
        @keydown="nudge"
      >
        <image
          v-if="image"
          :href="image"
          :width="layer.width"
          :height="layer.height"
        />
        <g v-if="guides">
          <line
            :x1="spec.contact[0] * layer.width"
            :y1="spec.contact[1] * layer.height"
            :x2="spec.end[0] * layer.width"
            :y2="spec.end[1] * layer.height"
            stroke="#b84c29"
            stroke-dasharray="4 4"
            vector-effect="non-scaling-stroke"
          />
          <circle
            v-for="h in handles"
            :key="h"
            :data-point="h"
            :cx="spec[h][0] * layer.width"
            :cy="spec[h][1] * layer.height"
            :r="Math.min(layer.width, layer.height) * 0.017"
            :fill="target === h ? '#d95023' : '#fafafa'"
            stroke="#713716"
            vector-effect="non-scaling-stroke"
          />
        </g>
      </svg>
      <div class="motion-fields">
        <label
          >线型<select v-model="spec.mode">
            <option value="tap">敲击 · 扇形</option>
            <option value="slide">平移 · 并行</option>
          </select></label
        >
        <label
          >定位点<select v-model="target">
            <option value="contact">动作落点</option>
            <option value="end">线尾方向</option>
          </select></label
        >
        <p>在画面点选或拖动落点和线尾。方向键微调，按住 Shift 移动十像素。</p>
        <label
          >线条数<input
            v-model.number="spec.count"
            type="number"
            min="2"
            max="16"
        /></label>
        <label
          >张开幅度<input
            v-model.number="spec.spread"
            type="range"
            min="0.1"
            max="1.5"
            step="0.01"
        /></label>
        <label
          >落点留空<input
            v-model.number="spec.gap"
            type="range"
            min="0"
            max="0.75"
            step="0.01"
        /></label>
        <label
          >线宽 px<input
            v-model.number="width"
            type="number"
            min="0.1"
            max="40"
            step="0.1"
        /></label>
        <label
          >墨色<input
            v-model="ink"
            type="color"
        /></label>
        <label
          ><input
            v-model="guides"
            type="checkbox"
          />显示定位点</label
        >
        <p
          v-if="!valid"
          role="status"
        >
          请拉开定位点，并检查线数与线宽。
        </p>
        <p
          v-if="problem"
          role="status"
        >
          {{ problem }}
        </p>
        <button
          :disabled="!key || key !== printed || state?.busy"
          @click="apply"
        >
          采用动作线
        </button>
      </div>
    </div>
  </dialog>
</template>
<style scoped lang="less">
.motion-dialog {
  width: min(900px, 94vw);
  max-height: 92vh;
  overflow: auto;
}

.motion-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(150px, 200px);
  gap: 14px;
  align-items: start;
}

.motion-layout svg {
  width: 100%;
  max-height: 70vh;
  min-height: 160px;
  touch-action: none;
  background: #ddd;
  cursor: crosshair;
}

.motion-fields {
  display: grid;
  gap: 6px;
}

.motion-fields p {
  font-size: 12px;
  margin: 0;
}
</style>
