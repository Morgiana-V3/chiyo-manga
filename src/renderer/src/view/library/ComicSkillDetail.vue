<template>
  <article class="view--comic-skill-detail skill-detail">
    <h2 class="section-title">{{ item.name }}</h2>
    <p class="summary desc-text">{{ item.summary }}</p>
    <GuideComparison
      v-if="guide"
      :guide="guide"
    />
    <TechniqueExample
      v-else-if="technique"
      :id="item.id"
      variant="guide"
    />
    <AgentMarkdown
      variant="guide"
      :blocks="blocks"
    />
    <slot />
    <BalloonStudy v-if="item.id === 'guide-ink' || item.id === 'guide-voice'" />
    <details
      v-if="guide"
      class="disclosure"
    >
      <summary class="disclosure-title">引用给 AI 会检查什么</summary>
      <p class="desc-text">{{ guide.review }}</p>
      <small class="tip-text"
        >本轮附上修改前后的两张对照图。审阅自己的画面时，请同时引用漫画页。</small
      >
    </details>
    <details
      v-if="technique?.sources.length"
      class="disclosure"
    >
      <summary class="disclosure-title">参考来源</summary>
      <label
        v-for="key in technique.sources"
        :key="key"
        class="field-label"
        >{{ techniqueSources[key].label }}
        <input
          class="field-input"
          readonly
          :value="techniqueSources[key].url"
          @focus="($event.target as HTMLInputElement).select()"
        />
      </label>
    </details>
    <nav
      v-if="related.length"
      class="item-nav"
      aria-label="关联阅读"
    >
      <h3 class="subsection-title">关联阅读</h3>
      <button
        v-for="entry in related"
        :key="entry.id"
        class="control-btn"
        type="button"
        :data-related="entry.id"
        @click="emit('related', entry)"
      >
        <BookOpen :size="15" />
        <span class="item-text"
          >{{ entry.name
          }}<small class="tip-text">{{ entry.category }} · {{ entry.topic }}</small></span
        >
        <ChevronRight :size="14" />
      </button>
    </nav>
  </article>
</template>

<script lang="ts" setup>
/** 展示所选漫画技能的说明、示例和关联知识，提供继续阅读入口。 */
import { computed } from 'vue'
import { BookOpen, ChevronRight } from 'lucide-vue-next'

import { guideById } from '@/shared/library/comic-guides'
import { relatedSkills, type ComicSkill } from '@/shared/library/comic-skills'
import { techniqueById, techniqueSources } from '@/shared/library/storyboard-techniques'
import { parseBoardMarkdown } from '@/renderer/src/tool/board-markdown'
import type { WorkflowArticle } from '@/renderer/src/service/library'
import AgentMarkdown from '@/renderer/src/view/agent/AgentMarkdown.vue'
import BalloonStudy from '@/renderer/src/view/lettering/BalloonStudy.vue'

import GuideComparison from './GuideComparison.vue'
import TechniqueExample from './TechniqueExample.vue'

const props = defineProps<{ item: ComicSkill | WorkflowArticle }>()
const emit = defineEmits<{ related: [entry: ComicSkill] }>()
const guide = computed(() => guideById.get(props.item.id))
const technique = computed(() => techniqueById.get(props.item.id))
const related = computed(() => (props.item.kind === 'workflow' ? [] : relatedSkills(props.item)))
const blocks = computed(() => parseBoardMarkdown(props.item.body))
</script>

<style lang="less" scoped>
:where(.view--comic-skill-detail) {
  &.skill-detail {
    --example-height: clamp(240px, 45dvh, 460px);

    container-type: inline-size;
    font-size: 16px;
    line-height: 1.85;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .section-title {
    margin-bottom: 10px;
    font-size: 25px;
    line-height: 1.45;
  }

  .summary {
    margin-bottom: 22px;
    color: color-mix(in srgb, var(--text) 73%, var(--text-muted));
  }

  .disclosure {
    padding-top: 12px;
    margin-top: 24px;
    border-top: 1px solid var(--line);
    font-size: 13px;
  }

  .disclosure .desc-text {
    margin-top: 6px;
  }

  .item-nav {
    display: grid;
    gap: 6px;
    padding-top: 16px;
    margin-top: 32px;
    border-top: 1px solid var(--line);
  }

  .subsection-title {
    font-size: 14px;
    font-weight: 600;
  }

  .item-nav .control-btn {
    justify-content: flex-start;
    gap: 10px;
    padding: 9px 12px;
    background: transparent;
    font-size: 13px;
    line-height: 1.5;
    text-align: left;
    white-space: normal;
  }

  .item-nav .control-btn:hover {
    background: var(--surface-raised);
  }

  .item-nav :where(.vector-img, .lucide) {
    color: var(--text-muted);
  }

  .item-nav .item-text {
    flex: 1;
  }

  .item-nav .tip-text {
    display: block;
  }

  @media (width < 620px) {
    &.skill-detail {
      font-size: 15px;
    }

    .section-title {
      font-size: 21px;
    }
  }
}
</style>
