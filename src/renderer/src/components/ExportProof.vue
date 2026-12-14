<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Scan, ZoomIn } from 'lucide-vue-next'
import { folioLabel } from '../../../shared/book-spreads'
import type { publicationPages } from '../../../shared/model'
import { cropLines, type PressGeometry } from '../../../shared/print-edition'
import { state, run } from '../editor'
import { renderWorkspacePage } from '../print-page'
import AppSelect from './AppSelect.vue'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{
  sheets: ReturnType<typeof publicationPages>
  press?: PressGeometry
  gray: boolean
  marks: boolean
  disabled?: boolean
}>()
const selected = defineModel<string>({ required: true })
const options = computed(() =>
  props.sheets.map(({ page, start, end }) => ({
    value: page.id,
    label: folioLabel(start, end) + ' · ' + page.name,
  })),
)
const index = computed(() => props.sheets.findIndex(({ page }) => page.id === selected.value))
const paper = computed(() => props.sheets[index.value]?.page)
const trim = ref(false)
const actual = ref(false)
const raster = ref('')
const loading = ref(false)
const viewport = ref<HTMLElement>()
const scale = window.devicePixelRatio || 1
const box = computed(() => {
  const g = props.press
  if (!g) return `0 0 ${paper.value?.width ?? 1} ${paper.value?.height ?? 1}`
  if (trim.value) return [g.trimX, g.trimX, g.trimW, g.trimH].join(' ')
  return [0, 0, g.mediaW, g.mediaH].join(' ')
})
const crop = computed(() => {
  const g = props.press
  if (!g) return undefined
  if (trim.value) return { edge: g.trimX, width: g.trimW, height: g.trimH }
  return { edge: g.bleedX, width: g.bleedW, height: g.bleedH }
})
watch([selected, () => state.value?.project.revision], () => {
  actual.value = false
  raster.value = ''
})
function step(by: number) {
  const next = props.sheets[index.value + by]?.page.id
  if (next) selected.value = next
}
async function pixels() {
  if (actual.value || raster.value) {
    actual.value = !actual.value
    return
  }
  const page = paper.value
  const revision = state.value?.project.revision
  if (!page || loading.value) return
  loading.value = true
  try {
    await run(async () => {
      const url = await renderWorkspacePage([page], page.id)
      if (page.id === paper.value?.id && revision === state.value?.project.revision) {
        raster.value = url
        actual.value = true
      }
    })
  } finally {
    loading.value = false
  }
}
let drag: { id: number; x: number; y: number } | undefined
function down(e: PointerEvent) {
  const view = viewport.value
  if (!view || e.button || !actual.value || drag) return
  drag = { id: e.pointerId, x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop }
  view.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!viewport.value || drag?.id !== e.pointerId) return
  viewport.value.scrollTo(drag.x - e.clientX, drag.y - e.clientY)
}
function clear() {
  drag = undefined
}
watch(actual, clear)
</script>

<template>
  <section
    class="export-proof"
    aria-label="出稿预览"
  >
    <div class="proof-nav">
      <button
        type="button"
        aria-label="上一张原稿"
        :disabled="index <= 0 || disabled"
        @click="step(-1)"
      >
        <ChevronLeft :size="16" />
      </button>
      <AppSelect
        v-model="selected"
        aria-label="校样页"
        :options="options"
        :disabled="disabled || !sheets.length"
      />
      <button
        type="button"
        aria-label="下一张原稿"
        :disabled="index < 0 || index === sheets.length - 1 || disabled"
        @click="step(1)"
      >
        <ChevronRight :size="16" />
      </button>
    </div>

    <div
      ref="viewport"
      class="preview-window"
      :class="{ actual, gray }"
      @pointerdown="down"
      @pointermove="move"
      @lostpointercapture="clear"
    >
      <template v-if="paper && state">
        <img
          v-if="actual && raster"
          :src="raster"
          :width="paper.width"
          :height="paper.height"
          draggable="false"
          :style="{ width: paper.width / scale + 'px' }"
          alt="所选页成稿校样"
        />
        <svg
          v-else
          :viewBox="box"
          class="sheet"
          :style="{ aspectRatio: box.split(' ').slice(2).join(' / ') }"
          aria-label="版面预览"
        >
          <template v-if="press && crop">
            <rect
              :width="press.mediaW"
              :height="press.mediaH"
              fill="#fff"
            />
            <svg
              :x="crop.edge"
              :y="crop.edge"
              :width="crop.width"
              :height="crop.height"
              overflow="hidden"
            >
              <svg
                :x="press.x - crop.edge"
                :y="press.y - crop.edge"
                :width="press.imageW"
                :height="press.imageH"
              >
                <ManuscriptThumbnail
                  :page="paper"
                  :assets="state.project.assets"
                  eager
                />
              </svg>
            </svg>
            <g
              v-if="marks && !trim"
              stroke="#171717"
              :stroke-width="(0.25 * 25.4) / 72"
            >
              <line
                v-for="([x1, y1, x2, y2], i) in cropLines(press)"
                :key="i"
                :x1="x1"
                :y1="y1"
                :x2="x2"
                :y2="y2"
              />
            </g>
            <rect
              v-if="!trim && press.trimX > 0"
              :x="press.trimX"
              :y="press.trimX"
              :width="press.trimW"
              :height="press.trimH"
              stroke="#858585"
              stroke-dasharray="4 3"
              vector-effect="non-scaling-stroke"
              fill="none"
            />
          </template>
          <ManuscriptThumbnail
            v-else
            :page="paper"
            :assets="state.project.assets"
            eager
          />
        </svg>
      </template>
      <p v-else>请选择有效的页码范围</p>
    </div>
    <small v-if="paper">
      <template v-if="press && !actual">
        净裁 {{ +press.trimW.toFixed(1) }} × {{ +press.trimH.toFixed(1) }} mm ·
        {{ Math.round(press.effectiveDpi) }} DPI
      </template>
      <template v-else> {{ paper.width }} × {{ paper.height }} px · {{ paper.dpi }} DPI </template>
    </small>
    <div class="proof-tools">
      <button
        v-if="press && !actual"
        type="button"
        :aria-pressed="trim"
        data-tooltip="切换含出血和净裁后的版面"
        @click="trim = !trim"
      >
        <Scan :size="14" />净裁后
      </button>
      <button
        type="button"
        :disabled="disabled || loading || !paper"
        :aria-pressed="actual"
        :data-tooltip="actual ? '返回版面预览' : '以原稿像素查看，拖动可平移'"
        @click="pixels"
      >
        <ZoomIn :size="14" />{{
          loading ? '生成校样中…' : actual ? '返回版面预览' : '成稿像素 100%'
        }}
      </button>
    </div>
  </section>
</template>
<style scoped lang="less">
.export-proof {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
  min-height: 0;
  min-width: 0;
  background: var(--surface-sunken);
  border-right: 1px solid var(--line);
}

.proof-nav,
.proof-tools {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
}

.proof-nav > button {
  padding: 6px 8px;
}

.proof-tools button[aria-pressed='true'] {
  color: var(--text);
  background: var(--control-hover);
}

.preview-window {
  overflow: hidden;
  flex: 1;
  min-height: 0;
  display: grid;
  place-items: center;
  grid-template-rows: minmax(0, 1fr);
  grid-template-columns: minmax(0, 1fr);
  color: var(--text-muted);
}

.sheet {
  display: block;
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  overflow: hidden;
}

.preview-window.actual {
  display: block;
  overflow: auto;
  touch-action: none;
  cursor: grab;
  user-select: none;

  &:active {
    cursor: grabbing;
  }

  img {
    height: auto;
    display: block;
    margin: auto;
  }
}

.preview-window.gray > img,
.preview-window.gray > .sheet {
  filter: grayscale(1);
}

small {
  display: block;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--text-muted);
}
</style>
