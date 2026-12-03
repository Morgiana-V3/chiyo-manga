<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { ArrowLeft, BookOpen, MessageSquarePlus, Search, FileText } from 'lucide-vue-next'
import {
  findTechniques,
  techniqueById,
  techniqueGroups,
  techniqueSources,
} from '../../../shared/storyboard-techniques'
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
const query = ref('')
const group = ref('')
const id = ref('')
const search = ref<HTMLInputElement>()
const back = ref<HTMLButtonElement>()
const current = computed(() => techniqueById.get(id.value))
const presetOpen = computed(() => id.value === stylePreset.id)
const presetGroup = '提示词预设'
const presetMatches = computed(() => {
  if (group.value && group.value !== presetGroup) return false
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
const entries = computed(() => findTechniques(query.value, group.value))
function clearFilters() {
  query.value = ''
  group.value = ''
}
function drag(event: DragEvent, entryId: string) {
  if (!event.dataTransfer) return
  event.dataTransfer.setData(techniqueDragType, entryId)
  if (techniqueArt[entryId]) event.dataTransfer.setData(techniqueImageDragType, entryId)
  event.dataTransfer.effectAllowed = 'copy'
}
async function inspect(entryId: string) {
  id.value = entryId
  await nextTick()
  if (entryId) back.value?.focus()
  else search.value?.focus()
}
</script>
<template>
  <section
    class="technique-library"
    :class="{ compact }"
    aria-label="分镜资料库"
  >
    <template v-if="current || presetOpen">
      <div class="library-actions">
        <button
          ref="back"
          type="button"
          @click="inspect('')"
        >
          <ArrowLeft :size="14" />资料库
        </button>
        <button
          type="button"
          draggable="true"
          :title="
            compact && current && techniqueArt[current.id]
              ? '点击引用到 AI，或将案例图拖到空白画布'
              : '点击引用到画布 AI 对话'
          "
          @dragstart="drag($event, id)"
          @click="emit('quote', id)"
        >
          <MessageSquarePlus :size="15" />引用到 AI
        </button>
      </div>
      <p
        v-if="compact && current && techniqueArt[current.id]"
        class="drag-hint"
      >
        拖动上方引用按钮到空白画布，即可放置案例图并用节点的＋连接生图。
      </p>
      <StylePresetDetail v-if="presetOpen" />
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
    </template>
    <template v-else>
      <header>
        <BookOpen :size="19" />
        <h2>分镜资料库</h2>
        <small>{{ entries.length }} 项技法<span v-if="presetMatches"> · 1 个预设</span></small>
      </header>
      <div class="library-filters">
        <label class="library-search"
          ><Search :size="15" /><input
            ref="search"
            v-model="query"
            type="search"
            aria-label="搜索资料"
            placeholder="搜索技法、用途或画面"
        /></label>
        <select
          v-model="group"
          aria-label="按技法分类筛选"
        >
          <option value="">全部分类</option>
          <option :value="presetGroup">{{ presetGroup }}</option>
          <option
            v-for="name in techniqueGroups"
            :key="name"
          >
            {{ name }}
          </option>
        </select>
      </div>
      <p
        v-if="compact"
        class="drag-hint"
      >
        将条目拖到 AI 对话可引用画法；拖到空白画布可添加案例图。
      </p>
      <button
        v-if="presetMatches"
        class="preset-link"
        type="button"
        draggable="true"
        @click="inspect(stylePreset.id)"
        @dragstart="drag($event, stylePreset.id)"
      >
        <FileText :size="16" /><strong>{{ stylePreset.name }}</strong
        ><small>{{ presetGroup }}</small>
      </button>
      <div class="library-grid">
        <button
          v-for="entry in entries"
          :key="entry.id"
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
        v-if="!entries.length && !presetMatches"
        role="status"
      >
        没有匹配的资料。<button
          type="button"
          @click="clearFilters"
        >
          清除筛选
        </button>
      </p>
    </template>
  </section>
</template>
<style scoped lang="less">
.technique-library {
  min-width: 0;
  padding: 12px 0;
}

.compact {
  padding: 12px;
  overflow-y: auto;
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

.library-filters select {
  width: auto;
}

.drag-hint {
  font-size: 12px;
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
  grid-template-columns: repeat(auto-fill, minmax(min(205px, 100%), 1fr));
  gap: 12px;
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
}

.library-card > span {
  display: grid;
  gap: 5px;
  padding: 10px;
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
  border-color: var(--accent);
}

.library-detail {
  max-width: 740px;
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
</style>
