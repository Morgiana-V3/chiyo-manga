/** 提取验收所依赖的页面与邻页内容，判断修改后哪些结论需要重新检查。 */
import type { Page, Project } from '@/shared/schema/project'
import { reviewKeys, type ReviewKey } from '@/shared/schema/review'
import { UserIssue } from '@/shared/outcome'
import { allBoardItems, storyboardView } from '@/shared/board/element'
import { visiblePrintLayers, orderedLayers } from '@/shared/layer/layers'
import { publicationPages } from '@/shared/model'
import { pageSlot } from '@/shared/book/page-workspaces'

/**
 * 读取当前页及相关信息供验收使用，页面不存在时给出提示。
 * @example reviewContext(project, pageId)
 */
export const reviewContext = (project: Project, pageId: string) => {
  const page = project.pages.find((p) => p.id === pageId)
  if (!page) {
    throw new UserIssue('验收构图已不存在')
  }
  const pages = publicationPages(project)
  const slot = pageSlot(project, pageId)
  const i = pages.findIndex((entry) => entry.page.id === slot?.id)
  return {
    previous: i > 0 ? pages[i - 1].page : undefined,
    current: page,
    next: i >= 0 ? pages[i + 1]?.page : undefined,
    folio: i >= 0 ? pages[i].start : undefined,
  }
}

// 以读者实际看到的画面判断。移动卡片、更新提示词、锁定图层或勾选检查项本身不会让验收失效。
const visual = (project: Project, page: Page) => {
  const art: string[] = []
  const dialogue: string[] = []
  for (const layer of orderedLayers(visiblePrintLayers(page))) {
    const part = layer.kind === 'text' || layer.kind === 'balloon' ? dialogue : art
    part.push(
      JSON.stringify({
        ...layer,
        name: undefined,
        locked: undefined,
        notes: undefined,
        editBrief: undefined,
        prompt: undefined,
        referenceIds: undefined,
        regions: undefined,
        imageVersions: undefined,
        continuityReview: undefined,
        panelStatus: undefined,
        sceneCamera: undefined,
        storyboardTechniques: undefined,
        storyboardShot: storyboardView(project, page, layer),
      }),
    )
  }
  return {
    art: JSON.stringify([page.width, page.height, page.spread, art]),
    dialogue: JSON.stringify([page.story, dialogue]),
  }
}

const affectedChecks = (before: Project, after: Project, edited?: ReadonlySet<string>) => {
  const cache = new Map<string, { art: boolean; dialogue: boolean }>()
  const change = (a?: Page, b?: Page) => {
    if (a?.id !== b?.id) return { art: true, dialogue: true }
    if (!a || !b || (edited && !edited.has(a.id))) return { art: false, dialogue: false }
    const saved = cache.get(a.id)
    if (saved) return saved
    const from = visual(before, a)
    const to = visual(after, b)
    const result = { art: from.art !== to.art, dialogue: from.dialogue !== to.dialogue }
    cache.set(a.id, result)
    return result
  }

  const affected = new Map<string, Set<ReviewKey>>()
  return (pageId: string) => {
    const existing = affected.get(pageId)
    if (existing) return existing
    const pending = new Set<ReviewKey>()
    affected.set(pageId, pending)
    if (!before.pages.some((p) => p.id === pageId) || !after.pages.some((p) => p.id === pageId))
      return pending
    const a = reviewContext(before, pageId)
    const b = reviewContext(after, pageId)
    const current = change(a.current, b.current)
    const neighbors = [change(a.previous, b.previous), change(a.next, b.next)]
    if (
      current.art ||
      (before.binding?.direction ?? 'rtl') !== (after.binding?.direction ?? 'rtl')
    ) {
      for (const key of reviewKeys) {
        pending.add(key)
      }
    }
    if (current.dialogue) {
      pending.add('story')
      pending.add('expression')
    }
    if (neighbors.some((n) => n.art)) {
      pending.add('space')
      pending.add('character')
    }
    if (neighbors.some((n) => n.art || n.dialogue)) {
      pending.add('action')
    }
    return pending
  }
}

/**
 * 根据编辑前后的工程变化更新相关页面的验收状态。
 * @example refreshPageReviews(before, after, edited)
 */
export const refreshPageReviews = (
  before: Project,
  after: Project,
  edited?: ReadonlySet<string>,
) => {
  const affected = affectedChecks(before, after, edited)
  for (const item of allBoardItems(after)) {
    if (item.kind !== 'review') {
      continue
    }
    const { pageId, checks } = item.review
    if (!pageId || !checks) {
      continue
    }
    for (const key of affected(pageId)) {
      if (checks[key]?.status === 'pass') {
        delete checks[key]
      }
    }
  }
}

// 合并可能把一个人的通过结论与另一个人的重绘组合起来。只有原审阅人看过合并后的实际内容时才保留通过状态。
/**
 * 合并本地和磁盘修改后重新核对验收记录。
 * @example reconcileReviews(local, incoming, merged)
 */
export const reconcileReviews = (local: Project, incoming: Project, merged: Project) => {
  const sources = [local, incoming].map((p) => ({
    changed: affectedChecks(p, merged),
    cards: new Map(
      allBoardItems(p)
        .filter((i) => i.kind === 'review')
        .map((i) => [i.id, i.review]),
    ),
  }))
  for (const item of allBoardItems(merged)) {
    if (item.kind !== 'review') {
      continue
    }
    const { pageId, checks } = item.review
    if (!pageId || !checks) {
      continue
    }
    for (const key of reviewKeys) {
      const vote = checks[key]
      if (vote?.status !== 'pass') {
        continue
      }
      const isValid = sources.some(({ cards, changed }) => {
        const original = cards.get(item.id)
        const row = original?.checks?.[key]
        return (
          original?.pageId === pageId &&
          row?.status === 'pass' &&
          row.by === vote.by &&
          !changed(pageId).has(key)
        )
      })
      if (!isValid) {
        delete checks[key]
      }
    }
  }
}
