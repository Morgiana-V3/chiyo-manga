/** 解析校对项及修改前后的台词字段，检查排字结果能否放入原框。 */
import { spacingSuggestion } from '@/shared/lettering/balloon-fit'
import { folioLabel } from '@/shared/book/book-spreads'
import { isLayerLocked } from '@/shared/layer/layers'
import {
  auditDialogue,
  letteringBlocks,
  letteringValues,
  pageLettering,
} from '@/shared/lettering/dialogue'
import { resolveStoryAnchor, storyLinkIssue } from '@/shared/script/story-links'
import {
  isAdoptedPage,
  type Action,
  type Layer,
  type Page,
  type publicationPages,
} from '@/shared/model'
import type { layoutText } from '@/shared/lettering/text-layout'

export type ReviewEdit = Extract<Action, { type: 'lettering.edit' }>
export type ReviewFields = ReviewEdit['after']
export type ReviewPage = ReturnType<typeof publicationPages>[number]

/**
 * 将页标识和图层标识组成校对草稿的唯一键。
 * @example reviewKey(pageId, id)
 */
export const reviewKey = (pageId: string, id: string) => {
  return pageId + '/' + id
}

/**
 * 判断两份校对文字字段是否一致。
 * @example sameFields(a, b)
 */
export const sameFields = (a: ReviewFields, b: ReviewFields) => {
  return (
    a.speaker === b.speaker &&
    a.order === b.order &&
    a.parts.length === b.parts.length &&
    a.parts.every((part, i) => part === b.parts[i])
  )
}

/**
 * 将校对草稿中的文字套用到用于预览的图层。
 * @example proofLayer(layer, fields)
 */
export const proofLayer = (layer: Layer, fields: ReviewFields) => {
  const result = {
    ...layer,
    speaker: fields.speaker,
    readingOrder: fields.order,
    lobes: layer.lobes?.map((part) => ({ ...part })),
  }
  letteringBlocks(result).forEach((block, i) => {
    block.text = fields.parts[i]
  })
  return result
}

/**
 * 试排校对文字，返回是否溢出及各文字块的最小字号。
 * @example proofFit(layer, layout)
 */
export const proofFit = (layer: Layer, layout: typeof layoutText) => {
  if (layer.soundCurve) return { overflow: false, size: layer.fontSize }
  const blocks = [
    layout({ layer }),
    ...(layer.lobes ?? []).map((part) =>
      layout({
        layer,
        width: part.width * layer.width,
        height: part.height * layer.height,
        text: part.text,
      }),
    ),
  ]
  return { overflow: blocks.some((b) => b.overflow), size: Math.min(...blocks.map((b) => b.size)) }
}

/**
 * 按阅读方向整理指定页码范围内的校对项目。
 * @example proofRows({ page, start, end }, layout, direction)
 */
export const proofRows = (
  { page, start, end }: ReviewPage,
  layout: typeof layoutText,
  direction: 'rtl' | 'ltr' = 'rtl',
) => {
  const lettering = pageLettering(page, direction)
  const changedOrder = new Set(
    auditDialogue(page.story ?? '', lettering)
      .filter((line) => line.status === '顺序有变')
      .flatMap((line) => line.layerIds),
  )
  const links = new Map(page.storyLinks?.map((link) => [link.targetId, link]))
  let previousOffset = -1
  let previousId: string | undefined
  const orders = new Map<string, string>()
  const duplicates = new Set<string>()
  for (const { layer } of lettering) {
    if (layer.readingOrder) {
      const key = (layer.parentId ?? '') + '/' + layer.readingOrder
      const earlier = orders.get(key)
      if (earlier) {
        duplicates.add(earlier)
        duplicates.add(layer.id)
      }
      orders.set(key, layer.id)
    }
    const link = links.get(layer.id)
    if (!link) {
      continue
    }
    const offset = resolveStoryAnchor(page.story ?? '', link.anchor)
    if (offset >= 0 && offset < previousOffset) {
      changedOrder.add(layer.id)
      if (previousId) {
        changedOrder.add(previousId)
      }
    }
    if (offset >= 0) {
      previousOffset = offset
      previousId = layer.id
    }
  }
  return lettering.map((entry) => {
    const { layer } = entry
    const fit = proofFit(layer, layout)
    const link = links.get(layer.id)
    const issue = link && storyLinkIssue(page, link)
    const issues = []
    if (entry.parts.some((part) => !part.trim())) {
      issues.push('空白文字')
    }
    if (fit.overflow) {
      issues.push(layer.kind === 'balloon' ? '对白溢出' : '文字溢出')
    }
    if (duplicates.has(layer.id)) {
      issues.push('格内读序重复')
    }
    if (changedOrder.has(layer.id)) {
      issues.push('原文顺序有变')
    }
    if (issue) {
      issues.push(issue)
    }
    return {
      ...entry,
      page,
      key: reviewKey(page.id, layer.id),
      folio: folioLabel(start, end),
      locked: isLayerLocked(page.layers, layer),
      spacing:
        fit.overflow || isLayerLocked(page.layers, layer)
          ? undefined
          : spacingSuggestion(layer, layout),
      fit,
      issues,
      link,
      linkIssue: issue,
      values: letteringValues(layer),
    }
  })
}
export type ProofRow = ReturnType<typeof proofRows>[number]

/**
 * 提取校对行对应的修改记录。
 * @example proofEdit(row)
 */
export const proofEdit = (row: ProofRow): ReviewEdit => {
  return {
    type: 'lettering.edit',
    pageId: row.page.id,
    id: row.layer.id,
    before: row.values,
    after: { ...row.values, parts: [...row.parts] },
  }
}

// 提交前重新核对当前正稿。过期草稿可以复制或丢弃，不能覆盖已改动或撤下的台词。
/**
 * 核对草稿引用的页面、图层及原文，返回按校对键索引的冲突信息。
 * @example reviewConflicts(pages, drafts)
 */
export const reviewConflicts = (pages: Page[], drafts: Iterable<ReviewEdit>) => {
  const visible = new Map<string, Map<string, Layer>>()
  const problems = new Map<string, string>()
  for (const edit of drafts) {
    const key = reviewKey(edit.pageId, edit.id)
    const page = pages.find((p) => p.id === edit.pageId && isAdoptedPage(p))
    if (page && !visible.has(edit.pageId)) {
      visible.set(edit.pageId, new Map(pageLettering(page).map(({ layer }) => [layer.id, layer])))
    }
    const layer = visible.get(edit.pageId)?.get(edit.id)
    if (!page || !layer) {
      problems.set(key, '已移除或不在正稿中')
    } else if (isLayerLocked(page.layers, layer)) {
      problems.set(key, '图层已锁定')
    } else if (!sameFields(letteringValues(layer), edit.before)) {
      problems.set(key, '原稿已修改')
    } else if (
      edit.after.order !== null &&
      (!Number.isInteger(edit.after.order) || edit.after.order < 1 || edit.after.order > 500)
    ) {
      problems.set(key, '读序应为 1 至 500 的整数')
    } else if (edit.after.parts.some((part) => part.length > 10000)) {
      problems.set(key, '单段文字超过 10000 字')
    }
  }
  return problems
}

/**
 * 在现有校对草稿上计算替换次数、有效性和拟提交的修改。
 * @example replacementEdit({ row, term, value, draft })
 */
export const replacementEdit = ({
  row,
  term,
  value,
  draft,
}: {
  row: ProofRow
  term: string
  value: string
  draft?: ReviewEdit
}) => {
  if (!term || term === value || row.locked) return
  const current = draft ?? proofEdit(row)
  const parts: string[] = []
  let count = 0
  for (const text of current.after.parts) {
    const chunks = text.split(term)
    const occurrences = chunks.length - 1
    count += occurrences
    if (text.length + occurrences * (value.length - term.length) > 10000)
      return { row, before: current.after.parts, count, invalid: true as const }
    parts.push(chunks.join(value))
  }
  if (!count) return
  const edit = { ...current, after: { ...current.after, parts } }
  return { row, before: current.after.parts, count, invalid: false as const, edit }
}
