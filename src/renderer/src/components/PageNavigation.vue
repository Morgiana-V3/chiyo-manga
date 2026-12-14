<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronDown, LockKeyhole, Plus, Search } from 'lucide-vue-next'
import type { Project } from '../../../shared/model'
import BoardPopover from '../board/BoardPopover.vue'
import { composition } from '../board/composition-context'
import { bookNavigation, matchPage, type NavigationRow } from '../board/book-navigation'
import { notice, state } from '../editor'
import { locateComposition, locateAnnotationCard, openBoardTab, pagePlacement } from '../session'
import ManuscriptThumbnail from './ManuscriptThumbnail.vue'

const props = defineProps<{ project: Project; pageId: string; canvas?: boolean }>()
const nav = computed(() => bookNavigation(props.project, props.pageId))
const trigger = ref<HTMLButtonElement>()
const search = ref<HTMLInputElement>()
const list = ref<HTMLElement>()
const menu = ref<{ x: number; y: number }>()
const query = ref('')
const active = ref(0)
const id = 'pages-' + useId()
const adding = ref(false)
const blocked = computed(
  () =>
    adding.value ||
    !!state.value?.busy ||
    composition.transforming ||
    !!composition.templatePreview ||
    composition.activeGesture ||
    composition.pickingBreakoutTargets,
)
const filtered = computed(() =>
  nav.value.rows.filter((row) => (!props.canvas || row.official) && matchPage(row, query.value)),
)
function reveal(index: number) {
  active.value = Math.min(Math.max(0, index), Math.max(0, filtered.value.length - 1))
  void nextTick(() => list.value?.children[active.value]?.scrollIntoView({ block: 'nearest' }))
}
function close(focus = false) {
  menu.value = undefined
  if (focus && props.canvas) trigger.value?.focus({ preventScroll: true })
  else if (focus)
    document.querySelector<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
}
function dismiss() {
  close(document.activeElement === document.body)
}
function open(row?: NavigationRow) {
  const anchor = trigger.value?.getBoundingClientRect()
  if (!anchor || blocked.value) return
  query.value = ''
  menu.value = { x: anchor.left + anchor.width / 2 - 140, y: anchor.bottom }
  reveal(nav.value.rows.findIndex((choice) => choice.page.id === (row?.page.id ?? props.pageId)))
  void nextTick(() => search.value?.focus({ preventScroll: true }))
}
async function choose(row?: NavigationRow, explicit = false) {
  if (!row || blocked.value) return
  if (row.page.id === props.pageId) {
    close(true)
    return
  }
  const target = pagePlacement(row.page.id)
  if (!target && !explicit) {
    open(row)
    return
  }
  if (props.canvas && target) {
    close()
    if (target.home) openBoardTab(target.boardId)
    else locateAnnotationCard(target.itemId)
    return
  }
  if (target?.locked) {
    notice.value = '「' + row.page.name + '」已锁定，可在「' + target.name + '」中解锁'
    return
  }
  close(true)
  adding.value = true
  try {
    await locateComposition(row.page.id)
  } finally {
    adding.value = false
  }
}
function searchKeys(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'ArrowDown') reveal(active.value + 1)
  else if (event.key === 'ArrowUp') reveal(active.value - 1)
  else if (event.key === 'Enter') void choose(filtered.value[active.value], true)
  else if (event.key === 'Tab') close(true)
  else return
  event.preventDefault()
}
function turn(event: KeyboardEvent) {
  if (
    !['PageDown', 'PageUp'].includes(event.key) ||
    blocked.value ||
    menu.value ||
    event.ctrlKey ||
    event.metaKey ||
    event.altKey ||
    event.shiftKey ||
    event.defaultPrevented ||
    event.isComposing ||
    document.querySelector('dialog[open]')
  )
    return
  const target = event.target
  if (
    !(target instanceof HTMLElement) ||
    target.isContentEditable ||
    target.closest('input,textarea,select,[role=combobox]') ||
    (target !== document.body &&
      !target.closest('.board-stage,.composition-controls,.page-navigation'))
  )
    return
  event.preventDefault()
  if (!event.repeat) void choose(event.key === 'PageDown' ? nav.value.next : nav.value.previous)
}
watch(
  () => props.pageId,
  () => close(),
)
watch(
  () => filtered.value.length,
  () => {
    if (active.value >= filtered.value.length) reveal(0)
  },
)
onMounted(() => window.addEventListener('keydown', turn))
onUnmounted(() => window.removeEventListener('keydown', turn))
</script>
<template>
  <nav
    v-if="nav.current || canvas"
    class="page-navigation"
    aria-label="书稿翻页"
    :class="{ rtl: nav.rtl }"
  >
    <button
      type="button"
      class="ghost"
      aria-label="上一张原稿"
      :disabled="blocked || !nav.previous"
      data-tooltip="上一张原稿"
      data-shortcut="PageUp"
      @click="choose(nav.previous)"
    >
      <component
        :is="nav.rtl ? ChevronRight : ChevronLeft"
        :size="15"
      />
    </button>
    <button
      ref="trigger"
      type="button"
      class="ghost"
      aria-label="选择书稿页"
      aria-haspopup="listbox"
      :aria-expanded="!!menu"
      :disabled="blocked"
      :title="nav.current?.page.name ?? '选择页面画布'"
      @click="menu ? close(true) : open()"
    >
      <span
        >{{ nav.current?.label ?? '书稿'
        }}{{ nav.current && !nav.current.official && nav.current.start ? ' · 备选' : '' }}</span
      >
      <small>/ {{ nav.total }}</small
      ><ChevronDown :size="13" />
    </button>
    <button
      type="button"
      class="ghost"
      aria-label="下一张原稿"
      :disabled="blocked || !nav.next"
      data-tooltip="下一张原稿"
      data-shortcut="PageDown"
      @click="choose(nav.next)"
    >
      <component
        :is="nav.rtl ? ChevronLeft : ChevronRight"
        :size="15"
      />
    </button>
    <BoardPopover
      v-if="menu"
      v-bind="menu"
      label="切换书稿页"
      @close="dismiss"
    >
      <div
        class="page-picker"
        @wheel.stop
      >
        <label
          ><Search :size="15" />
          <input
            ref="search"
            v-model="query"
            role="combobox"
            :aria-controls="id"
            aria-expanded="true"
            aria-label="搜索书稿页"
            :aria-activedescendant="filtered.length ? id + '-' + active : undefined"
            placeholder="输入页码或页名"
            @input="reveal(0)"
            @keydown="searchKeys"
          />
        </label>
        <div
          :id="id"
          ref="list"
          role="listbox"
          aria-label="书稿页"
          class="pages"
        >
          <button
            v-for="(row, index) in filtered"
            :id="id + '-' + index"
            :key="row.page.id"
            role="option"
            type="button"
            tabindex="-1"
            :aria-selected="index === active"
            :aria-current="row.page.id === pageId ? 'page' : undefined"
            :disabled="!canvas && pagePlacement(row.page.id)?.locked"
            @pointerdown.prevent
            @click="choose(row, true)"
          >
            <span class="thumb"
              ><ManuscriptThumbnail
                :page="row.page"
                :assets="project.assets"
            /></span>
            <span class="info">
              <span
                ><strong>{{ row.label }}</strong
                >{{ row.page.name }}</span
              >
              <small>
                <template v-if="!row.official && row.start">备选 · </template>
                <template v-if="row.page.id === pageId">{{
                  canvas ? '当前画布' : '正在编辑'
                }}</template>
                <template v-else-if="!pagePlacement(row.page.id)"
                  ><Plus :size="12" />放到画布并编辑</template
                >
                <template v-else-if="pagePlacement(row.page.id)?.locked"
                  ><LockKeyhole :size="12" />已锁定 ·
                  {{ pagePlacement(row.page.id)?.name }}</template
                >
                <template v-else>{{ pagePlacement(row.page.id)?.name }}</template>
              </small>
            </span>
          </button>
          <p v-if="!filtered.length">没有找到相符的页面</p>
        </div>
      </div>
    </BoardPopover>
  </nav>
</template>
<style lang="less" scoped>
.page-navigation {
  display: flex;
  align-items: center;
  gap: 1px;
  margin-inline: 8px;
  font-variant-numeric: tabular-nums;
}

.page-navigation.rtl {
  flex-direction: row-reverse;
}

.page-navigation button {
  min-height: 26px;
  padding: 0 5px;
  gap: 4px;
  border: 0;
  color: var(--text-muted);
  font-size: 12px;
}

.page-navigation span {
  color: var(--text);
}

.page-navigation small {
  font-size: inherit;
}

.page-picker {
  display: flex;
  flex-direction: column;
  gap: 9px;
  max-height: min(336px, 60vh);
  margin: -4px;
}

.page-picker label {
  display: flex;
  flex-direction: row;
  align-items: center;
  padding-left: 10px;
  margin: 0;
  background: var(--surface-sunken);
  color: var(--text-muted);
  border-radius: 6px;
  gap: 3px;
}

.page-picker input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: 0;
  font-size: 12px;
}

.pages {
  overflow: auto;
  overscroll-behavior: contain;
}

.pages button {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  text-align: left;
  gap: 10px;
  padding: 6px 8px;
  width: 100%;
  border: 0;
  background: transparent;
  font-size: 12px;
}

.page-navigation button:enabled:hover,
.page-navigation button[aria-expanded='true'] {
  background: var(--surface-raised);
  color: var(--text);
}

.pages button:enabled:hover {
  background: #ffffff09;
}

.pages button[aria-selected='true'] {
  background: #ffffff13;
}

.thumb {
  flex: none;
  width: 46px;
  height: 48px;
}

.info {
  flex: 1;
  min-width: 0;
}

.info > span,
.info small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.info strong {
  margin-right: 6px;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.info small {
  margin-top: 4px;
  color: var(--text-muted);
  font-size: 11px;
}

.info svg {
  vertical-align: -2px;
  margin-right: 3px;
}

.pages p {
  margin: 18px auto;
  color: var(--text-muted);
  text-align: center;
}
</style>
