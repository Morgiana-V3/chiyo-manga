import {
  allBoardItems,
  isGenerationCard,
  outputAsset,
  type BlockingCard,
  type GenerationCard,
} from '../../../shared/board'
import { defaultBinding } from '../../../shared/book-spreads'
import { readingPanels } from '../../../shared/panel-order'
import type { Project } from '../../../shared/model'
import type { BlockingLayout, BlockingLink } from '../../../shared/scene-blocking'

export type BlockingStep = {
  title: string
  layout?: BlockingLayout
  unavailable?: string
}
export type BlockingSequence = {
  id: string
  name: string
  steps: BlockingStep[]
  index: number
}

// Follow only the chosen branch. A fork represents alternatives, never two
// consecutive cuts. A frozen predecessor deliberately ends the live chain.
function linkedSequence(plans: Map<string, BlockingCard>, current: BlockingCard) {
  const nodes = [current]
  const seen = new Set([current.id])
  let first = current
  while (first.previous && 'sourceCardId' in first.previous) {
    const prev = plans.get(first.previous.sourceCardId)
    if (!prev || seen.has(prev.id)) break
    nodes.unshift(prev)
    seen.add(prev.id)
    first = prev
  }
  const successors = new Map<string, BlockingCard[]>()
  for (const node of plans.values()) {
    const prev = node.previous
    if (prev && 'sourceCardId' in prev) {
      const next = successors.get(prev.sourceCardId) ?? []
      next.push(node)
      successors.set(prev.sourceCardId, next)
    }
  }
  let last = current
  while (true) {
    const next = successors.get(last.id)
    if (next?.length !== 1 || seen.has(next[0].id)) break
    last = next[0]
    seen.add(last.id)
    nodes.push(last)
  }
  const steps: BlockingStep[] = []
  if (first.previous && 'snapshot' in first.previous) {
    steps.push({ title: '已固定的上一格', layout: first.previous.snapshot })
  }
  const index = Math.max(1, steps.length + nodes.indexOf(current))
  for (const node of nodes) {
    steps.push({ title: node.title || '第 ' + (steps.length + 1) + ' 格', layout: node.layout })
  }
  return { id: 'chain', name: '站位连线', steps, index }
}

// Page order comes from the manuscript, including its custom reading order.
// Never bridge a missing shot or silently pick one of several conflicting drafts.
export function blockingSequences(project: Project, card: BlockingCard, draft: BlockingLayout) {
  const all = allBoardItems(project)
  const plans = new Map(
    all.filter((item) => item.kind === 'blocking').map((item) => [item.id, item]),
  )
  const current = { ...card, layout: draft }
  plans.set(current.id, current)
  const list: BlockingSequence[] = []
  const chain = linkedSequence(plans, current)
  if (chain.steps.length > 1) list.push(chain)

  function source(link?: BlockingLink) {
    return link && 'sourceCardId' in link ? link.sourceCardId : undefined
  }
  const pageIds = new Set<string>()
  const shots = new Map<string, GenerationCard[]>()
  for (const shot of all) {
    if (!isGenerationCard(shot) || !shot.targetPanel || !shot.blocking) continue
    const { pageId, panelId } = shot.targetPanel
    if (source(shot.blocking) === current.id) pageIds.add(pageId)
    const key = pageId + '/' + panelId
    const batch = shots.get(key) ?? []
    batch.push(shot)
    shots.set(key, batch)
  }
  const dir = (project.binding ?? defaultBinding).direction
  for (const page of project.pages) {
    if (!pageIds.has(page.id)) continue
    const panels = readingPanels(page, dir)
    let anchor = -1
    const steps = panels.map((panel, i): BlockingStep => {
      const title = panel.name || '第 ' + (i + 1) + ' 格'
      const batch = shots.get(page.id + '/' + panel.id) ?? []
      const images = page.layers.filter(
        (l) => l.kind === 'image' && !l.imageMask && l.parentId === panel.id && l.assetId,
      )
      const adopted = batch.filter((shot) => images.some((l) => l.assetId === outputAsset(shot)))
      const matches = batch.filter((shot) => source(shot.blocking) === current.id)
      let use = adopted.length ? adopted : batch
      if (matches.length) {
        use = matches
        if (anchor < 0) anchor = i
      }
      const layouts = use.flatMap((shot) => {
        const link = shot.blocking
        if (!link) return []
        if ('snapshot' in link) return [link.snapshot]
        const plan = plans.get(link.sourceCardId)
        return plan ? [plan.layout] : []
      })
      if (layouts.length === 0) return { title, unavailable: '本格尚未关联站位图' }
      if (
        layouts.some(
          (layout) =>
            layout !== layouts[0] && JSON.stringify(layout) !== JSON.stringify(layouts[0]),
        )
      ) {
        return { title, unavailable: '本格有多份站位，请先在画格中采用一份' }
      }
      return { title, layout: layouts[0] }
    })
    if (anchor < 0 || steps.length < 2 || steps.filter((s) => s.layout).length < 2) continue
    let index = Math.max(1, anchor)
    if (!steps[index - 1].layout && steps[index + 1]?.layout) index++
    list.push({ id: page.id, name: '漫画页 · ' + page.name, steps, index })
  }
  return list
}
