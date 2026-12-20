/** 根据页面间的关联关系整理连续画稿序列。 */
import type { BoardElement } from '@/shared/schema/board'
import type { Page, Project } from '@/shared/schema/project'
import { publicationPages } from '@/shared/model'

import { workspaces } from './page-workspaces'

type Sheet = Extract<BoardElement, { kind: 'page' }>
type Sequence = {
  boardId?: string
  currentId: string
  portals: [string, string]
  previous: Page
  current: Page
  next: Page
  start: number
  end: number
}

// 明确链接到某张构图才固定相邻版本。画布联动跟随正稿，不能悄悄改变对照对象。
/**
 * 按正式页序整理通过画布关联的连续页面。
 * @example linkedPageSequences(project)
 */
export const linkedPageSequences = (project: Project): Sequence[] => {
  const boards = workspaces(project)
  const book = publicationPages(project)
  const slots = new Map(book.map(({ page }, i) => [page.variantGroupId ?? page.id, i]))
  const pages = new Map(project.pages.map((page) => [page.id, page]))
  const sources = new Map<string, { boardId?: string; pageId: string }>()
  for (const { boardId, board } of boards) {
    for (const item of board.items) {
      if (item.kind === 'page') {
        sources.set(item.id, { boardId, pageId: item.pageId })
      }
    }
  }
  const sequences: Sequence[] = []
  for (const { boardId, board } of boards) {
    if (!board.groups?.length) {
      continue
    }
    const byId = new Map(board.items.map((item) => [item.id, item]))
    for (const group of board.groups) {
      const items = group.memberIds.map((id) => byId.get(id))
      const local = items.filter((item): item is Sheet => item?.kind === 'page')
      if (local.length !== 1) {
        continue
      }
      const current = pages.get(local[0].pageId)
      if (!current) {
        continue
      }
      const i = slots.get(current.variantGroupId ?? current.id)
      if (i === undefined || i === 0 || !book[i + 1]) {
        continue
      }
      const matches = items.flatMap((item) => {
        if (item?.kind !== 'portal' || !item.target.itemId) return []
        const source = sources.get(item.target.itemId)
        if (!source || source.boardId !== item.target.boardId || source.boardId === boardId)
          return []
        const page = pages.get(source.pageId)
        if (!page) return []
        return [{ id: item.id, page, slot: slots.get(page.variantGroupId ?? page.id) }]
      })
      const prev = matches.filter((m) => m.slot === i - 1)
      const next = matches.filter((m) => m.slot === i + 1)
      if (prev.length !== 1 || next.length !== 1) {
        continue
      }
      sequences.push({
        boardId,
        currentId: local[0].id,
        portals: [prev[0].id, next[0].id],
        previous: prev[0].page,
        current,
        next: next[0].page,
        start: book[i - 1].start,
        end: book[i + 1].end,
      })
    }
  }
  return sequences
}
