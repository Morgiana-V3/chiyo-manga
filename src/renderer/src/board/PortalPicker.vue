<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import {
  Check,
  ChevronRight,
  Frame,
  Image,
  MapPin,
  Camera,
  ClipboardCheck,
  PanelsTopLeft,
  Search,
  Type,
  X,
} from 'lucide-vue-next'
import type { PortalTarget } from '../../../shared/board-portals'
import { state } from '../editor'
import type { BoardBox } from './geometry'
import GptBlossom from './GptBlossom.vue'
import NovelAiQuill from './NovelAiQuill.vue'
import PortalPreview from './PortalPreview.vue'
import { filterPortalBoards, portalBoards, portalMenuBox } from './portal-options'

const props = defineProps<{
  boardId?: string
  initial?: PortalTarget
  editing?: boolean
  stage: HTMLElement
  anchor: BoardBox
  view: { width: number; height: number }
  trigger?: HTMLElement
}>()
const emit = defineEmits<{
  choose: [target: PortalTarget, material: boolean]
  close: [restore?: boolean]
}>()
const icons = {
  blocking: MapPin,
  camera: Camera,
  review: ClipboardCheck,
  board: Frame,
  image: Image,
  page: PanelsTopLeft,
  text: Type,
  'nai-v5': NovelAiQuill,
  'gpt-image': GptBlossom,
}
const menu = ref<HTMLElement>()
const search = ref<HTMLInputElement>()
const query = ref('')
const activeKey = ref(props.initial ? (props.initial.boardId ?? 'default') : '')
const hoverId = ref<string>()
const previewId = useId()
const all = computed(() => (state.value ? portalBoards(state.value.project, props.boardId) : []))
const rows = computed(() => filterPortalBoards(all.value, query.value))
const board = computed(() => rows.value.find((b) => b.key === activeKey.value) ?? rows.value[0])
const currentId = computed(() =>
  props.initial && board.value?.id === props.initial.boardId
    ? (props.initial.itemId ?? '')
    : undefined,
)
const item = computed(
  () =>
    board.value?.options.find((o) => o.id === (hoverId.value ?? currentId.value)) ??
    board.value?.options[0],
)
const target = computed<PortalTarget | undefined>(() =>
  board.value && item.value
    ? { boardId: board.value.id, itemId: item.value.id || undefined }
    : undefined,
)
const style = computed(() => {
  const { x, y, width, height } = portalMenuBox(props.anchor, props.view)
  const rect = props.stage.getBoundingClientRect()
  return {
    left: rect.left + x + 'px',
    top: rect.top + y + 'px',
    width: width + 'px',
    height: height + 'px',
    transformOrigin: y < props.anchor.y ? 'left bottom' : 'left top',
  }
})

// Let a diagonal pointer cross intervening rows on its way into the next column.
let pendingHover: ReturnType<typeof setTimeout> | undefined
function stopHover() {
  clearTimeout(pendingHover)
}
function hover(column: 'boards' | 'nodes', id: string) {
  stopHover()
  pendingHover = setTimeout(() => {
    if (column === 'boards') activateBoard(id)
    else hoverId.value = id
  }, 95)
}
function activateBoard(key: string) {
  stopHover()
  if (key === activeKey.value) return
  activeKey.value = key
  hoverId.value = undefined
}
function choose(id: string, material = false) {
  if (!board.value || state.value?.busy) return
  if (props.editing && currentId.value === id) return emit('close', true)
  emit('choose', { boardId: board.value.id, itemId: id || undefined }, material)
}
function currentButton(column: 'boards' | 'nodes') {
  return menu.value?.querySelector<HTMLButtonElement>('.' + column + ' .active')
}
function reveal() {
  currentButton('boards')?.scrollIntoView({ block: 'nearest' })
  currentButton('nodes')?.scrollIntoView({ block: 'nearest' })
}
async function pickBoard(key: string) {
  activateBoard(key)
  await nextTick()
  if (board.value?.options.length === 1) choose(board.value.options[0].id)
  else currentButton('nodes')?.focus()
}
function onKey(e: KeyboardEvent) {
  stopHover()
  if (e.isComposing || e.keyCode === 229) return
  const el = e.target as HTMLElement
  const input = el === search.value
  const key = e.key
  if (key === 'Escape') {
    e.preventDefault()
    emit('close', true)
  } else if (input && key === 'Enter') {
    e.preventDefault()
    if (board.value && rows.value.length === 1) void pickBoard(board.value.key)
    else currentButton('boards')?.focus()
  } else if (key === 'ArrowDown' || key === 'ArrowUp') {
    e.preventDefault()
    const column = el.closest('.nodes') ? 'nodes' : 'boards'
    const buttons = Array.from(
      menu.value?.querySelectorAll<HTMLButtonElement>('.' + column + ' button') ?? [],
    )
    const index = buttons.indexOf(el as HTMLButtonElement) + (key === 'ArrowDown' ? 1 : -1)
    if (input) currentButton('boards')?.focus()
    else if (index < 0) search.value?.focus()
    else buttons[index]?.focus()
  } else if (!input && (key === 'ArrowLeft' || key === 'ArrowRight')) {
    e.preventDefault()
    currentButton(key === 'ArrowRight' ? 'nodes' : 'boards')?.focus()
  }
}
function outside(event: Event) {
  const path = event.composedPath()
  if (menu.value && !path.includes(menu.value) && !(props.trigger && path.includes(props.trigger)))
    emit('close')
}
watch(query, () => {
  stopHover()
  hoverId.value = undefined
  void nextTick(reveal)
})
onMounted(() => {
  menu.value?.showPopover()
  search.value?.focus({ preventScroll: true })
  reveal()
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('focusin', outside, true)
})
onBeforeUnmount(() => {
  stopHover()
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('focusin', outside, true)
})
</script>

<template>
  <Teleport to="body">
    <section
      ref="menu"
      popover="manual"
      class="portal-options"
      data-canvas-control
      :style="style"
      role="group"
      aria-label="选择联动目标"
      @pointerdown.stop
      @dblclick.stop
      @contextmenu.stop.prevent
      @keydown.stop="onKey"
      @wheel.stop
    >
      <div class="search">
        <Search :size="15" />
        <input
          ref="search"
          v-model="query"
          type="search"
          spellcheck="false"
          aria-label="搜索画布或节点"
          placeholder="搜索页码、画布或节点"
        />
        <button
          type="button"
          aria-label="关闭联动浮窗"
          @click="emit('close', true)"
        >
          <X :size="14" />
        </button>
      </div>
      <div
        v-if="board && item && target"
        class="columns"
      >
        <nav
          class="boards"
          aria-label="目标画布"
        >
          <button
            v-for="b in rows"
            :key="b.key"
            type="button"
            :title="b.name"
            :class="{ active: b === board }"
            :aria-pressed="b === board"
            @pointerenter="hover('boards', b.key)"
            @pointerleave="stopHover"
            @focus="activateBoard(b.key)"
            @click="pickBoard(b.key)"
          >
            <span>{{ b.name }}</span
            ><ChevronRight :size="13" />
          </button>
        </nav>
        <nav
          :key="board.key"
          class="nodes"
          aria-label="目标节点"
        >
          <button
            v-for="entry in board.options"
            :key="entry.id"
            type="button"
            :title="entry.name + ' · ' + entry.detail"
            :class="{ active: entry === item }"
            :aria-label="entry.name + ' · ' + entry.detail"
            :aria-describedby="entry === item ? previewId : undefined"
            :aria-pressed="!!editing && entry.id === currentId"
            @pointerenter="hover('nodes', entry.id)"
            @pointerleave="stopHover"
            @focus="hoverId = entry.id"
            @click="choose(entry.id)"
          >
            <component
              :is="icons[entry.kind]"
              :size="15"
            />
            <span>{{ entry.name }}</span>
            <Check
              v-if="editing && entry.id === currentId"
              :size="14"
            />
          </button>
        </nav>
        <aside
          :id="previewId"
          aria-label="联动预览"
        >
          <div class="picture">
            <PortalPreview
              :target="target"
              compact
            />
          </div>
          <div class="detail">
            <strong :title="item.name">{{ item.name }}</strong>
            <button
              v-if="item.reusable && !editing"
              type="button"
              title="保留这张图片，不跟随来源变化"
              @click="choose(item.id, true)"
            >
              引用当前素材
            </button>
            <small v-else>{{ item.detail }}</small>
          </div>
        </aside>
      </div>
      <p v-else>{{ query.trim() ? '没有找到对应画布或节点' : '创建另一张画布后即可联动' }}</p>
    </section>
  </Teleport>
</template>

<style scoped lang="less">
.portal-options {
  position: fixed;
  inset: auto;
  margin: 0;
  padding: 6px;
  overflow: hidden;
  color: var(--text);
  background: var(--surface-raised);
  border: 1px solid var(--line-strong);
  border-radius: 11px;
  box-shadow: var(--popover-shadow);
  container-type: inline-size;
  user-select: none;
}

.portal-options:popover-open {
  display: grid;
  gap: 6px;
  grid-template-rows: 32px minmax(0, 1fr);
}

.search,
button {
  display: flex;
  gap: 7px;
  align-items: center;
  color: inherit;
  border: 0;
  border-radius: 6px;
  background: none;
}

.search {
  padding: 0 3px 0 9px;
  background: var(--surface);
  color: var(--text-muted);
}

.search input {
  flex: 1;
  min-width: 0;
  background: none;
  border: 0;
  padding: 0;
  font-size: 13px;
  outline: none;
  box-shadow: none;
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.08fr) minmax(0, 0.92fr);
  min-height: 0;
}

nav {
  min-width: 0;
  padding-inline: 3px;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-width: thin;
}

.nodes,
aside {
  border-left: 1px solid var(--line);
}

nav button {
  width: 100%;
  min-height: 30px;
  padding: 5px 7px;
  justify-content: flex-start;
  font-size: 12px;
  text-align: left;
}

.search button {
  padding: 4px;
  min-height: 24px;
}

button span {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

svg {
  flex: none;
  color: var(--text-muted);
}

.boards .active {
  background: var(--accent-soft);
  color: var(--accent);
}

.nodes .active,
button:hover {
  background: var(--control-hover);
}

.nodes [aria-pressed='true'],
[aria-pressed='true'] svg {
  color: var(--accent);
}

aside {
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 2px 3px 1px 9px;
}

.picture {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  border-radius: 5px;
}

.detail {
  display: grid;
  align-content: start;
  gap: 2px;
  font-size: 12px;
  min-width: 0;
}

strong {
  font-weight: 500;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

small,
p {
  font-size: 12px;
  color: var(--text-muted);
}

small,
.detail button {
  min-height: 24px;
  justify-self: start;
  line-height: 24px;
  padding: 0;
}

.detail button {
  color: var(--accent);
}

.detail button:hover {
  text-decoration: underline;
  background: none;
}

p {
  margin: auto;
}

@container (width < 424px) {
  .columns {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: minmax(0, 1fr) 76px;
    row-gap: 6px;
  }

  aside {
    grid-column: 1/-1;
    flex-direction: row;
    gap: 10px;
    padding: 6px 6px 0;
    border-top: 1px solid var(--line);
    border-left: none;
  }

  .picture {
    flex: 0 0 78px;
  }
}

@media (prefers-reduced-motion: no-preference) {
  .portal-options:popover-open {
    animation: portal-in var(--motion-fast) var(--ease-out);
  }
}

@keyframes portal-in {
  from {
    opacity: 0;
    transform: translateY(3px) scale(0.986);
  }
}
</style>
