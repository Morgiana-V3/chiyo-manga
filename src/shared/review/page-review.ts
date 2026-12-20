/** 根据书稿和验收记录整理逐页检查项、结论和进度。 */
import type { Board, BoardElement } from '@/shared/schema/board'
import {
  type PageReview,
  reviewCriteria,
  type ReviewStatus,
  type ReviewPatch,
  type Reviewer,
} from '@/shared/schema/review'
import { UserIssue } from '@/shared/outcome'

export const reviewSize = { width: 356, height: 326 }
export type ReviewCard = Extract<BoardElement, { kind: 'review' }>
type Composition = Extract<BoardElement, { kind: 'page' }>

/**
 * 按验收标准展开核对项，未填项目默认为待核对。
 * @example reviewRows(review)
 */
export const reviewRows = (review: PageReview) => {
  return reviewCriteria.map((criterion) => {
    const value = review.checks?.[criterion.key]
    const status: ReviewStatus = value?.status ?? 'pending'
    return { ...criterion, status, by: value?.by, reason: value?.reason }
  })
}

/**
 * 统计验收项的通过、未通过及待核对情况。
 * @example reviewProgress(review)
 */
export const reviewProgress = (review: PageReview) => {
  const rows = reviewRows(review)
  const pass = rows.filter((row) => row.status === 'pass').length
  const reject = rows.filter((row) => row.status === 'reject').length
  const pending = rows.length - pass - reject
  let status: ReviewStatus = 'pending'
  if (reject) {
    status = 'reject'
  } else if (!pending) {
    status = 'pass'
  }
  return { pass, reject, pending, status }
}

/**
 * 生成适合卡片展示的验收概要。
 * @example reviewSummary(review)
 */
export const reviewSummary = (review: PageReview) => {
  if (!review.pageId) return '待关联'
  const { pass, reject, pending } = reviewProgress(review)
  const summary = [pass + ' / ' + reviewCriteria.length + ' 通过']
  if (reject) {
    summary.push(reject + ' 打回')
  }
  if (pending) {
    summary.push(pending + ' 未审')
  }
  return summary.join(' · ')
}

/**
 * 在当前画布查找指定页面的构图节点，没有匹配时返回 undefined。
 * @example reviewTarget(board, pageId)
 */
export const reviewTarget = (board: Board | undefined, pageId?: string) => {
  return board?.items.find(
    (card): card is Composition => card.kind === 'page' && card.pageId === pageId,
  )
}

// 分组只提供放置线索。一旦确定画页，即使移动验收单、调整页序或更换版本也要保留画页身份。
/**
 * 列出验收单能够关联的画布构图。
 * @example reviewChoices(board, id)
 */
export const reviewChoices = (board: Board, id: string) => {
  const group = board.groups?.find((g) => g.memberIds.includes(id))
  const pages = new Map<string, Composition>()
  for (const item of board.items) {
    if (item.kind === 'page' && (!pages.has(item.pageId) || group?.memberIds.includes(item.id))) {
      pages.set(item.pageId, item)
    }
  }
  const all = [...pages.values()]
  const members = group ? all.filter((item) => group.memberIds.includes(item.id)) : all
  return { all, members, group }
}

/**
 * 为新建验收单补齐可确定的构图关联。
 * @example linkNewReviews(board)
 */
export const linkNewReviews = (board: Board) => {
  for (const item of board.items) {
    if (item.kind !== 'review' || item.review.pageId || item.locked) {
      continue
    }
    const { members } = reviewChoices(board, item.id)
    if (members.length === 1) {
      item.review.pageId = members[0].pageId
    }
  }
}

/**
 * 校验并应用验收单修改，记录对应的审核来源。
 * @example changeReview({ board, current, patch, by })
 */
export const changeReview = ({
  board,
  current,
  patch,
  by,
}: {
  board: Board
  current: PageReview
  patch: ReviewPatch
  by: Reviewer
}): PageReview => {
  if ('pageId' in patch) {
    if (!reviewTarget(board, patch.pageId)) {
      throw new UserIssue('请选择当前画布中的构图')
    }
    if (current.pageId === patch.pageId) return current
    if (by === 'ai' && Object.keys(current.checks ?? {}).length) {
      throw new UserIssue('已有验收结论，请为另一版构图新建验收单')
    }
    return { pageId: patch.pageId }
  }
  if (!reviewTarget(board, current.pageId)) {
    throw new UserIssue('请先关联当前画布中的构图')
  }
  const checks = { ...current.checks }
  for (const change of patch.checks) {
    const { key, status, reason } = change
    const previous = checks[key]
    if (by === 'ai' && previous?.by === 'human') {
      if (status === previous.status && reason === previous.reason) {
        continue
      }
      throw new UserIssue(
        '已有人工结论，AI 只能填写未审项或修改 AI 结论。需要复审时请先手动改为未审',
      )
    }
    if (status === 'pending') {
      delete checks[key]
    } else {
      checks[key] = { status, by, ...(reason && { reason }) }
    }
  }
  return { pageId: current.pageId, checks }
}

export {
  reviewCriteria,
  reviewLabels,
  type ReviewKey,
  type ReviewStatus,
  reviewChanges,
  type PageReview,
  type ReviewPatch,
} from '@/shared/schema/review'
