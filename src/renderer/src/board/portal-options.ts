import { folioLabel } from '../../../shared/book-spreads'
import { outputAsset } from '../../../shared/board'
import { nodeName, type PortalSource, type PortalTarget } from '../../../shared/board-portals'
import { publicationPages, type Project } from '../../../shared/model'
import { railSafeLeft, type BoardBox } from './geometry'

export const portalDragType = 'application/x-chiyo-portal'
export const portalDraftSize = { width: 204, height: 80 }

interface PortalOption {
  id: string
  kind: PortalSource['kind'] | 'board'
  name: string
  detail: string
  reusable: boolean
}
interface BoardOption {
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

// The primary board has no ID. Keep it distinct from a missing or invalid drop.
export function draggedPortalTarget(
  value: string,
  project: Project,
  owner?: string,
): PortalTarget | undefined {
  if (value === project.id + '/default') return owner ? {} : undefined
  const board = project.boards?.find((b) => value === project.id + '/' + b.id)
  if (board && board.id !== owner) return { boardId: board.id }
}

export function portalBoards(project: Project, owner?: string): BoardOption[] {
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
        if (item.kind === 'portal') continue
        const page = item.kind === 'page' ? pages.get(item.pageId) : undefined
        let detail = labels[item.kind]
        if (page) {
          detail = '正稿'
          if (page.adopted === false) detail = page.variantGroupId ? '备选' : '草稿'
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

export function filterPortalBoards(rows: BoardOption[], search: string) {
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
      )
        continue
      // A page qualifier applies to the board, even if a node mentions a different page.
      if (page) return []
      if (!row.keywords.includes(word)) queries.push(word)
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

// Coordinates are in the visible part of the stage, independent of world zoom.
export function portalMenuBox(anchor: BoardBox, view: { width: number; height: number }) {
  const left = view.width >= 480 ? railSafeLeft : 8
  const width = Math.max(0, Math.min(544, view.width - left - 8))
  const height = Math.max(0, Math.min(width < 438 ? 308 : 248, view.height - 16))
  const top = view.height >= height + 74 ? 64 : 8
  const bottom = view.height - (view.height >= top + height + 64 ? 60 : 8)
  const fit = (n: number, lo: number, hi: number) =>
    Math.round(Math.min(Math.max(lo, n), Math.max(lo, hi)))
  const above = anchor.y - height - 8
  const below = anchor.y + anchor.height + 8
  const beside = below + height > bottom && above < top
  let preferredX = anchor.x
  let preferredY = below + height <= bottom ? below : above
  if (beside) {
    preferredY = anchor.y + 12
    if (anchor.x + anchor.width + width + 16 <= view.width) preferredX += anchor.width + 8
    else if (anchor.x - width - 8 >= left) preferredX -= width + 8
  }
  return {
    x: fit(preferredX, left, view.width - width - 8),
    y: fit(preferredY, top, bottom - height),
    width,
    height,
  }
}
