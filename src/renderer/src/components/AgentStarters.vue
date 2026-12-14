<script setup lang="ts">
import { computed, ref } from 'vue'
import { ArrowUpRight, CornerDownLeft, LayoutPanelTop, List, Shuffle } from 'lucide-vue-next'
import { listFrame, starterQuestion, type Starter } from '../board/starter-art'
import StarterArt from './StarterArt.vue'

const props = defineProps<{ starters: Starter[] }>()
const emit = defineEmits<{ choose: [techniqueId: string, prompt: string]; shuffle: [] }>()
const preference = 'chiyo.ai-starter-layout'
const compact = ref(localStorage.getItem(preference) === 'list')
const layoutLabel = computed(() => (compact.value ? '切换到图卡视图' : '切换到列表视图'))
const cards = computed(() =>
  props.starters.map((starter) => ({
    title: starter.title,
    frame: compact.value ? listFrame(starter) : starter,
    ...starterQuestion(starter),
  })),
)
function toggleLayout() {
  compact.value = !compact.value
  localStorage.setItem(preference, compact.value ? 'list' : 'cards')
}
</script>

<template>
  <section
    class="ai-empty"
    aria-label="创作起点"
  >
    <div
      class="starter-content"
      :class="{ compact }"
    >
      <div class="starter-heading">
        <h2>从哪一格开始？</h2>
        <button
          type="button"
          class="icon-button"
          aria-label="换一组分镜"
          data-tooltip="换一组分镜"
          @click="emit('shuffle')"
        >
          <Shuffle :size="15" />
        </button>
        <button
          type="button"
          class="icon-button"
          :aria-label="layoutLabel"
          :data-tooltip="layoutLabel"
          @click="toggleLayout"
        >
          <LayoutPanelTop
            v-if="compact"
            :size="16"
          />
          <List
            v-else
            :size="16"
          />
        </button>
      </div>
      <p>选一张样稿，将参考资料和提问加入草稿</p>
      <div class="starter-grid">
        <button
          v-for="card in cards"
          :key="card.frame.id"
          type="button"
          class="starter-card"
          :title="card.prompt"
          :aria-label="card.title"
          @click="emit('choose', card.technique, card.prompt)"
        >
          <span class="sample">
            <StarterArt :frame="card.frame" />
          </span>
          <span class="caption">
            <strong>{{ card.title }}</strong>
            <small v-if="compact">{{ card.detail }}</small>
          </span>
          <component
            :is="compact ? CornerDownLeft : ArrowUpRight"
            class="arrow"
            :size="14"
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped lang="less">
.ai-empty {
  display: flex;
  align-items: safe center;
  justify-content: center;
  min-height: 100%;
  padding: 8px 4px;
}

.starter-content {
  width: min(100%, 370px);
  container-type: inline-size;
}

.starter-heading {
  display: flex;
  align-items: center;
  gap: 2px;
}

.starter-heading h2 {
  margin: 0 auto 0 0;
  color: var(--text);
  font:
    500 clamp(20px, 2vw, 25px)/1.35 'Songti SC',
    SimSun,
    serif;
}

.starter-heading button {
  width: 28px;
  min-height: 28px;
  color: var(--text-muted);
}

.starter-heading button:hover {
  color: var(--accent);
  background: var(--accent-soft);
}

.starter-content p {
  margin: 7px 0 16px;
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.6;
}

.starter-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 9px;
}

.starter-card {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  min-width: 0;
  gap: 0;
  padding: 0;
  overflow: hidden;
  text-align: left;
  background: var(--surface-raised);
  border: 1px solid var(--line);
  border-radius: 10px;
  animation: show-sample var(--motion-panel) var(--ease-out) backwards;
}

.starter-card:first-child {
  grid-column: 1 / -1;
}

.sample {
  grid-column: 1 / -1;
  display: block;
  width: 100%;
  overflow: hidden;
  aspect-ratio: 2.2;
  max-height: clamp(62px, 9vh, 84px);
  background: #fffaf6;
}

.starter-card:first-child .sample {
  aspect-ratio: 3;
  max-height: clamp(83px, 14vh, 124px);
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
  padding: 9px 4px 9px 10px;
  min-width: 0;
}

.caption strong {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  white-space: normal;
}

.arrow {
  color: var(--accent);
  margin-right: 9px;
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

.compact .starter-heading h2 {
  font-weight: 600;
  font-size: 21px;
  line-height: 1.45;
  font-family: inherit;
}

.compact .starter-grid {
  grid-template-columns: 1fr;
  gap: 10px;
}

.compact .starter-card {
  grid-template-columns: 72px minmax(0, 1fr) auto;
  gap: 12px;
  padding: 9px;
  background: #ffffff05;
}

.compact .starter-card:hover {
  background: var(--surface-raised);
}

.compact .starter-card .sample {
  grid-column: auto;
  height: 56px;
  border-radius: 5px;
  aspect-ratio: auto;
}

.compact .caption {
  padding: 0;
}

.compact .caption strong {
  font-size: 13px;
}

.caption small {
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  white-space: normal;
  line-height: 1.45;
  color: var(--text-muted);
}

.compact .arrow {
  margin: 0;
  color: var(--text-muted);
}

@container (width < 310px) {
  .starter-heading h2 {
    font-size: 20px;
  }

  .caption {
    padding-inline: 7px;
  }

  .arrow {
    display: none;
  }

  .compact .starter-card {
    grid-template-columns: 59px minmax(0, 1fr);
    gap: 8px;
    padding: 8px;
  }
}

@keyframes show-sample {
  from {
    opacity: 0;
    transform: translateY(3px);
  }
}
</style>
