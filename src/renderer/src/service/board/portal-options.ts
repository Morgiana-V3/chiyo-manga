/** 整理跨画布联动候选，解析拖入目标并限制选择菜单的位置。 */
import { folioLabel } from '@/shared/book/book-spreads'
import { outputAsset } from '@/shared/board/element'
import { nodeName, type PortalSource, type PortalTarget } from '@/shared/board/board-portals'
import { publicationPages, type Project } from '@/shared/model'

import { railSafeLeft, type BoardBox } from './board-geometry'

export const portalDragType = 'application/x-chiyo-portal'
export const portalDraftSize = { width: 204, height: 80 }

type PortalOption = {
  id: string
  kind: PortalSource['kind'] | 'board'
  name: string
  detail: string
  reusable: boolean
}
type BoardOption = {
  key: string
  id?: string
  name: string
  keywords: string
  start?: number
  end?: number
  options: PortalOption[]
}

const labels = {
  blocking: '站位图',
  camera: '3D 镜头',
  review: '验收单',
  page: '漫画页',
  image: '图片',
  text: '文字',
  'nai-v5': 'V5 生图',
  'gpt-image': 'GPT 生图',
}

// 主画布没有编号，需要与无目标或无效拖放区分。
/**
 * 解析拖入的画布链接，目标无效或指向自身时返回 undefined。
 * @example draggedPortalTarget(value, project, owner)
 */
export const draggedPortalTarget = (
  value: string,
  project: Project,
  owner?: string,
): PortalTarget | undefined => {
  if (value === project.id + '/default') return owner ? {} : undefined
  const board = project.boards?.find((b) => value === project.id + '/' + b.id)
  if (board && board.id !== owner) return { boardId: board.id }
}

/**
 * 列出当前节点可以链接到的其他画布。
 * @example portalBoards(project, owner)
 */
export const portalBoards = (project: Project, owner?: string): BoardOption[] => {
  const positions = new Map(publicationPages(project).map((p) => [p.page.id, p]))
  const pages = new Map(project.pages.map((p) => [p.id, p]))
  const sources = [
    { id: undefined, board: project.board },
    ...(project.boards ?? []).map((board) => ({ id: board.id, board })),
  ]
  return sources
    .filter((s) => s.id !== owner)
    .map(({ id, board }) => {
      const position = board?.homePageId ? positions.get(board.homePageId) : undefined
      const number = position ? folioLabel(position.start, position.end) : ''
      const name = [number, board?.name ?? '画布 1'].filter(Boolean).join(' · ')
      const options: PortalOption[] = [
        {
          id: '',
          kind: 'board',
          name: '整张画布',
          detail: position ? '跟随正稿' : '画布入口',
          reusable: false,
        },
      ]
      for (const item of board?.items ?? []) {
        if (item.kind === 'portal') {
          continue
        }
        const page = item.kind === 'page' ? pages.get(item.pageId) : undefined
        let detail = labels[item.kind]
        if (page) {
          detail = '正稿'
          if (page.adopted === false) {
            detail = page.variantGroupId ? '备选' : '草稿'
          }
        }
        options.push({
          id: item.id,
          kind: item.kind,
          name: nodeName(project, item),
          detail,
          reusable: !!outputAsset(item),
        })
      }
      return {
        key: id ?? 'default',
        id,
        name,
        options,
        start: position?.start,
        end: position?.end,
        keywords: [name, board?.group, position?.page.name].join(' ').toLocaleLowerCase(),
      }
    })
    .sort((a, b) => (a.start ?? 0) - (b.start ?? 0))
}

/**
 * 按搜索词筛选画布跳转目标。
 * @example filterPortalBoards(rows, search)
 */
export const filterPortalBoards = (rows: BoardOption[], search: string) => {
  const terms = search.trim().toLocaleLowerCase().split(/\s+/u)
  if (!terms[0]) return rows
  return rows.flatMap((row) => {
    const queries: string[] = []
    for (const word of terms) {
      const page = /^(?:p|第)0*(\d+)页?$/u.exec(word)
      const number = Number(page?.[1] ?? word)
      if (
        row.start &&
        row.end &&
        number >= row.start &&
        number <= row.end &&
        Number.isInteger(number)
      ) {
        continue
      }
      // 页码筛选限定画布归属，节点里提及其他页不改变结果。
      if (page) return []
      if (!row.keywords.includes(word)) {
        queries.push(word)
      }
    }
    if (!queries.length) return [row]
    const options = row.options.filter((o) => {
      const body = [o.name, o.detail, o.kind === 'board' ? '画布' : labels[o.kind]]
        .join(' ')
        .toLocaleLowerCase()
      return queries.every((q) => body.includes(q))
    })
    return options.length ? [{ ...row, options }] : []
  })
}

// 坐标以画布可见部分为准，独立于内容缩放。
/**
 * 按锚点和视口范围安排画布跳转菜单。
 * @example portalMenuBox(anchor, view)
 */
export const portalMenuBox = (anchor: BoardBox, view: { width: number; height: number }) => {
  const left = view.width >= 480 ? railSafeLeft : 8
  const width = Math.max(0, Math.min(544, view.width - left - 8))
  const height = Math.max(0, Math.min(width < 438 ? 308 : 248, view.height - 16))
  const top = view.height >= height + 74 ? 64 : 8
  const bottom = view.height - (view.height >= top + height + 64 ? 60 : 8)
  const fit = (n: number, lo: number, hi: number) =>
    Math.round(Math.min(Math.max(lo, n), Math.max(lo, hi)))
  const above = anchor.y - height - 8
  const below = anchor.y + anchor.height + 8
  const isBeside = below + height > bottom && above < top
  let preferredX = anchor.x
  let preferredY = below + height <= bottom ? below : above
  if (isBeside) {
    preferredY = anchor.y + 12
    if (anchor.x + anchor.width + width + 16 <= view.width) {
      preferredX += anchor.width + 8
    } else if (anchor.x - width - 8 >= left) {
      preferredX -= width + 8
    }
  }
  return {
    x: fit(preferredX, left, view.width - width - 8),
    y: fit(preferredY, top, bottom - height),
    width,
    height,
  }
}
