/** 维护画布编组的选中范围及成员关系，处理成组、解组和组内操作。 */
import { computed, ref, watch, type Ref } from 'vue'
import { Pencil, Ungroup, MousePointer2 } from 'lucide-vue-next'

import { containsCenter, fitGroup, groupAt } from '@/shared/board-groups'
import type { Action, BoardGroup } from '@/shared/model'
import { editorFeedback, commandService } from '@/renderer/src/service/editor'
import { menuService } from '@/renderer/src/store/context-menu'
import { constrainMove, type BoardBox } from '@/renderer/src/service/board-geometry'

import type { BoardItems, Point } from './board-items'
import type { BoardLayout } from './use-board-layout'
import type { BoardSelection } from './use-board-selection'
import type { BoardCamera } from './use-board-camera'

/**
 * 处理画布分组的交互及组内节点的联动。
 * @example useBoardGroups({ stage, model, layout, selection, camera })
 */
export const useBoardGroups = ({
  stage,
  model,
  layout,
  selection,
  camera,
}: {
  stage: Ref<HTMLElement | undefined>
  model: BoardItems
  layout: BoardLayout
  selection: BoardSelection
  camera: BoardCamera
}) => {
  const groups = computed(() => model.board.value?.groups ?? [])
  const selectedId = ref<string>()
  const renaming = ref<string>()
  const selected = computed(() => groups.value.find((g) => g.id === selectedId.value))
  const draft = ref<BoardGroup>()
  const { preview, displayBounds } = layout
  watch(
    selection.selectedIds,
    (ids) => {
      if (ids.length) {
        selectedId.value = undefined
      }
    },
    { flush: 'sync' },
  )
  const send = (edit: Extract<Action, { type: 'board.group' }>['edit']) =>
    commandService.execute({ type: 'board.group', boardId: model.boardId, edit })
  const select = (id?: string) => {
    selection.setSelection([])
    selectedId.value = id
    stage.value?.focus({ preventScroll: true })
  }
  const create = async ({
    bounds,
    isEmpty = false,
  }: { bounds?: BoardBox; isEmpty?: boolean } = {}) => {
    const items = bounds
      ? model.items.value.filter((item) => !isEmpty && containsCenter(bounds, displayBounds(item)))
      : selection.selectedItems.value
    if (!bounds && items.length < 2) return
    const names = new Set(groups.value.map((g) => g.title))
    let index = 1
    while (names.has('分组 ' + index)) {
      index++
    }
    const group = {
      id: crypto.randomUUID(),
      title: '分组 ' + index,
      memberIds: items.map((item) => item.id),
      ...fitGroup(
        items.map((item) => displayBounds(item)),
        bounds,
      ),
    }
    await send({ kind: 'create', group })
    if (!groups.value.some((g) => g.id === group.id)) return
    select(group.id)
    const top = camera.projectBounds(group).y
    const edge = 36 * camera.zoom.value
    if (top >= -edge && top < edge) {
      camera.applyCamera({
        nextZoom: camera.zoom.value,
        nextPan: { ...camera.pan.value, y: camera.pan.value.y + edge - top },
        isAnimated: true,
      })
    }
  }
  const current = computed(
    () =>
      selected.value ??
      groups.value.find(
        (g) =>
          selection.selectedIds.value.length &&
          selection.selectedIds.value.every((id) => g.memberIds.includes(id)),
      ),
  )
  const remove = async (group = current.value) => {
    if (!group) return
    await send({ kind: 'remove', id: group.id })
    selectedId.value = undefined
    selection.setSelection([...group.memberIds])
    stage.value?.focus({ preventScroll: true })
  }
  const rename = (title: string) => {
    const id = renaming.value
    renaming.value = undefined
    if (id && title.trim() && title.trim() !== groups.value.find((g) => g.id === id)?.title) {
      void send({ kind: 'rename', id, title: title.trim() })
    }
    stage.value?.focus({ preventScroll: true })
  }
  const menu = (event: MouseEvent, group: BoardGroup) => {
    select(group.id)
    menuService.open(event, [
      {
        label: '重命名分组',
        icon: Pencil,
        shortcut: 'F2',
        run: () => {
          renaming.value = group.id
        },
      },
      {
        label: '选中组内元素',
        icon: MousePointer2,
        disabled: !group.memberIds.length,
        run: () => selection.setSelection([...group.memberIds]),
      },
      {
        label: '取消编组（保留内容）',
        icon: Ungroup,
        shortcut: 'Ctrl+Shift+G',
        run: () => remove(group),
      },
    ])
  }
  const members = (group: BoardGroup) => {
    const ids = new Set(group.memberIds)
    return model.items.value.filter((item) => ids.has(item.id))
  }
  const move = ({
    group,
    origin,
    point,
    corner,
  }: {
    group: BoardGroup
    origin: Point
    point: Point
    corner?: string
  }) => {
    const items = members(group)
    const dx = point[0] - origin[0]
    const dy = point[1] - origin[1]
    if (corner) {
      const right = group.x + group.width
      const bottom = group.y + group.height
      const x = corner.endsWith('w') ? Math.min(group.x + dx, right - 80) : group.x
      const y = corner.startsWith('n') ? Math.min(group.y + dy, bottom - 80) : group.y
      const width = Math.max(80, right - x + (corner.endsWith('e') ? dx : 0))
      const height = Math.max(80, bottom - y + (corner.startsWith('s') ? dy : 0))
      draft.value = {
        ...group,
        ...fitGroup(
          items.map((item) => displayBounds(item)),
          { x, y, width, height },
        ),
      }
      return
    }
    if (items.some((item) => item.locked)) {
      editorFeedback.notify('请先解锁分组中的元素')
      return
    }
    const { offsetX, offsetY } = constrainMove([group, ...items], dx, dy)
    for (const item of items) {
      preview.set(item.id, { ...item, x: item.x + offsetX, y: item.y + offsetY })
    }
    draft.value = { ...group, x: group.x + offsetX, y: group.y + offsetY }
  }
  const cancel = () => {
    draft.value = undefined
    preview.clear()
  }
  const commit = async (group: BoardGroup, corner?: string) => {
    const box = draft.value
    if (!box) return
    const { x, y, width, height } = box
    try {
      if (x === group.x && y === group.y && width === group.width && height === group.height) return
      if (corner) {
        await send({ kind: 'resize', id: group.id, bounds: { x, y, width, height } })
      } else {
        await send({ kind: 'move', id: group.id, dx: x - group.x, dy: y - group.y })
      }
    } finally {
      cancel()
    }
  }
  const display = ({ isMoving }: { isMoving: boolean }) => {
    if (!groups.value.length) return []
    const targets = new Map<string, string | undefined>()
    const boxes = new Map(model.items.value.map((item) => [item.id, displayBounds(item)]))
    if (isMoving) {
      for (const id of preview.keys()) {
        targets.set(id, groupAt(groups.value, boxes.get(id)!)?.id)
      }
    }
    const hovered = new Set(targets.values())
    return groups.value.map((group) => {
      if (draft.value?.id === group.id) return { ...draft.value, highlight: false }
      const ids = new Set(group.memberIds)
      for (const [id, target] of targets) {
        if (target === group.id) {
          ids.add(id)
        } else {
          ids.delete(id)
        }
      }
      const bounds = fitGroup(
        [...ids].flatMap((id) => boxes.get(id) ?? []),
        group,
      )
      return { ...group, ...bounds, highlight: hovered.has(group.id) }
    })
  }
  return {
    groups,
    selectedId,
    selected,
    current,
    renaming,
    select,
    create,
    remove,
    rename,
    menu,
    move,
    cancel,
    commit,
    display,
  }
}
