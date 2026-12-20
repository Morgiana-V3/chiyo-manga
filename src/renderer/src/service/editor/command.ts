/** 串行提交编辑命令，隔离工程切换前的请求，按操作返回成功或失败。 */
import { outcome, UserIssue, type Outcome } from '@/shared/outcome'
import type { Action } from '@/shared/model'
import {
  editorFeedback,
  consumeUndoRevision,
  clearUndoNotice,
} from '@/renderer/src/service/editor/feedback/notice'

import { editorSession, state, documentKey } from './session'

let queue = Promise.resolve()
let feedbackSequence = 0

/**
 * 等待已经入队的编辑完成，适合在打开或保存工程之前调用。
 * @example await commandService.waitForEdits()
 */
const waitForEdits = () => queue

/**
 * 执行任务并返回本次的成功或失败结果，提示栏只显示当前文档最新请求的错误。
 * @example const result = await commandService.run(() => window.chiyo.state())
 */
const run = async <T>(task: () => Promise<T>): Promise<Outcome<T>> => {
  const key = documentKey.value
  const request = ++feedbackSequence
  editorFeedback.clearError()

  try {
    return outcome.success(await task())
  } catch (cause) {
    const failure = outcome.fromIssue(cause)
    if (failure.code === 'INTERNAL_ERROR') {
      console.warn('编辑操作失败', { type: cause instanceof Error ? cause.name : typeof cause })
    }
    if (key === documentKey.value && request === feedbackSequence) {
      editorFeedback.reportError(failure.message)
    }
    return failure
  }
}

/**
 * 串行执行编辑任务，轮到任务时核对文档是否仍是原文档。
 * @example await queueEdit(task)
 */
const queueEdit = (task: () => Promise<void>): Promise<Outcome<void>> => {
  const key = documentKey.value
  const result = queue.then(async () => {
    if (key !== documentKey.value) {
      return outcome.failure('PROJECT_CHANGED', '已跳过旧工程的操作。')
    }
    return run(task)
  })
  // 队列只负责排序，各次返回值独立，某一次失败不能阻塞后续操作。
  queue = result.then(() => undefined)
  return result
}

/**
 * 向主进程提交工程动作，按当前会话接收执行结果。
 * @example await sendAction({ type: 'history.undo' }, project.revision)
 */
const sendAction = async (action: Action, expectedRevision?: number) => {
  const host = state.value
  if (!host) {
    throw new UserIssue('尚未打开工程。', 'PROJECT_CHANGED')
  }
  const next = await window.chiyo.execute({
    documentSession: host.documentSession ?? 0,
    action: JSON.parse(JSON.stringify(action)),
    expectedRevision: expectedRevision ?? host.project.revision,
    operationId: crypto.randomUUID(),
  })
  editorSession.applyReply(next)
}

/**
 * 按顺序应用当前工程的动作，后续选择和关闭窗口可根据本次结果决定。
 * @example const result = await commandService.execute({ type: 'history.undo' })
 */
const execute = (
  action: Action | (() => Action | undefined),
  expectedRevision?: number,
): Promise<Outcome<void>> => {
  return queueEdit(async () => {
    const next = typeof action === 'function' ? action() : action
    if (!next) return
    await sendAction(next, expectedRevision)
    if (next.type === 'history.undo' || next.type === 'history.redo') {
      clearUndoNotice()
    }
  })
}

/**
 * 只撤销提示所对应的那一次改动。
 * @example await commandService.undoNotice()
 */
const undoNotice = async () => {
  const revision = consumeUndoRevision()
  if (revision !== undefined) {
    await execute({ type: 'history.undo' }, revision)
  }
}

export { queueEdit, sendAction }

/**
 * 执行桌面请求并串行提交编辑，每次调用都返回自己的结果。
 * @example const result = await commandService.execute({ type: 'history.undo' })
 */
const commandService = { run, execute, waitForEdits, undoNotice }

export { commandService }
