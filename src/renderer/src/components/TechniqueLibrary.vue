<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowLeft, BookOpen, MessageSquarePlus, Search, FileText, Bookmark } from 'lucide-vue-next'
import { techniqueById, techniqueSources } from '../../../shared/storyboard-techniques'
import { guideById, guideFile } from '../../../shared/comic-guides'
import {
  browseGuides,
  browseTechniques,
  commonGuides,
  commonTechniques,
  guideFilters,
  guideStudies,
  libraryGroup,
  techniqueFilters,
} from '../../../shared/library-curation'
import ProductionWorkflowDetail from './ProductionWorkflowDetail.vue'
import {
  findWorkflows,
  workflowReference,
  workflowById,
} from '../../../shared/production-workflows'
import ComicGuideDetail from './ComicGuideDetail.vue'
import { techniqueArt } from '../../../shared/technique-art'
import {
  stylePreset,
  techniqueDragType,
  techniqueImageDragType,
} from '../../../shared/technique-reference'
import StylePresetDetail from './StylePresetDetail.vue'
import TechniqueExample from './TechniqueExample.vue'
defineProps<{ compact?: boolean }>()
const emit = defineEmits<{ quote: [id: string] }>()
const root = ref<HTMLElement>()
const sections = [
  { id: 'guide', name: '制作指南', placeholder: '搜索全部指南' },
  { id: 'technique', name: '分镜技法', placeholder: '搜索全部技法' },
  { id: 'workflow', name: 'AI 制作流程', placeholder: '搜索写作、步骤或模型' },
  { id: 'preset', name: '提示词预设', placeholder: '搜索画风或提示词' },
] as const
type Section = (typeof sections)[number]['id']
const sectionKey = 'chiyo:library-section'
const savedSection = localStorage.getItem(sectionKey)
const section = ref<Section>(sections.find((s) => s.id === savedSection)?.id ?? 'guide')
watch(section, (value) => localStorage.setItem(sectionKey, value))
const filters = ref<Record<string, { query: string; group?: string }>>(
  Object.fromEntries(sections.map((s) => [s.id, { query: '' }])),
)
const initialGroup = computed(() => {
  if (section.value === 'guide') return commonGuides
  return section.value === 'technique' ? commonTechniques : ''
})
const query = computed({
  get: () => filters.value[section.value].query,
  set: (v: string) => {
    filters.value[section.value].query = v
  },
})
const group = computed({
  get: () => libraryGroup(filters.value[section.value].group, query.value, initialGroup.value),
  set: (v: string) => {
    filters.value[section.value].group =
      v === initialGroup.value && !query.value.trim() ? undefined : v
  },
})
const groups = computed(() => {
  if (section.value === 'guide') return guideFilters
  return section.value === 'technique' ? techniqueFilters : []
})
const placeholder = computed(() =>
  filters.value[section.value].group
    ? '在当前分类中搜索'
    : sections.find((s) => s.id === section.value)?.placeholder,
)
const workflows = computed(() => (section.value === 'workflow' ? findWorkflows(query.value) : []))

const id = ref('')
const search = ref<HTMLInputElement>()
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
const guide = computed(() => guideById.get(id.value))
const stages = [
  { key: 'before', label: '修改前' },
  { key: 'after', label: '修改后' },
] as const
const guides = computed(() =>
  section.value === 'guide' ? browseGuides(query.value, group.value) : [],
)
const current = computed(() => techniqueById.get(id.value))
const related = computed(() =>
  (guideStudies[id.value] ?? []).flatMap((key) => techniqueById.get(key) ?? []),
)
const parentGuide = ref<{ id: string; top: number }>()
function scroller() {
  return root.value?.closest('.boards-overview') ?? root.value
}
function openRelated(key: string) {
  parentGuide.value = { id: id.value, top: scroller()?.scrollTop ?? 0 }
  void inspect(key, true)
}
async function goBack() {
  const from = parentGuide.value
  const selected = id.value
  await inspect(from?.id ?? '')
  if (from) {
    scroller()?.scrollTo(0, from.top)
    root.value
      ?.querySelector<HTMLButtonElement>('[data-related="' + CSS.escape(selected) + '"]')
      ?.focus({ preventScroll: true })
  }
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
const entries = computed(() =>
  section.value === 'technique' ? browseTechniques(query.value, group.value) : [],
)
const total = computed(
  () =>
    guides.value.length +
    entries.value.length +
    workflows.value.length +
    Number(presetMatches.value),
)
function switchSection(next: Section) {
  if (section.value === next && !id.value) return
  parentGuide.value = undefined
  section.value = next
  id.value = ''
  listOffset = 0
  scroller()?.scrollTo(0, 0)
}
function clearFilters() {
  query.value = ''
  filters.value[section.value].group = undefined
}
function drag(event: DragEvent, entryId: string) {
  if (!event.dataTransfer) return
  event.dataTransfer.setData(techniqueDragType, entryId)
  if (techniqueArt[entryId] || guideById.has(entryId))
    event.dataTransfer.setData(techniqueImageDragType, entryId)
  event.dataTransfer.effectAllowed = 'copy'
}
let listOffset = 0
async function inspect(entryId: string, fromGuide = false) {
  if (!fromGuide) parentGuide.value = undefined
  const scroller = root.value?.closest('.boards-overview') ?? root.value
  const previous = id.value
  if (!previous) {
    listOffset = scroller?.scrollTop ?? 0
  }
  if (entryId) {
    if (workflowReference(entryId)) section.value = 'workflow'
    else if (guideById.has(entryId)) section.value = 'guide'
    else if (entryId === stylePreset.id) section.value = 'preset'
    else if (techniqueById.has(entryId)) section.value = 'technique'
    else return
  }
  id.value = entryId
  await nextTick()
  scroller?.scrollTo(0, entryId ? 0 : listOffset)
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
  const target = entryId ? back.value : (result ?? search.value)
  target?.focus({ preventScroll: true })
}
function chooseGroup(name: string) {
  group.value = name
  const view = root.value
  view?.scrollTo(0, 0)
  view?.closest('.boards-overview')?.scrollTo(0, 0)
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
    <template v-if="current || guide || presetOpen || workflow">
      <div class="library-actions">
        <button
          ref="back"
          type="button"
          @click="goBack"
        >
          <ArrowLeft :size="14" />{{ parentGuide ? '返回指南' : '返回列表' }}
        </button>
        <button
          type="button"
          class="primary"
          draggable="true"
          :title="
            guide
              ? '引用指南和前后两张图，或拖到画布上并排查看'
              : compact && current && techniqueArt[current.id]
                ? '点击引用到 AI，或将案例图拖到空白画布'
                : '点击引用到画布 AI 对话'
          "
          @dragstart="drag($event, workflow?.id ?? id)"
          @click="emit('quote', workflow?.id ?? id)"
        >
          <MessageSquarePlus :size="15" />{{ workflow ? '引用整套流程' : '引用到 AI' }}
        </button>
      </div>
      <p
        v-if="compact && current && techniqueArt[current.id]"
        class="drag-hint"
      >
        拖动「引用到 AI」到画布，也能放入示例图。
      </p>
      <ProductionWorkflowDetail
        v-if="workflow"
        :key="id"
        :flow="workflow"
        :start="startStep"
        @quote="emit('quote', $event)"
      />
      <ComicGuideDetail
        v-else-if="guide"
        :key="id"
        :guide="guide"
      />
      <StylePresetDetail v-else-if="presetOpen" />
      <article
        v-else-if="current"
        class="library-detail"
      >
        <small>{{ current.group }}</small>
        <h2>{{ current.name }}</h2>
        <p>{{ current.use }}</p>
        <TechniqueExample :id="current.id" />
        <h3>逐格画法</h3>
        <ol>
          <li
            v-for="beat in current.beats"
            :key="beat.title"
          >
            <strong>{{ beat.title }}</strong>
            <p>{{ beat.direction }}</p>
          </li>
        </ol>
        <h3>检查画面</h3>
        <p>{{ current.caution }}</p>
        <details>
          <summary>参考来源</summary>
          <label
            v-for="key in current.sources"
            :key="key"
            >{{ techniqueSources[key].label }}
            <input
              readonly
              :value="techniqueSources[key].url"
              @focus="($event.target as HTMLInputElement).select()"
            />
          </label>
        </details>
      </article>
      <nav
        v-if="related.length"
        class="related-studies"
        aria-label="相关分镜示例"
      >
        <h3>再看一组分镜</h3>
        <button
          v-for="item in related"
          :key="item.id"
          :data-related="item.id"
          type="button"
          @click="openRelated(item.id)"
        >
          <BookOpen :size="15" />
          <span>{{ techniqueArt[item.id]?.compare?.question ?? item.name }}</span>
        </button>
      </nav>
    </template>
    <template v-else>
      <div
        class="library-catalog"
        :class="{ flat: !groups.length }"
      >
        <header v-if="!compact">
          <BookOpen :size="17" />
          <h2>漫画资料库</h2>
          <small>{{ total }} 项</small>
        </header>
        <div class="library-filters">
          <label class="library-search">
            <Search :size="15" />
            <input
              ref="search"
              v-model="query"
              type="search"
              aria-label="搜索当前分类"
              :placeholder="placeholder"
            />
          </label>
          <select
            v-if="compact && groups.length"
            :value="group"
            aria-label="筛选当前分类"
            @change="chooseGroup(($event.target as HTMLSelectElement).value)"
          >
            <option value="">全部{{ section === 'guide' ? '指南' : '技法' }}</option>
            <option
              v-for="name in groups"
              :key="name"
            >
              {{ name }}
            </option>
          </select>
        </div>
        <nav
          v-if="!compact && groups.length"
          class="category-list"
          aria-label="筛选当前分类"
        >
          <button
            type="button"
            :aria-pressed="!group"
            @click="chooseGroup('')"
          >
            全部{{ section === 'guide' ? '指南' : '技法' }}
          </button>
          <button
            v-for="name in groups"
            :key="name"
            type="button"
            :aria-pressed="group === name"
            @click="chooseGroup(name)"
          >
            {{ name }}
          </button>
        </nav>
        <p
          v-if="compact && groups.length"
          class="drag-hint"
        >
          拖到 AI 对话引用，或拖到画布放入示例图。
        </p>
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
        <div
          v-if="guides.length || entries.length"
          class="library-grid"
        >
          <h3
            v-if="guides.length"
            class="result-heading"
          >
            {{ group || '全部指南' }} <small>{{ guides.length }} 项 · 修改前与修改后</small>
          </h3>
          <div
            v-if="guides.length"
            class="guide-grid"
          >
            <button
              v-for="entry in guides"
              :key="entry.id"
              :data-entry="entry.id"
              type="button"
              class="library-card"
              draggable="true"
              @dragstart="drag($event, entry.id)"
              @click="inspect(entry.id)"
            >
              <span class="guide-thumb"
                ><span
                  v-for="stage in stages"
                  :key="stage.key"
                  class="stage-proof"
                >
                  <img
                    :src="'./reference/' + guideFile(entry, stage.key)"
                    :alt="entry[stage.key]"
                    width="1040"
                    height="676"
                    loading="lazy"
                    draggable="false"
                  />
                  <b>{{ stage.label }}</b>
                </span></span
              >
              <span
                ><small>{{ entry.group }}</small
                ><strong>{{ entry.name }}</strong
                ><span>{{ entry.symptom }}</span></span
              >
            </button>
          </div>
          <h3
            v-if="entries.length"
            class="result-heading"
          >
            {{ group || '全部技法' }} <small>{{ entries.length }} 项</small>
          </h3>
          <button
            v-for="entry in entries"
            :key="entry.id"
            :data-entry="entry.id"
            type="button"
            class="library-card"
            draggable="true"
            @dragstart="drag($event, entry.id)"
            @click="inspect(entry.id)"
          >
            <TechniqueExample
              :id="entry.id"
              thumbnail
            />
            <span
              ><small>{{ entry.group }}</small
              ><strong>{{ entry.name }}</strong
              ><span>{{ entry.use }}</span></span
            >
          </button>
        </div>
        <p
          v-if="!total"
          class="empty-state"
          role="status"
        >
          <Bookmark :size="23" />没有匹配的资料<button
            type="button"
            @click="clearFilters"
          >
            清除筛选
          </button>
        </p>
      </div>
    </template>
  </section>
</template>
<style scoped lang="less">
.technique-library {
  min-width: 0;
}

header,
.library-actions,
.library-search {
  display: flex;
  align-items: center;
  gap: 8px;
}

.library-actions {
  justify-content: space-between;
}

h2 {
  margin: 6px 0;
  font-size: 19px;
}

h3 {
  margin: 20px 0 6px;
  font-size: 14px;
}

small,
.drag-hint {
  color: var(--text-muted);
}

.library-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 12px 0;
}

.related-studies {
  display: grid;
  gap: 6px;
  margin: 14px 0;
  border-top: 1px solid var(--line);

  button {
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 10px 12px;
    text-align: left;
    white-space: normal;
    line-height: 1.5;
  }

  svg {
    flex-shrink: 0;
    color: var(--text-muted);
  }
}

.library-search {
  flex-direction: row;
  margin: 0;
  flex: 1 1 115px;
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

.library-filters select {
  width: auto;
}

.drag-hint {
  font-size: 11px;
  line-height: 1.65;
  margin: 8px 0 12px;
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

.library-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(188px, 100%), 1fr));
  gap: 16px;
  align-content: start;
}

.library-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  gap: 0;
  padding: 0;
  min-width: 0;
  overflow: hidden;
  text-align: left;
  background: var(--surface);
  border-radius: 10px;
  transition:
    var(--button-transition),
    transform var(--motion-panel) var(--ease-out);
}

.library-card > span {
  display: grid;
  gap: 6px;
  padding: 12px;
}

.library-card small {
  font-size: 11px;
  color: var(--accent);
}

.library-card strong {
  font-size: 14px;
}

.library-card > span > span {
  font-size: 12px;
  line-height: 1.6;
  color: var(--text-muted);
}

.library-card:hover {
  background: var(--surface-raised);
  border-color: var(--line-strong);
  transform: translateY(-2px);
}

.compact .library-card {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr);
  background: #ffffff05;
}

.compact .library-card > span {
  padding: 8px 10px;
}

.compact .library-card strong {
  font-size: 12px;
}

.compact .library-card > span > span {
  font-size: 11px;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

.library-detail {
  max-width: 740px;
  margin-inline: auto;
  padding: 16px 0;
  line-height: 1.7;
}

.library-detail p {
  margin: 4px 0 10px;
}

.library-detail ol {
  padding-left: 20px;
}

.library-detail details {
  border-top: 1px solid var(--line);
  padding-top: 12px;
}

.library-detail label {
  display: grid;
  gap: 4px;
}

summary {
  cursor: pointer;
}

.technique-library:not(.compact) .library-catalog {
  display: grid;
  grid-template-columns: 170px minmax(0, 1fr);
  grid-template-rows: auto 1fr;
  gap: 18px 22px;
}

.library-catalog header {
  flex-wrap: wrap;
  gap: 2px 8px;
}

.library-catalog header small {
  width: 100%;
}

.library-catalog h2 {
  font-size: 15px;
  margin: 0;
}

.preset-link svg,
.library-catalog header svg {
  color: var(--accent);
}

.category-list {
  grid-column: 1;
  grid-row: 2;
  position: sticky;
  top: 96px;
  max-height: calc(100dvh - 128px);
  overflow-y: auto;
  align-self: start;
  display: grid;
  gap: 4px;
  padding-right: 14px;
  border-right: 1px solid var(--line);
}

.result-heading {
  grid-column: 1 / -1;
  margin: 4px 0 0;
  font-size: 13px;
}

.library-catalog .result-heading small {
  margin-left: 6px;
  font-size: 11px;
  font-weight: 400;
}

.guide-grid {
  grid-column: 1/-1;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(282px, 100%), 1fr));
  gap: 16px;
}

.compact .guide-grid {
  gap: 10px;
}

.compact .guide-grid .library-card {
  display: flex;
}

.guide-grid .library-card > .guide-thumb {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px;
  padding: 0;
}

.guide-grid .library-card .guide-thumb .stage-proof {
  display: block;
  min-width: 0;
  margin: 0;
  text-align: center;
}

.guide-thumb img {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 20 / 13;
  object-fit: contain;
  background: var(--surface-raised);
}

.guide-thumb b {
  display: block;
  font-weight: 500;
  padding: 5px;
  font-size: 11px;
  color: var(--text-muted);
  background: #ffffff06;
}

.compact .library-grid {
  gap: 9px;
}

.category-list button {
  justify-content: flex-start;
  padding: 0 12px;
  height: 37px;
  font-size: 13px;
  background: transparent;
  border-color: transparent;
  color: var(--text-muted);
}

.category-list button:hover {
  background: var(--surface);
  color: var(--text);
}

.category-list button[aria-pressed='true'] {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.library-catalog :is(.library-grid, .empty-state) {
  grid-column: 2 / -1;
  grid-row: 2;
}

.compact {
  padding: 0 12px 12px;
  overflow-y: auto;
  container-type: inline-size;
}

.compact .library-catalog h2 {
  font-size: 14px;
}

.compact .library-catalog header small {
  width: auto;
}

.compact .library-filters {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
}

.compact select {
  max-width: 92px;
}

@container (width < 242px) {
  .library-catalog .library-filters {
    grid-template-columns: 1fr;
  }

  .library-catalog select {
    max-width: none;
  }
}

.technique-library:not(.compact) .library-filters {
  margin: 0;
  align-self: center;
}

.technique-library:not(.compact) .flat > :is(.preset-link, .workflows, .empty-state) {
  grid-column: 1/-1;
  grid-row: 2;
  justify-self: stretch;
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

  .compact .section-tabs {
    display: grid;
    grid-template-columns: 1fr 1fr;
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
