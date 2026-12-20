<template>
  <section
    class="view--canvas-elements-panel elements-panel content-section"
    aria-label="画布元素"
  >
    <div class="composition-layer-tools">
      <label class="composition-layer-search field-label"
        ><Search :size="14" /><input
          v-model="query"
          class="field-input"
          placeholder="搜索画布元素"
          aria-label="搜索画布元素"
      /></label>
    </div>
    <div
      ref="rows"
      class="composition-empty"
    >
      <p
        v-if="!filtered.length"
        class="desc-text"
      >
        {{ query ? '没有匹配的元素' : '画布暂无元素' }}
      </p>
      <section
        v-for="group in groups"
        :key="group.kind"
        class="content-section"
      >
        <button
          class="group-heading control-btn"
          :aria-expanded="!collapsed.has(group.kind)"
          @click="toggleGroup(group.kind)"
        >
          <component
            :is="collapsed.has(group.kind) ? ChevronRight : ChevronDown"
            :size="13"
          />{{ group.label }} <small class="tip-text">{{ group.rows.length }}</small>
        </button>
        <template v-if="!collapsed.has(group.kind)">
          <div
            v-for="item in group.rows"
            :key="item.id"
            class="composition-row"
            :class="{ 'is-selected': selectedIds.includes(item.id) }"
            :data-outline-id="item.id"
            @contextmenu.stop="emit('rowMenu', $event, item.id)"
          >
            <button
              class="control-btn"
              :aria-pressed="selectedIds.includes(item.id)"
              :title="item.title"
              @click="emit('focus', item.id)"
              @dblclick="editPage(item)"
            >
              <span class="element-slot item-text"
                ><img
                  v-if="item.thumbnail"
                  class="media-img"
                  :width="thumbnailSize(item.thumbnail)?.width"
                  :height="thumbnailSize(item.thumbnail)?.height"
                  :src="item.thumbnail"
                  alt="" /><component
                  :is="icons[item.kind]"
                  v-else
                  :size="15"
              /></span>
              <span class="element-title item-text">{{ item.title }}</span
              ><small class="tip-text">{{ item.meta }}</small>
            </button>
            <button
              class="row-lock control-btn"
              :class="{ 'is-locked': item.locked }"
              :aria-label="item.locked ? '解锁' : '锁定'"
              :title="item.locked ? '解锁' : '锁定'"
              @click="emit('toggleLock', item.id)"
            >
              <component
                :is="item.locked ? LockKeyhole : UnlockKeyhole"
                :size="14"
              />
            </button></div
        ></template>
      </section>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 按节点与编组列出当前画布大纲，处理定位、重命名、锁定和层级调整。 */
import { computed, ref, watch, nextTick } from 'vue'
import {
  Frame,
  MapPin,
  Camera,
  ClipboardCheck,
  SquareArrowOutUpRight,
  Type,
  Image,
  Search,
  ChevronRight,
  ChevronDown,
  LockKeyhole,
  UnlockKeyhole,
} from 'lucide-vue-next'

import { thumbnailSize } from '@/renderer/src/service/editor'
import { groupBoardElements } from '@/shared/board/element'
import GptBlossom from '@/renderer/src/component/GptBlossom.vue'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'
import type { OutlineEntry } from '@/renderer/src/hook/board'

const props = defineProps<{ outline: OutlineEntry[]; selectedIds: string[] }>()
const emit = defineEmits<{
  focus: [id: string]
  toggleLock: [id: string]
  edit: [id: string]
  rowMenu: [event: MouseEvent, id: string]
}>()
const icons = {
  blocking: MapPin,
  camera: Camera,
  review: ClipboardCheck,
  portal: SquareArrowOutUpRight,
  page: Frame,
  text: Type,
  image: Image,
  'nai-v5': NovelAiQuill,
  'gpt-image': GptBlossom,
}
const query = ref('')
const rows = ref<HTMLElement>()
const filtered = computed(() =>
  props.outline.filter((item) =>
    (item.title + ' ' + item.meta).toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const groups = computed(() => groupBoardElements(filtered.value))
const collapsed = ref(new Set<string>())
watch(
  () => props.selectedIds,
  async (ids, previous) => {
    const id = ids.find((id) => !previous?.includes(id)) ?? ids.at(-1)
    if (id && !filtered.value.some((item) => item.id === id)) {
      query.value = ''
    }
    const kind = props.outline.find((item) => item.id === id)?.kind
    if (kind) {
      collapsed.value.delete(kind)
    }
    await nextTick()
    if (id) {
      const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
      rows.value
        ?.querySelector<HTMLElement>('[data-outline-id="' + id + '"]')
        ?.scrollIntoView({ block: 'nearest', behavior })
    }
  },
  { immediate: true },
)

const toggleGroup = (kind: string) => {
  if (collapsed.value.has(kind)) {
    collapsed.value.delete(kind)
    return
  }
  collapsed.value.add(kind)
}

const editPage = (item: (typeof props.outline)[number]) => {
  if (item.kind !== 'page') return
  emit('edit', item.id)
}
</script>

<style lang="less" scoped>
:where(.view--canvas-elements-panel) {
  &.elements-panel {
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 8px;
  }

  .composition-layer-search {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 5px;
    padding: 0 7px;
    border-radius: 6px;
    background: var(--surface-raised);
  }

  .composition-layer-search .field-input {
    width: 100%;
    min-width: 0;
    border: 0;
    background: transparent;
  }

  .composition-empty {
    min-height: 0;
    overflow: auto;
  }

  .composition-row {
    display: flex;
    align-items: center;
    height: 34px;
    border-left: 2px solid transparent;
    border-radius: 6px;
  }

  .composition-row.is-selected {
    border-left-color: var(--board-selection);
    background: color-mix(in srgb, var(--board-selection) 12%, var(--surface));
  }

  .composition-row .control-btn {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    height: 100%;
    padding: 0 4px;
    border: 0;
    background: transparent;
    font-size: 12.5px;
  }

  .composition-row .control-btn:first-child {
    flex: 1;
  }

  .element-title {
    flex: 1;
    overflow: hidden;
    text-align: left;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .element-slot {
    display: grid;
    flex: 0 0 24px;
    place-items: center;
    width: 24px;
    height: 24px;
    overflow: hidden;
    border: 1px solid rgb(255 255 255 / 8%);
    border-radius: 6px;
    background: rgb(255 255 255 / 4%);
    color: var(--text-muted);
  }

  .element-slot .media-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    border-radius: 5px;
  }

  .composition-row .tip-text {
    max-width: 35%;
    overflow: hidden;
    font: 11px/1.2 monospace;
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .group-heading {
    justify-content: flex-start;
    gap: 6px;
    width: 100%;
    padding: 6px 3px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .group-heading .tip-text {
    margin-left: auto;
  }

  .row-lock {
    opacity: 0;
    transition:
      var(--button-transition),
      opacity var(--motion-fast) var(--ease-standard);
  }

  .row-lock:focus-visible,
  .row-lock.is-locked,
  .composition-row:hover .row-lock {
    opacity: 1;
  }
}
</style>
