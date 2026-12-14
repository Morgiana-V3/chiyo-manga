<script setup lang="ts">
import { computed } from 'vue'
import type { Asset } from '../../../shared/model'
import type { bookLayout } from '../../../shared/book-spreads'
import { folioLabel } from '../../../shared/book-spreads'
import { readingWindow, type Direction } from '../../../shared/panel-order'
import { readerCrop } from '../reader-frames'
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
  const sequence = readingWindow(props.pages, props.pageId, props.panelId, props.direction)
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
</script>

<template>
  <div
    class="reader-sequence"
    :dir="direction"
    role="group"
    aria-label="前后格对照"
  >
    <button
      v-for="({ stop, label, position, title, ratio }, i) in strip"
      :key="i"
      type="button"
      dir="ltr"
      :class="{ active: i === 1 }"
      :disabled="!stop"
      :aria-label="[label, position, title].filter(Boolean).join(' · ')"
      :title="i === 1 ? '单看当前画面' : title"
      @click="i === 1 ? emit('focusFrame') : emit('turn', i ? 1 : -1)"
    >
      <template v-if="stop">
        <span class="frame-label"
          ><strong>{{ label }}</strong> {{ position }}</span
        >
        <span
          :key="stop.panel?.id ?? stop.page.id"
          class="frame-image"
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
        <span class="frame-title">{{ title }}</span>
      </template>
      <span v-else>{{ label }}</span>
    </button>
  </div>
</template>

<style scoped lang="less">
.reader-sequence {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.45fr) minmax(0, 1fr);
  align-items: center;
  grid-template-rows: minmax(0, 1fr);
  height: 100%;
  gap: clamp(8px, 1.3cqw, 26px);
  padding-inline: clamp(34px, 4.5cqw, 60px);

  button {
    --limit: 86cqh;

    display: grid;
    container-type: inline-size;
    grid-template-columns: minmax(0, 1fr);
    width: 100%;
    min-width: 0;
    min-height: 0;
    grid-template-rows: auto auto auto;
    line-height: 18px;
    place-items: center stretch;
    gap: 10px;
    padding: 8px 0;
    background: transparent;
    border: none;
    color: var(--text-muted);
    font-size: 12px;

    &:disabled {
      display: flex;
      justify-content: center;
      opacity: 0.7;
    }

    &.active,
    &:hover:enabled,
    &:focus-visible {
      color: var(--text);
    }

    &.active {
      --limit: 100cqh;
    }
  }

  .frame-image {
    display: block;
    min-height: 0;
    height: min(calc(100cqw / var(--frame-ratio)), max(24px, calc(var(--limit) - 72px)));
    min-width: 0;
    width: 100%;
    contain: size;

    > svg {
      width: 100%;
      height: 100%;
      cursor: pointer;
    }
  }

  .active .frame-image > svg {
    cursor: zoom-in;
  }

  .frame-label,
  .frame-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
  }

  strong {
    margin-right: 6px;
  }

  .active strong {
    color: var(--accent);
  }
}

@media (prefers-reduced-motion: no-preference) {
  .frame-image {
    animation: show-panel 120ms ease-out;
  }
}

@keyframes show-panel {
  from {
    opacity: 0.55;
  }

  to {
    opacity: 1;
  }
}
</style>
