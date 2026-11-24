<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Page } from '../../../shared/model'
import type { Point } from '../../../shared/panel-geometry'
import PanelEditDesk from './PanelEditDesk.vue'
import { draftFrame } from '../../../shared/draft-studio'
import { assetUrl, state, execute, error } from '../editor'
const props = defineProps<{ page: Page }>()
const anchor = computed(() => props.page.approvedDraft!)
const project = computed(() => state.value!.project)
const base = computed(() => project.value.assets.find((a) => a.id === anchor.value.assetId)!)
const panels = computed(() => props.page.layers.filter((l) => l.kind === 'panel' && l.draftFrame))
const selected = ref(panels.value[0]?.id ?? '')
const panel = computed(() => panels.value.find((l) => l.id === selected.value))
const mode = ref<'rect' | 'polygon'>('rect')
const points = ref<Point[]>([])
const start = ref<Point>()
const svg = ref<SVGSVGElement>()
const message = ref('')
watch(mode, () => {
  start.value = undefined
  points.value = []
})
const outline = (p: Point[]) => p.map((v) => v.join(',')).join(' ')
function pos(e: PointerEvent): Point {
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(
    svg.value!.getScreenCTM()!.inverse(),
  )
  return [
    Math.round(Math.min(base.value.width, Math.max(0, pt.x))),
    Math.round(Math.min(base.value.height, Math.max(0, pt.y))),
  ]
}
function down(e: PointerEvent) {
  if (state.value?.busy || e.button !== 0) return
  const pt = pos(e)
  if (mode.value === 'polygon') {
    if (points.value.length < 12) points.value = [...points.value, pt]
    return
  }
  svg.value?.setPointerCapture(e.pointerId)
  start.value = pt
  points.value = []
}
function move(e: PointerEvent) {
  if (!start.value) return
  const [x, y] = start.value
  const [x1, y1] = pos(e)
  const l = Math.min(x, x1)
  const t = Math.min(y, y1)
  const r = Math.max(x, x1)
  const b = Math.max(y, y1)
  points.value = [
    [l, t],
    [r, t],
    [r, b],
    [l, b],
  ]
}
function cancelCut() {
  start.value = undefined
  points.value = []
}
function up(e: PointerEvent) {
  if (start.value) {
    move(e)
    start.value = undefined
  }
}
async function add() {
  try {
    const frame = draftFrame(points.value, crypto.randomUUID())
    const id = crypto.randomUUID()
    await execute({ type: 'draft.cut', pageId: props.page.id, panelId: id, frame })
    if (error.value) throw new Error(error.value)
    selected.value = id
    points.value = []
    message.value = ''
  } catch (e) {
    message.value = String(e)
  }
}
</script>
<template>
  <div class="cut-studio">
    <section>
      <h3>{{ page.name }} · 已确认底稿</h3>
      <p>按阅读顺序划格。矩形用拖动，斜格逐点沿边框圈选。</p>
      <div class="cut-tools">
        <select
          v-model="mode"
          aria-label="划格方式"
        >
          <option value="rect">矩形</option>
          <option value="polygon">多边形</option></select
        ><button
          :disabled="!points.length"
          @click="points = mode === 'polygon' ? points.slice(0, -1) : []"
        >
          撤回取点</button
        ><button
          :disabled="points.length < 3 || state?.busy"
          @click="add"
        >
          加入画格
        </button>
      </div>
      <svg
        ref="svg"
        aria-label="已锚定底稿划格"
        :viewBox="'0 0 ' + base.width + ' ' + base.height"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="cancelCut"
      >
        <image
          :href="assetUrl(base.id)"
          :width="base.width"
          :height="base.height"
        />
        <g
          v-for="(l, i) in panels"
          :key="l.id"
        >
          <polygon
            :points="
              outline(
                l.draftFrame!.vertices.map(([x, y]) => [
                  l.draftFrame!.left + x * l.draftFrame!.width,
                  l.draftFrame!.top + y * l.draftFrame!.height,
                ]),
              )
            "
            fill="none"
            :stroke="l.id === selected ? '#d65b89' : '#249a93'"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
          />
          <text
            :x="l.draftFrame!.left + 4"
            :y="l.draftFrame!.top + 24"
            font-size="22"
            fill="#bf2c62"
            stroke="white"
            stroke-width="3"
            paint-order="stroke"
          >
            {{ i + 1 }}
          </text>
        </g>
        <polyline
          v-if="points.length"
          :points="outline(points)"
          fill="#dd719955"
          stroke="#df5483"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <label v-if="panels.length"
        >当前画格<select
          v-model="selected"
          aria-label="当前画格"
        >
          <option
            v-for="l in panels"
            :key="l.id"
            :value="l.id"
          >
            {{ l.name }} · {{ l.width.toFixed(0) }} × {{ l.height.toFixed(0) }} px
          </option>
        </select></label
      >
    </section>
    <PanelEditDesk
      v-if="panel"
      :key="panel.id"
      :page="page"
      :panel="panel"
      source="draft"
    />
    <p v-else>划出第一格后，可为这一格选择参考素材并修订。</p>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
  </div>
</template>
<style scoped>
.cut-studio {
  display: grid;
  grid-template-columns: minmax(260px, 1.15fr) minmax(250px, 1fr);
  gap: 16px;
}

.cut-studio section,
.cut-studio section > label {
  display: grid;
  align-content: start;
  gap: 7px;
  min-width: 0;
}

.cut-tools {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.cut-studio svg {
  width: 100%;
  height: 52vh;
  touch-action: none;
  background: #25252a;
  cursor: crosshair;
}

@media (width <= 740px) {
  .cut-studio {
    grid-template-columns: 1fr;
  }
}
</style>
