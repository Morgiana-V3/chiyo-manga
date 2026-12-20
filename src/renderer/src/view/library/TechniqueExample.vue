<template>
  <figure
    v-if="art"
    class="view--technique-example technique-example"
    :class="{ 'is-thumbnail': thumbnail, 'example--guide': variant === 'guide' }"
  >
    <template v-if="comparison">
      <strong class="emphasis-text">{{ comparison.question }}</strong>
      <div
        class="compare-switch"
        role="group"
        aria-label="对照同一段分镜"
      >
        <button
          class="control-btn"
          type="button"
          :aria-pressed="selected === -1"
          @click="selected = -1"
        >
          全图
        </button>
        <button
          v-for="(item, i) in comparison.variants"
          :key="item.label"
          class="control-btn"
          type="button"
          :aria-pressed="selected === i"
          :disabled="busy && trial && !!item.trial"
          @click="pick(i)"
        >
          {{ trial && item.trial ? '试排' : '' }}{{ item.label }}
        </button>
      </div>
    </template>
    <img
      v-if="thumbnail"
      class="media-img"
      :width="referenceSize(art.file)?.width"
      :height="referenceSize(art.file)?.height"
      :src="'./reference/' + art.file"
      :alt="art.caption"
      loading="lazy"
      draggable="false"
    />
    <button
      v-else
      type="button"
      class="open-plate control-btn"
      aria-label="放大分镜示例"
      title="放大查看"
      @click="enlarge"
    >
      <TechniquePlate
        :art="art"
        :index="selected"
      />
    </button>
    <figcaption
      v-if="!thumbnail"
      class="media-caption"
      aria-live="polite"
    >
      {{ active?.note ?? art.caption }}
    </figcaption>
  </figure>
  <Teleport
    v-if="!thumbnail && art"
    to="body"
  >
    <dialog
      ref="lightbox"
      class="view--technique-example technique-zoom dialog-panel"
      aria-label="分镜示例放大查看"
      @cancel.prevent="close()"
      @keydown.stop
      @keydown.left.prevent="cycle(-1)"
      @keydown.right.prevent="cycle(1)"
    >
      <header class="section-heading-row">
        <strong class="emphasis-text">{{ comparison?.question || '分镜示例' }}</strong>
        <div
          v-if="comparison"
          class="segmented"
          role="group"
          aria-label="切换示例"
        >
          <button
            class="control-btn"
            type="button"
            :aria-pressed="zoomIndex === -1"
            @click="zoomIndex = -1"
          >
            全图
          </button>
          <button
            v-for="(item, i) in comparison.variants"
            :key="item.label"
            class="control-btn"
            type="button"
            :aria-pressed="zoomIndex === i"
            @click="zoomIndex = i"
          >
            {{ item.label }}
          </button>
        </div>
        <button
          class="control-btn"
          type="button"
          aria-label="关闭放大图"
          @click="close()"
        >
          <X :size="16" />
        </button>
      </header>
      <template v-if="isExpanded">
        <button
          v-if="comparison"
          class="open-plate control-btn"
          aria-label="切换下一张示例"
          type="button"
          @click="cycle(1)"
        >
          <TechniquePlate
            :art="art"
            :index="zoomIndex"
          />
        </button>
        <TechniquePlate
          v-else
          :art="art"
          :index="-1"
        />
        <p
          class="desc-text"
          aria-live="polite"
        >
          {{ zoomVariant?.note ?? art.caption }}
        </p>
      </template>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 展示技法示例和不同排版方案，支持局部对比、放大查看与试排。 */
import { computed, ref, watch } from 'vue'
import { X } from 'lucide-vue-next'

import { referenceSize } from '@/renderer/src/service/library'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { techniqueArt, type TechniqueTrial } from '@/shared/library/technique-art'

import TechniquePlate from './TechniquePlate.vue'

const props = defineProps<{
  variant?: 'guide'
  id: string
  thumbnail?: boolean
  trial?: boolean
  busy?: boolean
  currentLayout?: string
}>()
const emit = defineEmits<{ tryLayout: [trial: TechniqueTrial] }>()
const art = computed(() => techniqueArt[props.id])
const selected = ref(-1)
const comparison = computed(() => (props.thumbnail ? undefined : art.value?.compare))
const active = computed(() => comparison.value?.variants[selected.value])
const lightbox = ref<HTMLDialogElement>()
const zoomIndex = ref(-1)
const isExpanded = ref(false)
const zoomVariant = computed(() => comparison.value?.variants[zoomIndex.value])
const close = useAnimatedDialog(lightbox, () => {
  isExpanded.value = false
})
const enlarge = () => {
  // 切换示例对照时保留当前试排的格序。
  isExpanded.value = true
  zoomIndex.value = selected.value
  lightbox.value?.showModal()
}
const cycle = (offset: number) => {
  const length = comparison.value?.variants.length
  if (!length) return
  if (zoomIndex.value < 0) {
    zoomIndex.value = offset > 0 ? 0 : length - 1
  } else {
    zoomIndex.value = (zoomIndex.value + offset + length) % length
  }
}
const pick = (index: number) => {
  selected.value = index
  if (props.trial && active.value?.trial) {
    emit('tryLayout', active.value.trial)
  }
}
watch(
  () => props.currentLayout,
  (layout) => {
    if (active.value?.trial && active.value.trial.layout !== layout) {
      selected.value = -1
    }
  },
)
watch(
  () => props.id,
  () => {
    selected.value = -1
  },
)
</script>

<style lang="less" scoped>
:where(.view--technique-example) {
  &.technique-example {
    margin: 12px 0;

    .emphasis-text {
      font-size: 13px;
      line-height: 1.6;
    }

    .compare-switch {
      display: flex;
      flex-wrap: wrap;
      gap: 5px;
      margin: 8px 0;

      .control-btn {
        min-height: 27px;
        padding: 3px 8px;
        border-radius: 6px;
        font-size: 12px;
        color: var(--text-muted);
      }

      .control-btn[aria-pressed='true'] {
        border-color: transparent;
        background: var(--accent-soft);
        color: var(--accent);
      }
    }

    .media-caption {
      margin-top: 6px;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 1.6;
    }
  }

  .open-plate {
    display: block;
    width: 100%;
    max-width: 100%;
    height: auto;
    padding: 0;
    margin: 0;
    overflow: hidden;
    border: 0;
    border-radius: 3px;
    background: transparent;
    cursor: zoom-in;
  }

  &.technique-zoom {
    --example-height: calc(90dvh - 144px);

    width: min(1150px, 95vw);
    max-height: 94dvh;
    padding: 16px;
    overflow: auto;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text);

    .section-heading-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px;
      margin-bottom: 12px;
      font-size: 14px;

      .emphasis-text {
        margin-right: auto;
      }

      .segmented {
        display: flex;
        flex-wrap: wrap;
      }
    }

    .open-plate {
      cursor: pointer;
    }

    .desc-text {
      margin: 10px 0 0;
      font-size: 13px;
      color: var(--text-muted);
      line-height: 1.6;
    }
  }

  &.is-thumbnail {
    margin: 0;

    .media-img {
      display: block;
      width: 100%;
      height: 100%;
      max-height: 260px;
      aspect-ratio: 1.1;
      object-fit: contain;
      border-radius: 0;
      background: #ecebe7;
    }
  }

  &.technique-example.example--guide .open-plate .media-img {
    background: var(--surface-sunken);
  }

  &.technique-example.example--guide .media-caption {
    margin-top: 9px;
    font-size: 13px;
  }
}
</style>
