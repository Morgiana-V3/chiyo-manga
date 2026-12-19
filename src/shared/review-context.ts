import { allBoardItems, storyboardView } from './board'
import { visiblePrintLayers, orderedLayers } from './layers'
import { publicationPages, type Page, type Project } from './model'
import { pageSlot } from './page-workspaces'
import { reviewKeys, type ReviewKey } from './page-review'

export function reviewContext(project: Project, pageId: string) {
  const page = project.pages.find((p) => p.id === pageId)
  if (!page) throw new Error('验收构图已不存在')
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

// Compare what the reader sees. Moving a board card, editing a prompt, locking
// a layer, or checking a panel off must not itself invalidate an approval.
function visual(project: Project, page: Page) {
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

function affectedChecks(before: Project, after: Project, edited?: ReadonlySet<string>) {
  const cache = new Map<string, { art: boolean; dialogue: boolean }>()
  function change(a?: Page, b?: Page) {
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
    if (current.art || (before.binding?.direction ?? 'rtl') !== (after.binding?.direction ?? 'rtl'))
      for (const key of reviewKeys) pending.add(key)
    if (current.dialogue) {
      pending.add('story')
      pending.add('expression')
    }
    if (neighbors.some((n) => n.art)) {
      pending.add('space')
      pending.add('character')
    }
    if (neighbors.some((n) => n.art || n.dialogue)) pending.add('action')
    return pending
  }
}

export function refreshPageReviews(before: Project, after: Project, edited?: ReadonlySet<string>) {
  const affected = affectedChecks(before, after, edited)
  for (const item of allBoardItems(after)) {
    if (item.kind !== 'review') continue
    const { pageId, checks } = item.review
    if (!pageId || !checks) continue
    for (const key of affected(pageId)) if (checks[key]?.status === 'pass') delete checks[key]
  }
}

// A merge can combine one person's verdict with someone else's redrawn
// panel. Keep an approval only if the same reviewer saw the resulting content.
export function reconcileReviews(local: Project, incoming: Project, merged: Project) {
  const sources = [local, incoming].map((p) => ({
    changed: affectedChecks(p, merged),
    cards: new Map(
      allBoardItems(p)
        .filter((i) => i.kind === 'review')
        .map((i) => [i.id, i.review]),
    ),
  }))
  for (const item of allBoardItems(merged)) {
    if (item.kind !== 'review') continue
    const { pageId, checks } = item.review
    if (!pageId || !checks) continue
    for (const key of reviewKeys) {
      const vote = checks[key]
      if (vote?.status !== 'pass') continue
      const valid = sources.some(({ cards, changed }) => {
        const original = cards.get(item.id)
        const row = original?.checks?.[key]
        return (
          original?.pageId === pageId &&
          row?.status === 'pass' &&
          row.by === vote.by &&
          !changed(pageId).has(key)
        )
      })
      if (!valid) delete checks[key]
    }
  }
}
