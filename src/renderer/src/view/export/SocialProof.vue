<template>
  <section
    class="view--social-proof social-proof content-section"
    aria-label="长图与图集预览"
  >
    <div class="social-nav">
      <button
        class="control-btn"
        type="button"
        aria-label="上一张图片"
        :disabled="disabled || pos <= 0"
        @click="jump(pos - 1)"
      >
        <ChevronLeft :size="16" />
      </button>
      <Dropdown
        aria-label="预览导出图片"
        :options="options"
        :model-value="String(pos)"
        :disabled="disabled || !images.length"
        @update:model-value="jump(Number($event))"
      />
      <button
        class="control-btn"
        type="button"
        aria-label="下一张图片"
        :disabled="disabled || pos < 0 || pos >= images.length - 1"
        @click="jump(pos + 1)"
      >
        <ChevronRight :size="16" />
      </button>
    </div>
    <div
      ref="viewport"
      class="strip-scroll"
      :class="{ 'is-whole': isWhole, 'is-gray': gray }"
      tabindex="0"
      aria-label="上下滚动查看拼接效果"
    >
      <svg
        v-if="image && state"
        class="vector-img"
        :viewBox="[0, 0, image.width, image.height].join(' ')"
        :style="{ aspectRatio: image.width + '/' + image.height }"
        aria-label="导出排版预览"
      >
        <rect
          width="100%"
          height="100%"
          fill="white"
        />
        <svg
          v-for="part in image.parts"
          :key="part.id"
          class="vector-img"
          :x="part.left"
          :y="part.top"
          :width="part.width"
          :height="part.height"
          overflow="hidden"
        >
          <ManuscriptThumbnail
            :page="sheets[part.index].page"
            :assets="state.project.assets"
          />
        </svg>
      </svg>
      <span
        v-else
        class="item-text"
        >请调整书稿范围或出图尺寸</span
      >
    </div>
    <div
      v-if="image"
      class="proof-footer"
    >
      <small class="tip-text"
        >{{ image.width }} × {{ image.height }} px<template v-if="pageLabel">
          · {{ pageLabel }}</template
        ></small
      >
      <button
        class="control-btn"
        type="button"
        :aria-pressed="isWhole"
        @click="isWhole = !isWhole"
      >
        <AlignVerticalSpaceAround
          v-if="isWhole"
          :size="14"
        /><Scan
          v-else
          :size="14"
        />{{ isWhole ? '按宽阅读' : '查看整图' }}
      </button>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 按计划分段预览社交长图，帮助核对画面顺序和切分位置。 */
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Scan, AlignVerticalSpaceAround } from 'lucide-vue-next'

import type { publicationPages } from '@/shared/model'
import type { SocialPlan } from '@/shared/export/social-edition'
import { state } from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'

const props = defineProps<{
  sheets: ReturnType<typeof publicationPages>
  plan?: SocialPlan
  hasCover: boolean
  gray: boolean
  disabled: boolean
}>()
const selected = defineModel<string>({ required: true })
const isWhole = ref(false)
const viewport = ref<HTMLElement>()
const images = computed(() => props.plan?.images ?? [])
const pos = computed(() =>
  images.value.findIndex((im) => im.parts.some((p) => p.id === selected.value)),
)
const image = computed(() => images.value[pos.value])
const options = computed(() =>
  images.value.map((im, i) => {
    const label = im.group && props.plan!.groups > 1 ? '第 ' + im.group + ' 组 · ' : ''
    return {
      value: String(i),
      label: label + '图 ' + (i + 1) + ' / ' + images.value.length + '　' + im.label,
    }
  }),
)
const pageLabel = computed(() => {
  const parts = image.value?.parts
  if (!parts || !props.hasCover) return ''
  const start = props.sheets[parts[0].index].start - 1
  const end = props.sheets[parts[parts.length - 1].index].end - 1
  if (!end) return '封面'
  return (
    (start === 0 ? '封面及' : '') +
    '正文 ' +
    Math.max(start, 1) +
    (end > Math.max(start, 1) ? '–' + end : '') +
    ' 页'
  )
})
const jump = (index: number) => {
  const target = images.value[index]?.parts[0]
  if (target) {
    selected.value = target.id
  }
}
watch(
  [selected, image, isWhole],
  () => {
    const page = viewport.value?.querySelector('svg')
    const part = image.value?.parts.find((p) => p.id === selected.value)
    if (viewport.value && page && part && image.value) {
      viewport.value.scrollTop = isWhole.value
        ? 0
        : (page.getBoundingClientRect().height * part.top) / image.value.height
    }
  },
  { flush: 'post' },
)
</script>

<style lang="less" scoped>
:where(.view--social-proof) {
  &.social-proof {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    min-height: 0;
    padding: 16px 18px;
    border-right: 1px solid var(--line);
    background: var(--surface-sunken);
  }

  .social-nav,
  .proof-footer {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  .social-nav > .control-btn {
    padding: 6px 8px;
  }

  .strip-scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    overscroll-behavior: contain;
    font-size: 13px;
    color: var(--text-muted);
  }

  .strip-scroll > :where(.vector-img, .lucide) {
    display: block;
    width: 100%;
    height: auto;
    margin: auto;
  }

  .strip-scroll.is-whole {
    display: grid;
    grid-template-rows: minmax(0, 1fr);
    place-items: center;
  }

  .strip-scroll.is-whole > :where(.vector-img, .lucide) {
    width: auto;
    max-width: 100%;
    height: auto;
    max-height: 100%;
  }

  .strip-scroll.is-gray > :where(.vector-img, .lucide) {
    filter: grayscale(1);
  }

  .proof-footer {
    flex-wrap: wrap;
    justify-content: space-between;
  }

  .proof-footer .tip-text {
    font-size: 12px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .proof-footer .control-btn {
    font-size: 12px;
  }
}
</style>
