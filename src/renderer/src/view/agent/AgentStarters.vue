<template>
  <section
    class="view--agent-starters ai-empty content-section"
    aria-label="创作起点"
  >
    <div
      class="starter-content"
      :class="{ 'is-compact': isCompact }"
    >
      <div class="starter-heading">
        <h2 class="section-title">从哪一格开始？</h2>
        <button
          type="button"
          class="icon-button control-btn"
          aria-label="换一组分镜"
          data-tooltip="换一组分镜"
          @click="emit('shuffle')"
        >
          <Shuffle :size="15" />
        </button>
        <button
          type="button"
          class="icon-button control-btn"
          :aria-label="layoutLabel"
          :data-tooltip="layoutLabel"
          @click="toggleLayout"
        >
          <LayoutPanelTop
            v-if="isCompact"
            :size="16"
          />
          <List
            v-else
            :size="16"
          />
        </button>
      </div>
      <p class="desc-text">选一张样稿，将参考资料和提问加入草稿</p>
      <div class="starter-grid">
        <button
          v-for="card in cards"
          :key="card.frame.id"
          type="button"
          class="starter-card control-btn"
          :title="card.prompt"
          :aria-label="card.title"
          @click="emit('choose', card.technique, card.prompt)"
        >
          <span class="sample item-text">
            <StarterArt :frame="card.frame" />
          </span>
          <span class="caption item-text">
            <strong class="emphasis-text">{{ card.title }}</strong>
            <small
              v-if="isCompact"
              class="tip-text"
              >{{ card.detail }}</small
            >
          </span>
          <component
            :is="isCompact ? CornerDownLeft : ArrowUpRight"
            class="arrow"
            :size="14"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 按示例画面提供提问起点，将作者挑选的参考和问题写入对话草稿。 */
import { computed, ref } from 'vue'
import { ArrowUpRight, CornerDownLeft, LayoutPanelTop, List, Shuffle } from 'lucide-vue-next'

import { listFrame, starterQuestion, type Starter } from '@/renderer/src/service/library'
import StarterArt from '@/renderer/src/view/board/StarterArt.vue'

const props = defineProps<{ starters: Starter[] }>()
const emit = defineEmits<{ choose: [techniqueId: string, prompt: string]; shuffle: [] }>()
const preference = 'chiyo.ai-starter-layout'
const isCompact = ref(localStorage.getItem(preference) === 'list')
const layoutLabel = computed(() => (isCompact.value ? '切换到图卡视图' : '切换到列表视图'))
const cards = computed(() =>
  props.starters.map((starter) => ({
    title: starter.title,
    frame: isCompact.value ? listFrame(starter) : starter,
    ...starterQuestion(starter),
  })),
)
const toggleLayout = () => {
  isCompact.value = !isCompact.value
  localStorage.setItem(preference, isCompact.value ? 'list' : 'cards')
}
</script>

<style lang="less" scoped>
:where(.view--agent-starters) {
  &.ai-empty {
    display: flex;
    align-items: safe center;
    justify-content: center;
    min-height: 100%;
    padding: 8px 4px;
  }

  .starter-content {
    container-type: inline-size;
    width: min(100%, 370px);
  }

  .starter-heading {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .starter-heading .section-title {
    margin: 0 auto 0 0;
    font:
      500 clamp(20px, 2vw, 25px)/1.35 'Songti SC',
      SimSun,
      serif;
    color: var(--text);
  }

  .starter-heading .control-btn {
    width: 28px;
    min-height: 28px;
    color: var(--text-muted);
  }

  .starter-heading .control-btn:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .starter-content .desc-text {
    margin: 7px 0 16px;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.6;
  }

  .starter-grid {
    display: grid;
    gap: 9px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .starter-card {
    display: grid;
    gap: 0;
    grid-template-columns: minmax(0, 1fr) auto;
    min-width: 0;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface-raised);
    text-align: left;
    animation: agent-starters-show-sample var(--motion-panel) var(--ease-out) backwards;
  }

  .starter-card:first-child {
    grid-column: 1 / -1;
  }

  .sample {
    display: block;
    grid-column: 1 / -1;
    width: 100%;
    max-height: clamp(62px, 9vh, 84px);
    aspect-ratio: 2.2;
    overflow: hidden;
    background: #fffaf6;
  }

  .starter-card:first-child .sample {
    max-height: clamp(83px, 14vh, 124px);
    aspect-ratio: 3;
  }

  .starter-art {
    opacity: 0.94;
    transition:
      opacity var(--motion-panel),
      transform 300ms var(--ease-out);
  }

  .caption {
    display: grid;
    gap: 4px;
    min-width: 0;
    padding: 9px 4px 9px 10px;
  }

  .caption .emphasis-text {
    font-size: 12px;
    font-weight: 600;
    line-height: 1.4;
    white-space: normal;
  }

  .arrow {
    margin-right: 9px;
    color: var(--accent);
    transition: transform var(--motion-panel) var(--ease-out);
  }

  .starter-card:is(:hover, :focus-visible) {
    border-color: var(--line-strong);
    background: var(--control-hover);
  }

  .starter-card:hover .starter-art {
    opacity: 1;
    transform: scale(1.035);
  }

  .starter-card:where(:hover) .arrow {
    transform: translate(1px, -1px);
  }

  :where(.starter-content).is-compact .starter-heading .section-title {
    font-family: inherit;
    font-size: 21px;
    font-weight: 600;
    line-height: 1.45;
  }

  :where(.starter-content).is-compact .starter-grid {
    gap: 10px;
    grid-template-columns: 1fr;
  }

  :where(.starter-content).is-compact .starter-card {
    gap: 12px;
    grid-template-columns: 72px minmax(0, 1fr) auto;
    padding: 9px;
    background: #ffffff05;
  }

  :where(.starter-content).is-compact .starter-card:hover {
    background: var(--surface-raised);
  }

  :where(.starter-content).is-compact .starter-card .sample {
    grid-column: auto;
    height: 56px;
    aspect-ratio: auto;
    border-radius: 5px;
  }

  :where(.starter-content).is-compact .caption {
    padding: 0;
  }

  :where(.starter-content).is-compact .caption .emphasis-text {
    font-size: 13px;
  }

  .caption .tip-text {
    display: -webkit-box;
    overflow: hidden;
    color: var(--text-muted);
    line-height: 1.45;
    white-space: normal;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
  }

  :where(.starter-content).is-compact .arrow {
    margin: 0;
    color: var(--text-muted);
  }

  @container (width < 310px) {
    .starter-heading .section-title {
      font-size: 20px;
    }

    .caption {
      padding-inline: 7px;
    }

    .arrow {
      display: none;
    }

    :where(.starter-content).is-compact .starter-card {
      gap: 8px;
      grid-template-columns: 59px minmax(0, 1fr);
      padding: 8px;
    }
  }
}

@keyframes agent-starters-show-sample {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}
</style>
