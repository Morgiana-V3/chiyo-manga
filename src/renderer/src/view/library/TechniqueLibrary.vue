<template>
  <section
    ref="root"
    class="view--technique-library technique-library content-section"
    :class="{ 'is-compact': compact }"
    aria-label="漫画资料库"
  >
    <nav
      class="section-tabs"
      role="group"
      aria-label="资料分类"
    >
      <button
        v-for="tab in sections"
        :key="tab.id"
        class="section-switch control-btn"
        type="button"
        :aria-pressed="section === tab.id"
        @click="switchSection(tab.id)"
      >
        {{ tab.name }}
      </button>
    </nav>

    <ComicSkillReaderDialog
      v-if="current"
      :key="id"
      :initial="current"
      :start="startStep"
      @close="id = ''"
      @quote="emit('quote', $event)"
      @drag="drag"
    />
    <template v-if="isPresetOpen">
      <div class="library-actions">
        <button
          ref="back"
          class="control-btn"
          type="button"
          @click="inspect('')"
        >
          <ArrowLeft :size="14" />返回列表
        </button>
        <button
          type="button"
          class="primary control-btn"
          draggable="true"
          @dragstart="drag($event, id)"
          @click="emit('quote', id)"
        >
          <MessageSquarePlus :size="15" />引用到 AI
        </button>
      </div>
      <StylePresetDetail />
    </template>
    <ComicSkillCatalog
      v-else-if="section === 'skills'"
      v-model:category="category"
      v-model:topic="topic"
      v-model:query="query"
      @open="inspect"
      @drag="drag"
      @navigate="toTop"
    />
    <div
      v-else
      class="library-catalog"
    >
      <label class="library-search field-label">
        <Search :size="15" />
        <input
          v-model="query"
          class="field-input"
          type="search"
          aria-label="搜索当前分类"
          :placeholder="section === 'workflow' ? '搜索写作、步骤或模型' : '搜索画风或提示词'"
        />
      </label>
      <div
        v-if="workflows.length"
        class="workflows"
      >
        <button
          v-for="flow in workflows"
          :key="flow.id"
          type="button"
          class="workflow-card control-btn"
          :data-entry="flow.id"
          draggable="true"
          @click="inspect(flow.id)"
          @dragstart="drag($event, flow.id)"
        >
          <small class="tip-text"
            >{{ flow.steps.length }} 个步骤　·　{{ flow.models.length }} 项分工</small
          >
          <strong class="flow-name emphasis-text">{{ flow.name }}</strong>
          <span class="flow-summary item-text">{{ flow.summary }}</span>
          <span class="stages item-text"
            ><span
              v-for="(s, i) in flow.steps"
              :key="s.id"
              class="item-text"
              ><b class="key-text">{{ i + 1 }}</b
              >{{ s.name }}</span
            ></span
          >
        </button>
      </div>
      <button
        v-if="isPresetMatches"
        :data-entry="stylePreset.id"
        class="preset-link control-btn"
        type="button"
        draggable="true"
        @click="inspect(stylePreset.id)"
        @dragstart="drag($event, stylePreset.id)"
      >
        <FileText :size="16" /><strong class="emphasis-text">{{ stylePreset.name }}</strong
        ><small class="tip-text">{{ presetGroup }}</small>
      </button>
      <p
        v-if="!workflows.length && !isPresetMatches"
        class="empty-state desc-text"
        role="status"
      >
        <Bookmark :size="23" />没有匹配的资料<button
          class="control-btn"
          type="button"
          @click="query = ''"
        >
          清除筛选
        </button>
      </p>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 按类别浏览漫画资料、制作流程与技法示例，协调搜索和条目详情。 */
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowLeft, MessageSquarePlus, Search, FileText, Bookmark } from 'lucide-vue-next'

import { skillById } from '@/shared/library/comic-skills'
import { workflowArticle } from '@/renderer/src/service/library'
import {
  findWorkflows,
  workflowReference,
  workflowById,
} from '@/shared/workflow/production-workflows'
import {
  stylePreset,
  techniqueDragType,
  techniqueImageDragType,
} from '@/shared/library/technique-reference'

import ComicSkillCatalog from './ComicSkillCatalog.vue'
import ComicSkillReaderDialog from './ComicSkillReaderDialog.vue'
import StylePresetDetail from './StylePresetDetail.vue'

defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ quote: [id: string] }>()
const root = ref<HTMLElement>()
const sections = [
  { id: 'skills', name: '漫画技巧' },
  { id: 'workflow', name: 'AI 制作流程' },
  { id: 'preset', name: '提示词预设' },
] as const
type Section = (typeof sections)[number]['id']
const sectionKey = 'chiyo:library-section'
const savedSection = localStorage.getItem(sectionKey)
const section = ref<Section>(sections.find((s) => s.id === savedSection)?.id ?? 'skills')
watch(section, (value) => localStorage.setItem(sectionKey, value))
const queries = ref<Record<Section, string>>({ skills: '', workflow: '', preset: '' })
const category = ref('')
const topic = ref('')
const query = computed({
  get: () => queries.value[section.value],
  set: (v: string) => {
    queries.value[section.value] = v
  },
})
const workflows = computed(() => (section.value === 'workflow' ? findWorkflows(query.value) : []))

const id = ref('')
const back = ref<HTMLButtonElement>()
const workflow = computed(() => workflowById.get(id.value.split('/')[0]))
const startStep = computed(() => {
  const flow = workflow.value
  const explicit = id.value.split('/')[1]
  if (explicit || !query.value.trim()) return explicit
  const words = query.value.toLowerCase().trim().split(/\s+/u)
  return flow?.steps.find((s) =>
    words.every((w) =>
      [s.name, s.tool, s.action, s.practice, s.check, s.prompt].join(' ').toLowerCase().includes(w),
    ),
  )?.id
})

const current = computed(() =>
  workflow.value ? workflowArticle(workflow.value) : skillById.get(id.value),
)
const scroller = () => {
  return root.value?.closest('.boards-overview') ?? root.value
}
const toTop = () => {
  scroller()?.scrollTo(0, 0)
}
const isPresetOpen = computed(() => id.value === stylePreset.id)
const presetGroup = '提示词预设'
const isPresetMatches = computed(() => {
  if (section.value !== 'preset') return false
  const text = [
    stylePreset.name,
    presetGroup,
    'NovelAI V5 模板 正向 负向 复制',
    stylePreset.prompt,
    stylePreset.undesiredContent,
  ]
    .join(' ')
    .toLowerCase()
  return query.value
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .every((word) => text.includes(word))
})

const switchSection = (next: Section) => {
  if (section.value === next && !id.value) return
  section.value = next
  id.value = ''
  listOffset = 0
  toTop()
}
const drag = (event: DragEvent, entryId: string) => {
  if (!event.dataTransfer) return
  event.dataTransfer.setData(techniqueDragType, entryId)
  if (skillById.get(entryId)?.thumbnail) {
    event.dataTransfer.setData(techniqueImageDragType, entryId)
  }
  event.dataTransfer.effectAllowed = 'copy'
}
let listOffset = 0
const inspect = async (entryId: string) => {
  const isSkill = skillById.has(entryId)
  if (isSkill || workflowReference(entryId)) {
    section.value = isSkill ? 'skills' : 'workflow'
    id.value = entryId
    return
  }

  const view = scroller()
  const previous = id.value
  if (!previous) {
    listOffset = view?.scrollTop ?? 0
  }
  if (entryId) {
    if (entryId === stylePreset.id) {
      section.value = 'preset'
    } else {
      return
    }
  }
  id.value = entryId
  await nextTick()
  view?.scrollTo(0, entryId ? 0 : listOffset)
  const result = root.value?.querySelector<HTMLButtonElement>(
    '[data-entry="' + CSS.escape(previous) + '"]',
  )
  const target = entryId
    ? back.value
    : (result ?? root.value?.querySelector<HTMLInputElement>('input[type="search"]'))
  target?.focus({ preventScroll: true })
}

defineExpose({ inspect })
</script>

<style lang="less" scoped>
:where(.view--technique-library) {
  &.technique-library {
    container-type: inline-size;
    min-width: 0;
  }

  &.technique-library:not(.is-compact) {
    max-width: 1240px;
    margin-inline: auto;
  }

  .library-actions,
  .library-search {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .library-actions {
    justify-content: space-between;
    max-width: 800px;
    margin-inline: auto;
  }

  .library-search {
    flex-direction: row;
    max-width: 420px;
    padding: 0 8px;
    margin: 0 0 15px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface);
  }

  .library-search .field-input {
    width: 100%;
    min-width: 0;
    border: 0;
    background: transparent;
  }

  .library-search:focus-within {
    border-color: var(--line-strong);
  }

  .library-search .field-input:focus-visible {
    outline: none;
  }

  .preset-link {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 12px;
    text-align: left;
  }

  .preset-link :where(.vector-img, .lucide) {
    flex-shrink: 0;
  }

  &.is-compact {
    flex: 1;
    min-height: 0;
    padding: 0 12px 12px;
    overflow-y: auto;
    scroll-padding-top: 60px;
  }

  .section-tabs {
    display: flex;
    gap: 4px;
    flex-shrink: 0;
    padding: 2px 0 6px;
    margin-bottom: 14px;
    border-bottom: 1px solid var(--line);
  }

  .section-switch {
    min-height: 29px;
    padding: 5px 12px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 13px;
    font-weight: 550;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .section-switch:hover,
  .section-switch[aria-pressed='true'] {
    background: var(--control-hover);
    color: var(--text);
  }

  &.is-compact .section-tabs {
    position: sticky;
    z-index: 2;
    top: 0;
    gap: 2px;
    padding-block: 10px;
    margin-bottom: 12px;
    background: var(--surface);
  }

  &.is-compact .section-switch {
    flex: 1;
    min-width: 0;
    padding-inline: 2px;
    font-size: 12px;
  }

  &.is-compact .library-actions .control-btn {
    white-space: nowrap;
  }

  @container (width < 255px) {
    &.is-compact .library-actions {
      flex-wrap: wrap;
      gap: 6px;
    }

    &.is-compact .library-actions .control-btn {
      gap: 4px;
      padding-inline: 6px;
      font-size: 12px;
    }

    &.is-compact .section-switch {
      padding-inline: 0;
      font-size: 11px;
    }

    &.is-compact .section-tabs {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  .workflows {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 350px), 1fr));
  }

  .workflow-card {
    display: grid;
    gap: 8px;
    align-content: start;
    padding: 18px;
    border-radius: 10px;
    background: var(--surface);
    font-size: 13px;
    line-height: 1.65;
    text-align: left;
    white-space: normal;
  }

  .flow-name {
    font-size: 16px;
  }

  .flow-summary {
    color: var(--text-muted);
  }

  .workflow-card .stages {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 228px), 1fr));
    padding-top: 14px;
    margin-top: 6px;
    border-top: 1px solid var(--line);
    font-size: 12px;
    color: var(--text);
  }

  .stages .key-text {
    display: inline-block;
    min-width: 22px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  &.is-compact .workflow-card {
    padding: 12px;
  }

  .workflow-card:hover {
    border-color: var(--line-strong);
    background: var(--surface-raised);
  }
}
</style>
