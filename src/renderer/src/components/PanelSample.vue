<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue'
import {
  assetLabels,
  assetKinds,
  fitsImage,
  type Asset,
  type Layer,
  type PixelRect,
  type SampleView,
} from '../../../shared/model'
import { assetUrl, page, state, execute, notice } from '../editor'
import { printHash, renderPrintPage } from '../print-page'
const props = defineProps<{ panel?: Layer; asset?: Asset }>()
const record = computed(() => props.asset?.panelSample)
const origin = computed(() =>
  record.value ? state.value?.project.pages.find((p) => p.id === record.value?.pageId) : page.value,
)
const frame = computed(
  () =>
    props.panel ??
    origin.value?.layers.find((l) => l.id === record.value?.panelId && l.kind === 'panel'),
)
const dialog = ref<HTMLDialogElement>()
const svg = ref<SVGSVGElement>()
const opened = ref(false)
const url = ref('')
const hash = ref('')
const message = ref('')
const comparison = ref('')
const saving = ref(false)
const view = ref<SampleView>('sample-art')
const name = ref('')
const kind = ref<Asset['kind']>('prop')
const rect = ref<PixelRect>({ left: 0, top: 0, width: 1, height: 1 })
const width = computed(() => Math.round(frame.value?.width ?? record.value?.sourceWidth ?? 1))
const height = computed(() => Math.round(frame.value?.height ?? record.value?.sourceHeight ?? 1))
const valid = computed(
  () =>
    Object.values(rect.value).every(Number.isInteger) &&
    rect.value.left >= 0 &&
    rect.value.top >= 0 &&
    rect.value.width > 0 &&
    rect.value.height > 0 &&
    fitsImage(rect.value, { width: width.value, height: height.value }),
)
let serial = 0
let start: [number, number] | undefined
let pointer: number | undefined
function open() {
  const r = record.value
  view.value = r?.view ?? 'sample-art'
  rect.value = r ? { ...r.rect } : { left: 0, top: 0, width: width.value, height: height.value }
  name.value = (frame.value?.name ?? '画格') + ' · 取样'
  kind.value = 'prop'
  message.value = ''
  comparison.value = ''
  url.value = ''
  hash.value = ''
  opened.value = true
  dialog.value?.showModal()
}
async function preview() {
  const seq = ++serial
  if (!opened.value) return
  url.value = ''
  hash.value = ''
  comparison.value = ''
  message.value = ''
  const p = origin.value
  const l = frame.value
  const r = record.value
  if (!p || !l) {
    message.value = '来源画格已移除，保存的取样仍可使用'
    return
  }
  try {
    const image = await renderPrintPage(p, l, view.value)
    const digest = await printHash(image)
    if (!opened.value || seq !== serial) return
    url.value = image
    hash.value = digest
    if (r) {
      if (r.sourceWidth !== width.value || r.sourceHeight !== height.value) {
        comparison.value = '原格尺寸已变化'
        return
      }
      const img = new Image()
      img.src = image
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = r.rect.width
      canvas.height = r.rect.height
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!
      ctx.drawImage(
        img,
        r.rect.left,
        r.rect.top,
        r.rect.width,
        r.rect.height,
        0,
        0,
        r.rect.width,
        r.rect.height,
      )
      const bytes = ctx.getImageData(0, 0, canvas.width, canvas.height).data
      const actual = await crypto.subtle.digest('SHA-256', bytes)
      if (seq === serial)
        comparison.value =
          Array.from(new Uint8Array(actual), (b) => b.toString(16).padStart(2, '0')).join('') ===
          r.pixelHash
            ? '取样范围内像素一致'
            : '原格选区已变化'
    }
  } catch (e) {
    if (seq === serial) message.value = String(e)
  }
}
watch([opened, view, () => state.value?.project.revision], preview)
onBeforeUnmount(() => {
  serial++
})
function point(e: PointerEvent): [number, number] {
  const m = svg.value!.getScreenCTM()!
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
  return [
    Math.min(width.value, Math.max(0, Math.round(p.x))),
    Math.min(height.value, Math.max(0, Math.round(p.y))),
  ]
}
function down(e: PointerEvent) {
  if (!url.value || record.value || e.button !== 0) return
  start = point(e)
  pointer = e.pointerId
  svg.value?.setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!start || pointer !== e.pointerId) return
  const [x, y] = point(e)
  const [sx, sy] = start
  const left = Math.min(width.value - 1, Math.min(x, sx))
  const top = Math.min(height.value - 1, Math.min(y, sy))
  rect.value = {
    left,
    top,
    width: Math.max(1, Math.max(x, sx) - left),
    height: Math.max(1, Math.max(y, sy) - top),
  }
}
function clearPointer() {
  start = undefined
  pointer = undefined
}
function up(e: PointerEvent) {
  move(e)
  start = undefined
  pointer = undefined
}
async function save() {
  if (
    !valid.value ||
    !name.value.trim() ||
    !frame.value ||
    !origin.value ||
    !state.value ||
    !hash.value ||
    saving.value
  )
    return
  saving.value = true
  try {
    const result = await window.chiyo.captureComposition(
      origin.value.id,
      state.value.project.revision,
      frame.value.id,
      view.value,
      { rect: { ...rect.value }, name: name.value, kind: kind.value, previewHash: hash.value },
    )
    state.value = await window.chiyo.state()
    notice.value = '素材库已保存「' + result.name + '」'
    dialog.value?.close()
  } catch (e) {
    message.value = String(e)
  } finally {
    saving.value = false
  }
}
async function locate() {
  if (!frame.value || !origin.value) return
  await execute({ type: 'page.select', id: origin.value.id, layerId: frame.value.id })
  dialog.value?.close()
}
</script>
<template>
  <button
    :disabled="state?.busy"
    @click="open"
  >
    {{ record ? '回看取样原格' : '从本格取样入库' }}
  </button>
  <dialog
    ref="dialog"
    aria-label="成稿取样"
    class="sample-dialog"
    @close="opened = false"
  >
    <header class="section-heading">
      <h2>{{ record ? '取样原格' : '从成稿取样' }}</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p>{{ origin?.name ?? record?.pageName }} · {{ frame?.name ?? record?.panelName }}</p>
    <div
      v-if="opened"
      class="sample-grid"
    >
      <svg
        ref="svg"
        :viewBox="`0 0 ${width} ${height}`"
        aria-label="原格取样范围"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @lostpointercapture="clearPointer"
      >
        <image
          v-if="url"
          :href="url"
          :width="width"
          :height="height"
        />
        <rect
          v-if="url && valid"
          :x="rect.left"
          :y="rect.top"
          :width="rect.width"
          :height="rect.height"
          fill="none"
          stroke="#e25227"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <div class="sample-controls">
        <template v-if="record && asset">
          <img
            :src="assetUrl(asset.id)"
            alt="已入库的画格取样"
          /><strong role="status">{{ comparison || message || '正在比对原格…' }}</strong>
          <p>
            {{ record.rect.width }} × {{ record.rect.height }} 像素 ·
            {{ record.view === 'sample-art' ? '仅画面' : '含文字' }}
          </p>
          <button
            :disabled="!frame"
            @click="locate"
          >
            定位来源画格
          </button> </template
        ><template v-else>
          <label
            >取样图层<select
              v-model="view"
              aria-label="取样图层"
            >
              <option value="sample-art">仅画面</option>
              <option value="sample-final">包含对白和拟声字</option>
            </select></label
          >
          <p>拖出要保留的范围，也可输入像素坐标。</p>
          <div class="sample-numbers">
            <label
              >左<input
                v-model.number="rect.left"
                type="number"
                min="0" /></label
            ><label
              >上<input
                v-model.number="rect.top"
                type="number"
                min="0" /></label
            ><label
              >宽<input
                v-model.number="rect.width"
                type="number"
                min="1" /></label
            ><label
              >高<input
                v-model.number="rect.height"
                type="number"
                min="1"
            /></label>
          </div>
          <svg
            v-if="url && valid"
            :viewBox="`${rect.left} ${rect.top} ${rect.width} ${rect.height}`"
            aria-label="入库画面预览"
          >
            <image
              :href="url"
              :width="width"
              :height="height"
            />
          </svg>
          <label
            >素材名称<input
              v-model="name"
              maxlength="200" /></label
          ><label
            >存入分类<select
              v-model="kind"
              aria-label="存入分类"
            >
              <option
                v-for="k in assetKinds"
                :key="k"
                :value="k"
              >
                {{ assetLabels[k] }}
              </option>
            </select></label
          >
          <p
            v-if="message || !valid || !url"
            role="status"
          >
            {{ message || (!valid ? '区域超出原格或尺寸无效' : '正在合成原格…') }}
          </p>
          <button
            :disabled="saving || !valid || !hash || !name.trim() || state?.busy"
            @click="save"
          >
            保存取样素材
          </button></template
        >
      </div>
    </div>
  </dialog>
</template>
<style scoped>
.sample-dialog {
  width: min(920px, 94vw);
  max-height: 92vh;
  padding: 18px;
}

.sample-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 205px;
  gap: 14px;
  align-items: start;
}

.sample-grid > svg {
  display: block;
  width: 100%;
  max-height: 63vh;
  background: #e6e6e6;
  touch-action: none;
  cursor: crosshair;
}

.sample-controls {
  display: grid;
  gap: 8px;
}

.sample-controls img,
.sample-controls svg {
  max-width: 100%;
  max-height: 150px;
}

.sample-numbers {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
}

.sample-numbers input,
.sample-controls select {
  width: 100%;
}
</style>
