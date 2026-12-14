<script lang="ts">
import type { Component } from 'vue'

export interface PickerItem {
  id: string
  name: string
  detail?: string
  keywords?: string
  thumbnail?: string
  selected?: boolean
  disabled?: boolean
}
export interface PickerGroup {
  label: string
  icon: Component
  items: PickerItem[]
  empty?: string
}
</script>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue'
import { Check, ChevronLeft, ChevronRight, Search } from 'lucide-vue-next'
import { fuzzySearch } from '../board/agent-segments'

const props = defineProps<{
  label: string
  groups: PickerGroup[]
  flat?: boolean
  inlineQuery?: string
  buttonAnchor?: HTMLElement
  anchor?: Range
}>()
const emit = defineEmits<{
  choose: [item: PickerItem, group: string]
  close: [restoreFocus?: boolean]
}>()
const popup = ref<HTMLElement>()
const submenu = ref<HTMLElement>()
const field = ref<HTMLInputElement>()
const search = ref('')
const query = computed(() => (props.inlineQuery ?? search.value).trim())
const active = ref(0)
const subIndex = ref(0)
const openLabel = ref('')
const inSub = ref(false)
const opensLeft = ref(false)
const group = computed(() => props.groups.find((g) => g.label === openLabel.value))
const grouped = computed(() => !props.flat && !query.value)
const results = computed(() =>
  !grouped.value
    ? props.groups.flatMap((g) =>
        g.items
          .filter((i) =>
            fuzzySearch(query.value, i.name, i.detail ?? '', i.keywords ?? '', g.label),
          )
          .map((item) => ({ item, group: g })),
      )
    : [],
)
const uid = useId()
const rowId = (sub: boolean, n: number) => uid + (sub ? '-sub-' : '-row-') + n
const activeId = computed(() => {
  if (inSub.value)
    return group.value?.items[subIndex.value] ? rowId(true, subIndex.value) : undefined
  return (grouped.value ? props.groups : results.value)[active.value]
    ? rowId(false, active.value)
    : undefined
})
let observer: ResizeObserver | undefined
let hoverTimer: ReturnType<typeof setTimeout> | undefined

function position() {
  const menu = popup.value
  const card = menu?.closest('.agent-composer')
  if (!menu || !card) return
  const bounds = card.getBoundingClientRect()
  const caret = props.anchor?.getBoundingClientRect()
  const anchor = caret?.height ? caret : (props.buttonAnchor?.getBoundingClientRect() ?? bounds)
  const left = Math.max(
    8,
    Math.min(anchor.left - (caret ? 0 : 6), innerWidth - menu.offsetWidth - 8),
  )
  const top = Math.max(
    8,
    Math.min(anchor.top - menu.offsetHeight - 7, innerHeight - menu.offsetHeight - 8),
  )
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'
  menu.style.setProperty(
    '--picker-arrow',
    Math.max(12, Math.min(menu.offsetWidth - 12, anchor.left + anchor.width / 2 - left)) + 'px',
  )
  opensLeft.value = left + menu.offsetWidth + 260 > innerWidth - 8
  const sub = submenu.value
  if (!sub) return
  const row = menu.querySelector('button[aria-expanded="true"]')?.getBoundingClientRect()
  sub.style.top =
    Math.max(
      8 - top,
      Math.min((row?.top ?? top) - top - 4, innerHeight - top - sub.offsetHeight - 8),
    ) + 'px'
}

function closeSub() {
  clearTimeout(hoverTimer)
  openLabel.value = ''
  inSub.value = false
  subIndex.value = 0
}

function openGroup(index: number, enter: boolean) {
  const next = props.groups[index]
  if (!next) return
  clearTimeout(hoverTimer)
  if (openLabel.value !== next.label) subIndex.value = 0
  active.value = index
  openLabel.value = next.label
  inSub.value = enter
  void nextTick(position)
}

function hoverGroup(index: number) {
  clearTimeout(hoverTimer)
  if (group.value && group.value !== props.groups[index]) {
    hoverTimer = setTimeout(() => openGroup(index, false), 100)
  } else {
    openGroup(index, false)
  }
}

function enterSub() {
  clearTimeout(hoverTimer)
  inSub.value = true
}

function choose(item?: PickerItem, label?: string) {
  if (item && !item.disabled && label) emit('choose', item, label)
}

function leavePicker(event: FocusEvent) {
  if (
    props.flat &&
    event.relatedTarget instanceof Node &&
    !popup.value?.contains(event.relatedTarget)
  )
    emit('close', false)
}

function handleKey(event: KeyboardEvent): boolean {
  if (event.isComposing || event.keyCode === 229) return false
  if (props.flat && event.key !== 'Escape' && event.target !== field.value) return false
  if (event.key === 'Tab') {
    if (props.flat) return false
    emit('close')
    return false
  }
  if (event.shiftKey) return false
  const count = inSub.value
    ? (group.value?.items.length ?? 0)
    : (grouped.value ? props.groups : results.value).length
  const cursor = inSub.value ? subIndex : active
  if (event.key === 'Escape') {
    if (group.value) closeSub()
    else emit('close')
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    clearTimeout(hoverTimer)
    if (!inSub.value) closeSub()
    if (count) cursor.value = (cursor.value + (event.key === 'ArrowUp' ? -1 : 1) + count) % count
    void nextTick(
      () =>
        activeId.value &&
        document.getElementById(activeId.value)?.scrollIntoView({ block: 'nearest' }),
    )
  } else if (event.key === 'Enter') {
    if (inSub.value) choose(group.value?.items[subIndex.value], group.value?.label)
    else if (!grouped.value)
      choose(results.value[active.value]?.item, results.value[active.value]?.group.label)
    else openGroup(active.value, true)
  } else if (grouped.value && event.key === (opensLeft.value ? 'ArrowLeft' : 'ArrowRight')) {
    openGroup(active.value, true)
  } else if (group.value && event.key === (opensLeft.value ? 'ArrowRight' : 'ArrowLeft')) {
    closeSub()
  } else {
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  return true
}

watch(query, () => {
  active.value = 0
  closeSub()
})
watch([() => props.anchor, group, results], () => void nextTick(position))
onMounted(() => {
  const menu = popup.value!
  menu.showPopover()
  position()
  field.value?.focus({ preventScroll: true })
  observer = new ResizeObserver(position)
  observer.observe(menu)
  observer.observe(menu.closest('.agent-composer')!)
  window.addEventListener('resize', position)
  window.addEventListener('scroll', position, true)
})
onBeforeUnmount(() => {
  clearTimeout(hoverTimer)
  observer?.disconnect()
  window.removeEventListener('resize', position)
  window.removeEventListener('scroll', position, true)
})
const listId = computed(() => (group.value ? uid + ' ' + uid + '-sub' : uid))
defineExpose({ handleKey, activeId, listId })
</script>

<template>
  <div
    ref="popup"
    class="agent-picker ai-mention-popover"
    :class="{
      'is-cascade': inlineQuery !== undefined && !query,
      'ai-toolbar-picker': inlineQuery === undefined,
    }"
    data-side="bottom"
    popover="manual"
    :aria-label="label"
    @keydown="handleKey"
    @focusout="leavePicker"
  >
    <strong
      v-if="inlineQuery !== undefined"
      class="ai-mention-title"
      >{{ label === '搜索技能' ? '使用技能' : '输入 @ 引用' }}</strong
    >
    <div
      v-else
      class="ai-reference-search"
    >
      <Search
        :size="14"
        aria-hidden="true"
      />
      <input
        ref="field"
        v-model="search"
        type="search"
        role="combobox"
        aria-expanded="true"
        :aria-label="label"
        :placeholder="label"
        :aria-controls="listId"
        :aria-activedescendant="activeId"
      />
    </div>
    <div
      :id="uid"
      class="picker-list ai-reference-options ai-mention-list"
      role="listbox"
      :aria-label="label"
    >
      <template v-if="grouped">
        <button
          v-for="(g, i) in groups"
          :id="rowId(false, i)"
          :key="g.label"
          type="button"
          class="ai-reference-row"
          role="option"
          tabindex="-1"
          :aria-selected="active === i"
          :aria-expanded="openLabel === g.label"
          @pointerenter="hoverGroup(i)"
          @pointerdown.prevent
          @click="openGroup(i, true)"
        >
          <span class="ai-mention-icon ai-mention-group-icon"
            ><component
              :is="g.icon"
              :size="15"
          /></span>
          <span class="ai-mention-name">{{ g.label }}</span
          ><small class="ai-reference-count">{{ g.items.length }}</small
          ><component
            :is="opensLeft ? ChevronLeft : ChevronRight"
            class="ai-reference-chevron"
            :size="12"
          />
        </button>
      </template>
      <template v-else>
        <button
          v-for="({ item, group: g }, i) in results"
          :id="rowId(false, i)"
          :key="g.label + item.id"
          type="button"
          class="ai-reference-row"
          role="option"
          tabindex="-1"
          :disabled="item.disabled"
          :data-active="active === i"
          :aria-selected="flat ? !!item.selected : active === i"
          :title="item.detail || item.name"
          @pointerenter="active = i"
          @pointerdown.prevent
          @click="choose(item, g.label)"
        >
          <img
            v-if="item.thumbnail"
            :src="item.thumbnail"
            alt=""
            loading="lazy"
          /><component
            :is="g.icon"
            v-else
            :size="15"
          />
          <span class="ai-reference-label"
            ><strong>{{ item.name }}</strong
            ><small v-if="!flat || item.detail">{{ flat ? item.detail : g.label }}</small></span
          ><Check
            v-if="item.selected"
            :size="13"
          />
        </button>
        <p
          v-if="!results.length"
          class="ai-reference-empty"
        >
          没有匹配的条目
        </p>
      </template>
    </div>
    <slot />
    <Transition name="ai-submenu">
      <div
        v-if="group"
        :key="group.label"
        ref="submenu"
        class="picker-submenu ai-mention-submenu"
        :data-side="opensLeft ? 'left' : 'right'"
        :class="{ 'opens-left': opensLeft }"
        @pointerenter="enterSub"
      >
        <div
          :id="uid + '-sub'"
          class="picker-list ai-reference-options ai-mention-list"
          role="listbox"
          :aria-label="group.label"
        >
          <button
            v-for="(item, i) in group.items"
            :id="rowId(true, i)"
            :key="item.id"
            type="button"
            class="ai-reference-row"
            role="option"
            tabindex="-1"
            :aria-selected="inSub && subIndex === i"
            :disabled="item.disabled"
            :title="item.detail || item.name"
            @pointerenter="subIndex = i"
            @pointerdown.prevent
            @click="choose(item, group.label)"
          >
            <img
              v-if="item.thumbnail"
              :src="item.thumbnail"
              alt=""
              loading="lazy"
            />
            <span
              v-else
              class="ai-mention-icon"
              ><component
                :is="group.icon"
                :size="14"
            /></span>
            <span class="ai-reference-label"
              ><strong>{{ item.name }}</strong
              ><small v-if="item.detail">{{ item.detail }}</small></span
            ><Check
              v-if="item.selected"
              :size="14"
            />
          </button>
          <p
            v-if="!group.items.length"
            class="ai-reference-empty"
          >
            {{ group.empty || '暂无条目' }}
          </p>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped lang="less">
.ai-reference-empty {
  margin: 0;
  padding: 5px 6px;
  color: var(--text-muted);
  font-size: 12px;
}

.ai-reference-search {
  display: flex;
  align-items: center;
  gap: 5px;
  min-height: 29px;
  margin-bottom: 4px;
  padding: 0 7px;
  border-radius: 6px;
  background: var(--surface);
  color: var(--text-muted);
}

.ai-reference-search input {
  flex: 1;
  min-width: 0;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  outline: 0;
}

.ai-reference-options {
  min-height: 0;
  overflow-y: auto;
}

.ai-reference-row {
  justify-content: flex-start;
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 34px;
  padding: 4px 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.ai-reference-row[aria-selected='true'] {
  background: var(--accent-soft);
  color: var(--accent);
}

.ai-reference-row img {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 4px;
  object-fit: cover;
}

.ai-reference-label {
  display: grid;
  flex: 1;
  min-width: 0;
}

.ai-reference-label small,
.ai-reference-count {
  color: var(--text-muted);
  font-size: 10.5px;
}

.ai-mention-popover {
  position: fixed;
  z-index: 38;
  box-sizing: border-box;
  width: min(264px, calc(100vw - 16px));
  padding: 5px;
  overflow: visible;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-raised);
  color: var(--text);
  box-shadow: var(--popover-shadow);
  pointer-events: auto;
}

.ai-mention-popover.is-cascade {
  width: min(236px, calc(100vw - 16px));
}

.ai-mention-popover::before {
  content: '';
  position: absolute;
  left: var(--picker-arrow, 20px);
  width: 9px;
  height: 9px;
  margin-left: -4.5px;
  border: 1px solid var(--line);
  background: var(--surface-raised);
  transform: rotate(45deg);
  pointer-events: none;
}

.ai-mention-popover[data-side='top']::before {
  top: -5.5px;
  border-right-color: transparent;
  border-bottom-color: transparent;
}

.ai-mention-popover[data-side='bottom']::before {
  bottom: -5.5px;
  border-top-color: transparent;
  border-left-color: transparent;
}

.ai-mention-title {
  display: block;
  padding: 6px 8px 4px;
  color: var(--text-muted);
  font-size: 11px;
  font-weight: 500;
  letter-spacing: 0.02em;
}

.ai-mention-list {
  position: relative;
  z-index: 1;
  display: grid;
  gap: 1px;
  max-height: var(--picker-max, 234px);
  overscroll-behavior: contain;
}

.ai-mention-popover .ai-reference-row {
  gap: 9px;
  min-height: 35px;
  padding: 5px 8px;
  border-radius: 8px;
  font-size: 12.5px;
  line-height: 1.35;
  transition: background-color var(--motion-fast) var(--ease-out);
}

.ai-mention-popover .ai-reference-row[aria-selected='true'],
.ai-mention-popover .ai-reference-row[data-active='true'] {
  background: var(--control-hover);
  color: var(--text);
}

.ai-mention-popover .ai-reference-row img {
  border-radius: 6px;
}

.ai-mention-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  border-radius: 6px;
  background: var(--surface-raised);
  color: var(--text-muted);
}

.ai-mention-group-icon {
  background: transparent;
  color: var(--text);
}

.ai-mention-name {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
}

.ai-reference-count {
  flex: none;
  font-variant-numeric: tabular-nums;
}

.ai-reference-chevron {
  flex: none;
  color: var(--text-muted);
  transition:
    transform var(--motion-fast) var(--ease-out),
    color var(--motion-fast) var(--ease-out);
}

.ai-mention-submenu {
  position: absolute;
  z-index: 2;
  display: grid;
  gap: 1px;
  width: min(244px, calc(100vw - 16px));
  max-height: min(300px, calc(100vh - 16px));
  padding: 5px;
  overflow-y: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: var(--surface-raised);
  color: var(--text);
  box-shadow: var(--popover-shadow);
}

.ai-submenu-enter-active {
  transition:
    opacity var(--motion-fast) var(--ease-out),
    translate var(--motion-fast) var(--ease-out);
}

.ai-submenu-leave-active {
  transition: opacity 110ms ease-in;
}

.ai-submenu-enter-from {
  opacity: 0;
  translate: 6px 0;
}

.ai-mention-submenu[data-side='right'].ai-submenu-enter-from {
  translate: -6px 0;
}

.ai-submenu-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .ai-submenu-enter-active,
  .ai-submenu-leave-active {
    transition: none;
  }
}

.agent-picker {
  position: fixed;
  inset: auto;
  margin: 0;
}

.ai-toolbar-picker {
  width: min(248px, calc(100vw - 16px));
}

.ai-toolbar-picker > .picker-list {
  max-height: min(200px, 36vh);
}

.ai-reference-label strong {
  font-weight: 500;
}

.ai-reference-label :is(strong, small),
.ai-mention-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ai-reference-row[aria-expanded='true'] {
  background: var(--control-hover);
}

.ai-mention-popover:popover-open {
  animation: picker-appear var(--motion-panel) var(--ease-out);
  transform-origin: var(--picker-arrow, 20px) bottom;
}

@keyframes picker-appear {
  from {
    opacity: 0;
    transform: translateY(3px) scale(0.97);
  }
}

.picker-submenu {
  left: calc(100% + 4px);
}

.picker-submenu.opens-left {
  left: auto;
  right: calc(100% + 4px);
}

.picker-submenu .picker-list {
  max-height: none;
}
</style>
