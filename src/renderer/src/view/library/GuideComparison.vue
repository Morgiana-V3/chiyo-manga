<template>
  <div class="view--guide-comparison pair">
    <figure
      v-for="(label, stage) in stages"
      :key="stage"
      class="media-frame"
    >
      <button
        class="control-btn"
        type="button"
        :aria-label="'放大' + label + '示例'"
        @click="expand(stage)"
      >
        <img
          class="media-img"
          :src="src(stage)"
          :alt="guide[stage]"
          width="1040"
          height="676"
          loading="lazy"
          draggable="false"
        />
        <Maximize2 :size="14" />
      </button>
      <figcaption class="media-caption">
        <strong class="emphasis-text">{{ label }}</strong
        >{{ guide[stage] }}
      </figcaption>
    </figure>
  </div>
  <small class="view--guide-comparison tip-text"
    >图内先上后下，同排从右往左读。点图放大对照。</small
  >
  <Teleport to="body">
    <dialog
      ref="dialog"
      aria-label="放大对照"
      class="view--guide-comparison guide-zoom dialog-panel"
      @cancel.prevent="close()"
      @keydown.stop
      @keydown.left.prevent="current = 'before'"
      @keydown.right.prevent="current = 'after'"
    >
      <header class="section-heading-row">
        <strong class="emphasis-text">{{ guide.name }}</strong>
        <div
          class="segmented"
          role="group"
          aria-label="切换对照"
        >
          <button
            v-for="(label, stage) in stages"
            :key="stage"
            class="control-btn"
            type="button"
            :aria-pressed="current === stage"
            @click="current = stage"
          >
            {{ label }}
          </button>
        </div>
        <button
          type="button"
          class="close control-btn"
          aria-label="关闭对照"
          @click="close()"
        >
          <X :size="16" />
        </button>
      </header>
      <button
        class="swap control-btn"
        type="button"
        aria-label="切换修改前后"
        @click="toggleStage"
      >
        <img
          class="media-img"
          :src="src(current)"
          :alt="guide[current]"
          draggable="false"
          width="1040"
          height="676"
        />
      </button>
      <p
        class="desc-text"
        aria-live="polite"
      >
        {{ stages[current] }} · {{ guide[current] }}
      </p>
      <small class="tip-text">按 ← → 或点击画面切换</small>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 对照教程中的修改前后示例，结合文字说明核对同一处画面差异。 */
import { ref } from 'vue'
import { Maximize2, X } from 'lucide-vue-next'

import { guideFile, type ComicGuide } from '@/shared/library/comic-guides'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

const props = defineProps<{ guide: ComicGuide }>()
const stages = { before: '修改前', after: '修改后' } as const
type Stage = keyof typeof stages
const dialog = ref<HTMLDialogElement>()
const current = ref<Stage>('after')
const close = useAnimatedDialog(dialog, () => {})
const src = (stage: Stage) => {
  return './reference/' + guideFile(props.guide, stage)
}
const expand = (stage: Stage) => {
  current.value = stage
  dialog.value?.showModal()
}

const toggleStage = () => {
  current.value = current.value === 'before' ? 'after' : 'before'
}
</script>

<style lang="less" scoped>
:where(.view--guide-comparison) {
  &.tip-text,
  .tip-text {
    font-size: 11px;
    color: var(--text-muted);
  }

  &.pair {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    margin: 18px 0 6px;
  }

  @container (width < 590px) {
    &.pair {
      grid-template-columns: 1fr;
    }
  }

  .media-frame {
    min-width: 0;
    margin: 0;
  }

  .media-frame .control-btn,
  .swap {
    position: relative;
    display: block;
    width: 100%;
    height: auto;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: zoom-in;
  }

  .media-img {
    display: block;
    width: 100%;
    height: auto;
  }

  .media-frame :where(.vector-img, .lucide) {
    position: absolute;
    right: 7px;
    bottom: 7px;
    box-sizing: content-box;
    padding: 5px;
    border-radius: 5px;
    background: #121212b0;
    color: white;
    opacity: 0;
    transition: opacity var(--motion-fast) ease;
  }

  .media-frame .control-btn:is(:hover, :focus-visible) :where(.vector-img, .lucide) {
    opacity: 1;
  }

  .media-caption {
    margin-top: 7px;
    color: var(--text-muted);
  }

  .media-caption .emphasis-text {
    margin-right: 8px;
    color: var(--text);
    white-space: nowrap;
  }

  &.guide-zoom {
    width: min(1080px, 94vw);
    max-height: 94dvh;
    padding: 16px;
    overflow: auto;
    border: 1px solid var(--line-strong);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text);
  }

  &.guide-zoom .section-heading-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin-bottom: 12px;
  }

  &.guide-zoom .section-heading-row .emphasis-text {
    margin-right: auto;
    font-size: 14px;
  }

  .close {
    width: 30px;
    padding: 0;
    border: 0;
    background: transparent;
  }

  .swap {
    cursor: pointer;
  }

  .swap .media-img {
    max-height: calc(90dvh - 150px);
    object-fit: contain;
  }

  &.guide-zoom .desc-text {
    margin: 12px 0 4px;
    font-size: 13px;
    line-height: 1.55;
  }
}
</style>
