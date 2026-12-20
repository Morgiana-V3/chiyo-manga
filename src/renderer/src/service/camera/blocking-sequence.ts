/** 从同一场景的多次站位记录整理动作步骤和对照序列，供连续性检查。 */
import {
  allBoardItems,
  cameraScene,
  type CameraCard,
  isGenerationCard,
  outputAsset,
  type BlockingCard,
  type GenerationCard,
} from '@/shared/board/element'
import { defaultBinding } from '@/shared/book/book-spreads'
import { readingPanels } from '@/shared/panel/panel-order'
import type { Project } from '@/shared/model'
import { bindStage } from '@/shared/stage/stage-model'
import { planLens } from '@/shared/camera/camera-stage'
import type { BlockingLayout, BlockingLink } from '@/shared/blocking/scene-blocking'

export type BlockingStep = {
  /** 站位步骤在预览列表中的名称。 */
  title: string
  /** 当前步骤可以显示的站位，目标失效时可能为空。 */
  layout?: BlockingLayout
  /** 无法预览此步骤的原因，可预览时省略。 */
  unavailable?: string
  /** 是否为尚未提交的试排，默认否。 */
  trial?: boolean
  /** 同一步可切换的镜头选项，无需切换时省略。 */
  choices?: {
    /** 选择镜头时使用的标识。 */
    value: string
    /** 镜头选项显示名。 */
    label: string
    /** 切换到该镜头时使用的站位布局。 */
    layout: BlockingLayout
  }[]
}
export type BlockingSequence = {
  /** 连续站位预览的标识。 */
  id: string
  /** 连续镜头组的显示名称。 */
  name: string
  /** 按预览顺序排列的站位步骤。 */
  steps: BlockingStep[]
  /** 当前步骤的数组下标，从零开始。 */
  index: number
}

// 只跟随选定分支。分叉代表备选方案，冻结的上一步会终止实时联动。
const linkedSequence = (
  plans: Map<string, BlockingCard>,
  current: BlockingCard,
  resolve: (layout: BlockingLayout, id?: string) => Partial<BlockingStep>,
) => {
  const nodes = [current]
  const seen = new Set([current.id])
  let first = current
  while (first.previous && 'sourceCardId' in first.previous) {
    const prev = plans.get(first.previous.sourceCardId)
    if (!prev || seen.has(prev.id)) {
      break
    }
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
    if (next?.length !== 1 || seen.has(next[0].id)) {
      break
    }
    last = next[0]
    seen.add(last.id)
    nodes.push(last)
  }
  const steps: BlockingStep[] = []
  if (first.previous && 'snapshot' in first.previous) {
    steps.push({ title: '已固定的上一格', ...resolve(first.previous.snapshot) })
  }
  const index = Math.max(1, steps.length + nodes.indexOf(current))
  for (const node of nodes) {
    steps.push({
      title: node.title || '第 ' + (steps.length + 1) + ' 格',
      ...resolve(node.layout, node.id),
    })
  }
  return { id: 'chain', name: '站位连线', steps, index }
}

// 镜头顺序跟随书稿和自定义读序，不能越过缺失镜头，也不能在冲突草稿中自行选择。
/**
 * 整理调度方案及其关联镜头的顺序，纳入正在预览的草稿。
 * @example blockingSequences({ project, card, draft, selectedCameraId })
 */
export const blockingSequences = ({
  project,
  card,
  draft,
  selectedCameraId,
}: {
  project: Project
  card: BlockingCard
  draft: BlockingLayout
  selectedCameraId?: string
}) => {
  const all = allBoardItems(project)
  const plans = new Map(
    all.filter((item) => item.kind === 'blocking').map((item) => [item.id, item]),
  )
  const current = { ...card, layout: draft }
  plans.set(current.id, current)
  const cameras = new Map<string, CameraCard>()
  const byPlan = new Map<string, CameraCard[]>()
  for (const item of all) {
    if (item.kind !== 'camera') {
      continue
    }
    cameras.set(item.id, item)
    if (!item.blocking || !('sourceCardId' in item.blocking)) {
      continue
    }
    const id = item.blocking.sourceCardId
    const batch = byPlan.get(id) ?? []
    batch.push(item)
    byPlan.set(id, batch)
  }
  const list: BlockingSequence[] = []
  const chain = linkedSequence(plans, current, (layout, id) => {
    const attached = id ? byPlan.get(id) : undefined
    if (attached?.length === 1) return { layout: cameraScene(project, attached[0], layout) }
    if (attached?.length) {
      const choices = attached.map((camera, i) => ({
        value: camera.id,
        label: i + 1 + ' · ' + (camera.title || '镜头'),
        layout: cameraScene(project, camera, layout),
      }))
      const selected =
        id === current.id ? choices.find((item) => item.value === selectedCameraId) : undefined
      return { layout: selected?.layout, choices, unavailable: '请选择取景镜头' }
    }
    if (layout.stage && !layout.lens)
      return { layout: bindStage({ ...layout, lens: planLens(layout) }, project), trial: true }
    return { layout: bindStage(layout, project) }
  })
  if (chain.steps.length > 1) {
    list.push(chain)
  }

  const source = (link?: BlockingLink) => {
    if (!link || !('sourceCardId' in link)) return
    const camera = cameras.get(link.sourceCardId)
    if (!camera) return link.sourceCardId
    if (camera.blocking && 'sourceCardId' in camera.blocking) return camera.blocking.sourceCardId
  }
  const layoutFor = (link: BlockingLink) => {
    if ('snapshot' in link) return bindStage(link.snapshot, project)
    const camera = cameras.get(link.sourceCardId)
    const id = source(link)
    const plan = id && plans.get(id)
    if (camera) return cameraScene(project, camera, plan ? plan.layout : undefined)
    return plan ? bindStage(plan.layout, project) : undefined
  }
  const pageIds = new Set<string>()
  const shots = new Map<string, GenerationCard[]>()
  for (const shot of all) {
    if (!isGenerationCard(shot) || !shot.targetPanel || !shot.blocking) {
      continue
    }
    const { pageId, panelId } = shot.targetPanel
    if (source(shot.blocking) === current.id) {
      pageIds.add(pageId)
    }
    const key = pageId + '/' + panelId
    const batch = shots.get(key) ?? []
    batch.push(shot)
    shots.set(key, batch)
  }
  const dir = (project.binding ?? defaultBinding).direction
  for (const page of project.pages) {
    if (!pageIds.has(page.id)) {
      continue
    }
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
      const candidates = matches.length ? matches : batch
      const selected =
        selectedCameraId && matches.length
          ? matches.filter(
              (shot) =>
                shot.blocking &&
                'sourceCardId' in shot.blocking &&
                shot.blocking.sourceCardId === selectedCameraId,
            )
          : []
      const used = candidates.filter((shot) => adopted.includes(shot))
      const use = [selected, used].find((group) => group.length) ?? candidates
      if (matches.length && anchor < 0) {
        anchor = i
      }
      const layouts = use.flatMap((shot) => {
        const link = shot.blocking
        if (!link) return []
        const layout = layoutFor(link)
        return layout ? [layout] : []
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
    if (anchor < 0 || steps.length < 2) {
      continue
    }
    let index = Math.max(1, anchor)
    if (!steps[index - 1].layout && steps[index + 1]?.layout) {
      index++
    }
    list.push({ id: page.id, name: '漫画页 · ' + page.name, steps, index })
  }
  return list
}
