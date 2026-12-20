/** 统一管理跨页面保留的台词、脚本草稿和校对筛选，提交回执只消费当次提交的版本。 */
import { computed, reactive, ref, shallowRef, shallowReadonly } from 'vue'

import { letteringValues } from '@/shared/lettering/dialogue'
import type { Page, Project, ScriptEdit, TextDrafts } from '@/shared/model'
import { reviewKey, sameFields, type ReviewEdit } from '@/renderer/src/service/lettering'

type PendingDrafts = { lettering: ReviewEdit[]; scripts: ScriptEdit[] }

const lines = reactive(new Map<string, ReviewEdit>())
const scripts = reactive(new Map<string, ScriptEdit>())
const letteringDrafts: ReadonlyMap<string, ReviewEdit> = shallowReadonly(lines)
const scriptDrafts: ReadonlyMap<string, ScriptEdit> = shallowReadonly(scripts)
const draftCount = computed(() => lines.size + scripts.size)
const scriptView = shallowRef<{ initialId: string; within?: ReadonlySet<string> }>()
const scriptDraftView = computed(() => scriptView.value)
const pending = shallowRef<PendingDrafts>()
const isApplyingLettering = computed(() => !!pending.value)
const isCacheFailed = ref(false)
const hasCacheFailure = computed(() => isCacheFailed.value)
const defaults = () => ({
  open: false,
  find: '',
  replacement: '',
  page: '',
  speaker: '',
  filter: 'all' as 'all' | 'issues' | 'drafts' | 'spacing',
  current: '',
  offset: 0,
  fullPage: false,
})
const reviewState = reactive(defaults())
const review = shallowReadonly(reviewState)

/**
 * 统一更新校对面板的搜索、筛选和定位条件。
 * @example letteringSession.updateView({ open: true, filter: 'drafts' })
 */
const updateView = (fields: Partial<typeof reviewState>) => {
  Object.assign(reviewState, fields)
}

/**
 * 进入脚本校对，优先选择给定范围内的当前页。
 * @example letteringSession.openScriptDrafts(current, within)
 */
const openScriptDrafts = (current?: string, within?: ReadonlySet<string>) => {
  const ids = [...scripts.keys()].filter((id) => !within || within.has(id))
  if (!ids.length) return
  const initialId = current && ids.includes(current) ? current : ids[0]
  scriptView.value = { initialId, within }
}

/**
 * 关闭脚本校对并保留未应用的内容。
 * @example letteringSession.closeScriptDrafts()
 */
const closeScriptDrafts = () => {
  scriptView.value = undefined
}

/**
 * 放弃指定台词的草稿。
 * @example letteringSession.discardLine(key)
 */
const discardLine = (key: string) => {
  lines.delete(key)
}

/**
 * 放弃指定页面的脚本草稿。
 * @example letteringSession.discardScript(pageId)
 */
const discardScript = (pageId: string) => {
  scripts.delete(pageId)
}

/**
 * 显示最近一次草稿缓存的写入状态。
 * @example letteringSession.reportCache(status)
 */
const reportCache = (status: 'saved' | 'failed') => {
  isCacheFailed.value = status === 'failed'
}

/**
 * 记录一行台词的修改，提交期间改回原文的操作也会保留到收到回执。
 * @example letteringSession.updateReview(edit)
 */
const updateReview = (edit: ReviewEdit) => {
  const key = reviewKey(edit.pageId, edit.id)
  const isSubmitting = pending.value?.lettering.some(
    (item) => item.pageId === edit.pageId && item.id === edit.id,
  )
  if (!isSubmitting && sameFields(edit.before, edit.after)) {
    lines.delete(key)
    return
  }
  lines.set(key, edit)
}

/**
 * 记录脚本修改并保留首次编辑前的原文，用于判断冲突。
 * @example letteringSession.updateScript(page, text)
 */
const updateScript = (page: Page, text: string) => {
  const isSubmitting = pending.value?.scripts.some((item) => item.pageId === page.id)
  if (!isSubmitting && (page.story ?? '') === text) {
    scripts.delete(page.id)
    return
  }
  const before = scripts.get(page.id)?.before ?? page.story ?? ''
  scripts.set(page.id, {
    type: 'story.edit',
    pageId: page.id,
    name: page.name,
    before,
    after: text,
  })
}

/**
 * 冻结此次要提交的文字，避免排队期间数据继续变化。
 * @example letteringSession.beginApply({ lettering, scripts })
 */
const beginApply = ({ lettering, scripts }: PendingDrafts) => {
  if (pending.value || (!lettering.length && !scripts.length)) return
  pending.value = {
    lettering: lettering.map((edit) => ({
      ...edit,
      before: { ...edit.before, parts: [...edit.before.parts] },
      after: { ...edit.after, parts: [...edit.after.parts] },
    })),
    scripts: scripts.map((edit) => ({ ...edit })),
  }
  return pending.value
}

/**
 * 根据提交结果更新底稿，保留等待期间新增的编辑。
 * @example letteringSession.finishApply(batch, status)
 */
const finishApply = (batch: PendingDrafts, status: 'applied' | 'rejected') => {
  if (pending.value !== batch) return
  pending.value = undefined
  for (const item of batch.lettering) {
    const key = reviewKey(item.pageId, item.id)
    const current = lines.get(key)
    if (!current) {
      continue
    }
    const before = status === 'applied' ? item.after : current.before
    if (sameFields(before, current.after)) {
      lines.delete(key)
    } else if (status === 'applied') {
      lines.set(key, { ...current, before })
    }
  }
  for (const item of batch.scripts) {
    const current = scripts.get(item.pageId)
    if (!current) {
      continue
    }
    const before = status === 'applied' ? item.after : current.before
    if (before === current.after) {
      scripts.delete(item.pageId)
    } else if (status === 'applied') {
      scripts.set(item.pageId, { ...current, before })
    }
  }
}

/**
 * 在工程切换时解除提交绑定，清空临时文字和筛选条件。
 * @example letteringSession.resetReview()
 */
const resetReview = () => {
  pending.value = undefined
  lines.clear()
  scripts.clear()
  scriptView.value = undefined
  isCacheFailed.value = false
  Object.assign(reviewState, defaults())
}

/**
 * 只恢复属于当前工程且尚未写入工程的草稿。
 * @example letteringSession.restoreDrafts(project, snapshot)
 */
const restoreDrafts = (project: Project, snapshot: TextDrafts) => {
  if (snapshot.projectId !== project.id) return
  const pages = new Map(project.pages.map((p) => [p.id, p]))
  for (const edit of snapshot.scripts) {
    const paper = pages.get(edit.pageId)
    if (!paper || (paper.story ?? '') !== edit.after) {
      scripts.set(edit.pageId, edit)
    }
  }
  for (const edit of snapshot.lettering) {
    const layer = pages.get(edit.pageId)?.layers.find((l) => l.id === edit.id)
    if (!layer || !sameFields(letteringValues(layer), edit.after)) {
      updateReview(edit)
    }
  }
}

/**
 * 管理校对面板、文字草稿和提交期间产生的新修改。
 * @example letteringSession.updateView({ open: true, filter: 'drafts' })
 */
const letteringSession = {
  updateReview,
  updateScript,
  resetReview,
  restoreDrafts,
  openScriptDrafts,
  updateView,
  closeScriptDrafts,
  discardLine,
  discardScript,
  reportCache,
  beginApply,
  finishApply,
}
export {
  letteringSession,
  letteringDrafts,
  scriptDrafts,
  draftCount,
  scriptDraftView,
  isApplyingLettering,
  hasCacheFailure,
  review,
}
