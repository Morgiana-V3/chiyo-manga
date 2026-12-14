<script setup lang="ts">
import { ref } from 'vue'
import { Maximize2, X } from 'lucide-vue-next'
import { guideFile, type ComicGuide } from '../../../shared/comic-guides'
import { useAnimatedDialog } from '../backdrop-close'

const props = defineProps<{ guide: ComicGuide }>()
const stages = { before: '修改前', after: '修改后' } as const
type Stage = keyof typeof stages
const dialog = ref<HTMLDialogElement>()
const current = ref<Stage>('after')
const close = useAnimatedDialog(dialog, () => {})
function src(stage: Stage) {
  return './reference/' + guideFile(props.guide, stage)
}
function expand(stage: Stage) {
  current.value = stage
  dialog.value?.showModal()
}
</script>
<template>
  <div class="pair">
    <figure
      v-for="(label, stage) in stages"
      :key="stage"
    >
      <button
        type="button"
        :aria-label="'放大' + label + '示例'"
        @click="expand(stage)"
      >
        <img
          :src="src(stage)"
          :alt="guide[stage]"
          width="1040"
          height="676"
          loading="lazy"
          draggable="false"
        />
        <Maximize2 :size="14" />
      </button>
      <figcaption>
        <strong>{{ label }}</strong
        >{{ guide[stage] }}
      </figcaption>
    </figure>
  </div>
  <small>图内先上后下，同排从右往左读。点图放大对照。</small>
  <Teleport to="body">
    <dialog
      ref="dialog"
      aria-label="放大对照"
      class="guide-zoom"
      @cancel.prevent="close()"
      @keydown.stop
      @keydown.left.prevent="current = 'before'"
      @keydown.right.prevent="current = 'after'"
    >
      <header>
        <strong>{{ guide.name }}</strong>
        <div
          class="segmented"
          role="group"
          aria-label="切换对照"
        >
          <button
            v-for="(label, stage) in stages"
            :key="stage"
            type="button"
            :aria-pressed="current === stage"
            @click="current = stage"
          >
            {{ label }}
          </button>
        </div>
        <button
          type="button"
          class="close"
          aria-label="关闭对照"
          @click="close()"
        >
          <X :size="16" />
        </button>
      </header>
      <button
        class="swap"
        type="button"
        aria-label="切换修改前后"
        @click="current = current === 'before' ? 'after' : 'before'"
      >
        <img
          :src="src(current)"
          :alt="guide[current]"
          draggable="false"
          width="1040"
          height="676"
        />
      </button>
      <p aria-live="polite">{{ stages[current] }} · {{ guide[current] }}</p>
      <small>按 ← → 或点击画面切换</small>
    </dialog>
  </Teleport>
</template>
<style scoped lang="less">
small {
  color: var(--text-muted);
  font-size: 11px;
}

.pair {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
  margin: 18px 0 6px;
}

@container (width < 590px) {
  .pair {
    grid-template-columns: 1fr;
  }
}

figure {
  min-width: 0;
  margin: 0;
}

figure button,
.swap {
  width: 100%;
  display: block;
  border: 0;
  height: auto;
  background: transparent;
  padding: 0;
  position: relative;
  cursor: zoom-in;
}

img {
  display: block;
  width: 100%;
  height: auto;
}

figure svg {
  box-sizing: content-box;
  padding: 5px;
  background: #121212b0;
  color: white;
  border-radius: 5px;
  position: absolute;
  bottom: 7px;
  right: 7px;
  opacity: 0;
  transition: opacity var(--motion-fast) ease;
}

figure button:is(:hover, :focus-visible) svg {
  opacity: 1;
}

figcaption {
  color: var(--text-muted);
  margin-top: 7px;
}

figcaption strong {
  color: var(--text);
  margin-right: 8px;
  white-space: nowrap;
}

.guide-zoom {
  width: min(1080px, 94vw);
  padding: 16px;
  max-height: 94dvh;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line-strong);
  border-radius: 12px;
  overflow: auto;
}

.guide-zoom header {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}

.guide-zoom header strong {
  margin-right: auto;
  font-size: 14px;
}

.close {
  width: 30px;
  padding: 0;
  background: transparent;
  border: 0;
}

.swap {
  cursor: pointer;
}

.swap img {
  max-height: calc(90dvh - 150px);
  object-fit: contain;
}

.guide-zoom p {
  margin: 12px 0 4px;
  font-size: 13px;
  line-height: 1.55;
}
</style>
