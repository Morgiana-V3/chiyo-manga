/** 注册审阅类 MCP 工具，区分只读检查与需要提交的验收变更。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { findCanvasBoard } from '@/shared/board/element'
import { manuscriptPageRows, type Project } from '@/shared/model'
import { reviewCriteria, reviewProgress, reviewTarget } from '@/shared/review/page-review'
import { workspaces } from '@/shared/book/page-workspaces'
import { linkedPageSequences } from '@/shared/book/linked-pages'
import type { ProjectStore } from '@/main/module/project'
import {
  reviewCreate,
  reviewUpdate,
  reviewInfo,
  reviewImages,
  type RenderReviewPage,
} from '@/main/module/canvas'

import { board, cardWrite, uuid, writeCard } from './card-write'

export const reviewSchemas = {
  chiyo_review_list: z.strictObject({
    board_id: uuid.nullable().optional().describe('省略为全书，null 为主画布，UUID 为指定画布。'),
  }),
  chiyo_review_create: reviewCreate.extend(cardWrite),
  chiyo_review_inspect: z.strictObject({
    ...board,
    id: uuid.describe('验收单或构图的卡片 ID。'),
    linked: z
      .boolean()
      .optional()
      .describe('设为 true 时只读本组明确链接的前后页版本。默认用相邻正稿。'),
    edge: z
      .number()
      .int()
      .min(480)
      .max(2000)
      .optional()
      .describe('本页预览最长边像素，默认 1600。'),
  }),
  chiyo_review_update: reviewUpdate.extend(cardWrite),
}
type ReviewTool = keyof typeof reviewSchemas
export const reviewDescriptions: Record<ReviewTool, string> = {
  chiyo_review_list:
    '只读，按书稿顺序列出正稿、备选及每版验收进度，含待建单页面和未关联单。带 board_id 时只列该画布。',
  chiyo_review_create:
    '为指定构图创建不连线的五项验收单。sourceCardId 是本画布构图卡片 ID。请先查询是否已有验收单。',
  chiyo_review_inspect:
    '只读，取得上一页、本版、下一页的实际 PNG、格序、对白和验收项。默认配相邻正稿。列表中有 linkedPages 时可另传 linked=true 核对连读版本。用 current 审当前版。',
  chiyo_review_update:
    '按验收单 id 逐项填写 checks。请先 inspect 实图，只提交变化项。pass 通过，pending 未审，reject 打回必填 reason。保留人工结论，不会更换正稿或触发生图。',
}
export const readOnlyReviewTools = ['chiyo_review_list', 'chiyo_review_inspect']

/**
 * 判断工具名是否属于验收流程。
 * @example isReviewTool(name)
 */
export const isReviewTool = (name: string): name is ReviewTool => {
  return Object.hasOwn(reviewSchemas, name)
}

const queue = (project: Project, filter?: string | null) => {
  const scopes = workspaces(project).filter(
    ({ boardId }) => filter === undefined || (boardId ?? null) === filter,
  )
  if (filter && !scopes.length) {
    throw new UserIssue('画布不存在')
  }
  const linked = new Map(
    linkedPageSequences(project).map((row) => [row.currentId, [row.previous.id, row.next.id]]),
  )
  const cards = scopes.flatMap(({ board, boardId }) =>
    board.items
      .filter((i) => i.kind === 'page')
      .map((item) => ({
        board_id: boardId,
        sourceCardId: item.id,
        pageId: item.pageId,
        linkedPages: linked.get(item.id),
        reviews: board.items
          .filter((i) => i.kind === 'review' && i.review.pageId === item.pageId)
          .map((i) => ({
            id: i.id,
            title: i.title,
            locked: !!i.locked,
            ...(i.kind === 'review' && reviewProgress(i.review)),
          })),
      })),
  )
  const pages = manuscriptPageRows(project).flatMap(({ page, number, end }) => {
    const references = cards.filter((c) => c.pageId === page.id)
    if (filter !== undefined && !references.length) return []
    return [
      {
        pageId: page.id,
        name: page.name,
        number,
        end,
        adopted: page.adopted !== false,
        cards: references,
      },
    ]
  })
  const unlinked = scopes.flatMap(({ board, boardId }) =>
    board.items.flatMap((i) => {
      if (i.kind !== 'review' || reviewTarget(board, i.review.pageId)) return []
      return [{ board_id: boardId, id: i.id, title: i.title, pageId: i.review.pageId }]
    }),
  )
  return { revision: project.revision, criteria: reviewCriteria, pages, unlinked }
}
const asText = (value: unknown) => ({ type: 'text', text: JSON.stringify(value) })

/**
 * 执行验收工具，按需渲染画面或更新验收记录。
 * @example await runReviewTool({ store, name, args, show, render })
 */
export const runReviewTool = async ({
  store,
  name,
  args,
  show,
  render,
}: {
  store: ProjectStore
  name: ReviewTool
  args: unknown
  show: () => void
  render: RenderReviewPage
}) => {
  if (name === 'chiyo_review_list') {
    const query = reviewSchemas[name].parse(args)
    return { content: [asText(queue(store.project, query.board_id))] }
  }
  if (name === 'chiyo_review_inspect') {
    const { id, board_id, edge, linked } = reviewSchemas[name].parse(args)
    const project = store.project
    const session = store.projectSession
    const revision = project.revision
    const items = findCanvasBoard(project, board_id)?.items ?? []
    const item = items.find((i) => i.id === id)
    if (item?.kind !== 'review' && item?.kind !== 'page') {
      throw new UserIssue('需要当前画布中的验收单或构图')
    }
    const pageId = item.kind === 'page' ? item.pageId : item.review.pageId
    const reviews = items.flatMap((i) =>
      i.kind === 'review' && pageId && i.review.pageId === pageId
        ? [{ id: i.id, locked: !!i.locked, ...reviewInfo(project, board_id, i) }]
        : [],
    )
    const images = await reviewImages({
      project,
      item,
      boardId: board_id,
      render,
      edge,
      isLinked: linked,
    })
    if (store.projectSession !== session || store.project.revision !== revision) {
      throw new UserIssue('获取实图期间工程已变化，请重新检查', 'PROJECT_CHANGED')
    }
    const report = {
      id,
      board_id,
      revision,
      pageId,
      ...(linked && { linked: true }),
      reviews,
      criteria: reviewCriteria,
      pages: images.map((entry) => entry.meta),
    }
    return {
      content: [
        asText(report),
        ...images.map(({ data }) => ({ type: 'image', mimeType: 'image/png', data })),
      ],
    }
  }
  const type = name === 'chiyo_review_create' ? 'review.create' : 'review.update'
  const receipt = writeCard({ store, type, args: reviewSchemas[name].parse(args), show })
  const node = receipt.node
  const progress = node?.kind === 'review' ? reviewProgress(node.review) : undefined
  return { content: [asText({ ...receipt, progress })] }
}
