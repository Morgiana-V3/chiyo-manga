/** 整理验收单关联的画稿、上下页和对照图片，供人工与助手核对。 */
import sharp from 'sharp'

import { UserIssue } from '@/shared/outcome'
import { findCanvasBoard, type BoardElement } from '@/shared/board/element'
import { visiblePrintLayers } from '@/shared/layer/layers'
import {
  reviewProgress,
  reviewRows,
  reviewTarget,
  type ReviewCard,
} from '@/shared/review/page-review'
import { reviewContext } from '@/shared/review/review-context'
import { linkedPageSequences } from '@/shared/book/linked-pages'
import { readingPanels } from '@/shared/panel/panel-order'
import type { Project } from '@/shared/model'

export type RenderReviewPage = (pageId: string) => Promise<string>

/**
 * 整理验收节点和待核对构图的关联信息。
 * @example reviewInfo(project, boardId, item)
 */
export const reviewInfo = (project: Project, boardId: string | undefined, item: ReviewCard) => {
  const target = reviewTarget(findCanvasBoard(project, boardId), item.review.pageId)
  return {
    sourceCardId: target?.id,
    pageId: item.review.pageId,
    linked: !!target,
    progress: reviewProgress(item.review),
    checks: reviewRows(item.review),
  }
}

// 默认对照相邻正稿。指定的关联失效或存在歧义时应报告问题，避免悄悄换成另一张图。
const linkedContext = ({
  project,
  boardId,
  pageId,
  cardId,
}: {
  project: Project
  boardId: string | undefined
  pageId: string
  cardId?: string
}) => {
  const rows = linkedPageSequences(project).filter(
    (row) =>
      row.boardId === boardId && row.current.id === pageId && (!cardId || row.currentId === cardId),
  )
  if (rows.length !== 1) {
    throw new UserIssue('无法确定连读版本，请在同一组内放置一张构图和前后页各一个明确的构图联动')
  }
  return rows[0]
}

/**
 * 生成验收所需的画面及关联参考，未关联当前画布的构图时提示补齐。
 * @example await reviewImages({ project, item, boardId, render, edge, isLinked })
 */
export const reviewImages = async ({
  project,
  item,
  boardId,
  render,
  edge = 1600,
  isLinked = false,
}: {
  project: Project
  item: Extract<BoardElement, { kind: 'page' | 'review' }>
  boardId: string | undefined
  render: RenderReviewPage
  edge?: number
  isLinked?: boolean
}) => {
  const pageId = item.kind === 'page' ? item.pageId : item.review.pageId
  if (!pageId || !reviewTarget(findCanvasBoard(project, boardId), pageId)) {
    throw new UserIssue('请先为验收单关联当前画布的构图')
  }
  const context = isLinked
    ? linkedContext({
        project,
        boardId,
        pageId,
        cardId: item.kind === 'page' ? item.id : undefined,
      })
    : reviewContext(project, pageId)
  const direction = project.binding?.direction ?? 'rtl'
  const results = []
  for (const role of ['previous', 'current', 'next'] as const) {
    const page = context[role]
    if (!page) {
      continue
    }
    const printed = visiblePrintLayers(page)
    const panels = readingPanels(page, direction).filter((panel) =>
      printed.some((l) => l.id === panel.id),
    )
    const meta = {
      role,
      pageId: page.id,
      name: page.name,
      adopted: page.adopted !== false,
      spread: !!page.spread,
      direction,
      size: [page.width, page.height],
      panels: panels.map((p, i) => ({
        index: i + 1,
        name: p.name,
        id: p.id,
        box: [p.x, p.y, p.width, p.height],
      })),
      lettering: printed
        .filter((l) => l.text && ['text', 'balloon', 'effect'].includes(l.kind))
        .map((l) => ({ panelId: l.parentId, speaker: l.speaker, text: l.text?.slice(0, 1200) })),
    }
    const src = await render(page.id)
    const prefix = 'data:image/png;base64,'
    if (!src.startsWith(prefix) || src.length > 100 * 1024 * 1024) {
      throw new UserIssue('无法获取构图实图，请检查页面后重试')
    }
    const limit = role === 'current' ? edge : Math.min(960, edge)
    const { data, info } = await sharp(Buffer.from(src.slice(prefix.length), 'base64'))
      .resize({ width: limit, height: limit, fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' })
      .png()
      .toBuffer({ resolveWithObject: true })
    results.push({
      meta: { ...meta, width: info.width, height: info.height },
      data: data.toString('base64'),
    })
  }
  return results
}
