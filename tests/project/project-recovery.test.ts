/** 模拟外部方案在恢复记录写入失败时的状态与重试行为。 */
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import sharp from 'sharp'

import { ProjectStore } from '@/main/module/project'
import { createProject } from '@/shared/model'
import { editorSession, state } from '@/renderer/src/service/editor'

const setup = (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-proposal-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  store.persist()
  const backup = join(root, 'recovery.json.bak')
  const request = {
    title: '修改标题',
    reason: '核对版本',
    actions: [{ type: 'project.rename' as const, name: '后篇' }],
    revision: store.project.revision,
  }
  return { root, request, store, backup }
}

test('外部方案未写入时不保留待审项或活动，修复后重新提交只出现一份', (t) => {
  const { request, store, backup } = setup(t)
  mkdirSync(backup)
  assert.throws(() => store.propose(request))
  assert.deepEqual(store.proposals, [])
  assert.deepEqual(store.activities, [])
  rmdirSync(backup)
  store.propose(request)
  assert.equal(store.proposals.length, 1)
})

test('拒绝或采纳方案写入失败时仍可再次选择，重做栈和修改标记保持原样', async (t) => {
  const { request, store, backup, root } = setup(t)
  // 首次提交会生成一个正常备份，在临时工程中模拟下次写入时被目录占用。
  const { id } = store.propose(request)
  const before = structuredClone(store.project)
  const next = createProject()
  store.future = [next]
  rmSync(backup)
  mkdirSync(backup)
  t.after(editorSession.clear)
  store.notify = () => {
    editorSession.receive(structuredClone(store.state()))
  }
  const confirm = { id, isAdoptionRequested: true, delayMs: 0 }
  await assert.rejects(store.adopt({ ...confirm, isAdoptionRequested: false }))
  assert.equal(store.proposals[0].status, 'pending')
  const pending = store.adopt(confirm)
  assert.equal(state.value?.project.name, '后篇')
  assert.equal(state.value?.busy, true)
  assert.equal(store.project.name, before.name)
  await assert.rejects(pending)
  assert.equal(state.value?.project.name, before.name)
  assert.equal(state.value?.busy, false)
  assert.equal(store.isBusy, false)
  assert.equal(store.isDirty, false)
  assert.equal(store.proposals[0].status, 'pending')
  assert.deepEqual(store.project, before)
  assert.deepEqual(store.past, [])
  assert.deepEqual(store.future, [next])
  assert.equal(store.activities.at(-1)?.status, 'failed')
  rmdirSync(backup)
  await store.adopt(confirm)
  assert.equal(store.project.name, '后篇')
  assert.equal(store.past.length, 1)
  assert.equal(store.future.length, 0)
  const restored = new ProjectStore(root, store.runtime)
  assert.equal(restored.proposals[0].status, 'adopted')
  assert.equal(restored.project.name, '后篇')
})

test('方案演示期间后台任务返回时，保留新结果并阻止旧方案覆盖，不保存演示画面', async (t) => {
  const { request, store, root } = setup(t)
  const { id } = store.propose(request)
  const before = store.project.name
  const image = await sharp({ create: { width: 8, height: 12, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending = store.adopt({ id, isAdoptionRequested: true, delayMs: 500 })
  assert.equal(store.state().project.name, '后篇')
  assert.equal(store.project.name, before)
  const asset = await store.importImage(image, 'artwork', { name: '后台已交回' })
  t.mock.timers.tick(500)
  await assert.rejects(pending, { code: 'PROJECT_CHANGED' })
  assert.equal(store.state().busy, false)
  assert.equal(store.project.name, before)
  assert.equal(store.project.assets[0].id, asset.id)
  const reloaded = new ProjectStore(root, store.runtime)
  assert.equal(reloaded.project.name, before)
  assert.equal(reloaded.project.assets[0].id, asset.id)
  assert.equal(reloaded.project.assets[0].name, '后台已交回')
  assert.equal(
    reloaded.activities.some((item) => item.status === 'running'),
    false,
  )
  assert.equal(reloaded.proposals[0].status, 'pending')
})

test('切换工程时无法写入恢复文件，继续保留原会话、历史、待审方案与草稿', (t) => {
  const { store, backup, root } = setup(t)
  store.execute({
    input: { type: 'project.rename', name: '原工程' },
    expectedRevision: store.project.revision,
    operationId: crypto.randomUUID(),
  })
  store.propose({
    title: '保留方案',
    reason: '核对未保存状态',
    revision: store.project.revision,
    actions: [{ type: 'project.rename', name: '方案中的名字' }],
  })
  store.pendingDrafts = 2
  const initial = structuredClone(store.state())
  const history = structuredClone(store.past)
  const operations = structuredClone(store.operations)
  const replace = t.mock.fn()
  store.onReplace = replace
  const next = createProject()
  rmSync(backup)
  mkdirSync(backup)
  assert.throws(() => store.replace({ project: next }))
  assert.deepEqual({ ...store.state(), snapshotSequence: initial.snapshotSequence }, initial)
  assert.deepEqual(store.past, history)
  assert.deepEqual(store.operations, operations)
  assert.equal(replace.mock.callCount(), 0)
  assert.equal(new ProjectStore(root, store.runtime).project.name, '原工程')
  rmdirSync(backup)
  store.replace({ project: next })
  assert.equal(replace.mock.callCount(), 1)
  assert.equal(store.projectSession, 1)
  assert.equal(store.project.id, next.id)
  assert.equal(new ProjectStore(root, store.runtime).project.id, next.id)
})
