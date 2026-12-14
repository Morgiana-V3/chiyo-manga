<script setup lang="ts">
import { computed, nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue'
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  File,
  GalleryVertical,
  GalleryHorizontal,
  PanelsTopLeft,
  ListOrdered,
  List,
  MessageSquareOff,
  PencilLine,
  X,
} from 'lucide-vue-next'
import type { Project, Page } from '../../../shared/model'
import { bookChapters, bookLayout, defaultBinding, folioLabel } from '../../../shared/book-spreads'
import { useAnimatedDialog } from '../backdrop-close'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import PanelMap from './PanelMap.vue'
import ReaderFrame from './ReaderFrame.vue'
import ReaderSequence from './ReaderSequence.vue'
import { frameAt } from '../reader-frames'
import { readingPanels as readerFrames } from '../../../shared/panel-order'
import { readerBookmark } from '../session'
import { storyboardTechniques } from '../../../shared/storyboard-techniques'

const props = defineProps<{ project: Project; busy: boolean; initialPageId?: string }>()
const emit = defineEmits<{ close: []; edit: [pageId: string, layerId?: string] }>()
const dialog = ref<HTMLDialogElement>()
const viewport = ref<HTMLElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const modes = [
  { id: 'spread', label: '双页', icon: BookOpen },
  { id: 'single', label: '单页', icon: File },
  { id: 'scroll', label: '连续', icon: GalleryVertical },
  { id: 'panels', label: '逐格', icon: PanelsTopLeft },
] as const
const layout = computed(() => bookLayout(props.project))
const saved =
  readerBookmark.value?.projectId === props.project.id ? readerBookmark.value : undefined
const hasPanels = computed(() =>
  layout.value.pages.some(
    ({ page }) =>
      page.layers.some((l) => l.kind === 'panel') && readerFrames(page, 'rtl').length > 0,
  ),
)
const defaultMode = layout.value.pages.length === 1 ? 'single' : 'spread'
const mode = ref<(typeof modes)[number]['id']>(saved?.mode ?? defaultMode)
const showMap = ref(saved?.showMap ?? true)
const artOnly = ref(false)
const showNotes = ref(false)
const compare = ref(false)
const comparing = computed(() => mode.value === 'panels' && compare.value)
const fitWidth = ref(saved?.fitWidth ?? false)
const rtl = computed(() => (props.project.binding ?? defaultBinding).direction === 'rtl')
const folio = ref(
  layout.value.pages.find(({ page }) => page.id === (props.initialPageId ?? saved?.pageId))
    ?.start ?? 1,
)
const current = computed(
  () => layout.value.pages.find((entry) => entry.end >= folio.value) ?? layout.value.pages.at(-1),
)
const chapters = computed(() =>
  bookChapters(layout.value.pages, props.project.binding).map(({ start, title }) => ({
    number: layout.value.pages[start].start,
    title,
  })),
)
const chapter = computed(() =>
  chapters.value
    .slice()
    .reverse()
    .find((c) => c.number <= folio.value),
)
function jumpToChapter(event: Event) {
  const select = event.target as HTMLSelectElement
  goTo(Number(select.value))
  select.blur()
  dialog.value?.focus({ preventScroll: true })
}
const initialSelection =
  props.initialPageId && props.initialPageId === current.value?.page.id
    ? current.value.page.layers.find((l) => l.id === props.project.selectedId)
    : undefined
const frameId = ref(
  initialSelection?.parentId ??
    (initialSelection?.kind === 'panel' ? initialSelection.id : saved?.frameId),
)
const frames = computed(() =>
  mode.value === 'panels' && current.value
    ? readerFrames(current.value.page, rtl.value ? 'rtl' : 'ltr')
    : [],
)
const frameIndex = computed(() =>
  Math.max(
    0,
    frames.value.findIndex((l) => l.id === frameId.value),
  ),
)
const frame = computed(() => frames.value[frameIndex.value])
const techniques = computed(() =>
  frame.value?.storyboardTechniques
    ?.map((tag) => storyboardTechniques.find((t) => t.id === tag.id)?.name ?? tag.title)
    .join(' · '),
)
const hasNotes = computed(() => !!(frame.value?.prompt.trim() || techniques.value))
let pageMode: Exclude<typeof mode.value, 'panels'> = defaultMode
function changeMode(value: typeof mode.value) {
  if (mode.value !== 'panels') pageMode = mode.value
  if (value === 'panels' && !hasPanels.value) return
  mode.value = value
}
function toggleComparison() {
  if (mode.value !== 'panels') return
  compare.value = !compare.value
  if (viewport.value) viewport.value.scrollTop = 0
}
function inspectFrame(event: MouseEvent, page: Page, start: number) {
  const svg = (event.currentTarget as Element).querySelector('svg')
  const matrix = svg?.getScreenCTM()
  if (!matrix) return
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const target = frameAt(page, readerFrames(page, rtl.value ? 'rtl' : 'ltr'), x, y)
  if (!target) return
  folio.value = start
  frameId.value = target.id
  compare.value = false
  changeMode('panels')
}
function readFrame(id: string) {
  frameId.value = id
  if (viewport.value) viewport.value.scrollTop = 0
}
watch(
  hasPanels,
  (available) => {
    if (!available && mode.value === 'panels') changeMode(defaultMode)
  },
  { immediate: true },
)
const openings = computed(() => {
  const groups: {
    start: number
    end: number
    slots: ((typeof layout.value.pages)[number] | null)[]
  }[] =
    mode.value === 'spread'
      ? layout.value.spreads
      : layout.value.pages.map((entry) => ({ slots: [entry], start: entry.start, end: entry.end }))
  return groups.map((group) => {
    const slots = group.slots.filter((slot) => slot !== null)
    const paper = slots[0].page
    const ratios = slots.map(({ page }) => page.width / page.height)
    const aspect = ratios.reduce((sum, ratio) => sum + ratio, 0)
    return {
      ...group,
      slots,
      key: mode.value + ':' + paper.id,
      paired: group.slots.length === 2 && group.slots.every(Boolean),
      style: {
        '--aspect': aspect,
        '--seam': (100 * ratios[0]) / aspect + '%',
        // A portrait page alone has a ratio below one. CSS grid reserves
        // only that fraction of the track if the sum of fr units is < 1.
        gridTemplateColumns: ratios
          .map((ratio) => 'minmax(0, ' + (100 * ratio) / aspect + 'fr)')
          .join(' '),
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
const canBack = computed(() => frameIndex.value > 0 || (unit.value?.start ?? 1) > 1)
const canAdvance = computed(
  () => frameIndex.value + 1 < frames.value.length || (unit.value?.end ?? 0) < layout.value.total,
)
const leftStep = computed(() => (rtl.value ? 1 : -1))
function edgeLabel(step: number, side: string) {
  return (step > 0 ? '下一' : '上一') + (frame.value ? '格' : '页') + '（向' + side + '）'
}

function scrollToCurrent() {
  const entry = current.value
  if (entry && mode.value === 'scroll') {
    viewport.value
      ?.querySelector<HTMLElement>(`[data-folio="${entry.start}"]`)
      ?.scrollIntoView({ block: 'start' })
  }
}
function goTo(number: number, lastFrame = false) {
  const next = Math.max(1, Math.min(layout.value.total, number))
  motion.value = (next >= folio.value ? 1 : -1) * (rtl.value ? -1 : 1)
  folio.value = next
  if (mode.value === 'panels')
    frameId.value = (lastFrame ? frames.value.at(-1) : frames.value[0])?.id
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
  const nextFrame = frames.value[frameIndex.value + step]
  if (nextFrame) {
    readFrame(nextFrame.id)
    return
  }
  const target = step > 0 ? unit.value.end + 1 : unit.value.start - 1
  const group = openings.value.find((entry) => entry.end >= target)
  goTo(group?.start ?? target, step < 0)
}

function readScreen(step: number) {
  const view = viewport.value
  if (view && (mode.value === 'scroll' || fitWidth.value)) {
    const bottom = view.scrollHeight - view.clientHeight
    if ((step > 0 && view.scrollTop < bottom - 1) || (step < 0 && view.scrollTop > 1)) {
      view.scrollTop += step * Math.max(1, Math.floor(view.clientHeight * 0.88))
      return
    }
    if (step < 0 && canBack.value) {
      turn(step)
      void nextTick(() => {
        view.scrollTop = view.scrollHeight
      })
      return
    }
  }
  turn(step)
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
    case 't':
    case 'T':
      if (!event.repeat) artOnly.value = !artOnly.value
      break
    case 'g':
    case 'G':
      changeMode(mode.value === 'panels' ? pageMode : 'panels')
      break
    case 'c':
    case 'C':
      if (mode.value !== 'panels') return
      if (!event.repeat) toggleComparison()
      break
    case 'n':
    case 'N':
      if (mode.value !== 'panels' || !hasNotes.value) return
      if (!event.repeat) {
        showNotes.value = !showMap.value || !showNotes.value
        showMap.value = true
      }
      break
    case 'm':
    case 'M':
      if (mode.value !== 'panels') return
      showMap.value = !showMap.value
      break
    case 'ArrowLeft':
      turn(leftStep.value)
      break
    case 'ArrowRight':
      turn(-leftStep.value)
      break
    case 'PageDown':
    case ' ':
      readScreen(event.shiftKey ? -1 : 1)
      break
    case 'PageUp':
      readScreen(-1)
      break
    case 'Home':
      goTo(1)
      break
    case 'End':
      goTo(layout.value.total, true)
      break
    default:
      return
  }
  event.preventDefault()
}
function edit() {
  const id = current.value?.page.id
  const layerId = frame.value?.id
  if (id && !props.busy) {
    close(() => {
      emit('close')
      emit('edit', id, layerId)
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
  scrollToCurrent()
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
  if (current.value)
    readerBookmark.value = {
      projectId: props.project.id,
      pageId: current.value.page.id,
      frameId: frame.value?.id,
      mode: mode.value,
      fitWidth: fitWidth.value,
      showMap: showMap.value,
    }
  disposed = true
  document.removeEventListener('fullscreenchange', fullscreenChanged)
  leaveFullscreen()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="manga-reader"
    :class="{ 'art-only': artOnly }"
    aria-label="试读书稿"
    tabindex="-1"
    @cancel.prevent="close()"
    @keydown.stop="handleKey"
    @keyup.stop
    @contextmenu.stop.prevent
  >
    <div class="reader-body">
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
              @dblclick="inspectFrame($event, entry.page, entry.start)"
            >
              <ManuscriptThumbnail
                :page="entry.page"
                :assets="project.assets"
              />
            </div>
          </div>
          <ReaderSequence
            v-else-if="current && comparing"
            :pages="layout.pages"
            :page-id="current.page.id"
            :panel-id="frame?.id"
            :art-only="artOnly"
            :direction="rtl ? 'rtl' : 'ltr'"
            :assets="project.assets"
            @turn="turn"
            @focus-frame="toggleComparison"
          />
          <ReaderFrame
            v-else-if="current && frame"
            :key="current.page.id"
            :page="current.page"
            :frame="frame"
            :assets="project.assets"
            :art-only="artOnly"
            :fit-width="fitWidth"
            @dblclick="changeMode(pageMode)"
          />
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
                  :aria-label="'选中 ' + folioLabel(slot.start, slot.end) + ' · ' + slot.page.name"
                  :aria-pressed="slot.page.id === current?.page.id"
                  @click="folio = slot.start"
                  @dblclick="inspectFrame($event, slot.page, slot.start)"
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
            :aria-label="edgeLabel(leftStep, '左')"
            :disabled="rtl ? !canAdvance : !canBack"
            @click="turn(leftStep)"
          >
            <ChevronLeft :size="24" />
          </button>
          <button
            class="reader-edge right"
            :aria-label="edgeLabel(-leftStep, '右')"
            :disabled="rtl ? !canBack : !canAdvance"
            @click="turn(-leftStep)"
          >
            <ChevronRight :size="24" />
          </button>
        </template>
      </div>
      <aside
        v-if="frame && current && showMap"
        class="reader-order"
        :class="{ annotated: showNotes && hasNotes }"
        aria-label="画格读序"
      >
        <header>
          <span>{{ pageLabel }}</span
          ><strong>{{ frameIndex + 1 }} / {{ frames.length }} 格</strong>
        </header>
        <PanelMap
          :page="current.page"
          :assets="project.assets"
          :active="frame.id"
          :panels="frames"
          @choose="readFrame($event.id)"
        />
        <div class="frame-caption">
          <div class="frame-name">
            <p :title="frame.name">{{ frame.name }}</p>
            <button
              v-if="hasNotes"
              type="button"
              :aria-expanded="showNotes"
              aria-keyshortcuts="N"
              title="查看分镜说明（N）"
              @click="showNotes = !showNotes"
            >
              分镜说明
            </button>
          </div>
          <div
            v-if="hasNotes && showNotes"
            :key="frame.id"
            class="frame-notes"
          >
            <span v-if="techniques">{{ techniques }}</span>
            {{ frame.prompt.trim() }}
          </div>
        </div>
      </aside>
    </div>
    <footer class="reader-controls">
      <label
        v-if="chapter && chapters.length > 1"
        class="chapter-jump"
        :title="'跳到章节 · ' + chapter.title"
      >
        <List
          class="jump-icon"
          :size="15"
        />
        <span>{{ chapter.title }}</span>
        <select
          :value="chapter.number"
          aria-label="章节目录"
          @change="jumpToChapter"
          @keydown.stop
        >
          <option
            v-for="mark of chapters"
            :key="mark.number"
            :value="mark.number"
          >
            P{{ mark.number }}　{{ mark.title }}
          </option>
        </select>
      </label>
      <output aria-live="polite"
        >{{ pageLabel }} / 共 {{ layout.total }} 页
        <span v-if="frame && !showMap">
          · {{ frameIndex + 1 }} / {{ frames.length }} 格</span
        ></output
      >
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
          :disabled="choice.id === 'panels' && !hasPanels"
          :title="choice.id === 'panels' ? '按画格试读（G）' : undefined"
          @click="changeMode(choice.id)"
        >
          <component
            :is="choice.icon"
            :size="14"
          />{{ choice.label }}
        </button>
      </div>
      <button
        v-if="mode === 'panels'"
        :aria-pressed="comparing"
        aria-keyshortcuts="C"
        title="按阅读顺序对照前后格（C）"
        @click="toggleComparison"
      >
        <GalleryHorizontal :size="15" />前后格
      </button>
      <button
        v-if="frame"
        title="显示或隐藏读序图（M）"
        :aria-pressed="showMap"
        @click="showMap = !showMap"
      >
        <ListOrdered :size="14" />读序图
      </button>
      <button
        :aria-pressed="artOnly"
        aria-label="无字试读"
        aria-keyshortcuts="T"
        title="临时隐藏气泡、旁白和拟声字（T）"
        @click="artOnly = !artOnly"
      >
        <MessageSquareOff :size="15" />无字
      </button>
      <button
        v-if="!comparing"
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
        <PencilLine :size="14" />{{ frame ? '编辑此格' : '编辑此页'
        }}<span v-if="unit?.paired && current">· P{{ current.start }}</span>
      </button>
      <button
        class="icon-button"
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

.reader-body {
  display: flex;
  min-height: 0;
  gap: 12px;
}

.reader-stage {
  flex: 1;
  min-width: 0;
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
  opacity: 0;
  transition: opacity var(--motion-panel);
}

.reader-edge:hover,
.reader-edge:focus-visible {
  color: var(--text);
  background: rgb(24 25 29 / 15%);

  svg {
    opacity: 1;
  }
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
  padding: 8px 12px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface);
}

.chapter-jump {
  position: relative;
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 6px;
  padding: 6px;
  max-width: 124px;
  margin: 0;
  border-radius: 6px;
  color: var(--text-muted);
  white-space: nowrap;
  font-size: 12px;
  line-height: 18px;

  &:hover,
  &:focus-within {
    background: var(--surface-raised);
    color: var(--text);
  }

  .jump-icon {
    flex-shrink: 0;
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  select {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    min-width: 0;
    opacity: 0;
    cursor: pointer;
  }
}

@media (width < 1220px) {
  .chapter-jump span {
    display: none;
  }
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

.manga-reader:focus-visible {
  outline: none;
}

.manga-reader :focus-visible {
  outline: 1px solid var(--board-selection);
  outline-offset: -2px;
}

.reader-order {
  display: grid;
  align-self: center;
  grid-template-rows: auto minmax(0, 1fr) auto;
  gap: 10px;
  width: clamp(172px, 18vw, 280px);
  height: min(100%, 30vw, 520px);
  padding: 12px;
  color: var(--text-muted);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 12px;

  &.annotated {
    width: clamp(215px, 20vw, 290px);
    height: min(100%, calc(30vw + 150px), 650px);
  }

  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-variant-numeric: tabular-nums;
  }

  strong {
    color: var(--text);
  }

  p {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.frame-caption {
  min-width: 0;
}

.frame-name {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;

  button {
    flex: none;
    border: 0;
    min-height: 24px;
    padding: 3px 6px;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
  }

  button:hover,
  button[aria-expanded='true'] {
    color: var(--text);
    background: #ffffff0c;
  }
}

.frame-notes {
  max-height: min(25vh, 180px);
  overflow: auto;
  margin-top: 9px;
  padding-top: 9px;
  border-top: 1px solid var(--line);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 13px;
  line-height: 1.65;
  color: var(--text);

  span {
    display: block;
    font-size: 12px;
    color: var(--text-muted);
    margin-bottom: 4px;
  }
}

@media (width < 1290px) {
  .reader-controls small {
    display: none;
  }
}

@media (width < 1140px) {
  .reader-controls {
    gap: 5px;
    padding-inline: 8px;
  }

  .reader-controls input {
    width: clamp(66px, 9vw, 98px);
  }

  .reader-controls > button:not(.icon-button) {
    padding-inline: 7px;
  }
}

@media (width < 1000px) {
  .reader-controls .segmented button > svg {
    display: none;
  }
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
