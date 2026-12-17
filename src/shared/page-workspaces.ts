import { sha256 } from '@noble/hashes/sha256'
import { bytesToHex } from '@noble/hashes/utils'
import { fitGroup } from './board-groups'
import { isReference } from './draft-studio'
import { pageCardSize } from './book-spreads'
import {
  allBoards,
  boardAssetIds,
  isGenerationCard,
  maxBoardItems,
  maxProjectBoards,
  type Board,
  type BoardElement,
  type BoardGroup,
} from './board'
import {
  isAdoptedPage,
  isBlankPage,
  pageVariants,
  publicationPages,
  type Page,
  type Project,
} from './model'

// Starting a new book from the toolbar should not leave an extra blank page in the reader.
export function initialSheet(project: Project) {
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
export function workspaces(project: Project): Workspace[] {
  return [
    ...(project.board ? [{ board: project.board }] : []),
    ...(project.boards ?? []).map((board) => ({ board, boardId: board.id })),
  ]
}

export function pageSlot(project: Project, pageId: string) {
  const page = project.pages.find((p) => p.id === pageId)
  if (!page) return
  return isAdoptedPage(page) ? page : pageVariants(project, page).find(isAdoptedPage)
}

// A second view created for a spread is not a new manuscript slot.
export function boardSlot(project: Project, board?: Board) {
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

export function isPageHome(project: Project, board: Board, pageId: string) {
  if (!board.homePageId) return false
  const slot = pageSlot(project, board.homePageId)
  return !!slot && pageSlot(project, pageId) === slot
}

// A free canvas can contain several experiments before its first page is chosen.
// Let the next selection replace that page without silently adding another folio.
export function canvasVersionChoice(project: Project, board: Board | undefined, pageId: string) {
  const candidate = project.pages.find((p) => p.id === pageId)
  if (!candidate || isAdoptedPage(candidate)) return
  const slot =
    pageSlot(project, pageId) ?? (board?.homePageId ? boardSlot(project, board) : undefined)
  if (!slot) return { type: 'page.adopt-variant' as const, pageId }
  return { type: 'page.assign' as const, pageId, slotId: slot.id }
}

export function beside(
  board: Board,
  size: { width: number; height: number },
  start?: { x: number; y: number },
) {
  const elements = [...board.items, ...(board.groups ?? [])]
  const x0 = Math.min(50000, Math.max(-50000, start?.x ?? 0))
  const y0 = Math.min(50000, Math.max(-50000, start?.y ?? 0))
  const gap = 64
  const nextZ = Math.min(100000, Math.max(0, ...board.items.map((item) => item.z)) + 1)
  for (let row = 0; row < board.items.length + 3; row++) {
    const y = y0 + row * (size.height + gap)
    if (y > 50000) break
    let x = x0
    for (const bound of elements
      .filter((b) => b.y < y + size.height + gap && b.y + b.height > y - gap)
      .sort((a, b) => a.x - b.x)) {
      if (bound.x >= x + size.width + gap) break
      if (bound.x + bound.width + gap > x) x = bound.x + bound.width + gap
    }
    if (x <= 50000 && (row > 0 || x <= x0 + 3000)) return { x, y, z: nextZ }
  }
  if (start) return beside(board, size)
  throw new Error('画布没有足够的摆放空间，请先整理节点')
}

// The namespace is part of the input so replaying an action yields the same IDs.
function allocate(project: Project) {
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
function recipeBoard(board: Board) {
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

export function pageBoardPlan(project: Project, pageIds?: string[]) {
  const requested =
    pageIds &&
    new Set(
      pageIds.map((id) => {
        const slot = pageSlot(project, id)
        if (!slot) throw new Error('未加入书稿的草稿没有正式页码')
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
  // Reuse dedicated boards, including older single-page canvases. Keep extra placements intact.
  for (const board of boards) {
    const row = board.homePageId && byPage.get(board.homePageId)
    if (row && !row.home) {
      row.home = board
      homes.add(board)
    }
  }
  for (const board of boards) {
    if (board.homePageId) continue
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
  for (const row of rows)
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
      } else row.missing.push(v)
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
      if (item.kind === 'page') continue
      const pageId = related(item)
      if (!pageId) continue
      const row = byPage.get(pageId)
      if (row && board !== row.home) {
        moves.set(item.id, row)
        if (isGenerationCard(item)) recipes++
      }
    }
    for (const group of board.groups ?? []) {
      const items = group.memberIds.map((id) => cards.get(id)!).filter(Boolean)
      const destinations = new Set(items.map((i) => moves.get(i.id)).filter((r) => !!r))
      if (destinations.size !== 1) continue
      const row = [...destinations][0]
      // A group containing only this page's recipes can include selected crops or notes.
      // Do not guess the ownership of ungrouped material or carry other pages along.
      if (
        !items.some((i) => isGenerationCard(i) && i.targetPanel) ||
        items.some(
          (i) =>
            (related(i) && moves.get(i.id) !== row) ||
            i.kind === 'portal' ||
            (isGenerationCard(i) && !i.targetPanel),
        )
      )
        continue
      for (const i of items) {
        moves.set(i.id, row)
        inBlock.add(i.id)
      }
      row.pieces.push({ items, group, recipeStrip: recipeBoard(board) })
    }
    for (const item of board.items) {
      if (inBlock.has(item.id)) continue
      const row = moves.get(item.id)
      if (row) row.pieces.push({ items: [item] })
    }
  }
  // Keep the main canvas and any emptied recipe canvas (and its chat) instead of leaving
  // blank tabs behind. Never repurpose a material shelf or a user-created empty workspace.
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
    )
      continue
    const id = 'id' in board ? String(board.id) : undefined
    if (board !== primary && linked.has(id)) continue
    const locallyUsed = new Set(board.items.map((i) => moves.get(i.id)))
    const first = rows.find((r) => !r.home && (!board.items.length || locallyUsed.has(r)))
    if (first) first.home = board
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

// Only wrap a generated, one-line recipe strip. Keep an artist's free-form group intact.
// Identify its reading direction by its existing left/right order. Never resize a source.
function wrapRecipeStrip({ items, recipeStrip, group }: Block) {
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
  const rtl = items[0].x > items.at(-1)!.x
  const ordered = [...items].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x))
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
    item.x = rtl ? maxWidth - width - item.width : width
    item.y = y
    height = Math.max(height, item.height)
    width += item.width + 40
  }
  return true
}

function installPiece(board: Board, block: Block) {
  const { items, group } = block
  if (group) {
    const bounds = fitGroup(items, wrapRecipeStrip(block) ? undefined : group)
    const dest = beside(board, bounds)
    for (const item of items) {
      item.x += dest.x - bounds.x
      item.y += dest.y - bounds.y
    }
    Object.assign(group, { ...bounds, x: dest.x, y: dest.y })
    if (board.groups?.some((g) => g.id === group.id))
      throw new Error('画布分组编号冲突，请先调整原分组')
    ;(board.groups ??= []).push(group)
  } else {
    const item = items[0]
    Object.assign(item, beside(board, item))
  }
  board.items.push(...items)
}

// The local shelf also lists unused imports by origin. When a former contact sheet
// becomes the cover, don't let its original shelf pull the entire book into the cover.
function moveWorkImages(project: Project, previous: Map<string, Set<string>>) {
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
      if (isGenerationCard(item))
        for (const assetId of item.runAssetIds) if (!source.has(assetId)) source.set(assetId, id)
      if (item.kind === 'image' && item.assetId && !images.has(item.assetId))
        images.set(item.assetId, id)
    }
    if (!board.homePageId) continue
    for (const assetId of local) if (!firstUse.has(assetId)) firstUse.set(assetId, id)
  }
  for (const asset of project.assets) {
    const old = asset.originBoardId
    if (
      !old ||
      !previous.has(old) ||
      current.get(old)?.has(asset.id) ||
      isReference(project, asset)
    )
      continue
    const next =
      source.get(asset.id) ??
      images.get(asset.id) ??
      (previous.get(old)?.has(asset.id) ? firstUse.get(asset.id) : undefined)
    if (next) asset.originBoardId = next
  }
}

// Called on applyAction's private copy. Planning and applying are one undoable operation.
export function organizePageBoards(project: Project, pageIds?: string[]) {
  project.board ??= { items: [] }
  const plan = pageBoardPlan(project, pageIds)
  if (plan.create + (project.boards?.length ?? 0) >= maxProjectBoards)
    throw new Error(`整理后超过 ${maxProjectBoards} 张画布，请先整理未使用的画布`)
  const allocateId = allocate(project)
  const boards = allBoards(project)
  const previous = new Map<string, Set<string>>()
  for (const { board, boardId } of workspaces(project)) {
    if (board.items.some((i) => plan.moves.has(i.id)))
      previous.set(boardId ?? 'default', boardAssetIds(project, boardId))
  }
  const grouped = new Set(
    plan.rows.flatMap((r) => r.pieces.flatMap((b) => (b.group ? [b.group] : []))),
  )
  for (const board of boards) {
    for (const i of board.items) {
      if (!plan.moves.has(i.id)) continue
      if (isGenerationCard(i) && (i.status === 'queued' || i.status === 'running'))
        throw new Error('镜头仍在生图，请完成后再整理')
      if (i.locked)
        throw new Error('需要移动的节点已锁定，请先解锁「' + (i.title ?? '画布节点') + '」')
    }
    board.items = board.items.filter((i) => !plan.moves.has(i.id))
    if (board.groups)
      board.groups = board.groups.filter((g) => {
        if (grouped.has(g)) return false
        if (!g.memberIds.length) return true
        g.memberIds = g.memberIds.filter((id) => !plan.moves.has(id))
        return g.memberIds.length > 0
      })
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
      if (!board.name || recipeBoard(board) || /·\s*(全书|右起|左起)$/u.test(board.name))
        board.name = page.name.slice(0, 100).trim() || '漫画页'
      if (!board.group || recipeBoard(board)) board.group = '页面画布'
    }
    board.homePageId = page.id
    for (const v of row.missing)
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
    const priority = (part: Block) => {
      if (part.items.some((i) => i.kind === 'page' && i.pageId === page.id)) return 0
      return part.items.some((i) => i.kind === 'page') ? 1 : 2
    }
    for (const block of row.pieces.sort((a, b) => priority(a) - priority(b)))
      installPiece(board, block)
    if (board.items.length > maxBoardItems)
      throw new Error(`单页画布超过 ${maxBoardItems} 个节点，请先精简该页的镜头`)
  }
  moveWorkImages(project, previous)
  syncWorkspaceLinks(project)
}

export function placeVariant(project: Project, source: Page, copy: Page, sourceItemId?: string) {
  const boards = allBoards(project)
  const contains = (b: Board) =>
    b.items.some(
      (i) =>
        i.kind === 'page' && i.pageId === source.id && (!sourceItemId || i.id === sourceItemId),
    )
  const board =
    boards.find((b) => contains(b) && isPageHome(project, b, source.id)) ?? boards.find(contains)
  if (!board) {
    if (sourceItemId) throw new Error('来源节点已变更，请重新选择')
    if (pageSlot(project, source.id)) organizePageBoards(project, [source.id])
    return
  }
  const item = board.items.find(
    (i) => i.kind === 'page' && i.pageId === source.id && (!sourceItemId || i.id === sourceItemId),
  )!
  const size = { width: item.width, height: item.height }
  // Use the free side of the page before putting a variant beyond its recipe group.
  const right = beside(board, size, { x: item.x + item.width + 64, y: item.y })
  let location = right
  if (right.y !== item.y || right.x > item.x + item.width + 64) {
    const left =
      Math.min(item.x, ...board.items.filter((i) => i.kind === 'page').map((i) => i.x)) -
      item.width -
      64
    const alternative = beside(board, size, { x: left, y: item.y })
    if (alternative.x < item.x && alternative.y === item.y) location = alternative
  }
  board.items.push({
    id: allocate(project)('card/' + copy.id),
    kind: 'page',
    pageId: copy.id,
    ...size,
    ...location,
  })
}

// Keep the selected card on its source board. Assigning from another workspace
// must neither steal an unrelated page's tab nor relocate the previous drawing.
export function bindPageHome(project: Project, page: Page, removedId?: string) {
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
  for (const b of prior) if (b !== owner) delete b.homePageId
  owner.homePageId = slot.id
}

// If the selected version changes, follow that version on its own board. A
// deleted board/node leaves a repairable portal rather than a stale screenshot.
export function syncWorkspaceLinks(project: Project) {
  const owners = new Map<string, string | undefined>()
  for (const { board, boardId } of workspaces(project)) {
    for (const i of board.items) owners.set(i.id, boardId)
    if (!board.homePageId) continue
    const slot = pageSlot(project, board.homePageId)
    const present = board.items.filter((i): i is PageCard => i.kind === 'page')
    const chosen =
      slot &&
      (present.find((i) => i.pageId === slot.id) ??
        present.find((i) => pageSlot(project, i.pageId) === slot))
    if (chosen) board.homePageId = chosen.pageId
    else delete board.homePageId
  }
  for (const board of allBoards(project))
    for (const i of board.items) {
      if (i.kind === 'portal' && i.target.itemId && owners.has(i.target.itemId))
        i.target.boardId = owners.get(i.target.itemId)
    }
}
