/** 管理漫画页候选与正稿，按分镜脚本建立可追溯的页面。 */
import { scriptPages, storyQuotations, type ScriptShot } from '@/shared/script/story-layout'
import { storyAnchor, lineSnapshot } from '@/shared/script/story-links'
import { panelSignature } from '@/shared/script/draft-studio'
import type { Page } from '@/shared/model'
import { state } from '@/renderer/src/service/editor/session'
import { commandService } from '@/renderer/src/service/editor/command'

/**
 * 将页面复制为备选构图并返回新标识，未创建时返回 undefined。
 * @example const copyId = await pageService.duplicatePageVariant(page.id)
 */
const duplicatePageVariant = async (
  sourcePageId: string,
  sourceItemId?: string,
): Promise<string | undefined> => {
  const source = state.value?.project.pages.find((entry) => entry.id === sourcePageId)
  if (!source) {
    return undefined
  }
  const newPageId = crypto.randomUUID()
  const existingCount = state.value!.project.pages.filter(
    (p) => (p.variantGroupId ?? p.id) === (source.variantGroupId ?? source.id),
  ).length
  const baseName = source.name.replace(/\s*·\s*方案\s*\d+$/, '')
  const operationResult = await commandService.execute({
    type: 'page.duplicate-variant',
    place: true,
    sourceItemId,
    sourcePageId,
    newPageId,
    name: `${baseName.slice(0, 186)} · 方案 ${existingCount + 1}`,
  })
  if (operationResult.success) {
    return newPageId
  }
  return undefined
}

/**
 * 将指定备选构图设为该页正稿。
 * @example await pageService.adoptPageVariant(page.id)
 */
const adoptPageVariant = async (pageId: string) => {
  return commandService.execute({ type: 'page.adopt-variant', pageId })
}

/**
 * 按每页镜头数和阅读方向生成与脚本关联的页面。
 * @example pageService.getLinkedScriptPages({ sequence, paper, perPage, direction })
 */
const linkedScriptPages = ({
  sequence,
  paper,
  perPage,
  direction,
}: {
  sequence: ScriptShot[]
  paper: Page
  perPage: number
  direction: 'rtl' | 'ltr'
}) => {
  const pages = scriptPages({
    shots: sequence,
    paper,
    title: '剧本分镜',
    perPage,
    layout: 'grid',
    isRtl: direction === 'rtl',
  })
  const byId = new Map(sequence.map((shot) => [shot.id, shot]))
  for (const page of pages) {
    const story = page.story!
    const layers = new Map(page.layers.map((layer) => [layer.id, layer]))
    let start = 0
    page.storyLinks = []
    for (const panel of page.layers.filter((layer) => layer.kind === 'panel')) {
      const shot = byId.get(panel.id)!
      page.storyLinks.push({
        id: crypto.randomUUID(),
        targetId: panel.id,
        mode: 'visual',
        anchor: storyAnchor(story, start, start + shot.source.length),
        snapshot: panelSignature(page, panel),
        note: '',
      })
      const quotes = storyQuotations(shot.source).filter((quote) => quote.text)
      for (const [index, line] of shot.lines.entries()) {
        const quote = quotes[index]
        const from = start + quote.start + quote.quotation.indexOf(line.text, 1)
        page.storyLinks.push({
          id: crypto.randomUUID(),
          targetId: line.id,
          mode: 'literal',
          anchor: storyAnchor(story, from, from + line.text.length),
          snapshot: lineSnapshot(layers.get(line.id)!),
          note: '',
        })
      }
      start += shot.source.length + 2
    }
  }
  return pages
}

/**
 * 管理备选构图、正稿选择和由脚本生成的页面。
 * @example const copyId = await pageService.duplicatePageVariant(page.id)
 */
const pageService = {
  duplicatePageVariant,
  adoptPageVariant,
  getLinkedScriptPages: linkedScriptPages,
}

export { pageService }
