/** 覆盖保存状态乱序、同工程重开、独立命令结果和异常后的队列恢复。 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { isReadonly, nextTick, onScopeDispose, watch } from 'vue'

import { createProject, type HostState } from '@/shared/model'
import {
  editorFeedback,
  editorReview,
  editorSelection,
  notice,
  error,
  canUndoNotice,
  confirmation,
  candidateReview,
  manuscriptExportFormat,
  selectedAnnotationId,
  activeRegionId,
  editorSession,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import { outcome, UserIssue } from '@/shared/outcome'

test('旧回复不能替换更新的快照，也不能重新打开刚关闭的工程', (context) => {
  const project = createProject()
  const saved = { project, documentSession: 1, snapshotSequence: 10, dirty: false } as HostState
  context.after(editorSession.clear)
  assert.equal(editorSession.receive(saved), true)
  editorSession.applyReply({ ...saved, snapshotSequence: 9, dirty: true })
  assert.equal(state.value?.dirty, false)
  assert.equal(editorSession.receive({ ...saved, documentSession: 2, dirty: true }), true)
  assert.throws(() => editorSession.applyReply(saved), { code: 'PROJECT_CHANGED' })
  assert.equal(editorSession.receive(saved), false)
  assert.equal(state.value?.documentSession, 2)
  assert.equal(state.value?.dirty, true)
})

test('编辑队列失败后仍按序推进，调用方拿到自己的结果', async (context) => {
  context.after(editorSession.clear)
  editorSession.receive({ project: createProject(), documentSession: 1 } as HostState)
  const order: number[] = []
  const first = commandService.execute(() => {
    order.push(1)
    throw new UserIssue('工程有改动', 'PROJECT_CHANGED')
  })
  const second = commandService.execute(() => {
    order.push(2)
    return undefined
  })
  assert.deepEqual(await first, { success: false, code: 'PROJECT_CHANGED', message: '工程有改动' })
  assert.equal((await second).success, true)
  assert.deepEqual(order, [1, 2])
  assert.deepEqual(await commandService.run(async () => 23), { success: true, data: 23 })
})

test('只读编辑视图在工程重开时清掉候选图、导出格式、确认与选区', async (context) => {
  context.after(editorSession.clear)
  const project = createProject()
  const host = { project, documentSession: 10, canUndo: true } as HostState
  editorSession.receive(host)
  await nextTick()
  for (const view of [
    state,
    notice,
    error,
    confirmation,
    candidateReview,
    manuscriptExportFormat,
    selectedAnnotationId,
    activeRegionId,
  ]) {
    assert.equal(isReadonly(view), true)
  }
  editorReview.setCandidate({ assetId: 'previous' })
  editorReview.openExport('pdf')
  editorFeedback.requestConfirmation({
    title: '确认删除',
    message: '删除批注',
    action: '删除',
    confirm: () => assert.fail('不能沿用之前的确认'),
  })
  editorSelection.setAnnotation('previous')
  editorSelection.selectRegion('region')
  editorFeedback.notifyUndo('已移除图层')
  assert.equal(canUndoNotice.value, true)
  assert.equal(confirmation.value?.action, '删除')
  editorSession.receive({ ...host, documentSession: 11 })
  assert.equal(confirmation.value, undefined)
  assert.equal(candidateReview.value, undefined)
  assert.equal(manuscriptExportFormat.value, undefined)
  assert.equal(notice.value, '')
  editorFeedback.notify('已移除图层')
  assert.equal(!!canUndoNotice.value, false)
  await nextTick()
  assert.equal(selectedAnnotationId.value, undefined)
  assert.equal(activeRegionId.value, undefined)
})

test('迟到的失败不能清除后来操作的反馈', async (context) => {
  context.after(editorSession.clear)
  editorSession.receive({ project: createProject(), documentSession: 15 } as HostState)
  let rejectOld!: (cause: Error) => void
  const old = commandService.run(
    () =>
      new Promise<void>((_resolve, reject) => {
        rejectOld = reject
      }),
  )
  await commandService.run(async () => editorFeedback.notify('新操作完成'))
  rejectOld(new UserIssue('上次操作失败'))
  assert.equal((await old).success, false)
  assert.equal(notice.value, '新操作完成')
  assert.equal(error.value, '')
})

test('编辑会话关闭时停止监听和计时，重开只挂载一份', async (context) => {
  context.after(editorSession.clear)
  let changes = 0
  let releases = 0
  let saves = 0
  const observe = () => {
    watch(state, (_next, _previous, onCleanup) => {
      changes++
      const timer = setTimeout(() => {
        saves++
      }, 1)
      onCleanup(() => clearTimeout(timer))
    })
    onScopeDispose(() => {
      releases++
    })
  }
  editorSession.registerEffects(observe)
  editorSession.registerEffects(observe)
  const project = createProject()
  const host = { project, documentSession: 1 } as HostState
  editorSession.receive(host)
  await nextTick()
  assert.equal(changes, 1)
  editorSession.clear()
  editorSession.clear()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(releases, 1)
  assert.equal(saves, 0)
  editorSession.receive({ ...host, documentSession: 2 })
  await nextTick()
  assert.equal(changes, 2)
  editorSession.clear()
  assert.equal(releases, 2)
})

test('提示与错误只显示最后一次选择的内容，清除时不会恢复旧撤销入口', (context) => {
  context.after(editorSession.clear)
  editorSession.receive({
    project: createProject(),
    documentSession: 1,
    canUndo: true,
  } as HostState)
  editorFeedback.notifyUndo('删除画格')
  editorFeedback.reportError('保存未完成')
  assert.equal(notice.value, '')
  assert.equal(error.value, '保存未完成')
  assert.equal(!!canUndoNotice.value, false)
  editorFeedback.notify('删除画格')
  assert.equal(error.value, '')
  assert.equal(!!canUndoNotice.value, false)
})

test('跨上下文的失败保留业务代码，原生异常和不认识的失败不能出现在提示栏', async (context) => {
  context.after(editorSession.clear)
  editorSession.receive({ project: createProject(), documentSession: 1 } as HostState)
  const refused = outcome.failure('DISK_FULL', '空间不足，请更换保存目录。')
  const result = await commandService.run(async () => {
    throw structuredClone(refused)
  })
  assert.deepEqual(result, refused)
  assert.equal(error.value, refused.message)
  assert.throws(() => outcome.unwrap(result), { code: 'DISK_FULL', message: refused.message })
  assert.equal(outcome.unwrap(outcome.success(13)), 13)
  const secret = '本地文件路径与参数'
  for (const exception of [
    new Error(secret),
    new TypeError(secret),
    { success: false, code: 'MISSING', message: secret },
    { code: 'DISK_FULL', message: secret },
    secret,
  ]) {
    const failure = outcome.fromIssue(exception, '读取失败')
    assert.deepEqual(failure, { success: false, code: 'INTERNAL_ERROR', message: '读取失败' })
  }
})
