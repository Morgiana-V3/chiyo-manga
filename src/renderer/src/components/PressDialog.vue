<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import {
  cropLines,
  defaultPrintSettings,
  pressGeometry,
  printSettings,
  type PressBook,
  type PrintSettings,
} from '../../../shared/print-edition'
import { state, notice } from '../editor'
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const book = shallowRef<PressBook>()
const options = ref<PrintSettings>({ ...defaultPrintSettings })
const index = ref(0)
const busy = ref(false)
const message = ref('')
const revision = ref(-1)
const projectId = ref('')
const guides = ref(true)
const page = computed(() => book.value?.pages[index.value])
const layouts = computed(() => {
  if (!book.value) return { pages: [], issue: '' }
  const valid = printSettings.safeParse(options.value)
  if (!valid.success)
    return {
      pages: [],
      issue: '请检查净裁宽高（10 至 1500 mm）、出血（0 至 20 mm）和页内留白（0 至 100 mm）。',
    }
  try {
    return { pages: book.value.pages.map((p) => pressGeometry(p, valid.data)), issue: '' }
  } catch (e) {
    return { pages: [], issue: e instanceof Error ? e.message : String(e) }
  }
})
const sheet = computed(() => layouts.value.pages[index.value])
const stale = computed(
  () =>
    !!book.value &&
    (state.value?.project.id !== projectId.value ||
      state.value.project.revision !== revision.value),
)
const fmt = (n: number) => Number(n.toFixed(2)).toString()
const sourceSizes = computed(
  () => new Set(book.value?.pages.map((p) => [p.width, p.height, p.dpi].join('/'))).size,
)
const trimmed = computed(() => layouts.value.pages.flatMap((p, i) => (p.outside ? [i + 1] : [])))
const minDpi = computed(() => Math.min(...layouts.value.pages.map((p) => p.effectiveDpi)))
const preset = ref('pocket')
function chooseSize(key: string) {
  preset.value = key
  const size: Record<string, [number, number]> = {
    pocket: [70, 100],
    a6: [105, 148],
    a5: [148, 210],
  }
  if (size[key]) [options.value.width, options.value.height] = size[key]
}
async function choose() {
  const p = state.value?.project
  if (!p) return
  busy.value = true
  message.value = ''
  try {
    const data = await window.chiyo.choosePressBook(p.id, p.revision)
    if (data) {
      book.value = data
      projectId.value = p.id
      revision.value = p.revision
      index.value = 0
    }
  } catch (e) {
    message.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
async function publish() {
  if (!book.value || stale.value || !sheet.value) return
  busy.value = true
  message.value = ''
  try {
    const path = await window.chiyo.exportPressPdf(
      projectId.value,
      revision.value,
      book.value.ticket,
      { ...options.value },
    )
    if (path) {
      notice.value = '印刷 PDF 已导出：' + path
      message.value = notice.value
    }
  } catch (e) {
    message.value = e instanceof Error ? e.message : String(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="印刷 PDF 出稿"
    class="press-dialog"
    @keydown.stop
    @close="emit('close')"
  >
    <header>
      <h2>印刷 PDF 出稿</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div class="press-source">
      <button
        :disabled="busy || state?.busy"
        @click="choose"
      >
        选择定稿 CBZ…</button
      ><span>{{ book ? book.name : '选择千代导出的原色或灰度整册。' }}</span>
    </div>
    <template v-if="book">
      <div class="press-grid">
        <section class="press-settings">
          <label
            >纸面尺寸<select v-model="options.paper">
              <option value="native">各页按原稿 DPI</option>
              <option value="uniform">统一净裁尺寸</option>
            </select></label
          >
          <template v-if="options.paper === 'uniform'">
            <label
              >开本<select
                :value="preset"
                @change="chooseSize(($event.target as HTMLSelectElement).value)"
              >
                <option value="pocket">70 × 100 mm</option>
                <option value="a6">A6 · 105 × 148 mm</option>
                <option value="a5">A5 · 148 × 210 mm</option>
                <option value="custom">自定义</option>
              </select></label
            >
            <div class="dimensions">
              <label
                >净裁宽 mm<input
                  v-model.number="options.width"
                  type="number"
                  step="0.1"
                  min="10"
                  max="1500"
                  @input="preset = 'custom'" /></label
              ><label
                >净裁高 mm<input
                  v-model.number="options.height"
                  type="number"
                  step="0.1"
                  min="10"
                  max="1500"
                  @input="preset = 'custom'"
              /></label>
            </div>
            <label
              >原稿放置<select v-model="options.fit">
                <option value="inside">整页放在净裁线内 · 纸白出血</option>
                <option value="contain">等比放入出血框</option>
                <option value="cover">铺满 · 裁掉超出部分</option>
              </select></label
            >
            <label v-if="options.fit === 'inside'"
              >页内最少留白 mm<input
                v-model.number="options.inset"
                type="number"
                min="0"
                max="100"
                step="0.1" /></label
          ></template>
          <label
            >四边出血 mm<input
              v-model.number="options.bleed"
              type="number"
              min="0"
              max="20"
              step="0.1"
          /></label>
          <p>
            {{
              options.paper === 'native'
                ? '出血取自原稿四边，净裁尺寸会随之缩小。'
                : options.fit === 'inside'
                  ? '净裁线内保留指定白边，出血区使用纸白。'
                  : '原稿等比放入含出血的版面。净裁线外的区域会在裁切时去掉。'
            }}
          </p>
          <label
            ><input
              v-model="options.marks"
              type="checkbox"
            />附裁切标记</label
          >
          <label
            ><input
              v-model="guides"
              type="checkbox"
            />预览净裁线和出血线</label
          >
          <p>
            {{ book.pages.length }} 页 · {{ sourceSizes }} 种原稿规格 ·
            {{ state?.project.binding?.direction === 'ltr' ? '左装' : '右装' }}
          </p>
          <p v-if="layouts.pages.length">全册最低有效分辨率 {{ fmt(minDpi) }} DPI</p>
          <p
            v-if="trimmed.length"
            class="trim-warning"
          >
            第 {{ trimmed.join('、') }} 页有墨迹越过净裁线。
          </p>
          <p v-else-if="layouts.pages.length">全册墨迹均在净裁线内。</p>
          <small>墨迹检查将白底合成后任一 RGB 通道低于 245 的像素计入。</small>
        </section>
        <section
          v-if="page"
          class="press-preview"
        >
          <label
            >校样页<select v-model.number="index">
              <option
                v-for="(p, i) in book.pages"
                :key="i"
                :value="i"
              >
                第 {{ i + 1 }} 页 · {{ p.name }}
              </option>
            </select></label
          >
          <template v-if="sheet">
            <svg
              :viewBox="`0 0 ${sheet.mediaW} ${sheet.mediaH}`"
              aria-label="印刷纸面预览"
            >
              <rect
                width="100%"
                height="100%"
                fill="white"
              />
              <svg
                :x="sheet.bleedX"
                :y="sheet.bleedX"
                :width="sheet.bleedW"
                :height="sheet.bleedH"
                overflow="hidden"
              >
                <image
                  :href="page.thumbnail"
                  :x="sheet.x - sheet.bleedX"
                  :y="sheet.y - sheet.bleedX"
                  :width="sheet.imageW"
                  :height="sheet.imageH"
                  preserveAspectRatio="none"
                />
              </svg>
              <g
                v-if="options.marks"
                stroke="black"
                stroke-width=".1"
              >
                <line
                  v-for="(l, i) in cropLines(sheet)"
                  :key="i"
                  :x1="l[0]"
                  :y1="l[1]"
                  :x2="l[2]"
                  :y2="l[3]"
                />
              </g>
              <g
                v-if="guides"
                fill="none"
                stroke-width="1"
              >
                <rect
                  :x="sheet.bleedX"
                  :y="sheet.bleedX"
                  :width="sheet.bleedW"
                  :height="sheet.bleedH"
                  stroke="#438964"
                  vector-effect="non-scaling-stroke"
                />
                <rect
                  :x="sheet.trimX"
                  :y="sheet.trimX"
                  :width="sheet.trimW"
                  :height="sheet.trimH"
                  stroke="#b63851"
                  stroke-dasharray="4 3"
                  vector-effect="non-scaling-stroke"
                />
              </g></svg
            ><small v-if="guides">红虚线为净裁线，绿实线为出血线。</small>
            <p>
              净裁 {{ fmt(sheet.trimW) }} × {{ fmt(sheet.trimH) }} mm · 纸面
              {{ fmt(sheet.mediaW) }} × {{ fmt(sheet.mediaH) }} mm
            </p>
            <p>
              {{ page.width }} × {{ page.height }} px · {{ page.gray ? '单通道灰度' : '彩色' }} ·
              {{ page.fallbackDpi ? '采用工程页' : '原稿' }} {{ page.dpi }} DPI · 印刷
              {{ fmt(sheet.effectiveDpi) }} DPI
            </p>
          </template>
        </section>
      </div>
    </template>
    <footer>
      <span role="status">{{
        busy ? '正在处理定稿…' : stale ? '工程已有改动，请重选定稿。' : layouts.issue || message
      }}</span
      ><button
        :disabled="!sheet || stale || busy || state?.busy"
        @click="publish"
      >
        导出印刷 PDF…
      </button>
    </footer>
  </dialog>
</template>
<style scoped>
.press-dialog {
  width: min(920px, 94vw);
  max-width: 95vw;
  max-height: 92vh;
  padding: 16px;
}

header,
.press-source,
footer,
.dimensions {
  display: flex;
  gap: 12px;
  align-items: center;
}

header,
footer {
  justify-content: space-between;
}

header h2 {
  margin: 0;
}

.press-source,
footer {
  margin: 12px 0;
}

.press-grid {
  display: grid;
  grid-template-columns: minmax(210px, 0.8fr) minmax(280px, 1.35fr);
  gap: 18px;
}

.press-settings {
  display: grid;
  align-content: start;
  gap: 8px;
}

.press-settings p,
.press-preview p {
  margin: 3px 0;
}

.press-settings select,
.press-preview select,
.press-settings input[type='number'] {
  display: block;
  width: 100%;
}

.dimensions label {
  min-width: 0;
}

.press-preview svg[aria-label] {
  display: block;
  width: 100%;
  height: 43vh;
  background: #383537;
  margin: 8px 0;
}

.press-settings small,
.press-preview small {
  color: #c8c4c6;
}

.trim-warning {
  color: #efbb84;
}
</style>
