<script setup lang="ts">
import { groupBoardElements } from '../../../shared/board'
import GptBlossom from './GptBlossom.vue'
import NovelAiQuill from './NovelAiQuill.vue'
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
import type { OutlineEntry } from './board-items'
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
    if (kind) collapsed.value.delete(kind)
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
</script>
<template>
  <section
    class="elements-panel"
    aria-label="画布元素"
  >
    <div class="composition-layer-tools">
      <label class="composition-layer-search"
        ><Search :size="14" /><input
          v-model="query"
          placeholder="搜索画布元素"
          aria-label="搜索画布元素"
      /></label>
    </div>
    <div
      ref="rows"
      class="composition-empty"
    >
      <p v-if="!filtered.length">{{ query ? '没有匹配的元素' : '画布暂无元素' }}</p>
      <section
        v-for="group in groups"
        :key="group.kind"
      >
        <button
          class="group-heading"
          :aria-expanded="!collapsed.has(group.kind)"
          @click="
            collapsed.has(group.kind) ? collapsed.delete(group.kind) : collapsed.add(group.kind)
          "
        >
          <component
            :is="collapsed.has(group.kind) ? ChevronRight : ChevronDown"
            :size="13"
          />{{ group.label }} <small>{{ group.rows.length }}</small>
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
              :aria-pressed="selectedIds.includes(item.id)"
              :title="item.title"
              @click="emit('focus', item.id)"
              @dblclick="item.kind === 'page' && emit('edit', item.id)"
            >
              <span class="element-slot"
                ><img
                  v-if="item.thumbnail"
                  :src="item.thumbnail"
                  alt="" /><component
                  :is="icons[item.kind]"
                  v-else
                  :size="15"
              /></span>
              <span class="element-title">{{ item.title }}</span
              ><small>{{ item.meta }}</small>
            </button>
            <button
              class="row-lock"
              :class="{ locked: item.locked }"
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
<style scoped lang="less">
.elements-panel {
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
  background: var(--surface-raised);
  border-radius: 6px;
}

.composition-layer-search input {
  width: 100%;
  min-width: 0;
  border: 0;
  background: transparent;
}

.composition-empty {
  overflow: auto;
  min-height: 0;
}

.composition-row {
  display: flex;
  height: 34px;
  align-items: center;
  border-radius: 6px;
  border-left: 2px solid transparent;
}

.composition-row.is-selected {
  background: color-mix(in srgb, var(--board-selection) 12%, var(--surface));
  border-left-color: var(--board-selection);
}

.composition-row button {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 7px;
  height: 100%;
  padding: 0 4px;
  border: 0;
  background: transparent;
  font-size: 12.5px;
}

.composition-row button:first-child {
  flex: 1;
}

.element-title {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}

.element-slot {
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  display: grid;
  place-items: center;
  overflow: hidden;
  border: 1px solid rgb(255 255 255 / 8%);
  background: rgb(255 255 255 / 4%);
  border-radius: 6px;
  color: var(--text-muted);
}

.element-slot img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 5px;
}

.composition-row small {
  color: var(--text-muted);
  font: 11px/1.2 monospace;
  white-space: nowrap;
  max-width: 35%;
  text-overflow: ellipsis;
  overflow: hidden;
}

.group-heading {
  width: 100%;
  justify-content: flex-start;
  gap: 6px;
  padding: 6px 3px;
  background: transparent;
  border: 0;
  color: var(--text-muted);
}

.group-heading small {
  margin-left: auto;
}

.row-lock {
  opacity: 0;
  transition:
    var(--button-transition),
    opacity var(--motion-fast) var(--ease-standard);
}

.row-lock:focus-visible,
.row-lock.locked,
.composition-row:hover .row-lock {
  opacity: 1;
}
</style>
