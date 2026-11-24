<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import {
  defaultSoundCurve,
  fitSoundBounds,
  soundCurveSchema,
  validSoundText,
  type SoundCurve,
  type SoundPoint,
} from '../../../shared/sound-lettering'
import type { Layer } from '../../../shared/model'
import { state, page, execute, error } from '../editor'
import { renderPrintPage } from '../print-page'
const props = defineProps<{ layer: Layer; create?: boolean }>()
const dialog = ref<HTMLDialogElement>()
const svg = ref<SVGSVGElement>()
const local = ref<SVGGElement>()
const active = ref(false)
const selected = ref(0)
const curve = ref<SoundCurve>(defaultSoundCurve())
const text = ref('')
const font = ref(36)
const ink = ref('#191919')
const guides = ref(true)
const zoom = ref(false)
const image = ref('')
const problem = ref('')
const printed = ref('')
const model = computed(() => ({
  ...props.layer,
  soundCurve: curve.value,
  text: text.value,
  fontSize: font.value,
  stroke: ink.value,
}))
const warning = computed(() => {
  if (!validSoundText(text.value)) return '请填写 1 至 96 个单行字符'
  if (!Number.isFinite(font.value) || font.value < 8 || font.value > 300)
    return '字号范围是 8 至 300 像素'
  if (!soundCurveSchema.safeParse(curve.value).success) return '请拉开起止点，并检查排版参数'
  return ''
})
const key = computed(() => JSON.stringify([model.value, state.value?.project.revision]))
const rect = computed(() => {
  const l = props.layer
  const p = page.value
  const frame = p?.layers.find((x) => x.id === l.parentId)
  const box = zoom.value ? l : (frame ?? p)
  if (!box) return '0 0 1 1'
  if (!('x' in box)) return `0 0 ${box.width} ${box.height}`
  const angle = (box.rotation * Math.PI) / 180
  const cos = Math.abs(Math.cos(angle))
  const sin = Math.abs(Math.sin(angle))
  const w = box.width * cos + box.height * sin
  const h = box.height * cos + box.width * sin
  const margin = zoom.value ? font.value * 0.7 : 5
  return [
    box.x + box.width / 2 - w / 2 - margin,
    box.y + box.height / 2 - h / 2 - margin,
    w + 2 * margin,
    h + 2 * margin,
  ].join(' ')
})
const handles = computed(() =>
  curve.value.points.map(([x, y]) => [x * props.layer.width, y * props.layer.height]),
)
const label = ['起字', '弯曲', '收字']
let running = false
let serial = 0
let timer: ReturnType<typeof setTimeout>
let drag: number | undefined
function queue() {
  serial++
  clearTimeout(timer)
  if (active.value && !warning.value) timer = setTimeout(preview, 90)
}
async function preview() {
  if (running || !active.value || warning.value || !page.value) return
  running = true
  const now = serial
  const request = key.value
  const p = page.value
  try {
    const draft = JSON.parse(JSON.stringify(model.value)) as Layer
    const layers = props.create
      ? [...p.layers, draft]
      : p.layers.map((l) => (l.id === props.layer.id ? draft : l))
    const output = await renderPrintPage({ ...p, layers })
    if (active.value && now === serial) {
      image.value = output
      printed.value = request
      problem.value = ''
    }
  } catch (e) {
    if (now === serial) problem.value = String(e)
  } finally {
    running = false
    if (now !== serial && active.value) queue()
  }
}
watch([key, active], queue)
onBeforeUnmount(() => {
  active.value = false
  clearTimeout(timer)
  serial++
})
function open() {
  curve.value = props.layer.soundCurve
    ? JSON.parse(JSON.stringify(props.layer.soundCurve))
    : defaultSoundCurve()
  text.value = props.layer.text
  font.value = props.layer.fontSize
  ink.value = props.layer.stroke === 'none' ? '#191919' : props.layer.stroke
  selected.value = 0
  guides.value = true
  zoom.value = false
  image.value = ''
  printed.value = ''
  problem.value = ''
  active.value = true
  dialog.value?.showModal()
}
function place(e: PointerEvent) {
  const m = local.value?.getScreenCTM()
  if (!m) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
  curve.value.points[selected.value] = [
    Math.max(0, Math.min(1, p.x / props.layer.width)),
    Math.max(0, Math.min(1, p.y / props.layer.height)),
  ]
}
function down(e: PointerEvent) {
  if (!guides.value || e.button !== 0) return
  const n = (e.target as Element).getAttribute('data-handle')
  if (n !== null) selected.value = Number(n)
  drag = e.pointerId
  svg.value?.setPointerCapture(e.pointerId)
  place(e)
}
function nudge(e: KeyboardEvent) {
  const shift = e.shiftKey ? 10 : 1
  const dx = shift / props.layer.width
  const dy = shift / props.layer.height
  const dirs: Record<string, SoundPoint> = {
    ArrowLeft: [-dx, 0],
    ArrowRight: [dx, 0],
    ArrowUp: [0, -dy],
    ArrowDown: [0, dy],
  }
  const d = dirs[e.key]
  if (!d) return
  e.preventDefault()
  const p = curve.value.points[selected.value]
  curve.value.points[selected.value] = [
    Math.max(0, Math.min(1, p[0] + d[0])),
    Math.max(0, Math.min(1, p[1] + d[1])),
  ]
}
async function apply(remove = false) {
  if (!remove && (warning.value || printed.value !== key.value)) return
  if (props.create) {
    const layer = fitSoundBounds(JSON.parse(JSON.stringify(model.value)))
    await execute({
      type: 'layer.add',
      layer: { ...layer, name: '拟声 · ' + layer.text.slice(0, 150) },
    })
  } else
    await execute({
      type: 'layer.update',
      id: props.layer.id,
      patch: remove
        ? { soundCurve: null }
        : {
            text: text.value,
            fontSize: font.value,
            stroke: ink.value,
            soundCurve: JSON.parse(JSON.stringify(curve.value)),
          },
    })
  if (error.value) problem.value = error.value
  else dialog.value?.close()
}
</script>
<template>
  <button
    :disabled="state?.busy"
    @click="open"
  >
    <template v-if="create">在本格排拟声字</template
    ><template v-else>{{ layer.soundCurve ? '编辑拟声字' : '沿曲线排拟声字' }}</template>
  </button>
  <dialog
    ref="dialog"
    aria-label="拟声字排版"
    class="sound-dialog"
    @close="active = false"
  >
    <header class="section-heading">
      <h2>拟声字排版</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div
      v-if="active && page"
      class="sound-grid"
    >
      <svg
        ref="svg"
        :viewBox="rect"
        aria-label="拟声字曲线定位"
        tabindex="0"
        @keydown="nudge"
        @pointerdown="down"
        @pointermove="
          (e) => {
            if (drag === e.pointerId) place(e)
          }
        "
        @pointerup="drag = undefined"
        @lostpointercapture="drag = undefined"
      >
        <image
          v-if="image"
          :href="image"
          :width="page.width"
          :height="page.height"
        />
        <g
          ref="local"
          :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
        >
          <g
            v-if="guides"
            fill="none"
            stroke="#bf4b2c"
          >
            <rect
              :width="layer.width"
              :height="layer.height"
              stroke-dasharray="5 5"
              vector-effect="non-scaling-stroke"
            />
            <path
              :d="`M ${handles[0]} Q ${handles[1]} ${handles[2]}`"
              vector-effect="non-scaling-stroke"
            />
            <circle
              v-for="([x, y], i) in handles"
              :key="i"
              :data-handle="i"
              :cx="x"
              :cy="y"
              :r="Math.max(4, Math.min(layer.width, layer.height) * 0.06)"
              :fill="selected === i ? '#bf4b2c' : 'white'"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
          </g>
        </g>
      </svg>
      <div class="sound-fields">
        <label>拟声内容<input v-model="text" /></label>
        <div class="button-row">
          <button
            v-for="(name, i) in label"
            :key="name"
            :aria-pressed="selected === i"
            @click="selected = i"
          >
            {{ name }}
          </button>
        </div>
        <label
          ><input
            v-model="guides"
            type="checkbox"
          />显示曲线控制点</label
        ><label
          ><input
            v-model="zoom"
            type="checkbox"
          />放大文字区域</label
        >
        <label
          >字形<select v-model="curve.face">
            <option value="hei">黑体</option>
            <option value="song">宋体</option>
          </select></label
        >
        <label
          >起始字号<input
            v-model.number="font"
            type="number"
            min="8"
            max="300"
        /></label>
        <label
          >末字倍率 {{ curve.endSize
          }}<input
            v-model.number="curve.endSize"
            type="range"
            min=".25"
            max="2.5"
            step=".05"
        /></label>
        <label
          >末字不透明度 {{ Math.round(curve.endOpacity * 100) }}%<input
            v-model.number="curve.endOpacity"
            type="range"
            min=".1"
            max="1"
            step=".05"
        /></label>
        <label
          >描边宽度 {{ curve.outline
          }}<input
            v-model.number="curve.outline"
            type="range"
            min="0"
            max="16"
            step=".5"
        /></label>
        <div class="sound-colors">
          <label
            >字色<input
              v-model="ink"
              type="color" /></label
          ><label
            >描边色<input
              v-model="curve.border"
              type="color"
          /></label>
        </div>
        <label
          ><input
            v-model="curve.tangent"
            type="checkbox"
          />字随曲线转向</label
        >
        <p role="status">
          {{ warning || problem || (printed === key ? '成页预览已更新' : '正在更新成页预览…') }}
        </p>
        <button
          :disabled="!!warning || printed !== key || state?.busy"
          @click="apply()"
        >
          应用排版
        </button>
        <button
          v-if="layer.soundCurve && !create"
          :disabled="state?.busy"
          @click="apply(true)"
        >
          恢复普通文字
        </button>
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.sound-dialog {
  width: min(960px, 94vw);
  max-height: 94vh;
  padding: 18px;
}

.sound-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 206px;
  gap: 16px;
  align-items: start;
}

.sound-grid svg {
  width: 100%;
  max-height: 72vh;
  min-height: 240px;
  background: #e4e4e4;
  touch-action: none;
  cursor: crosshair;
}

.sound-fields {
  display: grid;
  gap: 6px;
}

.sound-fields input[type='range'],
.sound-fields select {
  width: 100%;
}

.sound-fields button[aria-pressed='true'] {
  outline: 2px solid #b64d2b;
}

.sound-colors {
  display: flex;
  gap: 10px;
}
</style>
