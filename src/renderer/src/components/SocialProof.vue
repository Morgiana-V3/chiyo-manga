<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, Scan, AlignVerticalSpaceAround } from 'lucide-vue-next'
import type { publicationPages } from '../../../shared/model'
import type { SocialPlan } from '../../../shared/social-edition'
import { state } from '../editor'
import AppSelect from './AppSelect.vue'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{
  sheets: ReturnType<typeof publicationPages>
  plan?: SocialPlan
  hasCover: boolean
  gray: boolean
  disabled: boolean
}>()
const selected = defineModel<string>({ required: true })
const whole = ref(false)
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
function jump(index: number) {
  const target = images.value[index]?.parts[0]
  if (target) selected.value = target.id
}
watch(
  [selected, image, whole],
  () => {
    const page = viewport.value?.querySelector('svg')
    const part = image.value?.parts.find((p) => p.id === selected.value)
    if (viewport.value && page && part && image.value)
      viewport.value.scrollTop = whole.value
        ? 0
        : (page.getBoundingClientRect().height * part.top) / image.value.height
  },
  { flush: 'post' },
)
</script>
<template>
  <section
    class="social-proof"
    aria-label="长图与图集预览"
  >
    <div class="social-nav">
      <button
        type="button"
        aria-label="上一张图片"
        :disabled="disabled || pos <= 0"
        @click="jump(pos - 1)"
      >
        <ChevronLeft :size="16" />
      </button>
      <AppSelect
        aria-label="预览导出图片"
        :options="options"
        :model-value="String(pos)"
        :disabled="disabled || !images.length"
        @update:model-value="jump(Number($event))"
      />
      <button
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
      :class="{ whole, gray }"
      tabindex="0"
      aria-label="上下滚动查看拼接效果"
    >
      <svg
        v-if="image && state"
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
      <span v-else>请调整书稿范围或出图尺寸</span>
    </div>
    <div
      v-if="image"
      class="proof-footer"
    >
      <small
        >{{ image.width }} × {{ image.height }} px<template v-if="pageLabel">
          · {{ pageLabel }}</template
        ></small
      >
      <button
        type="button"
        :aria-pressed="whole"
        @click="whole = !whole"
      >
        <AlignVerticalSpaceAround
          v-if="whole"
          :size="14"
        /><Scan
          v-else
          :size="14"
        />{{ whole ? '按宽阅读' : '查看整图' }}
      </button>
    </div>
  </section>
</template>
<style scoped lang="less">
.social-proof {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
  min-height: 0;
  min-width: 0;
  background: var(--surface-sunken);
  border-right: 1px solid var(--line);
}

.social-nav,
.proof-footer {
  display: flex;
  align-items: center;
  gap: 7px;
  justify-content: center;
}

.social-nav > button {
  padding: 6px 8px;
}

.strip-scroll {
  overflow: auto;
  min-height: 0;
  flex: 1;
  color: var(--text-muted);
  font-size: 13px;
  overscroll-behavior: contain;
}

.strip-scroll > svg {
  display: block;
  width: 100%;
  height: auto;
  margin: auto;
}

.strip-scroll.whole {
  display: grid;
  place-items: center;
  grid-template-rows: minmax(0, 1fr);
}

.strip-scroll.whole > svg {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
}

.strip-scroll.gray > svg {
  filter: grayscale(1);
}

.proof-footer {
  justify-content: space-between;
  flex-wrap: wrap;
}

.proof-footer small {
  color: var(--text-muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.proof-footer button {
  font-size: 12px;
}
</style>
