<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  FileText,
  MessagesSquare,
  PanelsTopLeft,
  PersonStanding,
  PenTool,
  Route,
  Search,
} from 'lucide-vue-next'
import { comicCategories, comicSkills, findComicSkills } from '../../../shared/comic-skills'
import type { ComicCategory } from '../../../shared/comic-topics'

const category = defineModel<string>('category', { required: true })
const topic = defineModel<string>('topic', { required: true })
const query = defineModel<string>('query', { required: true })
const emit = defineEmits<{
  open: [id: string]
  drag: [event: DragEvent, id: string]
  navigate: []
}>()
const icons = {
  分镜技法: Clapperboard,
  漫画格设计: PanelsTopLeft,
  分镜连续性: Route,
  动作与表演: PersonStanding,
  对白与声音: MessagesSquare,
  画面表现: PenTool,
} satisfies Record<ComicCategory, typeof Clapperboard>
const search = ref<HTMLInputElement>()
const current = computed(() => comicCategories.find((c) => c.name === category.value))
const home = computed(() => !current.value && !query.value.trim())
const placeholder = computed(() => {
  if (!current.value) return '搜索漫画技巧、关键词或问题'
  return '在「' + (topic.value || current.value.name) + '」中搜索'
})
const results = computed(() => findComicSkills(query.value, category.value, topic.value))
const groups = computed(() => {
  const all = results.value
  const selected = current.value
  if (!selected || query.value.trim() || topic.value) return [{ name: '', entries: all }]
  return selected.topics.map((name) => ({ name, entries: all.filter((e) => e.topic === name) }))
})
function choose(name = '', section = '') {
  category.value = name
  topic.value = section
  emit('navigate')
  if (!section) void nextTick(() => search.value?.focus({ preventScroll: true }))
}
function reset() {
  query.value = ''
  choose()
}
</script>
<template>
  <div class="catalog">
    <header>
      <div class="scope">
        <button
          v-if="current"
          class="back"
          type="button"
          @click="choose()"
        >
          <ChevronLeft :size="14" />{{ query.trim() ? '全部搜索' : '全部分类' }}
        </button>
        <h2>{{ current?.name ?? (home ? '按主题查找' : '搜索结果') }}</h2>
        <small role="status">{{ home ? comicSkills.length : results.length }} 条</small>
      </div>
      <label class="search">
        <Search
          :size="15"
          aria-hidden="true"
        />
        <input
          ref="search"
          v-model="query"
          type="search"
          :placeholder="placeholder"
          :aria-label="placeholder"
        />
      </label>
    </header>
    <nav
      v-if="home"
      class="categories"
      aria-label="漫画技巧分类"
    >
      <section
        v-for="item in comicCategories"
        :key="item.name"
        class="category-block"
      >
        <button
          type="button"
          class="category"
          @click="choose(item.name)"
        >
          <span class="symbol"
            ><component
              :is="icons[item.name]"
              :size="19"
              :stroke-width="1.7"
          /></span>
          <span class="intro">
            <strong>{{ item.name }}</strong>
            <span>{{ item.description }}</span>
          </span>
          <small>{{ item.count }}</small>
          <ChevronRight
            :size="15"
            class="chevron"
          />
        </button>

        <div class="shortcuts">
          <button
            v-for="name in item.topics"
            :key="name"
            type="button"
            @click="choose(item.name, name)"
          >
            {{ name }}
          </button>
        </div>
      </section>
    </nav>
    <template v-else>
      <nav
        v-if="current"
        class="topics"
        aria-label="筛选专题"
      >
        <button
          v-for="name in ['', ...current.topics]"
          :key="name"
          type="button"
          :aria-pressed="topic === name"
          @click="choose(current.name, name)"
        >
          {{ name || '全部' }}
        </button>
      </nav>
      <p
        v-if="!results.length"
        class="no-match"
      >
        暂无匹配的技巧
        <button
          v-if="current && query.trim()"
          type="button"
          @click="choose()"
        >
          搜索全部分类
        </button>
        <button
          type="button"
          @click="reset"
        >
          返回分类
        </button>
      </p>
      <template v-else>
        <div
          v-for="group in groups"
          :key="group.name"
          class="topic-group"
        >
          <h3 v-if="group.name">
            {{ group.name }}<small>{{ group.entries.length }}</small>
          </h3>
          <div class="entries">
            <button
              v-for="item in group.entries"
              :key="item.id"
              type="button"
              class="entry"
              :data-entry="item.id"
              draggable="true"
              aria-haspopup="dialog"
              @click="emit('open', item.id)"
              @dragstart="emit('drag', $event, item.id)"
            >
              <img
                v-if="item.thumbnail"
                :src="'./reference/' + item.thumbnail"
                alt=""
                loading="lazy"
                draggable="false"
              />
              <span class="intro">
                <small
                  v-if="!group.name || item.kind !== 'example'"
                  class="meta"
                >
                  <template v-if="!current">{{ item.category }} · </template>
                  <template v-if="!group.name">{{ item.topic }}</template>
                  <template v-if="item.kind !== 'example'">
                    <span v-if="!group.name"> · </span>
                    <FileText
                      v-if="item.kind === 'note'"
                      :size="12"
                    />
                    {{ item.kind === 'comparison' ? '前后对照' : '文章' }}
                  </template>
                </small>
                <strong>{{ item.name }}</strong>
                <span class="summary">{{ item.summary }}</span>
              </span>
              <ChevronRight
                :size="14"
                class="chevron"
              />
            </button>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>
<style scoped lang="less">
.catalog {
  container-type: inline-size;
  min-width: 0;
}

header,
.scope,
.search,
h3,
.no-match {
  display: flex;
  align-items: center;
  gap: 8px;
}

header {
  justify-content: space-between;
  margin-bottom: 18px;
}

h2 {
  font-size: 16px;
}

.scope {
  flex-wrap: wrap;
}

small {
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}

.back {
  background: transparent;
  border: 0;
  padding: 3px 5px 3px 0;
  gap: 1px;
  color: var(--text-muted);
}

.back:hover {
  color: var(--text);
}

.search {
  flex-direction: row;
  background: var(--surface-sunken);
  border: 1px solid var(--line);
  border-radius: 7px;
  width: min(346px, 45%);
  margin: 0;
  padding-inline: 10px 0;
  gap: 2px;
  color: var(--text-muted);
}

.search:focus-within {
  border-color: var(--line-strong);
}

.search input {
  outline: none;
  border: 0;
  background: transparent;
  padding-block: 9px;
}

.categories,
.entries {
  display: grid;
  gap: 12px;
  grid-template-columns: repeat(auto-fill, minmax(min(320px, 100%), 1fr));
}

.categories {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.category-block {
  min-width: 0;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: 10px;
  overflow: hidden;
}

.shortcuts {
  border-top: 1px solid var(--line);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 5px;
  margin: 0 16px;
  padding: 12px 0 15px;
}

.shortcuts button {
  min-height: 26px;
  padding: 4px 8px;
  border-color: transparent;
  background: var(--surface-raised);
  color: var(--text-muted);
}

.category,
.entry {
  width: 100%;
  min-width: 0;
  text-align: left;
  justify-content: flex-start;
  background: var(--surface);
  padding: 20px 16px;
  gap: 10px;
  border-radius: 10px;
}

.category {
  border: 0;
  border-radius: 0;
}

.entry {
  gap: 12px;
  padding: 12px;
}

.category:hover,
.entry:hover {
  background: var(--surface-raised);
  border-color: var(--line-strong);
}

.category small {
  font-size: 12px;
}

.symbol {
  display: grid;
  place-items: center;
  width: 38px;
  height: 38px;
  border-radius: 9px;
  flex-shrink: 0;
  color: var(--accent);
  background: var(--accent-soft);
}

.intro {
  display: grid;
  flex: 1;
  min-width: 0;
  gap: 4px;
  line-height: 1.5;
  white-space: normal;
  overflow-wrap: anywhere;
}

.intro strong {
  font-size: 14px;
  font-weight: 600;
}

.intro > span,
.chevron {
  color: var(--text-muted);
}

button:hover .chevron {
  color: var(--accent);
}

.topics {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  margin-bottom: 14px;
}

.topics button {
  min-height: 26px;
  padding: 3px 8px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
}

.shortcuts button:hover {
  color: var(--accent);
  background: var(--accent-soft);
}

.topics button:hover {
  color: var(--text);
  background: var(--surface-raised);
}

.topics button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--accent-soft);
}

.no-match {
  margin: 30px 0;
  justify-content: center;
  flex-wrap: wrap;
  color: var(--text-muted);
}

h3 {
  margin-bottom: 9px;
  font-size: 13px;
  font-weight: 600;
}

.topic-group + .topic-group {
  margin-top: 22px;
}

.entry img {
  width: 64px;
  height: 76px;
  border-radius: 4px;
  object-fit: contain;
  background: white;
}

.meta {
  color: var(--accent);
}

.meta svg {
  vertical-align: -2px;
}

.summary {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

@container (width < 980px) {
  .categories {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@container (width < 640px) {
  .shortcuts {
    display: none;
  }

  .category-block {
    border-radius: 8px;
  }

  .topics:has(button:nth-child(5)) {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .topics button {
    padding-inline: 3px;
    font-size: 11px;
  }

  header {
    align-items: stretch;
    flex-direction: column-reverse;
    gap: 12px;
    margin-bottom: 10px;
  }

  .scope {
    gap: 6px;
  }

  .scope small {
    margin-left: auto;
  }

  h2 {
    font-size: 13px;
  }

  .search {
    width: 100%;
  }

  .categories,
  .entries {
    grid-template-columns: minmax(0, 1fr);
    gap: 7px;
  }

  .category,
  .entry {
    background: color-mix(in srgb, var(--surface-raised) 40%, var(--surface));
    gap: 8px;
    padding: 11px;
    border-radius: 8px;
  }

  .category small {
    font-size: 11px;
  }

  .intro {
    gap: 3px;
  }

  .intro strong {
    font-size: 13px;
  }

  .intro > span {
    font-size: 11px;
  }

  .symbol {
    width: 32px;
    height: 32px;
  }

  .entry img {
    width: 56px;
    height: 66px;
  }
}

@container (width < 300px) {
  .category,
  .entry {
    padding: 9px;
  }

  .chevron {
    display: none;
  }
}
</style>
