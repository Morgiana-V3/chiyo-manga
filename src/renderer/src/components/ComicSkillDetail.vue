<script setup lang="ts">
import { computed } from 'vue'
import { BookOpen, ChevronRight } from 'lucide-vue-next'
import { guideById } from '../../../shared/comic-guides'
import { relatedSkills, type ComicSkill } from '../../../shared/comic-skills'
import { techniqueById, techniqueSources } from '../../../shared/storyboard-techniques'
import { parseBoardMarkdown } from '../board-markdown'
import type { WorkflowArticle } from '../workflow-article'
import AgentMarkdown from './AgentMarkdown.vue'
import BalloonStudy from './BalloonStudy.vue'
import GuideComparison from './GuideComparison.vue'
import TechniqueExample from './TechniqueExample.vue'

const props = defineProps<{ item: ComicSkill | WorkflowArticle }>()
const emit = defineEmits<{ related: [entry: ComicSkill] }>()
const guide = computed(() => guideById.get(props.item.id))
const technique = computed(() => techniqueById.get(props.item.id))
const related = computed(() => (props.item.kind === 'workflow' ? [] : relatedSkills(props.item)))
const blocks = computed(() => parseBoardMarkdown(props.item.body))
</script>
<template>
  <article class="skill-detail">
    <h2>{{ item.name }}</h2>
    <p class="summary">{{ item.summary }}</p>
    <GuideComparison
      v-if="guide"
      :guide="guide"
    />
    <TechniqueExample
      v-else-if="technique"
      :id="item.id"
    />
    <AgentMarkdown :blocks="blocks" />
    <slot />
    <BalloonStudy v-if="item.id === 'guide-ink' || item.id === 'guide-voice'" />
    <details v-if="guide">
      <summary>引用给 AI 会检查什么</summary>
      <p>{{ guide.review }}</p>
      <small>本轮附上修改前后的两张对照图。审阅自己的画面时，请同时引用漫画页。</small>
    </details>
    <details v-if="technique?.sources.length">
      <summary>参考来源</summary>
      <label
        v-for="key in technique.sources"
        :key="key"
        >{{ techniqueSources[key].label }}
        <input
          readonly
          :value="techniqueSources[key].url"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </label>
    </details>
    <nav
      v-if="related.length"
      aria-label="关联阅读"
    >
      <h3>关联阅读</h3>
      <button
        v-for="entry in related"
        :key="entry.id"
        type="button"
        :data-related="entry.id"
        @click="emit('related', entry)"
      >
        <BookOpen :size="15" />
        <span
          >{{ entry.name }}<small>{{ entry.category }} · {{ entry.topic }}</small></span
        >
        <ChevronRight :size="14" />
      </button>
    </nav>
  </article>
</template>
<style scoped lang="less">
.skill-detail {
  --example-height: clamp(240px, 45dvh, 460px);

  font-size: 16px;
  line-height: 1.85;
  overflow-wrap: anywhere;
  container-type: inline-size;
  user-select: text;
}

h2 {
  margin-bottom: 10px;
  font-size: 25px;
  line-height: 1.45;
}

.summary {
  margin-bottom: 22px;
  color: color-mix(in srgb, var(--text) 73%, var(--text-muted));
}

details {
  margin-top: 24px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
  font-size: 13px;
}

details p {
  margin-top: 6px;
}

nav {
  margin-top: 32px;
  padding-top: 16px;
  border-top: 1px solid var(--line);
  display: grid;
  gap: 6px;
}

h3 {
  font-size: 14px;
  font-weight: 600;
}

nav button {
  justify-content: flex-start;
  padding: 9px 12px;
  gap: 10px;
  font-size: 13px;
  line-height: 1.5;
  text-align: left;
  white-space: normal;
  background: transparent;
}

nav button:hover {
  background: var(--surface-raised);
}

nav svg {
  color: var(--text-muted);
}

nav span {
  flex: 1;
}

nav small {
  display: block;
}

@media (width < 620px) {
  .skill-detail {
    font-size: 15px;
  }

  h2 {
    font-size: 21px;
  }
}
</style>
<style lang="less">
.skill-detail .technique-example .open-plate img {
  background: var(--surface-sunken);
}

.skill-detail .technique-example figcaption {
  margin-top: 9px;
  font-size: 13px;
}

.skill-detail .agent-markdown {
  margin-top: 24px;
  line-height: 1.85;
}

.skill-detail .agent-markdown h2 {
  font-size: 1.16em;
}

.skill-detail .agent-markdown blockquote {
  border-color: var(--accent);
  color: var(--text);
  border-radius: 0 5px 5px 0;
}

.skill-detail .agent-markdown blockquote .agent-markdown {
  margin: 0;
}

.skill-detail .agent-markdown th {
  background: var(--surface-raised);
}

@container (width < 420px) {
  .skill-detail .agent-markdown th,
  .skill-detail .agent-markdown td {
    min-width: 4em;
    padding: 5px 6px;
  }
}
</style>
