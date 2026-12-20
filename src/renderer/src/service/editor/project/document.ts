/** 协调工作台的打开、保存和文字草稿恢复，保存前先处理尚未应用的校对。 */

import { computed, ref, watch } from 'vue'

import { UserIssue } from '@/shared/outcome'
import type { HostState, ChiyoApi, ScriptEdit, TextDrafts } from '@/shared/model'
import {
  letteringSession,
  letteringDrafts,
  scriptDrafts,
  draftCount,
} from '@/renderer/src/store/lettering-session'
import { reviewConflicts, type ReviewEdit } from '@/renderer/src/service/lettering'
import { editorSession, state, documentKey } from '@/renderer/src/service/editor/session'
import { error, editorFeedback } from '@/renderer/src/service/editor/feedback/notice'
import { commandService } from '@/renderer/src/service/editor/command'

let cacheSequence = 0
const cacheTextDrafts = () => {
  const request = ++cacheSequence
  const key = documentKey.value
  const host = state.value
  if (typeof window === 'undefined' || !host || !window.chiyo?.cacheDrafts) return
  const session = host.documentSession ?? 0
  const snapshot: TextDrafts = {
    projectId: host.project.id,
    lettering: [...letteringDrafts.values()],
    scripts: [...scriptDrafts.values()],
  }
  void window.chiyo
    .cacheDrafts(session, JSON.parse(JSON.stringify(snapshot)))
    .then(() => {
      if (request === cacheSequence && key === documentKey.value) {
        letteringSession.reportCache('saved')
      }
    })
    .catch(() => {
      if (request === cacheSequence && key === documentKey.value) {
        letteringSession.reportCache('failed')
      }
    })
}

/**
 * 使用桌面端提供的初始状态建立编辑会话。
 * @example documentService.initializeDocument(initial)
 */
const initializeDocument = (initial: HostState & { recoveredDrafts?: TextDrafts }) => {
  const { recoveredDrafts, ...host } = initial
  if (!editorSession.receive(host)) return
  if (recoveredDrafts) {
    letteringSession.restoreDrafts(host.project, recoveredDrafts)
    if (draftCount.value) {
      editorFeedback.notify('已恢复 ' + draftCount.value + ' 条未应用草稿，请核对后保存')
    } else {
      cacheTextDrafts()
    }
  }
}

/**
 * 将排字和脚本文本修改合并提交，成功时提供一次撤销。
 * @example await documentService.applyLettering(edits, message, scripts)
 */
const applyLettering = async (
  edits: ReviewEdit[],
  message?: string,
  scripts: ScriptEdit[] = [],
) => {
  if (!state.value) return false
  const batch = letteringSession.beginApply({ lettering: edits, scripts })
  if (!batch) return false
  const projectId = state.value.project.id
  const session = state.value.documentSession
  let status: 'applied' | 'rejected' = 'rejected'
  try {
    const applied = await commandService.execute(() => {
      const project = state.value?.project
      if (!project || project.id !== projectId || state.value?.documentSession !== session) {
        throw new UserIssue('当前工程已切换', 'PROJECT_CHANGED')
      }
      const conflicts = reviewConflicts(project.pages, batch.lettering)
      if (conflicts.size) {
        throw new UserIssue(`有 ${conflicts.size} 条校对修改需要处理，请在「台词校对」查看`)
      }
      return { type: 'lettering.batch', edits: [...batch.lettering, ...batch.scripts] }
    })
    if (
      !applied.success ||
      state.value.project.id !== projectId ||
      state.value.documentSession !== session
    )
      return false
    status = 'applied'
    editorFeedback.notifyUndo(message ?? `已应用 ${edits.length + scripts.length} 条文稿修改`)
    return true
  } finally {
    letteringSession.finishApply(batch, status)
  }
}

const isSavingProjectState = ref(false)
const isSavingProject = computed(() => isSavingProjectState.value)

/**
 * 等待编辑队列结束后执行文件命令，打开最近工程时使用记录标识。
 * @example await documentService.dispatchFileCommand('openRecent', entry.id)
 */
const file = async (command: Parameters<ChiyoApi['file']>[0], recentId?: string): Promise<void> => {
  if (isSavingProject.value) return
  await commandService.waitForEdits()
  const isSaving = command === 'save' || command === 'saveAs'
  const send = () =>
    commandService.run(async () => {
      if (isSavingProject.value) return
      isSavingProjectState.value = isSaving
      try {
        const next = await window.chiyo.file(command, recentId)
        if (editorSession.receive(next) && next.documentChanged) {
          letteringSession.resetReview()
        }
      } finally {
        isSavingProjectState.value = false
      }
    })
  if (isSaving && draftCount.value) {
    if (
      !(await applyLettering([...letteringDrafts.values()], undefined, [...scriptDrafts.values()]))
    ) {
      editorFeedback.requestConfirmation({
        title: '部分文稿需要处理',
        message:
          (error.value || '草稿未应用') + '。可以先保存工程中的已有内容，稍后核对待应用的草稿。',
        action: '仅保存已有内容',
        confirm: () => void send(),
      })
      return
    }
  }
  await send()
}

export { isSavingProject }

/**
 * 管理工程文件操作和跨页排字提交。
 * @example await documentService.dispatchFileCommand('openRecent', entry.id)
 */
const documentService = { initializeDocument, applyLettering, dispatchFileCommand: file }

editorSession.registerEffects(() => {
  watch(
    [() => state.value?.project.id, () => state.value?.documentSession, draftCount],
    ([id, session, count]) => {
      if (id && typeof window !== 'undefined') {
        window.chiyo?.setDraftsPending?.(id, session ?? 0, count)
      }
    },
  )

  watch(
    [() => [...letteringDrafts.values()], () => [...scriptDrafts.values()]],
    (_next, _prev, cleanup) => {
      if (!draftCount.value) {
        cacheTextDrafts()
        return
      }
      const timer = setTimeout(cacheTextDrafts, 350)
      cleanup(() => clearTimeout(timer))
    },
  )

  watch(
    documentKey,
    () => {
      cacheSequence++
      letteringSession.resetReview()
    },
    { flush: 'sync' },
  )
})

export { documentService }
