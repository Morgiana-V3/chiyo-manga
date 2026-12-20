<template>
  <dialog
    ref="dialog"
    class="view--manga-reader-dialog manga-reader dialog-panel"
    :class="{ 'is-art-only': isArtOnly }"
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
        :class="{ 'is-fit-width': isFitWidth }"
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
            v-else-if="current && isComparing"
            :pages="layout.pages"
            :page-id="current.page.id"
            :panel-id="frame?.id"
            :art-only="isArtOnly"
            :direction="isRtl ? 'rtl' : 'ltr'"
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
            :art-only="isArtOnly"
            :fit-width="isFitWidth"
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
                  class="control-btn"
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
            class="reader-edge left control-btn"
            :aria-label="edgeLabel(leftStep, '左')"
            :disabled="isRtl ? !canAdvance : !canBack"
            @click="turn(leftStep)"
          >
            <ChevronLeft :size="24" />
          </button>
          <button
            class="reader-edge right control-btn"
            :aria-label="edgeLabel(-leftStep, '右')"
            :disabled="isRtl ? !canBack : !canAdvance"
            @click="turn(-leftStep)"
          >
            <ChevronRight :size="24" />
          </button>
        </template>
      </div>
      <aside
        v-if="frame && current && isMapVisible"
        class="reader-order"
        :class="{ 'is-annotated': isNotesVisible && hasNotes }"
        aria-label="画格读序"
      >
        <header class="section-heading-row">
          <span class="item-text">{{ pageLabel }}</span
          ><strong class="emphasis-text">{{ frameIndex + 1 }} / {{ frames.length }} 格</strong>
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
            <p
              class="desc-text"
              :title="frame.name"
            >
              {{ frame.name }}
            </p>
            <button
              v-if="hasNotes"
              class="control-btn"
              type="button"
              :aria-expanded="isNotesVisible"
              aria-keyshortcuts="N"
              title="查看分镜说明（N）"
              @click="isNotesVisible = !isNotesVisible"
            >
              分镜说明
            </button>
          </div>
          <div
            v-if="hasNotes && isNotesVisible"
            :key="frame.id"
            class="frame-notes"
          >
            <span
              v-if="techniques"
              class="item-text"
              >{{ techniques }}</span
            >
            {{ frame.prompt.trim() }}
          </div>
        </div>
      </aside>
    </div>
    <footer class="reader-controls section-footer">
      <label
        v-if="chapter && chapters.length > 1"
        class="chapter-jump field-label"
        :title="'跳到章节 · ' + chapter.title"
      >
        <List
          class="jump-icon"
          :size="15"
        />
        <span class="item-text">{{ chapter.title }}</span>
        <select
          class="choice-input"
          :value="chapter.number"
          aria-label="章节目录"
          @change="jumpToChapter"
          @keydown.stop
        >
          <option
            v-for="mark of chapters"
            :key="mark.number"
            class="choice-item"
            :value="mark.number"
          >
            P{{ mark.number }}　{{ mark.title }}
          </option>
        </select>
      </label>
      <output
        class="result-text"
        aria-live="polite"
        >{{ pageLabel }} / 共 {{ layout.total }} 页
        <span
          v-if="frame && !isMapVisible"
          class="item-text"
        >
          · {{ frameIndex + 1 }} / {{ frames.length }} 格</span
        ></output
      >
      <input
        class="field-input"
        type="range"
        aria-label="阅读进度"
        :aria-valuetext="pageLabel"
        min="1"
        :max="layout.total"
        :value="Math.min(folio, layout.total)"
        @input="goTo({ number: ($event.target as HTMLInputElement).valueAsNumber })"
      />
      <div
        class="segmented"
        role="group"
        aria-label="阅读模式"
      >
        <button
          v-for="choice in modes"
          :key="choice.id"
          class="control-btn"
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
        class="control-btn"
        :aria-pressed="isComparing"
        aria-keyshortcuts="C"
        title="按阅读顺序对照前后格（C）"
        @click="toggleComparison"
      >
        <GalleryHorizontal :size="15" />前后格
      </button>
      <button
        v-if="frame"
        class="control-btn"
        title="显示或隐藏读序图（M）"
        :aria-pressed="isMapVisible"
        @click="isMapVisible = !isMapVisible"
      >
        <ListOrdered :size="14" />读序图
      </button>
      <button
        class="control-btn"
        :aria-pressed="isArtOnly"
        aria-label="无字试读"
        aria-keyshortcuts="T"
        title="临时隐藏气泡、旁白和拟声字（T）"
        @click="isArtOnly = !isArtOnly"
      >
        <MessageSquareOff :size="15" />无字
      </button>
      <button
        v-if="!isComparing"
        class="control-btn"
        :aria-pressed="isFitWidth"
        title="切换适配窗口 / 适宽"
        @click="isFitWidth = !isFitWidth"
      >
        {{ isFitWidth ? '适宽' : '适配窗口' }}
      </button>
      <small class="tip-text">{{ isRtl ? '右开本 · 向左翻' : '左开本 · 向右翻' }}</small>
      <button
        class="control-btn"
        :disabled="busy || !current"
        :title="
          current && '编辑 ' + folioLabel(current.start, current.end) + ' · ' + current.page.name
        "
        @click="edit"
      >
        <PencilLine :size="14" />{{ frame ? '编辑此格' : '编辑此页'
        }}<span
          v-if="unit?.paired && current"
          class="item-text"
          >· P{{ current.start }}</span
        >
      </button>
      <button
        class="icon-button control-btn"
        aria-label="退出试读"
        title="退出试读（Esc）"
        @click="close()"
      >
        <X :size="16" />
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 打开书稿试读，协调单页、跨页、逐格阅读与翻页快捷键。 */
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

import { workspaceService, readerBookmark } from '@/renderer/src/store/workspace'
import type { Project, Page } from '@/shared/model'
import { bookChapters, bookLayout, defaultBinding, folioLabel } from '@/shared/book/book-spreads'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { frameAt } from '@/shared/book/reader-frames'
import { readingPanels as readerFrames } from '@/shared/panel/panel-order'
import { storyboardTechniques } from '@/shared/library/storyboard-techniques'
import PanelMap from '@/renderer/src/view/storyboard/PanelMap.vue'

import ManuscriptThumbnail from './ManuscriptThumbnail.vue'
import ReaderFrame from './ReaderFrame.vue'
import ReaderSequence from './ReaderSequence.vue'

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
const isMapVisible = ref(saved?.showMap ?? true)
const isArtOnly = ref(false)
const isNotesVisible = ref(false)
const isCompare = ref(false)
const isComparing = computed(() => mode.value === 'panels' && isCompare.value)
const isFitWidth = ref(saved?.fitWidth ?? false)
const isRtl = computed(() => (props.project.binding ?? defaultBinding).direction === 'rtl')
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
const jumpToChapter = (event: Event) => {
  const select = event.target as HTMLSelectElement
  goTo({ number: Number(select.value) })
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
    ? readerFrames(current.value.page, isRtl.value ? 'rtl' : 'ltr')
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
const changeMode = (value: typeof mode.value) => {
  if (mode.value !== 'panels') {
    pageMode = mode.value
  }
  if (value === 'panels' && !hasPanels.value) return
  mode.value = value
}
const toggleComparison = () => {
  if (mode.value !== 'panels') return
  isCompare.value = !isCompare.value
  if (viewport.value) {
    viewport.value.scrollTop = 0
  }
}
const inspectFrame = (event: MouseEvent, page: Page, start: number) => {
  const svg = (event.currentTarget as Element).querySelector('svg')
  const matrix = svg?.getScreenCTM()
  if (!matrix) return
  const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  const target = frameAt({ page, frames: readerFrames(page, isRtl.value ? 'rtl' : 'ltr'), x, y })
  if (!target) return
  folio.value = start
  frameId.value = target.id
  isCompare.value = false
  changeMode('panels')
}
const readFrame = (id: string) => {
  frameId.value = id
  if (viewport.value) {
    viewport.value.scrollTop = 0
  }
}
watch(
  hasPanels,
  (available) => {
    if (!available && mode.value === 'panels') {
      changeMode(defaultMode)
    }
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
        // 单张竖页的宽高比小于一。网格中各弹性份额之和不足一时，轨道会空出剩余空间。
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
// 保留最近查看的三个对开画面，方便立即翻回。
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
const leftStep = computed(() => (isRtl.value ? 1 : -1))
const edgeLabel = (step: number, side: string) => {
  return (step > 0 ? '下一' : '上一') + (frame.value ? '格' : '页') + '（向' + side + '）'
}

const scrollToCurrent = () => {
  const entry = current.value
  if (entry && mode.value === 'scroll') {
    viewport.value
      ?.querySelector<HTMLElement>(`[data-folio="${entry.start}"]`)
      ?.scrollIntoView({ block: 'start' })
  }
}
const goTo = ({ number, isLastFrame = false }: { number: number; isLastFrame?: boolean }) => {
  const next = Math.max(1, Math.min(layout.value.total, number))
  motion.value = (next >= folio.value ? 1 : -1) * (isRtl.value ? -1 : 1)
  folio.value = next
  if (mode.value === 'panels') {
    frameId.value = (isLastFrame ? frames.value.at(-1) : frames.value[0])?.id
  }
  if (mode.value === 'scroll') {
    scrollToCurrent()
  } else if (viewport.value) {
    viewport.value.scrollTop = 0
  }
}
const turn = (step: number) => {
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
  goTo({ number: group?.start ?? target, isLastFrame: step < 0 })
}

const readScreen = (step: number) => {
  const view = viewport.value
  if (view && (mode.value === 'scroll' || isFitWidth.value)) {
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
const trackScroll = () => {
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
watch([mode, isFitWidth], async () => {
  await nextTick()
  if (mode.value === 'scroll') {
    scrollToCurrent()
  } else if (viewport.value) {
    viewport.value.scrollTop = 0
  }
})
let lastTurnMs = -Infinity
const wheel = (event: WheelEvent) => {
  if (mode.value === 'scroll' || !viewport.value || event.ctrlKey || !event.deltaY) {
    return
  }
  const container = viewport.value
  const isDown = event.deltaY > 0
  if (
    isFitWidth.value &&
    isDown &&
    container.scrollTop + container.clientHeight < container.scrollHeight - 1
  ) {
    return
  }
  if (isFitWidth.value && !isDown && container.scrollTop > 1) {
    return
  }
  event.preventDefault()
  const now = performance.now()
  if (now - lastTurnMs >= 325) {
    turn(isDown ? 1 : -1)
    lastTurnMs = now
  }
}
const handleKey = (event: KeyboardEvent) => {
  const target = event.target
  // 试读快捷键需要在滑块和章节控件接收按键之前处理。
  if (target instanceof HTMLSelectElement) return
  if (
    target instanceof HTMLInputElement &&
    [
      'ArrowLeft',
      'ArrowRight',
      'ArrowUp',
      'ArrowDown',
      'PageUp',
      'PageDown',
      'Home',
      'End',
    ].includes(event.key)
  )
    return
  if (event.key === ' ' && target instanceof HTMLButtonElement && target.matches(':focus-visible'))
    return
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
      if (!event.repeat) {
        isArtOnly.value = !isArtOnly.value
      }
      break
    case 'g':
    case 'G':
      if (!event.repeat && (mode.value === 'panels' || hasPanels.value)) {
        changeMode(mode.value === 'panels' ? pageMode : 'panels')
      }
      break
    case 'c':
    case 'C':
      if (mode.value !== 'panels') return
      if (!event.repeat) {
        toggleComparison()
      }
      break
    case 'n':
    case 'N':
      if (mode.value !== 'panels' || !hasNotes.value) return
      if (!event.repeat) {
        isNotesVisible.value = !isMapVisible.value || !isNotesVisible.value
        isMapVisible.value = true
      }
      break
    case 'm':
    case 'M':
      if (mode.value !== 'panels') return
      if (!event.repeat) {
        isMapVisible.value = !isMapVisible.value
      }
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
      goTo({ number: 1 })
      break
    case 'End':
      goTo({ number: layout.value.total, isLastFrame: true })
      break
    default:
      return
  }
  event.preventDefault()
}
const edit = () => {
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

let hasFullscreen = false
let isDisposed = false
const leaveFullscreen = () => {
  if (hasFullscreen && document.fullscreenElement === document.documentElement) {
    hasFullscreen = false
    void document.exitFullscreen().catch(() => {
      // 离开预览时系统可能已退出全屏，阅读进度仍正常保留。
    })
  }
}
const fullscreenChanged = () => {
  if (hasFullscreen && !document.fullscreenElement) {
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
        hasFullscreen = true
        if (isDisposed) {
          leaveFullscreen()
        }
      })
      .catch(() => {
        // 系统未授予全屏时仍允许在窗口中阅读。
      })
  }
})
onBeforeUnmount(() => {
  if (current.value) {
    workspaceService.saveBookmark({
      projectId: props.project.id,
      pageId: current.value.page.id,
      frameId: frame.value?.id,
      mode: mode.value,
      fitWidth: isFitWidth.value,
      showMap: isMapVisible.value,
    })
  }
  isDisposed = true
  document.removeEventListener('fullscreenchange', fullscreenChanged)
  leaveFullscreen()
})
</script>

<style lang="less" scoped>
:where(.view--manga-reader-dialog) {
  &.manga-reader {
    position: fixed;
    inset: 0;
    width: 100%;
    max-width: none;
    height: 100%;
    max-height: none;
    padding: 12px;
    margin: 0;
    border: 0;
    background: #101114;
    color: var(--text);
  }

  &.manga-reader[open] {
    display: grid;
    gap: 10px;
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .reader-body {
    display: flex;
    gap: 12px;
    min-height: 0;
  }

  .reader-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }

  .reader-viewport {
    container-type: size;
    height: 100%;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .reader-desk {
    display: grid;
    place-items: center;
    min-height: 100%;
  }

  .reader-opening,
  .strip-leaf {
    width: min(100%, calc(100cqh * var(--aspect)));
    aspect-ratio: var(--aspect);
  }

  .reader-opening {
    position: relative;
    display: grid;
    animation: manga-reader-dialog-reader-turn var(--motion-panel) var(--ease-out);
  }

  :where(.reader-stage).is-fit-width .reader-opening,
  :where(.reader-stage).is-fit-width .strip-leaf {
    width: 100%;
  }

  .reader-leaf {
    min-width: 0;
    min-height: 0;
  }

  .reader-leaf :where(.vector-img, .lucide),
  .strip-leaf :where(.vector-img, .lucide) {
    display: block;
  }

  .reader-leaf .control-btn {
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
    background: linear-gradient(
      to right,
      transparent,
      rgb(0 0 0 / 16%) 48%,
      rgb(0 0 0 / 8%) 52%,
      transparent
    );
    transform: translateX(-50%);
    pointer-events: none;
  }

  .reader-strip {
    display: grid;
    gap: 6px;
    justify-items: center;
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
    background: transparent;
    color: var(--text-muted);
  }

  .reader-edge :where(.vector-img, .lucide) {
    padding: 3px;
    border-radius: 4px;
    background: var(--surface);
    opacity: 0;
    transition: opacity var(--motion-panel);
  }

  .reader-edge:hover,
  .reader-edge:focus-visible {
    background: rgb(24 25 29 / 15%);
    color: var(--text);

    :where(.vector-img, .lucide) {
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
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 8px;
    justify-self: center;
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
    max-width: 124px;
    padding: 6px;
    margin: 0;
    border-radius: 6px;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 18px;
    white-space: nowrap;

    &:hover,
    &:focus-within {
      background: var(--surface-raised);
      color: var(--text);
    }

    .jump-icon {
      flex-shrink: 0;
    }

    .item-text {
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .choice-input {
      position: absolute;
      inset: 0;
      width: 100%;
      min-width: 0;
      height: 100%;
      opacity: 0;
      cursor: pointer;
    }
  }

  @media (width < 1220px) {
    .chapter-jump .item-text {
      display: none;
    }
  }

  .reader-controls .result-text {
    font-variant-numeric: tabular-nums;
  }

  .reader-controls .tip-text {
    color: var(--text-muted);
  }

  .reader-controls .field-input {
    width: clamp(70px, 12vw, 180px);
    padding: 0;
    accent-color: var(--accent);
  }

  &.manga-reader:focus-visible {
    outline: none;
  }

  &.manga-reader :focus-visible {
    outline: 1px solid var(--board-selection);
    outline-offset: -2px;
  }

  .reader-order {
    display: grid;
    gap: 10px;
    grid-template-rows: auto minmax(0, 1fr) auto;
    align-self: center;
    width: clamp(172px, 18vw, 280px);
    height: min(100%, 30vw, 520px);
    padding: 12px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text-muted);

    &.is-annotated {
      width: clamp(215px, 20vw, 290px);
      height: min(100%, calc(30vw + 150px), 650px);
    }

    .section-heading-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-variant-numeric: tabular-nums;
    }

    .emphasis-text {
      color: var(--text);
    }

    .desc-text {
      margin: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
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

    .control-btn {
      flex: none;
      min-height: 24px;
      padding: 3px 6px;
      border: 0;
      background: transparent;
      font-size: 12px;
      color: var(--text-muted);
    }

    .control-btn:hover,
    .control-btn[aria-expanded='true'] {
      background: #ffffff0c;
      color: var(--text);
    }
  }

  .frame-notes {
    max-height: min(25vh, 180px);
    padding-top: 9px;
    margin-top: 9px;
    overflow: auto;
    border-top: 1px solid var(--line);
    font-size: 13px;
    color: var(--text);
    line-height: 1.65;
    white-space: pre-wrap;
    overflow-wrap: anywhere;

    .item-text {
      display: block;
      margin-bottom: 4px;
      font-size: 12px;
      color: var(--text-muted);
    }
  }

  @media (width < 1290px) {
    .reader-controls .tip-text {
      display: none;
    }
  }

  @media (width < 1140px) {
    .reader-controls {
      gap: 5px;
      padding-inline: 8px;
    }

    .reader-controls .field-input {
      width: clamp(66px, 9vw, 98px);
    }

    .reader-controls > .control-btn:not(.icon-button) {
      padding-inline: 7px;
    }
  }

  @media (width < 1000px) {
    .reader-controls .segmented .control-btn > :where(.vector-img, .lucide) {
      display: none;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .reader-opening {
      animation: none;
    }
  }
}

@keyframes manga-reader-dialog-reader-turn {
  from {
    opacity: 0.35;
    transform: translateX(var(--turn-offset));
  }

  to {
    opacity: 1;
    transform: translateX(0);
  }
}
</style>
