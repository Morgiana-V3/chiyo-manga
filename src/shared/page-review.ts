import { z } from 'zod'
import type { Board, BoardElement } from './board'

export const reviewSize = { width: 356, height: 326 }
export const reviewCriteria = [
  {
    key: 'story',
    label: '分镜与阅读',
    hint: '按阅读方向看一遍。格序、视线和节奏清楚吗？这页最重要的一刻看得出来吗？',
  },
  {
    key: 'character',
    label: '人物与服饰',
    hint: '对照前后格和设定，核对脸、发型、体型、衣袖、配饰和伤痕，变化是否有依据？',
  },
  {
    key: 'space',
    label: '场景与方位',
    hint: '人物站位、视线、出入口和道具位置是否一致？换机位后还能看懂谁在哪边吗？',
  },
  {
    key: 'action',
    label: '动作与衔接',
    hint: '从上一页末格读到下一页首格，核对动作起落、左右手、接触点和反应。省略的过程能推断吗？',
  },
  {
    key: 'expression',
    label: '对白与画面',
    hint: '表情和画面是否传达原意？说话人、气泡顺序、错字、拟声、画风和裁切是否合适？无字页只看画面。',
  },
] as const
export const reviewLabels = { pending: '未审', pass: '通过', reject: '打回' } as const
export const reviewKeys = reviewCriteria.map(({ key }) => key)
export type ReviewKey = (typeof reviewKeys)[number]
export type ReviewStatus = keyof typeof reviewLabels
export type Reviewer = 'human' | 'ai'

const verdict = z
  .strictObject({
    status: z.enum(['pass', 'reject']),
    by: z.enum(['human', 'ai']),
    reason: z.string().trim().min(1).max(1000).optional(),
  })
  .refine((row) => row.status !== 'reject' || !!row.reason, '打回时请写明原因')
export const pageReviewSchema = z.strictObject({
  pageId: z.string().uuid().optional(),
  checks: z.partialRecord(z.enum(reviewKeys), verdict).optional(),
})
export const reviewChanges = z
  .array(
    z
      .strictObject({
        key: z.enum(reviewKeys),
        status: z.enum(['pending', 'pass', 'reject']),
        reason: z
          .string()
          .trim()
          .min(1)
          .max(1000)
          .optional()
          .describe('打回必填，写清哪一格出了什么问题、如何修改和复核。'),
      })
      .refine((change) => change.status !== 'reject' || !!change.reason, '打回时请写明原因')
      .refine((change) => change.status === 'reject' || !change.reason, '仅打回时填写原因'),
  )
  .min(1)
  .max(reviewCriteria.length)
  .refine(
    (changes) => new Set(changes.map((c) => c.key)).size === changes.length,
    '同一项只能提交一个结论',
  )
export const reviewPatchSchema = z.union([
  z.strictObject({ pageId: z.string().uuid() }),
  z.strictObject({ checks: reviewChanges }),
])
export type PageReview = z.infer<typeof pageReviewSchema>
export type ReviewPatch = z.infer<typeof reviewPatchSchema>
export type ReviewCard = Extract<BoardElement, { kind: 'review' }>
type Composition = Extract<BoardElement, { kind: 'page' }>

export function reviewRows(review: PageReview) {
  return reviewCriteria.map((criterion) => {
    const value = review.checks?.[criterion.key]
    const status: ReviewStatus = value?.status ?? 'pending'
    return { ...criterion, status, by: value?.by, reason: value?.reason }
  })
}

export function reviewProgress(review: PageReview) {
  const rows = reviewRows(review)
  const pass = rows.filter((row) => row.status === 'pass').length
  const reject = rows.filter((row) => row.status === 'reject').length
  const pending = rows.length - pass - reject
  let status: ReviewStatus = 'pending'
  if (reject) status = 'reject'
  else if (!pending) status = 'pass'
  return { pass, reject, pending, status }
}

export function reviewSummary(review: PageReview) {
  if (!review.pageId) return '待关联'
  const { pass, reject, pending } = reviewProgress(review)
  const summary = [pass + ' / ' + reviewCriteria.length + ' 通过']
  if (reject) summary.push(reject + ' 打回')
  if (pending) summary.push(pending + ' 未审')
  return summary.join(' · ')
}

export function reviewTarget(board: Board | undefined, pageId?: string) {
  return board?.items.find(
    (card): card is Composition => card.kind === 'page' && card.pageId === pageId,
  )
}

// A group is a placement hint. Once assigned, page identity survives moving
// the checklist, reordering the book and choosing a different version.
export function reviewChoices(board: Board, id: string) {
  const group = board.groups?.find((g) => g.memberIds.includes(id))
  const pages = new Map<string, Composition>()
  for (const item of board.items) {
    if (item.kind === 'page' && (!pages.has(item.pageId) || group?.memberIds.includes(item.id)))
      pages.set(item.pageId, item)
  }
  const all = [...pages.values()]
  const members = group ? all.filter((item) => group.memberIds.includes(item.id)) : all
  return { all, members, group }
}

export function linkNewReviews(board: Board) {
  for (const item of board.items) {
    if (item.kind !== 'review' || item.review.pageId || item.locked) continue
    const { members } = reviewChoices(board, item.id)
    if (members.length === 1) item.review.pageId = members[0].pageId
  }
}

export function changeReview(
  board: Board,
  current: PageReview,
  patch: ReviewPatch,
  by: Reviewer,
): PageReview {
  if ('pageId' in patch) {
    if (!reviewTarget(board, patch.pageId)) throw new Error('请选择当前画布中的构图')
    if (current.pageId === patch.pageId) return current
    if (by === 'ai' && Object.keys(current.checks ?? {}).length)
      throw new Error('已有验收结论，请为另一版构图新建验收单')
    return { pageId: patch.pageId }
  }
  if (!reviewTarget(board, current.pageId)) throw new Error('请先关联当前画布中的构图')
  const checks = { ...current.checks }
  for (const change of patch.checks) {
    const { key, status, reason } = change
    const previous = checks[key]
    if (by === 'ai' && previous?.by === 'human') {
      if (status === previous.status && reason === previous.reason) continue
      throw new Error('已有人工结论，AI 只能填写未审项或修改 AI 结论。需要复审时请先手动改为未审')
    }
    if (status === 'pending') delete checks[key]
    else checks[key] = { status, by, ...(reason && { reason }) }
  }
  return { pageId: current.pageId, checks }
}
