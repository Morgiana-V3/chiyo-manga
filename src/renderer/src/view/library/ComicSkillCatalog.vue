<template>
  <div class="view--comic-skill-catalog catalog">
    <header class="section-heading-row">
      <div class="scope">
        <button
          v-if="current"
          class="back control-btn"
          type="button"
          @click="choose()"
        >
          <ChevronLeft :size="14" />{{ query.trim() ? '全部搜索' : '全部分类' }}
        </button>
        <h2 class="section-title">{{ current?.name ?? (isHome ? '按主题查找' : '搜索结果') }}</h2>
        <small
          class="tip-text"
          role="status"
          >{{ isHome ? comicSkills.length : results.length }} 条</small
        >
      </div>
      <label class="search field-label">
        <Search
          :size="15"
          aria-hidden="true"
        />
        <input
          ref="search"
          v-model="query"
          class="field-input"
          type="search"
          :placeholder="placeholder"
          :aria-label="placeholder"
        />
      </label>
    </header>
    <nav
      v-if="isHome"
      class="categories"
      aria-label="漫画技巧分类"
    >
      <section
        v-for="item in comicCategories"
        :key="item.name"
        class="category-block content-section"
      >
        <button
          type="button"
          class="category control-btn"
          @click="choose(item.name)"
        >
          <span class="symbol item-text"
            ><component
              :is="icons[item.name]"
              :size="19"
              :stroke-width="1.7"
          /></span>
          <span class="intro item-text">
            <strong class="emphasis-text">{{ item.name }}</strong>
            <span class="item-text">{{ item.description }}</span>
          </span>
          <small class="tip-text">{{ item.count }}</small>
          <ChevronRight
            :size="15"
            class="chevron"
          />
        </button>

        <div class="shortcuts">
          <button
            v-for="name in item.topics"
            :key="name"
            class="control-btn"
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
          class="control-btn"
          type="button"
          :aria-pressed="topic === name"
          @click="choose(current.name, name)"
        >
          {{ name || '全部' }}
        </button>
      </nav>
      <p
        v-if="!results.length"
        class="no-match desc-text"
      >
        暂无匹配的技巧
        <button
          v-if="current && query.trim()"
          class="control-btn"
          type="button"
          @click="choose()"
        >
          搜索全部分类
        </button>
        <button
          class="control-btn"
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
          <h3
            v-if="group.name"
            class="subsection-title"
          >
            {{ group.name }}<small class="tip-text">{{ group.entries.length }}</small>
          </h3>
          <div class="entries">
            <button
              v-for="item in group.entries"
              :key="item.id"
              type="button"
              class="entry control-btn"
              :data-entry="item.id"
              draggable="true"
              aria-haspopup="dialog"
              @click="emit('open', item.id)"
              @dragstart="emit('drag', $event, item.id)"
            >
              <img
                v-if="item.thumbnail"
                class="media-img"
                :width="referenceSize(item.thumbnail)?.width"
                :height="referenceSize(item.thumbnail)?.height"
                :src="'./reference/' + item.thumbnail"
                alt=""
                loading="lazy"
                draggable="false"
              />
              <span class="intro item-text">
                <small
                  v-if="!group.name || item.kind !== 'example'"
                  class="meta tip-text"
                >
                  <template v-if="!current">{{ item.category }} · </template>
                  <template v-if="!group.name">{{ item.topic }}</template>
                  <template v-if="item.kind !== 'example'">
                    <span
                      v-if="!group.name"
                      class="item-text"
                    >
                      ·
                    </span>
                    <FileText
                      v-if="item.kind === 'note'"
                      :size="12"
                    />
                    {{ item.kind === 'comparison' ? '前后对照' : '文章' }}
                  </template>
                </small>
                <strong class="emphasis-text">{{ item.name }}</strong>
                <span class="summary item-text">{{ item.summary }}</span>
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

<script lang="ts" setup>
/** 按漫画技法分类和关键词列出可阅读的条目，保持当前选择可见。 */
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

import { referenceSize } from '@/renderer/src/service/library'
import { comicCategories, comicSkills, findComicSkills } from '@/shared/library/comic-skills'
import type { ComicCategory } from '@/shared/library/comic-topics'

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
const isHome = computed(() => !current.value && !query.value.trim())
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
const choose = (name = '', section = '') => {
  category.value = name
  topic.value = section
  emit('navigate')
  if (!section) {
    void nextTick(() => search.value?.focus({ preventScroll: true }))
  }
}
const reset = () => {
  query.value = ''
  choose()
}
</script>

<style lang="less" scoped>
:where(.view--comic-skill-catalog) {
  &.catalog {
    container-type: inline-size;
    min-width: 0;
  }

  .section-heading-row,
  .scope,
  .search,
  .subsection-title,
  .no-match {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .section-heading-row {
    justify-content: space-between;
    margin-bottom: 18px;
  }

  .section-title {
    font-size: 16px;
  }

  .scope {
    flex-wrap: wrap;
  }

  .tip-text {
    font-weight: 400;
    font-variant-numeric: tabular-nums;
  }

  .back {
    gap: 1px;
    padding: 3px 5px 3px 0;
    border: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .back:hover {
    color: var(--text);
  }

  .search {
    flex-direction: row;
    gap: 2px;
    width: min(346px, 45%);
    padding-inline: 10px 0;
    margin: 0;
    border: 1px solid var(--line);
    border-radius: 7px;
    background: var(--surface-sunken);
    color: var(--text-muted);
  }

  .search:focus-within {
    border-color: var(--line-strong);
  }

  .search .field-input {
    padding-block: 9px;
    border: 0;
    background: transparent;
    outline: none;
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
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
  }

  .shortcuts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    padding: 12px 0 15px;
    margin: 0 16px;
    border-top: 1px solid var(--line);
  }

  .shortcuts .control-btn {
    min-height: 26px;
    padding: 4px 8px;
    border-color: transparent;
    background: var(--surface-raised);
    color: var(--text-muted);
  }

  .category,
  .entry {
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    min-width: 0;
    padding: 20px 16px;
    border-radius: 10px;
    background: var(--surface);
    text-align: left;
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
    border-color: var(--line-strong);
    background: var(--surface-raised);
  }

  .category .tip-text {
    font-size: 12px;
  }

  .symbol {
    display: grid;
    flex-shrink: 0;
    place-items: center;
    width: 38px;
    height: 38px;
    border-radius: 9px;
    background: var(--accent-soft);
    color: var(--accent);
  }

  .intro {
    display: grid;
    gap: 4px;
    flex: 1;
    min-width: 0;
    line-height: 1.5;
    white-space: normal;
    overflow-wrap: anywhere;
  }

  .intro .emphasis-text {
    font-size: 14px;
    font-weight: 600;
  }

  .intro > .item-text,
  .chevron {
    color: var(--text-muted);
  }

  .control-btn:hover .chevron {
    color: var(--accent);
  }

  .topics {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-bottom: 14px;
  }

  .topics .control-btn {
    min-height: 26px;
    padding: 3px 8px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .shortcuts .control-btn:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .topics .control-btn:hover {
    background: var(--surface-raised);
    color: var(--text);
  }

  .topics .control-btn[aria-pressed='true'] {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .no-match {
    flex-wrap: wrap;
    justify-content: center;
    margin: 30px 0;
    color: var(--text-muted);
  }

  .subsection-title {
    margin-bottom: 9px;
    font-size: 13px;
    font-weight: 600;
  }

  .topic-group + .topic-group {
    margin-top: 22px;
  }

  .entry .media-img {
    width: 64px;
    height: 76px;
    object-fit: contain;
    border-radius: 4px;
    background: white;
  }

  .meta {
    color: var(--accent);
  }

  .meta :where(.vector-img, .lucide) {
    vertical-align: -2px;
  }

  .summary {
    display: -webkit-box;
    overflow: hidden;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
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

    .topics:has(.control-btn:nth-child(5)) {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }

    .topics .control-btn {
      padding-inline: 3px;
      font-size: 11px;
    }

    .section-heading-row {
      flex-direction: column-reverse;
      align-items: stretch;
      gap: 12px;
      margin-bottom: 10px;
    }

    .scope {
      gap: 6px;
    }

    .scope .tip-text {
      margin-left: auto;
    }

    .section-title {
      font-size: 13px;
    }

    .search {
      width: 100%;
    }

    .categories,
    .entries {
      gap: 7px;
      grid-template-columns: minmax(0, 1fr);
    }

    .category,
    .entry {
      gap: 8px;
      padding: 11px;
      border-radius: 8px;
      background: color-mix(in srgb, var(--surface-raised) 40%, var(--surface));
    }

    .category .tip-text {
      font-size: 11px;
    }

    .intro {
      gap: 3px;
    }

    .intro .emphasis-text {
      font-size: 13px;
    }

    .intro > .item-text {
      font-size: 11px;
    }

    .symbol {
      width: 32px;
      height: 32px;
    }

    .entry .media-img {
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
}
</style>
