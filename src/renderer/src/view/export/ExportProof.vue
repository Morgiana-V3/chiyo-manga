<template>
  <section
    class="view--export-proof export-proof content-section"
    aria-label="出稿预览"
  >
    <div class="proof-nav">
      <button
        class="control-btn"
        type="button"
        aria-label="上一张原稿"
        :disabled="index <= 0 || disabled"
        @click="step(-1)"
      >
        <ChevronLeft :size="16" />
      </button>
      <Dropdown
        v-model="selected"
        aria-label="校样页"
        :options="options"
        :disabled="disabled || !sheets.length"
      />
      <button
        class="control-btn"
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
      :class="{ 'is-actual': isActual, 'is-gray': gray }"
      @pointerdown="down"
      @pointermove="move"
      @lostpointercapture="clear"
    >
      <template v-if="paper && state">
        <img
          v-if="isActual && raster"
          class="media-img"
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
          class="sheet vector-img"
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
              class="vector-img"
              :x="crop.edge"
              :y="crop.edge"
              :width="crop.width"
              :height="crop.height"
              overflow="hidden"
            >
              <svg
                class="vector-img"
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
              v-if="marks && !isTrim"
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
              v-if="!isTrim && press.trimX > 0"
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
      <p
        v-else
        class="desc-text"
      >
        请选择有效的页码范围
      </p>
    </div>
    <small
      v-if="paper"
      class="tip-text"
    >
      <template v-if="press && !isActual">
        净裁 {{ +press.trimW.toFixed(1) }} × {{ +press.trimH.toFixed(1) }} mm ·
        {{ Math.round(press.effectiveDpi) }} DPI
      </template>
      <template v-else> {{ paper.width }} × {{ paper.height }} px · {{ paper.dpi }} DPI </template>
    </small>
    <div class="proof-tools">
      <button
        v-if="press && !isActual"
        class="control-btn"
        type="button"
        :aria-pressed="isTrim"
        data-tooltip="切换含出血和净裁后的版面"
        @click="isTrim = !isTrim"
      >
        <Scan :size="14" />净裁后
      </button>
      <button
        class="control-btn"
        type="button"
        :disabled="disabled || isLoading || !paper"
        :aria-pressed="isActual"
        :data-tooltip="isActual ? '返回版面预览' : '以原稿像素查看，拖动可平移'"
        @click="pixels"
      >
        <ZoomIn :size="14" />{{ proofScaleLabel }}
      </button>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 展示当前输出范围的校样及出稿提示，供保存前核对。 */
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Scan, ZoomIn } from 'lucide-vue-next'

import { folioLabel } from '@/shared/book/book-spreads'
import type { publicationPages } from '@/shared/model'
import { cropLines, type PressGeometry } from '@/shared/export/print-edition'
import { state, commandService } from '@/renderer/src/service/editor'
import { printService } from '@/renderer/src/service/export'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'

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
const isTrim = ref(false)
const isActual = ref(false)
const raster = ref('')
const isLoading = ref(false)
const viewport = ref<HTMLElement>()
const scale = window.devicePixelRatio || 1
const box = computed(() => {
  const g = props.press
  if (!g) return `0 0 ${paper.value?.width ?? 1} ${paper.value?.height ?? 1}`
  if (isTrim.value) return [g.trimX, g.trimX, g.trimW, g.trimH].join(' ')
  return [0, 0, g.mediaW, g.mediaH].join(' ')
})
const crop = computed(() => {
  const g = props.press
  if (!g) return undefined
  if (isTrim.value) return { edge: g.trimX, width: g.trimW, height: g.trimH }
  return { edge: g.bleedX, width: g.bleedW, height: g.bleedH }
})
watch([selected, () => state.value?.project.revision], () => {
  isActual.value = false
  raster.value = ''
})
const step = (by: number) => {
  const next = props.sheets[index.value + by]?.page.id
  if (next) {
    selected.value = next
  }
}
const pixels = async () => {
  if (isActual.value || raster.value) {
    isActual.value = !isActual.value
    return
  }
  const page = paper.value
  const revision = state.value?.project.revision
  if (!page || isLoading.value) return
  isLoading.value = true
  try {
    await commandService.run(async () => {
      const url = await printService.renderWorkspacePage({ pages: [page], pageId: page.id })
      if (page.id === paper.value?.id && revision === state.value?.project.revision) {
        raster.value = url
        isActual.value = true
      }
    })
  } finally {
    isLoading.value = false
  }
}
let drag: { id: number; x: number; y: number } | undefined
const down = (e: PointerEvent) => {
  const view = viewport.value
  if (!view || e.button || !isActual.value || drag) return
  drag = { id: e.pointerId, x: e.clientX + view.scrollLeft, y: e.clientY + view.scrollTop }
  view.setPointerCapture(e.pointerId)
}
const move = (e: PointerEvent) => {
  if (!viewport.value || drag?.id !== e.pointerId) return
  viewport.value.scrollTo(drag.x - e.clientX, drag.y - e.clientY)
}
const clear = () => {
  drag = undefined
}
watch(isActual, clear)

const proofScaleLabel = computed(() => {
  if (isLoading.value) return '生成校样中…'
  return isActual.value ? '返回版面预览' : '成稿像素 100%'
})
</script>

<style lang="less" scoped>
:where(.view--export-proof) {
  &.export-proof {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    min-height: 0;
    padding: 16px 18px;
    border-right: 1px solid var(--line);
    background: var(--surface-sunken);
  }

  .proof-nav,
  .proof-tools {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }

  .proof-nav > .control-btn {
    padding: 6px 8px;
  }

  .proof-tools .control-btn[aria-pressed='true'] {
    background: var(--control-hover);
    color: var(--text);
  }

  .preview-window {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    flex: 1;
    place-items: center;
    min-height: 0;
    overflow: hidden;
    color: var(--text-muted);
  }

  .sheet {
    display: block;
    width: auto;
    max-width: 100%;
    height: auto;
    max-height: 100%;
    overflow: hidden;
  }

  .preview-window.is-actual {
    display: block;
    overflow: auto;
    cursor: grab;
    user-select: none;
    touch-action: none;

    &:active {
      cursor: grabbing;
    }

    .media-img {
      display: block;
      height: auto;
      margin: auto;
    }
  }

  .preview-window.is-gray > .media-img,
  .preview-window.is-gray > .sheet {
    filter: grayscale(1);
  }

  .tip-text {
    display: block;
    font-size: 12px;
    color: var(--text-muted);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
}
</style>
