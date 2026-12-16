<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowLeft, MessageSquarePlus, Search, FileText, Bookmark } from 'lucide-vue-next'
import { skillById } from '../../../shared/comic-skills'
import ComicSkillCatalog from './ComicSkillCatalog.vue'
import ComicSkillReader from './ComicSkillReader.vue'
import ProductionWorkflowDetail from './ProductionWorkflowDetail.vue'
import {
  findWorkflows,
  workflowReference,
  workflowById,
} from '../../../shared/production-workflows'
import {
  stylePreset,
  techniqueDragType,
  techniqueImageDragType,
} from '../../../shared/technique-reference'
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

const current = computed(() => skillById.get(id.value))
function scroller() {
  return root.value?.closest('.boards-overview') ?? root.value
}
function toTop() {
  scroller()?.scrollTo(0, 0)
}
const presetOpen = computed(() => id.value === stylePreset.id)
const presetGroup = '提示词预设'
const presetMatches = computed(() => {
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

function switchSection(next: Section) {
  if (section.value === next && !id.value) return
  section.value = next
  id.value = ''
  listOffset = 0
  toTop()
}
function drag(event: DragEvent, entryId: string) {
  if (!event.dataTransfer) return
  event.dataTransfer.setData(techniqueDragType, entryId)
  if (skillById.get(entryId)?.thumbnail) event.dataTransfer.setData(techniqueImageDragType, entryId)
  event.dataTransfer.effectAllowed = 'copy'
}
let listOffset = 0
async function inspect(entryId: string) {
  if (skillById.has(entryId)) {
    section.value = 'skills'
    id.value = entryId
    return
  }

  const view = scroller()
  const previous = id.value
  if (!previous) listOffset = view?.scrollTop ?? 0
  if (entryId) {
    if (workflowReference(entryId)) section.value = 'workflow'
    else if (entryId === stylePreset.id) section.value = 'preset'
    else return
  }
  id.value = entryId
  await nextTick()
  view?.scrollTo(0, entryId ? 0 : listOffset)
  if (workflow.value && startStep.value) {
    const step = root.value?.querySelector<HTMLButtonElement>('.step-toggle[aria-expanded="true"]')
    if (step) {
      step.scrollIntoView({ block: 'nearest' })
      step.focus({ preventScroll: true })
      return
    }
  }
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
<template>
  <section
    ref="root"
    class="technique-library"
    :class="{ compact }"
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
        class="section-switch"
        type="button"
        :aria-pressed="section === tab.id"
        @click="switchSection(tab.id)"
      >
        {{ tab.name }}
      </button>
    </nav>

    <ComicSkillReader
      v-if="current"
      :key="current.id"
      :initial="current"
      @close="id = ''"
      @quote="emit('quote', $event)"
      @drag="drag"
    />
    <template v-if="presetOpen || workflow">
      <div class="library-actions">
        <button
          ref="back"
          type="button"
          @click="inspect('')"
        >
          <ArrowLeft :size="14" />返回列表
        </button>
        <button
          type="button"
          class="primary"
          draggable="true"
          @dragstart="drag($event, workflow?.id ?? id)"
          @click="emit('quote', workflow?.id ?? id)"
        >
          <MessageSquarePlus :size="15" />{{ workflow ? '引用整套流程' : '引用到 AI' }}
        </button>
      </div>
      <ProductionWorkflowDetail
        v-if="workflow"
        :key="id"
        :flow="workflow"
        :start="startStep"
        @quote="emit('quote', $event)"
      />

      <StylePresetDetail v-else-if="presetOpen" />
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
      <label class="library-search">
        <Search :size="15" />
        <input
          v-model="query"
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
          class="workflow-card"
          :data-entry="flow.id"
          draggable="true"
          @click="inspect(flow.id)"
          @dragstart="drag($event, flow.id)"
        >
          <small>{{ flow.steps.length }} 个步骤　·　{{ flow.models.length }} 项分工</small>
          <strong class="flow-name">{{ flow.name }}</strong>
          <span class="flow-summary">{{ flow.summary }}</span>
          <span class="stages"
            ><span
              v-for="(s, i) in flow.steps"
              :key="s.id"
              ><b>{{ i + 1 }}</b
              >{{ s.name }}</span
            ></span
          >
        </button>
      </div>
      <button
        v-if="presetMatches"
        :data-entry="stylePreset.id"
        class="preset-link"
        type="button"
        draggable="true"
        @click="inspect(stylePreset.id)"
        @dragstart="drag($event, stylePreset.id)"
      >
        <FileText :size="16" /><strong>{{ stylePreset.name }}</strong
        ><small>{{ presetGroup }}</small>
      </button>
      <p
        v-if="!workflows.length && !presetMatches"
        class="empty-state"
        role="status"
      >
        <Bookmark :size="23" />没有匹配的资料<button
          type="button"
          @click="query = ''"
        >
          清除筛选
        </button>
      </p>
    </div>
  </section>
</template>
<style scoped lang="less">
.technique-library {
  min-width: 0;
  container-type: inline-size;
}

.technique-library:not(.compact) {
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
  margin: 0 0 15px;
  max-width: 420px;
  padding: 0 8px;
  border: 1px solid var(--line);
  border-radius: 6px;
  background: var(--surface);
}

.library-search input {
  min-width: 0;
  width: 100%;
  border: 0;
  background: transparent;
}

.library-search:focus-within {
  border-color: var(--line-strong);
}

.library-search input:focus-visible {
  outline: none;
}

.preset-link {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
  text-align: left;
}

.preset-link svg {
  flex-shrink: 0;
}

.compact {
  padding: 0 12px 12px;
  overflow-y: auto;
  min-height: 0;
  flex: 1;
  scroll-padding-top: 60px;
}

.section-tabs {
  display: flex;
  gap: 4px;
  padding: 2px 0 6px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 14px;
  flex-shrink: 0;
}

.section-switch {
  min-height: 29px;
  padding: 5px 12px;
  font-size: 13px;
  border-radius: 6px;
  color: var(--text-muted);
  border: 0;
  background: transparent;
  font-weight: 550;
  white-space: nowrap;
}

.section-switch:hover,
.section-switch[aria-pressed='true'] {
  color: var(--text);
  background: var(--control-hover);
}

.compact .section-tabs {
  position: sticky;
  top: 0;
  z-index: 2;
  background: var(--surface);
  margin-inline: -3px;
  gap: 2px;
  padding-block: 10px;
  margin-bottom: 12px;
}

.compact .section-switch {
  font-size: 12px;
  padding-inline: 3px;
  flex: 1;
}

.compact .library-actions button {
  white-space: nowrap;
}

@container (width < 255px) {
  .compact .library-actions {
    gap: 6px;
    flex-wrap: wrap;
  }

  .compact .library-actions button {
    font-size: 12px;
    gap: 4px;
    padding-inline: 6px;
  }

  .compact .section-switch {
    font-size: 11px;
    padding-inline: 0;
  }

  .compact .section-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
}

.workflows {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 350px), 1fr));
  gap: 12px;
}

.workflow-card {
  display: grid;
  align-content: start;
  gap: 8px;
  background: var(--surface);
  border-radius: 10px;
  text-align: left;
  padding: 18px;
  line-height: 1.65;
  font-size: 13px;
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
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 228px), 1fr));
  gap: 8px;
  margin-top: 6px;
  padding-top: 14px;
  border-top: 1px solid var(--line);
  font-size: 12px;
  color: var(--text);
}

.stages b {
  display: inline-block;
  color: var(--text-muted);
  min-width: 22px;
  font-variant-numeric: tabular-nums;
}

.compact .workflow-card {
  padding: 12px;
}

.workflow-card:hover {
  border-color: var(--line-strong);
  background: var(--surface-raised);
}
</style>
