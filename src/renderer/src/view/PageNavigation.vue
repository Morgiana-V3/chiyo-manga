<template>
  <nav
    v-if="nav.current || canvas"
    class="view--page-navigation page-navigation"
    aria-label="书稿翻页"
    :class="{ 'is-rtl': nav.rtl }"
  >
    <button
      type="button"
      class="ghost control-btn"
      aria-label="上一张原稿"
      :disabled="blocked || !nav.previous"
      data-tooltip="上一张原稿"
      data-shortcut="PageUp"
      @click="choose({ row: nav.previous })"
    >
      <component
        :is="nav.rtl ? ChevronRight : ChevronLeft"
        :size="15"
      />
    </button>
    <button
      ref="trigger"
      type="button"
      class="ghost control-btn"
      aria-label="选择书稿页"
      aria-haspopup="listbox"
      :aria-expanded="!!menu"
      :disabled="blocked"
      :title="nav.current?.page.name ?? '选择页面画布'"
      @keydown.down.prevent.stop="openWithKeyboard"
      @click="toggleMenu"
    >
      <span class="item-text"
        >{{ nav.current?.label ?? '书稿'
        }}{{ nav.current && !nav.current.official && nav.current.start ? ' · 备选' : '' }}</span
      >
      <small class="tip-text">/ {{ nav.total }}</small
      ><ChevronDown :size="13" />
    </button>
    <button
      type="button"
      class="ghost control-btn"
      aria-label="下一张原稿"
      :disabled="blocked || !nav.next"
      data-tooltip="下一张原稿"
      data-shortcut="PageDown"
      @click="choose({ row: nav.next })"
    >
      <component
        :is="nav.rtl ? ChevronLeft : ChevronRight"
        :size="15"
      />
    </button>
    <Popover
      v-if="menu"
      v-bind="menu"
      label="切换书稿页"
      is-compact
      @close="dismiss"
    >
      <div
        class="view--page-navigation page-picker"
        @wheel.stop
      >
        <label class="field-label"
          ><Search :size="15" />
          <input
            ref="search"
            v-model="query"
            class="field-input"
            type="search"
            aria-autocomplete="list"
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
            class="control-btn"
            role="option"
            type="button"
            tabindex="-1"
            :aria-selected="index === active"
            :aria-current="row.page.id === pageId ? 'page' : undefined"
            :disabled="!canvas && workspaceService.getPagePlacement(row.page.id)?.locked"
            @pointerdown.prevent
            @click="choose({ row, isExplicit: true })"
          >
            <span class="thumb item-text"
              ><ManuscriptThumbnail
                :page="row.page"
                :assets="project.assets"
            /></span>
            <span class="info item-text">
              <span class="item-text"
                ><strong class="emphasis-text">{{ row.label }}</strong
                >{{ row.page.name }}</span
              >
              <small class="tip-text">
                <template v-if="!row.official && row.start">备选 · </template>
                <template v-if="row.page.id === pageId">{{
                  canvas ? '当前画布' : '正在编辑'
                }}</template>
                <template v-else-if="!workspaceService.getPagePlacement(row.page.id)"
                  ><Plus :size="12" />放到画布并编辑</template
                >
                <template v-else-if="workspaceService.getPagePlacement(row.page.id)?.locked"
                  ><LockKeyhole :size="12" />已锁定 ·
                  {{ workspaceService.getPagePlacement(row.page.id)?.name }}</template
                >
                <template v-else>{{
                  workspaceService.getPagePlacement(row.page.id)?.name
                }}</template>
              </small>
            </span>
          </button>
          <p
            v-if="!filtered.length"
            class="desc-text"
            role="status"
          >
            没有找到相符的页面
          </p>
        </div>
      </div>
    </Popover>
  </nav>
</template>

<script lang="ts" setup>
/** 按书稿读向翻页，支持键盘或搜索直接定位到正稿和备选所在的画布。 */
import { computed, nextTick, onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronDown, LockKeyhole, Plus, Search } from 'lucide-vue-next'

import type { Project } from '@/shared/model'
import Popover from '@/renderer/src/component/Popover.vue'
import { composition } from '@/renderer/src/store/composition-context'
import {
  bookNavigation,
  matchPage,
  type NavigationRow,
} from '@/renderer/src/service/book-navigation'
import { editorFeedback, state } from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'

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
const isAdding = ref(false)
const blocked = computed(
  () =>
    isAdding.value ||
    !!state.value?.busy ||
    composition.transforming ||
    composition.activeGesture ||
    composition.pickingBreakoutTargets,
)
const filtered = computed(() =>
  nav.value.rows.filter((row) => (!props.canvas || row.official) && matchPage(row, query.value)),
)
const reveal = (index: number) => {
  active.value = Math.min(Math.max(0, index), Math.max(0, filtered.value.length - 1))
  void nextTick(() => list.value?.children[active.value]?.scrollIntoView({ block: 'nearest' }))
}
const close = ({ isFocusRequested = false }: { isFocusRequested?: boolean } = {}) => {
  menu.value = undefined
  if (isFocusRequested && props.canvas) {
    trigger.value?.focus({ preventScroll: true })
  } else if (isFocusRequested) {
    document.querySelector<HTMLElement>('.board-composition-editor')?.focus({ preventScroll: true })
  }
}
const dismiss = () => {
  close({ isFocusRequested: document.activeElement === document.body })
}
const open = (row?: NavigationRow) => {
  const anchor = trigger.value?.getBoundingClientRect()
  if (!anchor || blocked.value) return
  query.value = ''
  menu.value = { x: anchor.left + anchor.width / 2 - 140, y: anchor.bottom }
  reveal(filtered.value.findIndex((choice) => choice.page.id === (row?.page.id ?? props.pageId)))
  void nextTick(() => search.value?.focus({ preventScroll: true }))
}
const choose = async ({
  row,
  isExplicit = false,
}: { row?: NavigationRow; isExplicit?: boolean } = {}) => {
  if (!row || blocked.value) return
  if (row.page.id === props.pageId) {
    close({ isFocusRequested: true })
    return
  }
  const target = workspaceService.getPagePlacement(row.page.id)
  if (!target && !isExplicit) {
    open(row)
    return
  }
  if (props.canvas && target) {
    close()
    if (target.home) {
      workspaceService.openBoardTab(target.boardId)
    } else {
      workspaceService.locateAnnotationCard(target.itemId)
    }
    return
  }
  if (target?.locked) {
    editorFeedback.notify('「' + row.page.name + '」已锁定，可在「' + target.name + '」中解锁')
    return
  }
  close({ isFocusRequested: true })
  isAdding.value = true
  try {
    await workspaceService.locateComposition({ pageId: row.page.id })
  } finally {
    isAdding.value = false
  }
}
const searchKeys = (event: KeyboardEvent) => {
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'PageDown' || event.key === 'PageUp') {
    const size = Math.max(
      1,
      Math.floor(
        (list.value?.clientHeight ?? 1) / (list.value?.firstElementChild?.clientHeight || 1),
      ),
    )
    reveal(active.value + (event.key === 'PageDown' ? 1 : -1) * size)
  } else if (event.key === 'Home' && (!query.value || event.ctrlKey)) {
    reveal(0)
  } else if (event.key === 'End' && (!query.value || event.ctrlKey)) {
    reveal(filtered.value.length - 1)
  } else if (event.key === 'ArrowDown') {
    reveal(active.value + 1)
  } else if (event.key === 'ArrowUp') {
    reveal(active.value - 1)
  } else if (event.key === 'Enter') {
    void choose({ row: filtered.value[active.value], isExplicit: true })
  } else if (event.key === 'Tab') {
    close({ isFocusRequested: true })
  } else {
    return
  }
  event.preventDefault()
}
const turn = (event: KeyboardEvent) => {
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
  if (!event.repeat) {
    void choose({ row: event.key === 'PageDown' ? nav.value.next : nav.value.previous })
  }
}
watch(
  () => props.pageId,
  () => close(),
)
watch(
  () => filtered.value.length,
  () => {
    if (active.value >= filtered.value.length) {
      reveal(0)
    }
  },
)
onMounted(() => window.addEventListener('keydown', turn))
onUnmounted(() => window.removeEventListener('keydown', turn))

const openWithKeyboard = () => {
  if (!menu.value) {
    open()
  }
}

const toggleMenu = () => {
  if (menu.value) return close({ isFocusRequested: true })
  open()
}
</script>

<style lang="less" scoped>
:where(.view--page-navigation) {
  &.page-navigation {
    display: flex;
    align-items: center;
    gap: 1px;
    margin-inline: 8px;
    font-variant-numeric: tabular-nums;
  }

  &.page-navigation.is-rtl {
    flex-direction: row-reverse;
  }

  &.page-navigation .control-btn {
    gap: 4px;
    min-height: 26px;
    padding: 0 5px;
    border: 0;
    font-size: 12px;
    color: var(--text-muted);
  }

  &.page-navigation .item-text {
    color: var(--text);
  }

  &.page-navigation .tip-text {
    font-size: inherit;
  }

  &.page-picker {
    display: flex;
    flex-direction: column;
    gap: 9px;
    max-height: min(336px, 60vh);
  }

  &.page-picker .field-label {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 3px;
    padding-left: 10px;
    margin: 0;
    border-radius: 6px;
    background: var(--surface-sunken);
    color: var(--text-muted);
  }

  &.page-picker .field-input {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    font-size: 12px;
  }

  .pages {
    overflow: auto;
    overscroll-behavior: contain;
  }

  .pages .control-btn {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 10px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    background: transparent;
    font-size: 12px;
    text-align: left;
  }

  &.page-navigation .control-btn:enabled:hover,
  &.page-navigation .control-btn[aria-expanded='true'] {
    background: var(--surface-raised);
    color: var(--text);
  }

  .pages .control-btn:enabled:hover {
    background: #ffffff09;
  }

  .pages .control-btn[aria-selected='true'] {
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

  .info > .item-text,
  .info .tip-text {
    display: block;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .info .emphasis-text {
    margin-right: 6px;
    font-size: 12px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
  }

  .info .tip-text {
    margin-top: 4px;
    font-size: 11px;
    color: var(--text-muted);
  }

  .info :where(.vector-img, .lucide) {
    vertical-align: -2px;
    margin-right: 3px;
  }

  .pages .desc-text {
    margin: 18px auto;
    color: var(--text-muted);
    text-align: center;
  }

  @media (width <= 620px) {
    &.page-navigation {
      margin-inline: 2px;
    }

    &.page-navigation .control-btn {
      padding-inline: 4px;
    }

    &.page-navigation .item-text {
      max-width: 40px;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    &.page-navigation .tip-text {
      display: none;
    }
  }
}
</style>
