/** 将同一书稿页及其备选整理到对应画布，按页安排节点和关联位置。 */
import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'

import {
  maxBoardItems,
  maxProjectBoards,
  type Board,
  type BoardElement,
  type BoardGroup,
} from '@/shared/schema/board'
import type { Page, Project } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { fitGroup } from '@/shared/board/board-groups'
import { isReference } from '@/shared/script/draft-studio'
import { allBoards, boardAssetIds, isGenerationCard } from '@/shared/board/element'
import { isAdoptedPage, isBlankPage, pageVariants, publicationPages } from '@/shared/model'

import { pageCardSize } from './book-spreads'

// 从工具栏新建作品时避免给试读留下一张多余的空白页。
/**
 * 识别可供复用的初始空白页，工程已有实际内容时返回 undefined。
 * @example initialSheet(project)
 */
export const initialSheet = (project: Project) => {
  const [page] = project.pages
  if (
    project.pages.length === 1 &&
    isBlankPage(page) &&
    page.name === '第 1 页' &&
    !page.spread &&
    !page.chapter &&
    !page.variantGroupId &&
    page.adopted === undefined &&
    !allBoards(project).some((b) => b.items.some((i) => i.kind === 'page'))
  )
    return page
}

type PageCard = Extract<BoardElement, { kind: 'page' }>
type Workspace = { board: Board; boardId?: string }

/**
 * 整理默认画布和其他画布的统一访问入口。
 * @example workspaces(project)
 */
export const workspaces = (project: Project): Workspace[] => {
  return [
    ...(project.board ? [{ board: project.board }] : []),
    ...(project.boards ?? []).map((board) => ({ board, boardId: board.id })),
  ]
}

/**
 * 取得正稿或其备选所属的正式页位，独立草稿返回 undefined。
 * @example pageSlot(project, pageId)
 */
export const pageSlot = (project: Project, pageId: string) => {
  const page = project.pages.find((p) => p.id === pageId)
  if (!page) return
  return isAdoptedPage(page) ? page : pageVariants(project, page).find(isAdoptedPage)
}

// 同一跨页的第二处显示不应占用新的书稿页位。
/**
 * 根据画布主页或构图关联查找对应的书稿页位。
 * @example boardSlot(project, board)
 */
export const boardSlot = (project: Project, board?: Board) => {
  if (!board) return
  if (board.homePageId) {
    const slot = pageSlot(project, board.homePageId)
    if (slot) return slot
  }
  const slots = new Set(
    board.items.flatMap((item) =>
      item.kind === 'page' ? (pageSlot(project, item.pageId) ?? []) : [],
    ),
  )
  if (slots.size === 1) return [...slots][0]
}

/**
 * 判断指定页面是否为画布的主页。
 * @example isPageHome(project, board, pageId)
 */
export const isPageHome = (project: Project, board: Board, pageId: string) => {
  if (!board.homePageId) return false
  const slot = pageSlot(project, board.homePageId)
  return !!slot && pageSlot(project, pageId) === slot
}

// 自由画布可能先放了多个方案。选定第一页后，再次选择应替换该页，避免意外增加印刷页码。
/**
 * 根据画布与页位关系决定可执行的版本操作。
 * @example canvasVersionChoice(project, board, pageId)
 */
export const canvasVersionChoice = (project: Project, board: Board | undefined, pageId: string) => {
  const candidate = project.pages.find((p) => p.id === pageId)
  if (!candidate || isAdoptedPage(candidate)) return
  const slot =
    pageSlot(project, pageId) ?? (board?.homePageId ? boardSlot(project, board) : undefined)
  if (!slot) return { type: 'page.adopt-variant' as const, pageId }
  return { type: 'page.assign' as const, pageId, slotId: slot.id }
}

/**
 * 在已有节点旁寻找可以容纳给定尺寸的新位置。
 * @example beside(board, size, start)
 */
export const beside = (
  board: Board,
  size: { width: number; height: number },
  start?: { x: number; y: number },
): { x: number; y: number; z: number } => {
  const elements = [...board.items, ...(board.groups ?? [])]
  const x0 = Math.min(50000, Math.max(-50000, start?.x ?? 0))
  const y0 = Math.min(50000, Math.max(-50000, start?.y ?? 0))
  const gap = 64
  const nextZ = Math.min(100000, Math.max(0, ...board.items.map((item) => item.z)) + 1)
  for (let row = 0; row < board.items.length + 3; row++) {
    const y = y0 + row * (size.height + gap)
    if (y > 50000) {
      break
    }
    let x = x0
    for (const bound of elements
      .filter((b) => b.y < y + size.height + gap && b.y + b.height > y - gap)
      .sort((a, b) => a.x - b.x)) {
      if (bound.x >= x + size.width + gap) {
        break
      }
      if (bound.x + bound.width + gap > x) {
        x = bound.x + bound.width + gap
      }
    }
    if (x <= 50000 && (row > 0 || x <= x0 + 3000)) return { x, y, z: nextZ }
  }
  if (start) return beside(board, size)
  throw new UserIssue('画布没有足够的摆放空间，请先整理节点')
}

// 编号命名空间是动作输入的一部分，重放相同动作时应得到相同标识。
const allocate = (project: Project) => {
  const occupied = new Set([
    project.id,
    ...project.pages.map((p) => p.id),
    ...(project.boards ?? []).map((b) => b.id),
    ...allBoards(project).flatMap((b) => [...b.items, ...(b.groups ?? [])].map((i) => i.id)),
  ])
  return (key: string) => {
    for (let i = 0; ; i++) {
      const bytes = sha256(project.id + '/' + key + '/' + i).slice(0, 16)
      bytes[6] = (bytes[6] & 15) | 0x40
      bytes[8] = (bytes[8] & 63) | 0x80
      const hex = bytesToHex(bytes)
      const id = [
        hex.slice(0, 8),
        hex.slice(8, 12),
        hex.slice(12, 16),
        hex.slice(16, 20),
        hex.slice(20),
      ].join('-')
      if (!occupied.has(id)) {
        occupied.add(id)
        return id
      }
    }
  }
}

type Block = { items: BoardElement[]; group?: BoardGroup; recipeStrip?: boolean }
const recipeBoard = (board: Board) => {
  return board.group === '镜头配方' || /(?:^|·\s*)镜头配方$/u.test(board.name ?? '')
}
type Row = {
  page: Page
  start: number
  end: number
  versions: Page[]
  home?: Board
  pieces: Block[]
  missing: Page[]
}

/**
 * 规划指定书稿页所需的画布及构图关联，未指定时处理整册。
 * @example pageBoardPlan(project, pageIds)
 */
export const pageBoardPlan = (project: Project, pageIds?: string[]) => {
  const requested =
    pageIds &&
    new Set(
      pageIds.map((id) => {
        const slot = pageSlot(project, id)
        if (!slot) {
          throw new UserIssue('未加入书稿的草稿没有正式页码')
        }
        return slot.id
      }),
    )
  const primary: Board = project.board ?? { items: [] }
  const boards: Board[] = [primary, ...(project.boards ?? [])]
  const rows: Row[] = publicationPages(project)
    .filter((s) => !requested || requested.has(s.page.id))
    .map((s) => ({
      ...s,
      versions: pageVariants(project, s.page),
      pieces: [],
      missing: [],
    }))
  const byPage = new Map(rows.flatMap((row) => row.versions.map((p) => [p.id, row] as const)))
  const homes = new Set<Board>()
  // 优先复用专属画布，包括旧版的单页画布，同时保留额外放置的内容。
  for (const board of boards) {
    const row = board.homePageId && byPage.get(board.homePageId)
    if (row && !row.home) {
      row.home = board
      homes.add(board)
    }
  }
  for (const board of boards) {
    if (board.homePageId) {
      continue
    }
    const cards = board.items.filter((i): i is PageCard => i.kind === 'page')
    const row = cards.length && byPage.get(cards[0].pageId)
    if (row && !row.home && cards.every((c) => byPage.get(c.pageId) === row)) {
      row.home = board
      homes.add(board)
    }
  }
  const placed = new Set<string>()
  const moves = new Map<string, Row>()
  let recipes = 0
  for (const row of rows) {
    for (const v of row.versions) {
      const owner = row.home?.items.find((i) => i.kind === 'page' && i.pageId === v.id)
      if (owner) {
        placed.add(v.id)
        continue
      }
      const other = boards.flatMap((b) =>
        b.items.filter((i): i is PageCard => i.kind === 'page' && i.pageId === v.id),
      )[0]
      if (other) {
        moves.set(other.id, row)
        placed.add(v.id)
      } else {
        row.missing.push(v)
      }
    }
  }
  const related = (i: BoardElement) => {
    if (i.kind === 'page') return i.pageId
    if (i.kind === 'text') return i.note?.target?.pageId
    if (i.kind === 'review') return i.review.pageId
    return isGenerationCard(i) ? i.targetPanel?.pageId : undefined
  }
  for (const board of boards) {
    const cards = new Map(board.items.map((i) => [i.id, i]))
    const inBlock = new Set<string>()
    for (const item of board.items) {
      if (item.kind === 'page') {
        continue
      }
      const pageId = related(item)
      if (!pageId) {
        continue
      }
      const row = byPage.get(pageId)
      if (row && board !== row.home) {
        moves.set(item.id, row)
        if (isGenerationCard(item)) {
          recipes++
        }
      }
    }
    for (const group of board.groups ?? []) {
      const items = group.memberIds.map((id) => cards.get(id)!).filter(Boolean)
      const destinations = new Set(items.map((i) => moves.get(i.id)).filter((r) => !!r))
      if (destinations.size !== 1) {
        continue
      }
      const row = [...destinations][0]
      // 本页配方组中可以包含已选裁片和备注。未编组素材归属不明时留在原位，避免带走其他页的内容。
      if (
        !items.some((i) => isGenerationCard(i) && i.targetPanel) ||
        items.some(
          (i) =>
            (related(i) && moves.get(i.id) !== row) ||
            i.kind === 'portal' ||
            (isGenerationCard(i) && !i.targetPanel),
        )
      ) {
        continue
      }
      for (const i of items) {
        moves.set(i.id, row)
        inBlock.add(i.id)
      }
      row.pieces.push({ items, group, recipeStrip: recipeBoard(board) })
    }
    for (const item of board.items) {
      if (inBlock.has(item.id)) {
        continue
      }
      const row = moves.get(item.id)
      if (row) {
        row.pieces.push({ items: [item] })
      }
    }
  }
  // 保留主画布和配方移走后的原画布及对话。素材架和作者专门新建的空工作区不能被挪用。
  const linked = new Set(
    allBoards(project).flatMap((b) =>
      b.items.flatMap((i) => (i.kind === 'portal' && !i.target.itemId ? [i.target.boardId] : [])),
    ),
  )
  for (const board of boards) {
    if (
      board.homePageId ||
      homes.has(board) ||
      (board !== primary && (!recipeBoard(board) || !board.items.length)) ||
      !board.items.every((i) => moves.has(i.id)) ||
      board.groups?.some((g) => !g.memberIds.length)
    ) {
      continue
    }
    const id = 'id' in board ? String(board.id) : undefined
    if (board !== primary && linked.has(id)) {
      continue
    }
    const locallyUsed = new Set(board.items.map((i) => moves.get(i.id)))
    const first = rows.find((r) => !r.home && (!board.items.length || locallyUsed.has(r)))
    if (first) {
      first.home = board
    }
  }
  const pending = rows.filter((r) => !r.home?.homePageId || r.pieces.length || r.missing.length)
  return {
    rows,
    moves,
    recipes,
    pending,
    create: rows.filter((r) => !r.home).length,
    existing: placed.size,
  }
}

// 只对自动生成的单行配方组换行，沿现有左右顺序判断读向。手工编组保留原位，源图尺寸保持不变。
const wrapRecipeStrip = ({ items, recipeStrip, group }: Block) => {
  if (
    !recipeStrip ||
    !group ||
    group.width < 900 ||
    items.length < 3 ||
    items.some(
      (i) => (i.kind !== 'image' && !isGenerationCard(i)) || Math.abs(i.y - items[0].y) > 1,
    )
  )
    return false
  const isRightToLeft = items[0].x > items.at(-1)!.x
  const ordered = [...items].sort((a, b) => (isRightToLeft ? b.x - a.x : a.x - b.x))
  const maxWidth = Math.max(680, ...items.map((i) => i.width))
  let width = 0
  let y = 0
  let height = 0
  for (const item of ordered) {
    if (width && width + item.width > maxWidth) {
      y += height + 64
      height = 0
      width = 0
    }
    item.x = isRightToLeft ? maxWidth - width - item.width : width
    item.y = y
    height = Math.max(height, item.height)
    width += item.width + 40
  }
  return true
}

const installPiece = (board: Board, block: Block) => {
  const { items, group } = block
  if (group) {
    const bounds = fitGroup(items, wrapRecipeStrip(block) ? undefined : group)
    const dest = beside(board, bounds)
    for (const item of items) {
      item.x += dest.x - bounds.x
      item.y += dest.y - bounds.y
    }
    Object.assign(group, { ...bounds, x: dest.x, y: dest.y })
    if (board.groups?.some((g) => g.id === group.id)) {
      throw new UserIssue('画布分组编号冲突，请先调整原分组')
    }
    ;(board.groups ??= []).push(group)
  } else {
    const item = items[0]
    Object.assign(item, beside(board, item))
  }
  board.items.push(...items)
}

// 本地素材架还按来源展示未用的导入图。把旧接触表用作封面时，避免通过原始来源把整本书带进封面。
const moveWorkImages = (project: Project, previous: Map<string, Set<string>>) => {
  if (!previous.size) return
  const current = new Map<string, Set<string>>()
  const source = new Map<string, string>()
  const images = new Map<string, string>()
  const firstUse = new Map<string, string>()
  for (const { board, boardId } of workspaces(project)) {
    const id = boardId ?? 'default'
    const local = boardAssetIds(project, boardId)
    current.set(id, local)
    for (const item of board.items) {
      if (isGenerationCard(item)) {
        for (const assetId of item.runAssetIds) {
          if (!source.has(assetId)) {
            source.set(assetId, id)
          }
        }
      }
      if (item.kind === 'image' && item.assetId && !images.has(item.assetId)) {
        images.set(item.assetId, id)
      }
    }
    if (!board.homePageId) {
      continue
    }
    for (const assetId of local) {
      if (!firstUse.has(assetId)) {
        firstUse.set(assetId, id)
      }
    }
  }
  for (const asset of project.assets) {
    const old = asset.originBoardId
    if (
      !old ||
      !previous.has(old) ||
      current.get(old)?.has(asset.id) ||
      isReference(project, asset)
    ) {
      continue
    }
    const next =
      source.get(asset.id) ??
      images.get(asset.id) ??
      (previous.get(old)?.has(asset.id) ? firstUse.get(asset.id) : undefined)
    if (next) {
      asset.originBoardId = next
    }
  }
}

// 规划和执行都作用在同一事务的私有副本上，作者可以一次撤销。
/**
 * 按正式页位整理画布并补建缺少的页面工作区。
 * @example organizePageBoards(project, pageIds)
 */
export const organizePageBoards = (project: Project, pageIds?: string[]) => {
  project.board ??= { items: [] }
  const plan = pageBoardPlan(project, pageIds)
  if (plan.create + (project.boards?.length ?? 0) >= maxProjectBoards) {
    throw new UserIssue(`整理后超过 ${maxProjectBoards} 张画布，请先整理未使用的画布`)
  }
  const allocateId = allocate(project)
  const boards = allBoards(project)
  const previous = new Map<string, Set<string>>()
  for (const { board, boardId } of workspaces(project)) {
    if (board.items.some((i) => plan.moves.has(i.id))) {
      previous.set(boardId ?? 'default', boardAssetIds(project, boardId))
    }
  }
  const grouped = new Set(
    plan.rows.flatMap((r) => r.pieces.flatMap((b) => (b.group ? [b.group] : []))),
  )
  for (const board of boards) {
    for (const i of board.items) {
      if (!plan.moves.has(i.id)) {
        continue
      }
      if (isGenerationCard(i) && (i.status === 'queued' || i.status === 'running')) {
        throw new UserIssue('镜头仍在生图，请完成后再整理')
      }
      if (i.locked) {
        throw new UserIssue('需要移动的节点已锁定，请先解锁「' + (i.title ?? '画布节点') + '」')
      }
    }
    board.items = board.items.filter((i) => !plan.moves.has(i.id))
    if (board.groups) {
      board.groups = board.groups.filter((g) => {
        if (grouped.has(g)) return false
        if (!g.memberIds.length) return true
        g.memberIds = g.memberIds.filter((id) => !plan.moves.has(id))
        return g.memberIds.length > 0
      })
    }
  }
  for (const row of plan.pending) {
    const { page } = row
    let board = row.home
    if (!board) {
      const target = {
        id: allocateId('board/' + page.id),
        name: page.name.slice(0, 100).trim() || '漫画页',
        group: '页面画布',
        items: [],
      }
      ;(project.boards ??= []).push(target)
      board = target
    }
    if (!board.items.length && !board.groups?.length && !board.homePageId) {
      if (!board.name || recipeBoard(board) || /·\s*(全书|右起|左起)$/u.test(board.name)) {
        board.name = page.name.slice(0, 100).trim() || '漫画页'
      }
      if (!board.group || recipeBoard(board)) {
        board.group = '页面画布'
      }
    }
    board.homePageId = page.id
    for (const v of row.missing) {
      row.pieces.push({
        items: [
          {
            kind: 'page',
            pageId: v.id,
            id: allocateId('card/' + v.id),
            x: 0,
            y: 0,
            z: 0,
            ...pageCardSize(v),
          },
        ],
      })
    }
    const priority = (part: Block) => {
      if (part.items.some((i) => i.kind === 'page' && i.pageId === page.id)) return 0
      return part.items.some((i) => i.kind === 'page') ? 1 : 2
    }
    for (const block of row.pieces.sort((a, b) => priority(a) - priority(b))) {
      installPiece(board, block)
    }
    if (board.items.length > maxBoardItems) {
      throw new UserIssue(`单页画布超过 ${maxBoardItems} 个节点，请先精简该页的镜头`)
    }
  }
  moveWorkImages(project, previous)
  syncWorkspaceLinks(project)
}

/**
 * 在来源构图旁安排备选节点，保留同一页的工作上下文。
 * @example placeVariant({ project, source, copy, sourceItemId })
 */
export const placeVariant = ({
  project,
  source,
  copy,
  sourceItemId,
}: {
  project: Project
  source: Page
  copy: Page
  sourceItemId?: string
}) => {
  const boards = allBoards(project)
  const contains = (b: Board) =>
    b.items.some(
      (i) =>
        i.kind === 'page' && i.pageId === source.id && (!sourceItemId || i.id === sourceItemId),
    )
  const board =
    boards.find((b) => contains(b) && isPageHome(project, b, source.id)) ?? boards.find(contains)
  if (!board) {
    if (sourceItemId) {
      throw new UserIssue('来源节点已变更，请重新选择', 'PROJECT_CHANGED')
    }
    if (pageSlot(project, source.id)) {
      organizePageBoards(project, [source.id])
    }
    return
  }
  const item = board.items.find(
    (i) => i.kind === 'page' && i.pageId === source.id && (!sourceItemId || i.id === sourceItemId),
  )!
  const size = { width: item.width, height: item.height }
  // 优先占用画页空闲的一侧，再考虑把备选放到配方组以外。
  const right = beside(board, size, { x: item.x + item.width + 64, y: item.y })
  let location = right
  if (right.y !== item.y || right.x > item.x + item.width + 64) {
    const left =
      Math.min(item.x, ...board.items.filter((i) => i.kind === 'page').map((i) => i.x)) -
      item.width -
      64
    const alternative = beside(board, size, { x: left, y: item.y })
    if (alternative.x < item.x && alternative.y === item.y) {
      location = alternative
    }
  }
  board.items.push({
    id: allocate(project)('card/' + copy.id),
    kind: 'page',
    pageId: copy.id,
    ...size,
    ...location,
  })
}

// 从其他工作区指定画稿时保留卡片所在画布，避免占用无关页面的标签或搬走原画稿。
/**
 * 为页面建立画布主页关系，处理已移除节点。
 * @example bindPageHome(project, page, removedId)
 */
export const bindPageHome = (project: Project, page: Page, removedId?: string) => {
  const slot = pageSlot(project, page.id)
  if (!slot) return
  const boards = allBoards(project)
  const prior = boards.filter(
    (b) => isPageHome(project, b, slot.id) || (!!removedId && b.homePageId === removedId),
  )
  const contains = (b: Board) => b.items.some((i) => i.kind === 'page' && i.pageId === slot.id)
  const owner =
    prior.find(contains) ??
    boards.find(
      (b) =>
        !b.homePageId &&
        contains(b) &&
        b.items.every(
          (i) =>
            i.kind !== 'page' ||
            !pageSlot(project, i.pageId) ||
            pageSlot(project, i.pageId) === slot,
        ),
    )
  if (!owner) return
  for (const b of prior) {
    if (b !== owner) {
      delete b.homePageId
    }
  }
  owner.homePageId = slot.id
}

// 版本变化后跟随新版所在画布。目标被删除时保留可重新关联的入口，避免展示过期截图。
/**
 * 在书稿或画布变化后同步页面与工作区的关联。
 * @example syncWorkspaceLinks(project)
 */
export const syncWorkspaceLinks = (project: Project) => {
  const owners = new Map<string, string | undefined>()
  for (const { board, boardId } of workspaces(project)) {
    for (const i of board.items) {
      owners.set(i.id, boardId)
    }
    if (!board.homePageId) {
      continue
    }
    const slot = pageSlot(project, board.homePageId)
    const present = board.items.filter((i): i is PageCard => i.kind === 'page')
    const chosen =
      slot &&
      (present.find((i) => i.pageId === slot.id) ??
        present.find((i) => pageSlot(project, i.pageId) === slot))
    if (chosen) {
      board.homePageId = chosen.pageId
    } else {
      delete board.homePageId
    }
  }
  for (const board of allBoards(project)) {
    for (const i of board.items) {
      if (i.kind === 'portal' && i.target.itemId && owners.has(i.target.itemId)) {
        i.target.boardId = owners.get(i.target.itemId)
      }
    }
  }
}
