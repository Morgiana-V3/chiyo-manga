<template>
  <div
    class="view--reader-sequence reader-sequence"
    :dir="direction"
    role="group"
    aria-label="前后格对照"
  >
    <button
      v-for="({ stop, label, position, title, ratio }, i) in strip"
      :key="i"
      class="toggle-option control-btn"
      type="button"
      dir="ltr"
      :class="{ 'is-active': i === 1 }"
      :disabled="!stop"
      :aria-label="[label, position, title].filter(Boolean).join(' · ')"
      :title="i === 1 ? '单看当前画面' : title"
      @click="selectFrame(i)"
    >
      <template v-if="stop">
        <span class="frame-label item-text"
          ><strong class="emphasis-text">{{ label }}</strong> {{ position }}</span
        >
        <span
          :key="stop.panel?.id ?? stop.page.id"
          class="frame-image item-text"
          :style="{ '--frame-ratio': ratio }"
        >
          <ReaderFrame
            v-if="stop.panel"
            :page="stop.page"
            :frame="stop.panel"
            :assets="assets"
            :fit-width="false"
            :art-only="artOnly"
          />
          <ManuscriptThumbnail
            v-else
            :page="stop.page"
            :assets="assets"
            eager
          />
        </span>
        <span class="frame-title item-text">{{ title }}</span>
      </template>
      <span
        v-else
        class="item-text"
        >{{ label }}</span
      >
    </button>
  </div>
</template>

<script lang="ts" setup>
/** 管理逐格试读的展示顺序和切换动画，提示当前步骤与阅读进度。 */
import { computed } from 'vue'

import type { Asset } from '@/shared/model'
import { type bookLayout, folioLabel } from '@/shared/book/book-spreads'
import { readingWindow, type Direction } from '@/shared/panel/panel-order'
import { readerCrop } from '@/shared/book/reader-frames'

import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import ReaderFrame from './ReaderFrame.vue'

const props = defineProps<{
  pages: ReturnType<typeof bookLayout>['pages']
  pageId: string
  panelId?: string
  direction: Direction
  assets: Asset[]
  artOnly: boolean
}>()
const emit = defineEmits<{ turn: [step: -1 | 1]; focusFrame: [] }>()
const strip = computed(() => {
  const sequence = readingWindow({
    pages: props.pages,
    pageId: props.pageId,
    frameId: props.panelId,
    direction: props.direction,
  })
  if (!sequence) return []
  return [sequence.previous, sequence.current, sequence.next].map((stop, i) => {
    const label = ['上一格', '当前格', '下一格'][i]
    if (!stop) return { label: i ? '已到结尾' : '已到开头' }
    const crop = stop.panel ? readerCrop(stop.page, stop.panel) : stop.page
    const area = folioLabel(stop.start, stop.end)
    const number = stop.panel ? '第 ' + (stop.position + 1) + ' 格' : '整页'
    return {
      stop,
      label,
      ratio: crop.width / crop.height,
      position: area + ' · ' + number,
      title: stop.panel?.name ?? stop.page.name,
    }
  })
})

const selectFrame = (index: number) => {
  if (index === 1) {
    emit('focusFrame')
    return
  }
  emit('turn', index ? 1 : -1)
}
</script>

<style lang="less" scoped>
:where(.view--reader-sequence) {
  &.reader-sequence {
    display: grid;
    align-items: center;
    gap: clamp(8px, 1.3cqw, 26px);
    grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr) minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    height: 100%;
    padding-inline: clamp(34px, 4.5cqw, 60px);

    .control-btn {
      --limit: 86cqh;

      display: grid;
      gap: 10px;
      grid-template-columns: minmax(0, 1fr);
      grid-template-rows: auto auto auto;
      place-items: center stretch;
      container-type: inline-size;
      width: 100%;
      min-width: 0;
      min-height: 0;
      padding: 8px 0;
      border: none;
      background: transparent;
      font-size: 12px;
      color: var(--text-muted);
      line-height: 18px;

      &:disabled {
        display: flex;
        justify-content: center;
        opacity: 0.7;
      }

      &.is-active,
      &:hover:enabled,
      &:focus-visible {
        color: var(--text);
      }

      &.is-active {
        --limit: 100cqh;
      }
    }

    .frame-image {
      display: block;
      contain: size;
      width: 100%;
      min-width: 0;
      height: min(calc(100cqw / var(--frame-ratio)), max(24px, calc(var(--limit) - 72px)));
      min-height: 0;

      > :where(.vector-img, .lucide) {
        width: 100%;
        height: 100%;
        cursor: pointer;
      }
    }

    :where(.toggle-option).is-active .frame-image > :where(.vector-img, .lucide) {
      cursor: zoom-in;
    }

    .frame-label,
    .frame-title {
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      font-variant-numeric: tabular-nums;
    }

    .emphasis-text {
      margin-right: 6px;
    }

    :where(.toggle-option).is-active .emphasis-text {
      color: var(--accent);
    }
  }

  @media (prefers-reduced-motion: no-preference) {
    .frame-image {
      animation: reader-sequence-show-panel 120ms ease-out;
    }
  }
}

@keyframes reader-sequence-show-panel {
  from {
    opacity: 0.55;
  }

  to {
    opacity: 1;
  }
}
</style>
