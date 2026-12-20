<template>
  <div
    class="view--board-note-bar note-bar"
    @dblclick.stop
  >
    <button
      type="button"
      class="status control-btn"
      :aria-label="note.done ? '重新标为待修改' : '标为已处理'"
      :aria-pressed="note.done"
      :disabled="isDisabled"
      @pointerdown.stop
      @click.stop="change({ ...note, done: !note.done })"
    >
      <component
        :is="note.done ? CheckCircle2 : Circle"
        :size="15"
      />{{ note.done ? '已处理' : '待修改' }}
    </button>
    <button
      v-if="pages.length || note.target"
      class="anchor control-btn"
      type="button"
      :title="anchor"
      :aria-label="'更改备注关联 · ' + anchor"
      :disabled="isDisabled"
      @pointerdown.stop
      @click.stop="choose"
    >
      <span class="item-text">{{ anchor }}</span
      ><ChevronDown :size="13" />
    </button>
    <button
      v-if="page"
      type="button"
      class="locate control-btn"
      aria-label="定位关联构图"
      data-tooltip="定位关联构图"
      :disabled="editing"
      @pointerdown.stop
      @click.stop="$emit('locate')"
    >
      <Scan :size="15" />
    </button>
  </div>
</template>

<script lang="ts" setup>
/** 为节点备注选择关联画格，切换待修改和已处理状态。 */
import { computed } from 'vue'
import { Check, CheckCircle2, Circle, ChevronDown, Scan } from 'lucide-vue-next'

import { findCanvasBoard, type BoardNote } from '@/shared/board/element'
import { readingPanels } from '@/shared/panel/panel-order'
import { type MenuItem, menuService } from '@/renderer/src/store/context-menu'
import { state, commandService } from '@/renderer/src/service/editor'
import { pageNumbers } from '@/renderer/src/store/workspace'
import type { Page } from '@/shared/model'

const props = defineProps<{
  id: string
  boardId?: string
  note: BoardNote
  locked?: boolean
  editing?: boolean
}>()
defineEmits<{ locate: [] }>()
const isDisabled = computed(() => props.locked || state.value?.busy || props.editing)
const pages = computed(() => {
  const project = state.value?.project
  if (!project) return []
  const items = findCanvasBoard(project, props.boardId)?.items ?? []
  const ids = new Set(items.flatMap((i) => (i.kind === 'page' ? [i.pageId] : [])))
  return project.pages.filter((p) => ids.has(p.id))
})
const page = computed(() => pages.value.find((p) => p.id === props.note.target?.pageId))
const panels = (p: Page) => {
  return readingPanels(p, state.value?.project.binding?.direction ?? 'rtl')
}
const label = (p: Page) => {
  const folio = pageNumbers.value.get(p.id)?.folio
  return (folio ? folio + ' · ' : '') + (p.adopted === false ? p.name : '正稿')
}
const anchor = computed(() => {
  const target = props.note.target
  if (!target) return '关联构图'
  const p = page.value
  if (!p) return '构图已移出'
  const i = panels(p).findIndex((l) => l.id === target.panelId)
  let part = '整页'
  if (target.panelId) {
    part = i < 0 ? '画格已移除' : '第 ' + (i + 1) + ' 格'
  }
  return part + ' · ' + label(p)
})
const change = (note: BoardNote) => {
  if (isDisabled.value) return
  return commandService.execute({
    type: 'board.item.update',
    boardId: props.boardId,
    id: props.id,
    patch: { note },
  })
}
const choose = (event: MouseEvent) => {
  const forPage = (p: Page): MenuItem[] => {
    const item = (name: string, panelId?: string) => ({
      label: name,
      icon:
        props.note.target?.pageId === p.id && props.note.target.panelId === panelId
          ? Check
          : undefined,
      run: () => change({ ...props.note, target: { pageId: p.id, panelId } }),
    })
    return [
      item('整页'),
      ...panels(p).map((panel, i) => item('第 ' + (i + 1) + ' 格 · ' + panel.name, panel.id)),
    ]
  }
  const options =
    pages.value.length === 1
      ? forPage(pages.value[0])
      : pages.value.map((p) => ({ label: label(p), children: forPage(p) }))
  const menu: MenuItem[] = [...options]
  if (props.note.target) {
    menu.push({
      label: '解除关联',
      dividerBefore: true,
      run: () => change({ done: props.note.done }),
    })
  }
  menuService.open(event, menu)
}
</script>

<style lang="less" scoped>
:where(.view--board-note-bar) {
  &.note-bar {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    width: 100%;
    padding: 9px 10px 6px;
    color: var(--note-accent);

    .control-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      min-width: 0;
      height: 26px;
      padding: 0 5px;
      border: 0;
      border-radius: 5px;
      background: transparent;
      font-size: 13px;
      color: inherit;
      white-space: nowrap;

      &:enabled:hover {
        background: color-mix(in srgb, currentcolor 12%, transparent);
      }
    }

    .status {
      flex-shrink: 0;
      font-weight: 600;
    }

    .anchor {
      margin-left: auto;
      color: var(--text-muted);

      .item-text {
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }

    :where(.vector-img, .lucide),
    .locate {
      flex-shrink: 0;
    }
  }
}
</style>
