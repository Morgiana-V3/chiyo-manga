import {
  allBoards,
  findCanvasBoard,
  fitAspect,
  generatedCardHeight,
  outputAsset,
  type Board,
  type BoardElement,
  type BoardGroup,
} from './board'
import type { Action, Project } from './model'
import { reviewSize } from './page-review'
import { fitPortalBounds, portalMedia, resolvePortal } from './board-portals'

type Bounds = Pick<BoardElement, 'x' | 'y' | 'width' | 'height'>
type GroupEdit = Extract<Action, { type: 'board.group' }>['edit']

export function containsCenter(group: Bounds, item: Bounds) {
  const x = item.x + item.width / 2
  const y = item.y + item.height / 2
  return x >= group.x && x <= group.x + group.width && y >= group.y && y <= group.y + group.height
}

export function groupAt(groups: readonly BoardGroup[], item: Bounds) {
  for (let i = groups.length - 1; i >= 0; i--) {
    if (containsCenter(groups[i], item)) return groups[i]
  }
}

export function fitGroup(boxes: readonly Bounds[], initial?: Bounds): Bounds {
  if (!boxes.length && !initial) throw new Error('请选择分组范围')
  // The top gutter also contains each member's title.
  const left = Math.min(initial?.x ?? Infinity, ...boxes.map((b) => b.x - 16))
  const top = Math.min(initial?.y ?? Infinity, ...boxes.map((b) => b.y - 40))
  const right = Math.max(
    initial ? initial.x + initial.width : -Infinity,
    ...boxes.map((b) => b.x + b.width + 16),
  )
  const bottom = Math.max(
    initial ? initial.y + initial.height : -Infinity,
    ...boxes.map((b) => b.y + b.height + 16),
  )
  return { x: left, y: top, width: Math.max(80, right - left), height: Math.max(80, bottom - top) }
}

export function editGroup(board: Board, edit: GroupEdit) {
  if (edit.kind === 'create') {
    const members = new Set(edit.group.memberIds)
    if (
      members.size !== edit.group.memberIds.length ||
      board.items.filter((item) => members.has(item.id)).length !== members.size
    )
      throw new Error('请选择当前画布上的元素')
    board.groups ??= []
    for (const group of board.groups)
      group.memberIds = group.memberIds.filter((id) => !members.has(id))
    board.groups.push(structuredClone(edit.group))
    return
  }
  const group = board.groups?.find((g) => g.id === edit.id)
  if (!group) throw new Error('画布分组不存在')
  if (edit.kind === 'remove') board.groups = board.groups?.filter((g) => g.id !== edit.id)
  else if (edit.kind === 'rename') group.title = edit.title
  else if (edit.kind === 'resize') Object.assign(group, edit.bounds)
  else {
    const ids = new Set(group.memberIds)
    const members = board.items.filter((item) => ids.has(item.id))
    if (members.some((item) => item.locked)) throw new Error('请先解锁分组中的元素')
    for (const element of [group, ...members]) {
      element.x += edit.dx
      element.y += edit.dy
    }
  }
}

function cardBounds(project: Project, item: BoardElement): Bounds {
  if (item.kind === 'text' || item.kind === 'camera') return item
  if (item.kind === 'review') return fitAspect(item, reviewSize.width / reviewSize.height)
  if (item.kind === 'blocking') return fitAspect(item, 1)
  if (item.kind === 'portal')
    return fitPortalBounds(item, portalMedia(resolvePortal(project, item.target)))
  if (item.kind === 'page') {
    const page = project.pages.find((p) => p.id === item.pageId)
    return page ? fitAspect(item, page.width / page.height) : item
  }
  const asset = project.assets.find((a) => a.id === outputAsset(item))
  if (item.kind === 'image') {
    const source = asset?.referenceViews?.find((v) => v.id === item.viewId) ?? asset
    if (!source || item.height === generatedCardHeight(item.width, source)) return item
    return fitAspect(item, source.width / source.height)
  }
  if (asset)
    return fitAspect(
      { ...item, height: generatedCardHeight(item.width, asset) },
      asset.width / asset.height,
    )
  return item.kind === 'nai-v5' ? fitAspect(item, item.recipe.width / item.recipe.height) : item
}

// Compare with the stationary group rectangles once per transaction. A large first
// drop must not make the next item in the same drag change ownership.
export function syncBoardGroups(project: Project, previous: Project, keepMembership = false) {
  for (const board of allBoards(project)) {
    if (!board.groups?.length) continue
    const old = findCanvasBoard(previous, 'id' in board ? String(board.id) : undefined)
    const starts = new Map(old?.items.map((item) => [item.id, item]))
    const owners = new Map(
      board.groups.flatMap((g) => g.memberIds.map((id) => [id, g.id] as const)),
    )
    const boxes = new Map<string, Bounds>()
    const members = new Map(board.groups.map((g) => [g.id, [] as string[]]))
    for (const item of board.items) {
      const before = starts.get(item.id)
      const bounds = cardBounds(project, item)
      boxes.set(item.id, bounds)
      const moved = !before || item.x !== before.x || item.y !== before.y
      const target =
        moved && !keepMembership ? groupAt(board.groups, bounds)?.id : owners.get(item.id)
      if (target) members.get(target)?.push(item.id)
    }
    for (const group of board.groups) {
      group.memberIds = members.get(group.id)!
      Object.assign(
        group,
        fitGroup(
          group.memberIds.map((id) => boxes.get(id)!),
          group,
        ),
      )
    }
  }
}
