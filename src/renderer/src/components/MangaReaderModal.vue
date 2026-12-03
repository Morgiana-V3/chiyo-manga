<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, X } from 'lucide-vue-next'
import type { Project } from '../../../shared/model'
import { bookLayout, defaultBinding, folioLabel } from '../../../shared/book-spreads'
import { useAnimatedDialog } from '../backdrop-close'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{ project: Project; busy: boolean; initialPageId?: string }>()
const emit = defineEmits<{ close: []; edit: [pageId: string] }>()
const dialog = ref<HTMLDialogElement>()
const viewport = ref<HTMLElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const modes = [
  { id: 'spread', label: '双页' },
  { id: 'single', label: '单页' },
  { id: 'scroll', label: '连续' },
] as const
const mode = ref<(typeof modes)[number]['id']>('spread')
const fitWidth = ref(false)
const layout = computed(() => bookLayout(props.project))
const rtl = computed(() => (props.project.binding ?? defaultBinding).direction === 'rtl')
const folio = ref(
  layout.value.pages.find(({ page }) => page.id === props.initialPageId)?.start ?? 1,
)
const current = computed(
  () => layout.value.pages.find((entry) => entry.end >= folio.value) ?? layout.value.pages.at(-1),
)
const openings = computed(() => {
  const groups =
    mode.value === 'spread'
      ? layout.value.spreads
      : layout.value.pages.map((entry) => ({ slots: [entry], start: entry.start, end: entry.end }))
  return groups.map((group) => {
    const paper = group.slots.find((slot) => slot !== null)!.page
    const ratios = group.slots.map((slot) => {
      const page = slot?.page ?? paper
      return page.width / page.height
    })
    const aspect = ratios.reduce((sum, ratio) => sum + ratio, 0)
    return {
      ...group,
      key: mode.value + ':' + paper.id,
      paired: group.slots.length === 2 && group.slots.every(Boolean),
      style: {
        '--aspect': aspect,
        '--seam': (100 * ratios[0]) / aspect + '%',
        gridTemplateColumns: ratios.map((ratio) => ratio + 'fr').join(' '),
      },
    }
  })
})
const unit = computed(() =>
  openings.value.find((group) => group.end >= (current.value?.start ?? 1)),
)
const pageLabel = computed(() => (unit.value ? folioLabel(unit.value.start, unit.value.end) : ''))
// Keep the three most recently viewed openings mounted for immediate backtracking.
const recentKeys = ref<string[]>([])
watch(
  () => unit.value?.key,
  (key) => {
    if (key) {
      recentKeys.value = [...recentKeys.value.filter((previous) => previous !== key).slice(-2), key]
    }
  },
  { immediate: true },
)
const cachedOpenings = computed(() =>
  openings.value.filter((group) => recentKeys.value.includes(group.key)),
)
const motion = ref(1)
const canBack = computed(() => (unit.value?.start ?? 1) > 1)
const canAdvance = computed(() => (unit.value?.end ?? 0) < layout.value.total)
const leftStep = computed(() => (rtl.value ? 1 : -1))

function scrollToCurrent() {
  const entry = current.value
  if (entry && mode.value === 'scroll') {
    viewport.value
      ?.querySelector<HTMLElement>(`[data-folio="${entry.start}"]`)
      ?.scrollIntoView({ block: 'start' })
  }
}
function goTo(number: number) {
  const next = Math.max(1, Math.min(layout.value.total, number))
  motion.value = (next >= folio.value ? 1 : -1) * (rtl.value ? -1 : 1)
  folio.value = next
  if (mode.value === 'scroll') {
    scrollToCurrent()
  } else if (viewport.value) {
    viewport.value.scrollTop = 0
  }
}
function turn(step: number) {
  if (!unit.value || (step > 0 ? !canAdvance.value : !canBack.value)) {
    return
  }
  const target = step > 0 ? unit.value.end + 1 : unit.value.start - 1
  const group = openings.value.find((entry) => entry.end >= target)
  goTo(group?.start ?? target)
}
function trackScroll() {
  const container = viewport.value
  if (mode.value !== 'scroll' || !container) {
    return
  }
  const anchor = container.getBoundingClientRect().top + 1
  const leaves = container.querySelectorAll<HTMLElement>('[data-folio]')
  const visible = Array.from(leaves).find((leaf) => leaf.getBoundingClientRect().bottom > anchor)
  if (visible && current.value?.start !== Number(visible.dataset.folio)) {
    folio.value = Number(visible.dataset.folio)
  }
}
watch([mode, fitWidth], async () => {
  await nextTick()
  if (mode.value === 'scroll') {
    scrollToCurrent()
  } else if (viewport.value) {
    viewport.value.scrollTop = 0
  }
})
let lastTurnMs = -Infinity
function wheel(event: WheelEvent) {
  if (mode.value === 'scroll' || !viewport.value || event.ctrlKey || !event.deltaY) {
    return
  }
  const container = viewport.value
  const down = event.deltaY > 0
  if (
    fitWidth.value &&
    down &&
    container.scrollTop + container.clientHeight < container.scrollHeight - 1
  ) {
    return
  }
  if (fitWidth.value && !down && container.scrollTop > 1) {
    return
  }
  event.preventDefault()
  const now = performance.now()
  if (now - lastTurnMs >= 325) {
    turn(down ? 1 : -1)
    lastTurnMs = now
  }
}
function handleKey(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault()
    close()
    return
  }
  if (
    event.key === 'F5' ||
    ((event.ctrlKey || event.metaKey) && ['s', 'r'].includes(event.key.toLowerCase()))
  ) {
    event.preventDefault()
    return
  }
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) {
    return
  }
  switch (event.key) {
    case 'ArrowLeft':
      turn(leftStep.value)
      break
    case 'ArrowRight':
      turn(-leftStep.value)
      break
    case 'PageDown':
    case ' ':
      turn(1)
      break
    case 'PageUp':
      turn(-1)
      break
    case 'Home':
      goTo(1)
      break
    case 'End':
      goTo(layout.value.total)
      break
    default:
      return
  }
  event.preventDefault()
}
function edit() {
  const id = current.value?.page.id
  if (id && !props.busy) {
    close(() => {
      emit('close')
      emit('edit', id)
    })
  }
}
defineExpose({
  handleKey,
  containsTarget: (target: EventTarget | null) =>
    dialog.value?.open &&
    (target === document.body || (target instanceof Node && dialog.value.contains(target))),
})

let ownsFullscreen = false
let disposed = false
function leaveFullscreen() {
  if (ownsFullscreen && document.fullscreenElement === document.documentElement) {
    ownsFullscreen = false
    void document.exitFullscreen().catch(() => {})
  }
}
function fullscreenChanged() {
  if (ownsFullscreen && !document.fullscreenElement) {
    close()
  }
}
onMounted(() => {
  dialog.value?.showModal()
  dialog.value?.focus({ preventScroll: true })
  document.addEventListener('fullscreenchange', fullscreenChanged)
  if (
    document.fullscreenEnabled &&
    !document.fullscreenElement &&
    navigator.userActivation.isActive
  ) {
    void document.documentElement
      .requestFullscreen()
      .then(() => {
        ownsFullscreen = true
        if (disposed) {
          leaveFullscreen()
        }
      })
      .catch(() => {})
  }
})
onBeforeUnmount(() => {
  disposed = true
  document.removeEventListener('fullscreenchange', fullscreenChanged)
  leaveFullscreen()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="manga-reader"
    aria-label="试读阅读器"
    tabindex="-1"
    @cancel.prevent="close()"
    @keydown.stop="handleKey"
    @keyup.stop
    @contextmenu.stop.prevent
  >
    <div
      class="reader-stage"
      :class="{ 'fit-width': fitWidth }"
      :style="{ '--turn-offset': motion * 8 + 'px' }"
      @wheel="wheel"
    >
      <div
        ref="viewport"
        class="reader-viewport"
        @scroll.passive="trackScroll"
      >
        <div
          v-if="mode === 'scroll'"
          class="reader-strip"
        >
          <div
            v-for="entry in layout.pages"
            :key="entry.page.id"
            class="strip-leaf"
            :data-folio="entry.start"
            :style="{ '--aspect': entry.page.width / entry.page.height }"
          >
            <ManuscriptThumbnail
              :page="entry.page"
              :assets="project.assets"
            />
          </div>
        </div>
        <div
          v-else-if="unit"
          class="reader-desk"
        >
          <div
            v-for="opening in cachedOpenings"
            v-show="opening.key === unit.key"
            :key="opening.key"
            class="reader-opening"
            :style="opening.style"
          >
            <div
              v-for="(slot, side) in opening.slots"
              :key="side"
              class="reader-leaf"
            >
              <button
                v-if="slot"
                :aria-label="'选中 ' + folioLabel(slot.start, slot.end) + ' · ' + slot.page.name"
                :aria-pressed="slot.page.id === current?.page.id"
                @click="folio = slot.start"
              >
                <ManuscriptThumbnail
                  :page="slot.page"
                  :assets="project.assets"
                  eager
                />
              </button>
            </div>
            <i
              v-if="opening.paired"
              aria-hidden="true"
              class="reader-seam"
            />
          </div>
        </div>
      </div>
      <template v-if="mode !== 'scroll'">
        <button
          class="reader-edge left"
          :aria-label="rtl ? '下一页（向左）' : '上一页（向左）'"
          :title="rtl ? '← 下一页' : '← 上一页'"
          :disabled="rtl ? !canAdvance : !canBack"
          @click="turn(leftStep)"
        >
          <ChevronLeft :size="24" />
        </button>
        <button
          class="reader-edge right"
          :aria-label="rtl ? '上一页（向右）' : '下一页（向右）'"
          :title="rtl ? '上一页 →' : '下一页 →'"
          :disabled="rtl ? !canBack : !canAdvance"
          @click="turn(-leftStep)"
        >
          <ChevronRight :size="24" />
        </button>
      </template>
    </div>
    <footer class="reader-controls">
      <output aria-live="polite">{{ pageLabel }} / 共 {{ layout.total }} 页</output>
      <input
        type="range"
        aria-label="阅读进度"
        :aria-valuetext="pageLabel"
        min="1"
        :max="layout.total"
        :value="Math.min(folio, layout.total)"
        @input="goTo(($event.target as HTMLInputElement).valueAsNumber)"
      />
      <div
        class="segmented"
        role="group"
        aria-label="阅读模式"
      >
        <button
          v-for="choice in modes"
          :key="choice.id"
          :aria-pressed="mode === choice.id"
          @click="mode = choice.id"
        >
          {{ choice.label }}
        </button>
      </div>
      <button
        :aria-pressed="fitWidth"
        title="切换适配窗口 / 适宽"
        @click="fitWidth = !fitWidth"
      >
        {{ fitWidth ? '适宽' : '适配窗口' }}
      </button>
      <small>{{ rtl ? '右开本 · 向左翻' : '左开本 · 向右翻' }}</small>
      <button
        :disabled="busy || !current"
        :title="
          current && '编辑 ' + folioLabel(current.start, current.end) + ' · ' + current.page.name
        "
        @click="edit"
      >
        编辑此页<span v-if="unit?.paired && current">· P{{ current.start }}</span>
      </button>
      <button
        aria-label="退出试读"
        title="退出试读（Esc）"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </footer>
  </dialog>
</template>

<style scoped lang="less">
.manga-reader {
  position: fixed;
  inset: 0;
  width: 100%;
  height: 100%;
  max-width: none;
  max-height: none;
  margin: 0;
  padding: 12px;
  border: 0;
  color: var(--text);
  background: #101114;
}

.manga-reader[open] {
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  gap: 10px;
}

.reader-stage {
  position: relative;
  min-height: 0;
}

.reader-viewport {
  height: 100%;
  overflow: auto;
  overscroll-behavior: contain;
  container-type: size;
}

.reader-desk {
  display: grid;
  min-height: 100%;
  place-items: center;
}

.reader-opening,
.strip-leaf {
  width: min(100%, calc(100cqh * var(--aspect)));
  aspect-ratio: var(--aspect);
}

.reader-opening {
  position: relative;
  display: grid;
  animation: reader-turn var(--motion-panel) var(--ease-out);
}

.fit-width .reader-opening,
.fit-width .strip-leaf {
  width: 100%;
}

.reader-leaf {
  min-width: 0;
  min-height: 0;
}

.reader-leaf svg,
.strip-leaf svg {
  display: block;
}

.reader-leaf button {
  display: block;
  width: 100%;
  height: 100%;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: white;
}

.reader-seam {
  position: absolute;
  inset-block: 0;
  left: var(--seam);
  width: 2.6%;
  transform: translateX(-50%);
  background: linear-gradient(
    to right,
    transparent,
    rgb(0 0 0 / 16%) 48%,
    rgb(0 0 0 / 8%) 52%,
    transparent
  );
  pointer-events: none;
}

.reader-strip {
  display: grid;
  justify-items: center;
  gap: 6px;
}

.strip-leaf:last-child {
  margin-bottom: max(0px, calc(100cqh - 100cqw / var(--aspect)));
}

.reader-edge {
  position: absolute;
  top: 15%;
  bottom: 15%;
  width: clamp(30px, 5vw, 76px);
  border: 0;
  color: var(--text-muted);
  background: transparent;
}

.reader-edge svg {
  padding: 3px;
  border-radius: 4px;
  background: var(--surface);
}

.reader-edge:hover,
.reader-edge:focus-visible {
  color: var(--text);
  background: rgb(24 25 29 / 15%);
}

.reader-edge:disabled {
  visibility: hidden;
}

.reader-edge.left {
  left: 0;
}

.reader-edge.right {
  right: 0;
}

.reader-controls {
  display: flex;
  align-items: center;
  justify-content: center;
  justify-self: center;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
  padding: 5px 8px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--surface);
}

.reader-controls output {
  font-variant-numeric: tabular-nums;
}

.reader-controls small {
  color: var(--text-muted);
}

.reader-controls input {
  width: clamp(70px, 12vw, 180px);
  padding: 0;
  accent-color: var(--accent);
}

.manga-reader :focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}

@keyframes reader-turn {
  from {
    opacity: 0.35;
    transform: translateX(var(--turn-offset));
  }

  to {
    opacity: 1;
    transform: translateX(0);
  }
}

@media (prefers-reduced-motion: reduce) {
  .reader-opening {
    animation: none;
  }
}
</style>
