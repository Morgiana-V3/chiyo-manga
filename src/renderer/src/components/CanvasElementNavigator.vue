<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { Frame, Image, ListTree, Type } from 'lucide-vue-next'

import { elementTypeLabels as labels, type CanvasItem } from '../board/board-items'
import GptBlossom from '../board/GptBlossom.vue'
import NovelAiQuill from '../board/NovelAiQuill.vue'
interface CanvasElement {
  id: string
  kind: CanvasItem['kind']
  name: string
  thumbnailUrl?: string
  meta?: string
}

const props = defineProps<{ elements: CanvasElement[]; selectedId?: string }>()
const emit = defineEmits<{ select: [id: string] }>()
const container = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const list = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const query = ref('')
const open = ref(false)
const index = ref(0)
const listId = `canvas-elements-${useId()}`
const icons = {
  image: Image,
  page: Frame,
  text: Type,
  'nai-v5': NovelAiQuill,
  'gpt-image': GptBlossom,
} as const
const filtered = computed(() => {
  const terms = query.value.toLocaleLowerCase().trim().split(/\s+/)
  return props.elements.filter((element) => {
    const text = `${element.name} ${element.kind} ${labels[element.kind]}`.toLocaleLowerCase()
    return terms.every((term) => text.includes(term))
  })
})
const activeId = computed(() => filtered.value[index.value]?.id)

watch(
  () => filtered.value.length,
  (length) => {
    index.value = Math.max(0, Math.min(index.value, length - 1))
    if (open.value && document.activeElement === document.body) {
      void nextTick(() => (search.value ?? list.value)?.focus({ preventScroll: true }))
    }
  },
)

function rowId(id: string): string {
  return `${listId}-${id}`
}

function close(): void {
  open.value = false
}

async function toggle(): Promise<void> {
  if (open.value) {
    close()
    return
  }
  query.value = ''
  index.value = Math.max(
    0,
    props.elements.findIndex((element) => element.id === props.selectedId),
  )
  open.value = true
  await nextTick()
  const focusTarget = search.value ?? list.value
  focusTarget?.focus({ preventScroll: true })
  scrollToActive()
}

function scrollToActive(): void {
  if (activeId.value) {
    document.getElementById(rowId(activeId.value))?.scrollIntoView({ block: 'nearest' })
  }
}

function select(id: string): void {
  close()
  trigger.value?.focus({ preventScroll: true })
  emit('select', id)
}

function onKey(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    close()
    trigger.value?.focus({ preventScroll: true })
    return
  }
  if (event.key === 'Tab') {
    close()
    return
  }
  if (!filtered.value.length) {
    return
  }
  if (event.key === 'Enter' || (event.key === ' ' && event.target === list.value)) {
    event.preventDefault()
    if (activeId.value) {
      select(activeId.value)
    }
    return
  }
  const last = filtered.value.length - 1
  if (event.key === 'ArrowDown') {
    index.value = Math.min(last, index.value + 1)
  } else if (event.key === 'ArrowUp') {
    index.value = Math.max(0, index.value - 1)
  } else if (event.key === 'Home') {
    index.value = 0
  } else if (event.key === 'End') {
    index.value = last
  } else {
    return
  }
  event.preventDefault()
  scrollToActive()
}

function onOutsidePointer(event: PointerEvent): void {
  if (open.value && !container.value?.contains(event.target as Node)) {
    close()
  }
}

onMounted(() => window.addEventListener('pointerdown', onOutsidePointer, true))
onUnmounted(() => window.removeEventListener('pointerdown', onOutsidePointer, true))
</script>

<template>
  <div
    ref="container"
    class="canvas-navigator"
  >
    <button
      ref="trigger"
      type="button"
      class="icon-button"
      title="元素列表"
      aria-label="元素列表"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-controls="open ? listId : undefined"
      @click="toggle"
    >
      <ListTree :size="16" />
    </button>
    <Transition name="element-list">
      <section
        v-if="open"
        class="navigator-popover"
        role="dialog"
        aria-label="画布元素导航"
        @keydown="onKey"
      >
        <header>
          <h2>画布元素</h2>
          <span class="navigator-count">{{ elements.length }} 项</span>
        </header>
        <input
          v-if="elements.length"
          ref="search"
          v-model="query"
          class="navigator-search"
          type="search"
          role="combobox"
          aria-expanded="true"
          :aria-controls="listId"
          :aria-activedescendant="activeId ? rowId(activeId) : undefined"
          aria-label="按名称或类型搜索"
          placeholder="搜索名称或类型"
          @input="index = 0"
        />
        <div
          :id="listId"
          ref="list"
          class="navigator-rows"
          role="listbox"
          aria-label="画布元素"
          :aria-activedescendant="activeId ? rowId(activeId) : undefined"
          tabindex="-1"
        >
          <button
            v-for="(element, elementIndex) in filtered"
            :id="rowId(element.id)"
            :key="element.id"
            type="button"
            role="option"
            class="navigator-row"
            :class="{ 'keyboard-current': index === elementIndex }"
            :aria-label="`${labels[element.kind]}：${element.name}`"
            :aria-selected="element.id === selectedId"
            :title="element.name"
            tabindex="-1"
            @click="select(element.id)"
          >
            <img
              v-if="element.thumbnailUrl && element.kind === 'image'"
              class="navigator-thumb"
              :src="element.thumbnailUrl"
              alt=""
              loading="lazy"
            />
            <component
              :is="icons[element.kind]"
              v-else
              :size="15"
              aria-hidden="true"
            />
            <span>{{ element.name }}</span>
            <small v-if="element.meta">{{ element.meta }}</small>
          </button>
        </div>
        <p
          v-if="!filtered.length"
          class="navigator-empty"
        >
          {{ elements.length ? '没有匹配的元素' : '暂无元素' }}
        </p>
      </section>
    </Transition>
  </div>
</template>

<style scoped lang="less">
.canvas-navigator {
  position: relative;
}

.canvas-navigator > button[aria-expanded='true'] {
  color: var(--accent);
  background: #402f3a;
}

.navigator-popover {
  position: absolute;
  bottom: calc(100% + 10px);
  left: -4px;
  width: 232px;
  padding: 4px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: 0 8px 24px #0005;

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 7px 7px 9px;
  }

  .navigator-count {
    color: var(--text-muted);
  }
}

.navigator-rows {
  display: grid;
  gap: 2px;
  max-height: min(42vh, 310px);
  overflow: auto;
}

.navigator-search {
  width: calc(100% - 8px);
  margin: 0 4px 5px;
}

.navigator-empty {
  padding: 6px 8px 9px;
  color: var(--text-muted);
}

.navigator-row {
  justify-content: flex-start;
  min-width: 0;
  padding: 5px 8px;
  border: 0;
  background: transparent;

  svg {
    flex-shrink: 0;
    color: var(--text-muted);
  }

  span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: left;
  }

  &[aria-selected='true'] svg {
    color: var(--accent);
  }
}

.navigator-thumb {
  width: 22px;
  height: 22px;
  flex: none;
  object-fit: cover;
  border-radius: 4px;
}

.navigator-row small {
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.navigator-row.keyboard-current {
  background: var(--surface-raised);
}

.element-list-enter-active,
.element-list-leave-active {
  transition:
    opacity var(--motion-fast) var(--ease-out),
    transform var(--motion-panel) var(--ease-out);
}

.element-list-enter-from,
.element-list-leave-to {
  opacity: 0;
  transform: translateY(5px);
}

@media (prefers-reduced-motion: reduce) {
  .element-list-enter-active,
  .element-list-leave-active {
    transition: none;
  }
}
</style>
