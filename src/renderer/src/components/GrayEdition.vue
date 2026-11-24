<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import { artworkLayers, isLayerVisible, orderedLayers } from '../../../shared/layers'
import { outsidePanel } from '../../../shared/panel-geometry'
import type { Page } from '../../../shared/model'
import {
  colorSpread,
  colorStats,
  grayLevel,
  onWhite,
  residualCount,
  type ColorStats,
} from '../../../shared/gray-edition'
import { execute, error, notice, page, state } from '../editor'
import { renderPrintPage } from '../print-page'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const projectId = state.value!.project.id
const pages = computed(() => state.value!.project.pages)
const selectedId = ref(page.value!.id)
const selected = computed(() => pages.value.find((p) => p.id === selectedId.value))
const rows = ref<Record<string, { stats?: ColorStats; error?: string }>>({})
const tolerance = ref(0)
const mode = ref<'source' | 'marked' | 'gray'>('marked')
const point = ref<[number, number]>([0, 0])
const preview = shallowRef<{ pixels: ImageData; url: string; stats: ColorStats }>()
const svg = ref<SVGSVGElement>()
const warning = ref('')
const saving = ref(false)
let scanSeq = 0
let viewSeq = 0
const completed = computed(() => Object.keys(rows.value).length)
const failed = computed(() => Object.values(rows.value).filter((row) => row.error).length)
const tinted = computed(
  () =>
    Object.values(rows.value).filter(
      (row) => row.stats && residualCount(row.stats, tolerance.value) > 0,
    ).length,
)

async function read(p: Page) {
  const url = await renderPrintPage(p)
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = p.width
  canvas.height = p.height
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(image, 0, 0)
  const pixels = ctx.getImageData(0, 0, p.width, p.height)
  return { url, pixels, stats: colorStats(pixels.data) }
}
function peak() {
  const v = preview.value
  if (!v) return
  const n = v.stats.peakIndex
  point.value = [n % v.pixels.width, Math.floor(n / v.pixels.width)]
}
async function scan() {
  const seq = ++scanSeq
  const work = pages.value
  rows.value = {}
  for (const p of work) {
    if (seq !== scanSeq) return
    try {
      const { stats } = await read(p)
      if (seq !== scanSeq) return
      rows.value[p.id] = { stats }
    } catch (e) {
      if (seq !== scanSeq) return
      rows.value[p.id] = { error: String(e) }
    }
  }
}
const revision = computed(() => state.value?.project.revision)
watch(revision, scan, { immediate: true })
watch(
  [selectedId, revision],
  async () => {
    const p = selected.value
    const seq = ++viewSeq
    preview.value = undefined
    warning.value = ''
    if (!p) return
    try {
      const data = await read(p)
      if (seq !== viewSeq) return
      preview.value = data
      peak()
    } catch (e) {
      if (seq === viewSeq) warning.value = String(e)
    }
  },
  { immediate: true },
)
const displayed = computed(() => {
  const v = preview.value
  if (!v) return ''
  if (mode.value === 'source') return v.url
  const { width, height, data } = v.pixels
  const output = new ImageData(width, height)
  const dest = output.data
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3]
    const r = onWhite(data[i], a)
    const g = onWhite(data[i + 1], a)
    const b = onWhite(data[i + 2], a)
    const l = grayLevel(r, g, b)
    const mark = mode.value === 'marked' && colorSpread(r, g, b) > tolerance.value
    dest[i] = mark ? 218 : l
    dest[i + 1] = mark ? 39 : l
    dest[i + 2] = mark ? 119 : l
    dest[i + 3] = 255
  }
  const cv = document.createElement('canvas')
  cv.width = width
  cv.height = height
  cv.getContext('2d')!.putImageData(output, 0, 0)
  return cv.toDataURL()
})
const sample = computed(() => {
  const p = preview.value?.pixels
  if (!p) return
  const [x, y] = point.value
  const i = (y * p.width + x) * 4
  return [0, 1, 2].map((c) => onWhite(p.data[i + c], p.data[i + 3])) as [number, number, number]
})
const frame = computed(() => {
  const p = selected.value
  if (!p) return
  const layers = artworkLayers(p.layers, 'final')
  return orderedLayers(layers)
    .reverse()
    .find(
      (l) =>
        l.kind === 'panel' &&
        isLayerVisible(layers, l) &&
        !outsidePanel(l, [point.value[0] + 0.5, point.value[1] + 0.5]),
    )
})
function pick(e: PointerEvent) {
  const p = selected.value
  const m = svg.value?.getScreenCTM()
  if (!p || !m) return
  const loc = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
  if (loc.x >= 0 && loc.x < p.width && loc.y >= 0 && loc.y < p.height)
    point.value = [Math.floor(loc.x), Math.floor(loc.y)]
}
async function locate() {
  await execute({ type: 'page.select', id: selectedId.value, layerId: frame.value?.id })
  if (error.value) warning.value = error.value
  else dialog.value?.close()
}
async function publish(single: boolean, fromBook = false) {
  const st = state.value
  if (!st || saving.value) return
  saving.value = true
  warning.value = ''
  try {
    const path = await window.chiyo.exportGrayEdition(
      projectId,
      st.project.revision,
      single ? selectedId.value : undefined,
      fromBook,
    )
    if (path) notice.value = '灰度版已导出：' + path
  } catch (e) {
    warning.value = String(e)
  } finally {
    saving.value = false
  }
}
watch(
  () => state.value?.project.id,
  (id) => {
    if (id !== projectId) emit('close')
  },
)
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  scanSeq++
  viewSeq++
})
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="灰度校样与出稿"
    class="gray-edition"
    @close.self="emit('close')"
    @keydown.stop
  >
    <header>
      <h2>灰度校样与出稿</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div class="gray-layout">
      <aside>
        <label
          >检测容差<select
            v-model.number="tolerance"
            aria-label="检测容差"
          >
            <option :value="0">严格 · 通道差大于 0</option>
            <option :value="3">通道差大于 3</option>
            <option :value="16">通道差大于 16</option>
          </select></label
        >
        <p role="status">
          已检查 {{ completed }} / {{ pages.length }} 页 · {{ tinted }} 页带色<span v-if="failed">
            · {{ failed }} 页失败</span
          >
        </p>
        <div class="gray-list">
          <button
            v-for="(p, i) in pages"
            :key="p.id"
            :aria-pressed="selectedId === p.id"
            @click="selectedId = p.id"
          >
            <b>第 {{ i + 1 }} 页 · {{ p.name }}</b
            ><span v-if="rows[p.id]?.stats"
              >{{ residualCount(rows[p.id].stats!, tolerance).toLocaleString() }} 个带色像素</span
            ><span v-else>{{ rows[p.id]?.error ?? '等待检查' }}</span>
          </button>
        </div>
      </aside>
      <section>
        <nav aria-label="校样显示">
          <button
            v-for="[k, label] in [
              ['source', '原稿'],
              ['marked', '标出残色'],
              ['gray', '出版灰度'],
            ] as const"
            :key="k"
            :aria-pressed="mode === k"
            @click="mode = k"
          >
            {{ label }}
          </button>
        </nav>
        <div class="gray-stage">
          <svg
            v-if="selected && displayed"
            ref="svg"
            :viewBox="`0 0 ${selected.width} ${selected.height}`"
            aria-label="成页取色"
            @pointerdown="pick"
          >
            <image
              :href="displayed"
              :width="selected.width"
              :height="selected.height"
            />
            <g
              v-if="mode === 'marked'"
              :transform="`translate(${point[0] + 0.5} ${point[1] + 0.5})`"
              fill="none"
            >
              <circle
                r="12"
                stroke="white"
                stroke-width="3"
                vector-effect="non-scaling-stroke"
              />
              <circle
                r="12"
                stroke="#252025"
                stroke-width="1"
                vector-effect="non-scaling-stroke"
              />
            </g></svg
          ><span v-else>{{ warning || '正在读取成页…' }}</span>
        </div>
        <p v-if="sample && preview">
          坐标 {{ point[0] }}, {{ point[1] }} · 原稿 RGB {{ sample.join(' / ') }} · 灰度
          {{ grayLevel(...sample) }} · 本页最大色差 {{ preview.stats.peak }}
        </p>
        <div class="gray-actions">
          <button
            :disabled="!preview"
            @click="peak"
          >
            最大色差处</button
          ><button
            :disabled="!preview || state?.busy"
            @click="locate"
          >
            {{ frame ? '定位画格 · ' + frame.name : '定位画页' }}
          </button>
        </div>
      </section>
    </div>
    <footer>
      <button
        :disabled="saving || state?.busy"
        @click="publish(false, true)"
      >
        从已出稿 CBZ 转灰度…
      </button>
      <span class="edition-note">灰度版保留 256 级明暗，容差只影响残色标记。</span
      ><button
        :disabled="!preview || saving || state?.busy"
        @click="publish(true)"
      >
        导出本页灰度 PNG…</button
      ><button
        :disabled="completed !== pages.length || failed > 0 || saving || state?.busy"
        @click="publish(false)"
      >
        导出整册灰度 CBZ…
      </button>
    </footer>
    <p
      v-if="warning"
      role="alert"
    >
      {{ warning }}
    </p>
  </dialog>
</template>
<style scoped>
.gray-edition {
  width: min(1120px, 95vw);
  max-width: 95vw;
  max-height: 94vh;
  padding: 14px;
}

.gray-edition header,
.gray-edition footer,
.gray-actions,
nav {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.gray-edition h2,
.gray-edition .edition-note {
  margin: 0 auto 0 0;
}

.gray-layout {
  display: grid;
  grid-template-columns: minmax(170px, 28%) minmax(0, 1fr);
  gap: 16px;
  margin: 12px 0;
}

.gray-list {
  max-height: 55vh;
  overflow: auto;
}

.gray-list button {
  display: grid;
  text-align: left;
  width: 100%;
  padding: 8px;
}

.gray-list span {
  opacity: 0.75;
}

.gray-edition button[aria-pressed='true'] {
  border-color: #c29aac;
  background: #51424c;
}

.gray-stage {
  height: 48vh;
  background: #373435;
  display: grid;
  place-items: center;
  margin-top: 6px;
}

.gray-stage svg {
  width: 100%;
  height: 100%;
  cursor: crosshair;
}

.gray-edition footer {
  padding-top: 8px;
}
</style>
