/** 在窗口隔离边界核对参数兼容、错误公开范围及回复监听的生命周期。 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import test from 'node:test'

import { createDesktopApi } from '@/preload/desktop-api'
import { outcome } from '@/shared/outcome'
import type { WorkspaceAgentRequest } from '@/shared/agent/workspace-agent'

const prepare = (reply: () => unknown = () => outcome.success(null)) => {
  const sent: unknown[][] = []
  const transport = Object.assign(new EventEmitter(), {
    invoke: async (...args: unknown[]) => {
      sent.push(args)
      return reply()
    },
    send: (...args: unknown[]) => {
      sent.push(args)
    },
  })
  const api = createDesktopApi({
    ipcRenderer: transport,
    webUtils: { getPathForFile: (file) => file.name },
  })
  const check = (...expected: unknown[]) => {
    assert.deepEqual(sent.splice(0), [expected, expected])
  }
  return { api, transport, check }
}

test('预加载把具名选项和原有导入参数交给相同的通道，保留坐标、素材类别和画布标识', async () => {
  const { api, check } = prepare()
  const projectId = 'project'
  const techniqueId = 'technique'
  const x = 0
  const y = -28
  const boardId = 'board'
  const files = [new File([], 'A.png'), new File([], 'B.png')]
  await api.importBoardTechnique({ projectId, techniqueId, x, y, boardId })
  await api.importBoardTechnique(projectId, techniqueId, x, y, boardId)
  check('board:import-technique', projectId, techniqueId, x, y, boardId)
  await api.importBoardFiles({ files, x, y, boardId })
  await api.importBoardFiles(files, x, y, boardId)
  check('board:import-files', ['A.png', 'B.png'], x, y, boardId)
  await api.importAssets({
    kind: 'character',
    familyId: 'family',
    role: 'reference',
    originBoardId: boardId,
  })
  await api.importAssets('character', 'family', 'reference', boardId)
  check('assets:import', 'character', 'family', 'reference', boardId)
})

test('预加载保留编辑、预览和方案拒绝中的 false，也保留局部去底的提交标记', async () => {
  const { api, check } = prepare()
  const recipe = {
    sourceId: 'image',
    sourceHash: 'a'.repeat(64),
    threshold: 242,
    gap: 1,
    marks: [],
  }
  const revision = 9
  api.setEditing({ isEditing: false })
  api.setEditing(false)
  check('editing:set', false)
  await api.proposal({ id: 'proposal', isAdoptionRequested: false })
  await api.proposal('proposal', false)
  check('proposal:adopt', 'proposal', false)
  await api.foreground({ recipe, revision, isSaving: false })
  await api.foreground(recipe, revision, false)
  check('assets:foreground', recipe, revision, false)
  await api.extractForeground({
    recipe,
    revision,
    pageId: 'page',
    layerId: 'layer',
    isPartial: true,
  })
  await api.extractForeground(recipe, revision, 'page', 'layer', true)
  check('assets:foreground', recipe, revision, true, {
    pageId: 'page',
    layerId: 'layer',
    partial: true,
  })
})

test('预加载保留取景、灰度和印刷输出的版本、可选值与用户设置', async () => {
  const { api, check } = prepare()
  const projectId = 'project'
  const pageId = 'page'
  const revision = 12
  const ticket = 'ticket'
  const options = {
    paper: 'native',
    width: 180,
    height: 240,
    fit: 'inside',
    inset: 3,
    bleed: 2,
    marks: false,
  } as const
  await api.captureComposition({ pageId, revision, view: 'visible' })
  await api.captureComposition(pageId, revision, undefined, 'visible', undefined)
  check('composition:capture', pageId, revision, undefined, 'visible', undefined)
  await api.exportGrayEdition({ projectId, revision, pageId, isFromBook: false })
  await api.exportGrayEdition(projectId, revision, pageId, false)
  check('book:export', { projectId, revision, pageId, fromBook: false })
  await api.exportPressPdf({ projectId, revision, ticket, options })
  await api.exportPressPdf(projectId, revision, ticket, options)
  check('press:export', projectId, revision, ticket, options)
})

test('失效或畸形回执不能把主进程异常原文传给界面', async () => {
  const broken = prepare(() => {
    throw new Error('不可外显')
  })
  await assert.rejects(
    broken.api.state(),
    outcome.failure('SERVICE_UNAVAILABLE', '与千代的连接中断，请核对操作状态。'),
  )
  for (const value of [
    null,
    { message: '不可外显' },
    { success: false, code: 'UNKNOWN', message: '不可外显' },
  ]) {
    await assert.rejects(
      prepare(() => value).api.state(),
      outcome.failure('INTERNAL_ERROR', '未能识别操作结果，请核对当前工程。'),
    )
  }
})

test('只转发同一请求的流式消息，失败、成功和取消订阅后均不保留旧监听', async () => {
  const request: WorkspaceAgentRequest = {
    requestId: 'one',
    projectId: 'project',
    revision: 1,
    model: 'test',
    mode: 'ask',
    messages: [{ role: 'user', text: '检查取景' }],
  }
  const denied = outcome.failure('WORKSPACE_BUSY', '请稍后重试')
  for (const result of [denied, outcome.success({ text: '完成' })]) {
    const { api, transport } = prepare(() => result)
    const received: (string | null)[] = []
    const task = api.workspaceAgentSend(request, (delta) => received.push(delta))
    transport.emit('workspace-agent:reply', {}, 'two', '忽略')
    transport.emit('workspace-agent:reply', {}, 'one', '开头')
    transport.emit('workspace-agent:reply', {}, 'one', null)
    if (result.success) {
      assert.deepEqual(await task, result.data)
    } else {
      await assert.rejects(task, denied)
    }
    assert.equal(transport.listenerCount('workspace-agent:reply'), 0)
    assert.deepEqual(received, ['开头', null])
    const stop = api.onState(() => {
      received.push('更新')
    })
    transport.emit('state:changed', {}, {})
    stop()
    assert.equal(transport.listenerCount('state:changed'), 0)
    assert.equal(received.at(-1), '更新')
  }
})
