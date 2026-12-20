import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { strToU8, zipSync } from 'fflate'

import { startMcp } from '@/main/module/mcp'
import {
  ProjectStore,
  compareProjects,
  readProjectArchive,
  ProjectFileChanged,
  sha256,
} from '@/main/module/project'
import { createProject, makeLayer, type Project } from '@/shared/model'
import { adoptVariant, duplicateVariant } from '@/shared/book/page-variants'
import { groupFileChanges } from '@/shared/desktop/file-review'

const fixture = (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-disk-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const start = () =>
    new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const s = start()
  const path = join(root, 'book.chiyo')
  const stage = join(root, 'stage.chiyo')
  const project = createProject('原稿')
  project.pages.push({ ...project.pages[0], id: randomUUID(), layers: [makeLayer('text')] })
  s.replace({ project })
  s.save(path)
  const execute = (action: unknown) =>
    s.execute({ input: action, expectedRevision: s.project.revision, operationId: randomUUID() })
  const bytes = (p: Project) => zipSync({ 'project.json': strToU8(JSON.stringify(p)) })
  const update = (name = '新版', p = project) => {
    const next = { ...p, name, revision: s.project.revision }
    writeFileSync(stage, bytes(next))
    renameSync(stage, path)
    return sha256(readFileSync(path))
  }
  const poll = () => {
    s.sync.poll()
    s.sync.poll()
  }
  return { root, path, stage, s, execute, update, bytes, poll, start }
}

test('同一路径被原子替换，即使版本号相同也只同步一次，并保留当前页面与有效选中项', (t) => {
  const { s, path, execute, poll, update, start } = fixture(t)
  const page = s.project.pages[1]
  execute({ type: 'page.select', id: page.id, layerId: page.layers[0].id })
  const { projectSession, project } = s
  const events: string[] = []
  s.notify = () => events.push(s.project.name)
  const hash = update()
  for (const field of ['isBusy', 'isEditing'] as const) {
    s[field] = true
    poll()
    s[field] = false
  }
  s.pendingDrafts = 1
  poll()
  assert.equal(events.length, 0)
  s.pendingDrafts = 0
  poll()
  poll()
  assert.deepEqual(events, ['新版'])
  assert.equal(s.isDirty, false)
  assert.equal(s.filePath, path)
  assert.equal(s.projectSession, projectSession + 1)
  assert.ok(s.project.revision > project.revision)
  assert.equal(s.project.activePageId, page.id)
  assert.equal(s.project.selectedId, page.layers[0].id)
  assert.equal(s.state().fileSha256, hash)
  assert.equal(s.sync.pull(), false)
  assert.deepEqual(events, ['新版'])
  assert.equal(start().project.name, '新版')

  const executeOld = () => {
    s.execute({
      input: { type: 'project.rename', name: '迟到的旧命令' },
      expectedRevision: project.revision,
      operationId: randomUUID(),
    })
  }

  assert.throws(() => executeOld(), /页面已变化/)
})

test('监控尚未收到事件时 Ctrl+S 也不能覆盖，重启不从旧恢复记录写回', (t) => {
  const { root, s, path, update, start } = fixture(t)
  const hash = update()
  assert.throws(() => s.save(path), ProjectFileChanged)
  assert.equal(sha256(readFileSync(path)), hash)
  assert.ok(!readdirSync(root).some((name) => name.endsWith('.tmp')))
  const recovered = start()
  assert.throws(() => recovered.save(path), ProjectFileChanged)
  recovered.sync.poll()
  recovered.sync.poll()
  assert.equal(recovered.project.name, '新版')
  assert.equal(recovered.state().fileIssue, undefined)
  assert.equal(recovered.isDirty, false)
  assert.equal(sha256(readFileSync(path)), hash)
})

test('双方都有修改时保留本地、拒绝原路径、仍能另存一份，实际磁盘内容保持不变', (t) => {
  const { s, path, stage, execute, update, poll, start } = fixture(t)
  execute({ type: 'project.rename', name: '本地稿' })
  const hash = update()
  poll()
  assert.equal(s.state().fileIssue?.kind, 'review')
  assert.equal(s.project.name, '本地稿')
  assert.ok(s.isDirty)
  assert.throws(() => s.save(path), ProjectFileChanged)
  const restored = start()
  assert.ok(restored.isDirty)
  assert.throws(() => restored.save(path), ProjectFileChanged)
  restored.save(stage)
  assert.equal(restored.state().fileIssue, undefined)
  assert.equal(readProjectArchive(stage).project.name, '本地稿')
  assert.equal(sha256(readFileSync(path)), hash)
  assert.equal(readProjectArchive(path).project.name, '新版')
})

test('切页和撤销回到保存点会清掉未保存，离开保存点又会恢复，解除冲突后同步', (t) => {
  const { s, path, poll, execute, update } = fixture(t)
  execute({ type: 'page.select', id: s.project.pages[1].id })
  execute({ type: 'project.rename', name: '第一稿' })
  execute({ type: 'history.undo' })
  assert.equal(s.isDirty, false)
  execute({ type: 'history.redo' })
  assert.equal(s.isDirty, true)
  s.save(path)
  execute({ type: 'history.undo' })
  assert.equal(s.isDirty, true)
  update()
  poll()
  assert.equal(s.state().fileIssue?.kind, 'review')
  execute({ type: 'history.redo' })
  assert.equal(s.isDirty, false)
  poll()
  assert.equal(s.project.name, '新版')
  assert.equal(s.state().fileIssue, undefined)
})

test('文件缺失、写了一半或被另一部作品替换时保留窗口，修复后恢复监控', (t) => {
  const { s, path, update, poll } = fixture(t)
  const session = s.projectSession
  unlinkSync(path)
  poll()
  assert.equal(s.state().fileIssue?.kind, 'unavailable')
  assert.throws(() => s.save(path), ProjectFileChanged)
  writeFileSync(path, 'PK')
  poll()
  assert.equal(s.state().fileIssue?.kind, 'unavailable')
  update('另一部作品', createProject())
  poll()
  assert.match(s.state().fileIssue?.message ?? '', /另一部/)
  assert.equal(s.project.name, '原稿')
  assert.equal(s.projectSession, session)
  update('修订稿')
  poll()
  assert.equal(s.project.name, '修订稿')
  assert.equal(s.state().fileIssue, undefined)
})

test('旧版恢复记录不把当前磁盘当作保存基准，未保存内容不能被启动同步丢弃', (t) => {
  const { root, s, path, update, start, execute } = fixture(t)
  const record = join(root, 'recovery.json')
  const legacy = () => {
    const recovery = JSON.parse(readFileSync(record, 'utf8'))
    delete recovery.fileSha256
    delete recovery.fileStamp
    delete recovery.savedContentSha256
    writeFileSync(record, JSON.stringify(recovery))
    return start()
  }
  const sync = legacy()
  sync.sync.pull()
  assert.equal(sync.sync.sha256, sha256(readFileSync(path)))
  execute({ type: 'project.rename', name: '未保存草稿' })
  const local = legacy()
  update()
  assert.throws(() => local.sync.pull(), ProjectFileChanged)
  assert.equal(local.project.name, '未保存草稿')
  assert.ok(local.isDirty)
  assert.throws(() => local.save(path), ProjectFileChanged)
  s.isDirty = false
  s.project.name = '已保存的旧窗口'
  s.persist()
  const clean = legacy()
  clean.sync.pull()
  assert.equal(clean.project.name, '新版')
  assert.equal(clean.isDirty, false)
})

test('只有选择位置或打包方式变化时，保留本地修改和历史', (t) => {
  const { s, path, update, execute, poll } = fixture(t)
  const disk = readProjectArchive(path).project
  disk.activePageId = disk.pages[1].id
  execute({ type: 'project.rename', name: '编辑中' })
  const session = s.projectSession
  const hash = update(disk.name, disk)
  poll()
  assert.equal(s.projectSession, session)
  assert.equal(s.sync.sha256, hash)
  assert.equal(s.sync.issue, undefined)
  assert.equal(s.project.name, '编辑中')
  assert.equal(s.isDirty, true)
  assert.equal(s.state().canUndo, true)
  s.save(path)
  assert.equal(readProjectArchive(path).project.name, '编辑中')
})

test('MCP 发布整册和拉取共用文件保护，拒绝越权替换，保留旧包并立即通知前台', async (t) => {
  const { s, root, path, stage, update, bytes, execute } = fixture(t)
  const forbidden = () => {
    throw Error('不能抢占窗口或触发其他操作')
  }
  const stop = await startMcp({
    store: s,
    screenshot: forbidden,
    show: forbidden,
    renderPage: forbidden,
    setView: forbidden,
    closeWindow: forbidden,
    dragCanvas: forbidden,
    referenceDirectory: root,
  })
  t.after(stop)
  const { token, port } = JSON.parse(readFileSync(join(root, 'bridge.json'), 'utf8'))
  const rpc = async (name?: string, args?: unknown) => {
    const response = await fetch('http://127.0.0.1:' + port + '/rpc', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: name ? 'tools/call' : 'tools/list',
        params: { name, arguments: args },
      }),
    })
    return (await response.json()).result
  }
  const tool = 'chiyo_sync_project'
  const info = (await rpc()).tools.find((item: { name: string }) => item.name === tool)
  assert.ok(info && !info.annotations.readOnlyHint)
  const current = () => ({
    expected_project_id: s.project.id,
    expected_session: s.projectSession,
    expected_revision: s.project.revision,
    expected_path: path,
  })
  const before = current()
  const source = { path: stage, base_sha256: sha256(readFileSync(path)), sha256: '' }
  const prepare = (project: Project) => {
    const data = bytes(project)
    writeFileSync(stage, data)
    source.sha256 = sha256(data)
  }
  prepare(createProject())
  assert.ok((await rpc(tool, { ...before, source })).isError)
  prepare({ ...s.project, name: '完整稿' })
  const publish = { ...before, source }
  for (const override of [
    { expected_project_id: randomUUID() },
    { expected_revision: 999 },
    { expected_session: 999 },
    { expected_path: stage },
    { force: true },
    { source: { ...source, sha256: '0'.repeat(64) } },
    { source: { ...source, base_sha256: '1'.repeat(64) } },
  ]) {
    assert.ok((await rpc(tool, { ...publish, ...override })).isError)
  }
  s.pendingDrafts = 1
  assert.ok((await rpc(tool, publish)).isError)
  s.pendingDrafts = 0
  s.isEditing = true
  assert.ok((await rpc(tool, publish)).isError)
  s.isEditing = false
  assert.equal(sha256(readFileSync(path)), source.base_sha256)
  const events: string[] = []
  s.notify = () => events.push(s.project.name)
  const success = await rpc(tool, publish)
  assert.ok(!success.isError, success.content[0].text)
  const receipt = JSON.parse(success.content[0].text)
  assert.equal(receipt.fileSha256, source.sha256)
  assert.equal(receipt.dirty, false)
  assert.equal(receipt.publishedPages, 2)
  assert.equal(
    sha256(readFileSync(join(root, 'previous-publication.chiyo.bak'))),
    source.base_sha256,
  )
  assert.equal(sha256(readFileSync(path)), source.sha256)
  assert.deepEqual(events, ['完整稿'])
  assert.ok((await rpc(tool, publish)).isError)
  assert.equal(JSON.parse((await rpc(tool, current())).content[0].text).changed, false)
  const fresh = update('外部新稿')
  prepare({ ...s.project, name: '过时的候选' })
  assert.ok(
    (await rpc(tool, { ...current(), source: { ...source, base_sha256: receipt.fileSha256 } }))
      .isError,
  )
  assert.ok((await rpc('chiyo_save_project', { expected_revision: s.project.revision })).isError)
  assert.equal(sha256(readFileSync(path)), fresh)
  assert.ok(!(await rpc(tool, current())).isError)
  assert.equal(s.project.name, '外部新稿')
  execute({ type: 'project.rename', name: '本地新稿' })
  assert.ok((await rpc(tool, current())).isError)
  assert.equal(s.project.name, '本地新稿')
  assert.equal(sha256(readFileSync(path)), fresh)
  const next = readProjectArchive(path).project
  next.pages[1].story = '新剧本'
  prepare(next)
  const staged = await rpc(tool, { ...current(), source: { ...source, base_sha256: fresh } })
  assert.ok(!staged.isError, staged.content[0].text)
  assert.equal(JSON.parse(staged.content[0].text).awaitingReview, true)
  assert.equal(sha256(readFileSync(path)), fresh)
  assert.ok((await rpc('chiyo_save_project', { expected_revision: s.project.revision })).isError)
  assert.ok(
    await s.sync.saveWithReview(path, async (info) => {
      assert.equal(info.source, 'agent')
      return { action: 'merge', picks: {} }
    }),
  )
  assert.equal(s.project.name, '本地新稿')
  assert.equal(s.project.pages[1].story, '新剧本')
  assert.equal(s.sync.pending, undefined)
})

test('对比保存按 ID 合并同一图层的文字与位置，同时保留插入页和各自新增的画布节点', async (t) => {
  const { s, path, execute, update, start, root } = fixture(t)
  const board = { name: '镜头', items: [] }
  s.project.board = board
  s.save(path)
  const remote = readProjectArchive(path).project
  const id = remote.pages[1].layers[0].id
  execute({ type: 'page.select', id: remote.pages[1].id })
  execute({ type: 'layer.update', id, patch: { text: '本地对白' } })
  const card = { kind: 'text' as const, title: '修改', width: 300, height: 160, x: 0, y: 0, z: 1 }
  const card1 = { ...card, text: '本地备注', id: randomUUID() }
  const card2 = { ...card, text: '传入备注', id: randomUUID() }
  s.updateCurrent({
    mutate: (p) => {
      p.board!.items.push(card1)
      return true
    },
  })
  remote.board!.items.push(card2)
  remote.pages[1].layers[0].x = 520
  remote.pages.unshift({ ...remote.pages[0], id: randomUUID(), name: '新增页' })
  const fresh = update('原稿', remote)
  const restored = start()
  assert.equal(
    await restored.sync.saveWithReview(path, async (info) => {
      assert.equal(info.blocked, undefined)
      assert.equal(info.source, 'disk')
      assert.equal(info.localPages, 2)
      assert.equal(info.incomingPages, 3)
      assert.ok(info.changes.some((c) => c.field === '文字' && c.local === '本地对白'))
      assert.ok(info.changes.some((c) => c.field === '水平位置' && c.incoming === '520'))
      assert.ok(info.changes.some((c) => c.field === '新增页面'))
      assert.ok(info.changes.every((c) => c.side !== 'conflict'))
      return { action: 'merge', picks: {} }
    }),
    true,
  )
  assert.equal(restored.isDirty, false)
  const merged = readProjectArchive(path).project
  assert.equal(merged.pages[2].layers[0].text, '本地对白')
  assert.equal(merged.pages[2].layers[0].x, 520)
  assert.equal(merged.activePageId, merged.pages[2].id)
  assert.deepEqual(
    merged.board?.items.map((c) => c.id),
    [card1.id, card2.id],
  )
  assert.equal(sha256(readFileSync(join(root, 'merge-backups', '传入版.chiyo'))), fresh)
  assert.deepEqual(
    readProjectArchive(join(root, 'merge-backups', '窗口版.chiyo')).project.board?.items,
    [card1],
  )
  assert.equal(start().sync.sha256, sha256(readFileSync(path)))
})

test('同一句两种写法才要求点选，保留另一边的其他字段，关闭弹窗不改任一份', async (t) => {
  const { s, path, update, execute } = fixture(t)
  const old = readProjectArchive(path).project
  execute({ type: 'project.rename', name: '我起的名字' })
  old.pages[0].story = '传入的剧本'
  const hash = update('另一个名字', old)
  assert.equal(await s.sync.saveWithReview(path, async () => ({ action: 'cancel' })), false)
  assert.equal(s.project.name, '我起的名字')
  assert.equal(sha256(readFileSync(path)), hash)
  await assert.rejects(
    s.sync.saveWithReview(path, async () => ({ action: 'merge', picks: {} })),
    /每处冲突/,
  )
  assert.equal(sha256(readFileSync(path)), hash)
  await s.sync.saveWithReview(path, async ({ changes }) => {
    const i = changes.findIndex((c) => c.side === 'conflict')
    assert.equal(changes[i].base, '原稿')
    assert.equal(changes[i].local, '我起的名字')
    assert.equal(changes[i].incoming, '另一个名字')
    return { action: 'merge', picks: { [i]: 'local' } }
  })
  assert.equal(s.project.name, '我起的名字')
  assert.equal(s.project.pages[0].story, '传入的剧本')
  assert.equal(s.isDirty, false)
})

for (const action of ['incoming', 'local'] as const) {
  test('整份采用 ' + action + ' 后另一份有独立备份，刷新保留选择', async (t) => {
    const { s, path, update, execute, root, start } = fixture(t)
    execute({ type: 'project.rename', name: '窗口稿' })
    const hash = update('磁盘稿')
    await s.sync.saveWithReview(path, async () => ({ action }))
    const name = action === 'incoming' ? '磁盘稿' : '窗口稿'
    if (action === 'incoming') {
      assert.equal(sha256(readFileSync(path)), hash)
    }
    assert.equal(readProjectArchive(path).project.name, name)
    assert.equal(
      readProjectArchive(join(root, 'merge-backups', '窗口版.chiyo')).project.name,
      '窗口稿',
    )
    assert.equal(
      readProjectArchive(join(root, 'merge-backups', '传入版.chiyo')).project.name,
      '磁盘稿',
    )
    assert.equal(start().project.name, name)
    assert.equal(s.sync.issue, undefined)
    assert.equal(s.isDirty, false)
  })
}

test('打开弹窗后对方再次保存，旧的选择不再有权覆盖', async (t) => {
  const { s, path, execute, update } = fixture(t)
  execute({ type: 'project.rename', name: '本地' })
  update('第一次')
  await assert.rejects(
    s.sync.saveWithReview(path, async () => {
      update('第二次')
      return { action: 'local' }
    }),
    ProjectFileChanged,
  )
  assert.equal(s.project.name, '本地')
  assert.equal(readProjectArchive(path).project.name, '第二次')
  assert.ok(s.isDirty)
})

test('并发制作期间已在窗口保存过，以制作开始时的共同版本对比，暂存结果可跨重启', async (t) => {
  const { s, path, stage, start, execute, bytes } = fixture(t)
  const base = sha256(readFileSync(path))
  const incoming = readProjectArchive(path).project
  incoming.pages[1].story = '新的一页'
  execute({ type: 'project.rename', name: '本机已保存' })
  s.save(path)
  const hash = sha256(readFileSync(path))
  const data = bytes(incoming)
  writeFileSync(stage, data)
  assert.equal(s.sync.publish({ path: stage, base_sha256: base, sha256: sha256(data) }), false)
  unlinkSync(stage)
  assert.equal(sha256(readFileSync(path)), hash)
  const restored = start()
  assert.equal(restored.sync.issue?.kind, 'review')
  await restored.sync.saveWithReview(path, async (info) => {
    assert.equal(info.source, 'agent')
    assert.equal(info.changes.filter((row) => row.side === 'conflict').length, 0)
    return { action: 'merge', picks: {} }
  })
  assert.equal(restored.project.name, '本机已保存')
  assert.equal(restored.project.pages[1].story, '新的一页')
  assert.equal(start().sync.pending, undefined)
})

test('删除与修改同一图层要选一边，双方相同改动只记一次，保留调整后的顺序', () => {
  const base = createProject()
  const page = base.pages[0]
  const [first, middle, last] = [makeLayer('text'), makeLayer('text'), makeLayer('text')]
  page.layers = [first, middle, last]
  const a = structuredClone(base)
  const b = structuredClone(base)
  a.name = b.name = '共同书名'
  a.pages[0].layers.splice(1, 1)
  b.pages[0].layers[1].text = '改稿'
  b.pages[0].layers.reverse()
  const preview = compareProjects({ base, local: a, incoming: b })
  const i = preview.changes.findIndex((c) => c.side === 'conflict')
  assert.ok(i >= 0)
  assert.equal(preview.changes.filter((c) => c.side === 'both').length, 1)
  const keep = compareProjects({ base, local: a, incoming: b, picks: { [i]: 'incoming' } })
  assert.deepEqual(
    keep.project?.pages[0].layers.map((l) => l.id),
    [last.id, middle.id, first.id],
  )
  assert.equal(keep.project?.pages[0].layers[1].text, '改稿')
  const remove = compareProjects({ base, local: a, incoming: b, picks: { [i]: 'local' } })
  assert.deepEqual(
    remove.project?.pages[0].layers.map((l) => l.id),
    [last.id, first.id],
  )
  assert.match(
    compareProjects({ base: undefined, local: a, incoming: b }).blocked ?? '',
    /共同版本/,
  )
})

test('选了不同正稿只需选择一次，随版本调整顺序和章节，同时保留两份画稿', () => {
  const base = createProject()
  base.pages[0].chapter = { title: '开场' }
  duplicateVariant({ project: base, source: base.pages[0], newPageId: randomUUID(), name: '版一' })
  duplicateVariant({ project: base, source: base.pages[0], newPageId: randomUUID(), name: '版二' })
  const a = structuredClone(base)
  const b = structuredClone(base)
  a.pages[1].story = '保留文字 A'
  b.pages[2].story = '保留文字 B'
  adoptVariant(a, a.pages[1])
  adoptVariant(b, b.pages[2])
  const merged = compareProjects({ base, local: a, incoming: b })
  assert.equal(merged.project, undefined)
  assert.deepEqual(
    merged.changes.filter((c) => c.side === 'conflict').map((c) => c.field),
    ['正稿版本'],
  )
  const index = merged.changes.findIndex((c) => c.side === 'conflict')
  for (const choice of ['local', 'incoming'] as const) {
    const selected = compareProjects({
      base,
      local: a,
      incoming: b,
      picks: { [index]: choice },
    }).project
    assert.ok(selected)
    assert.equal(selected.pages[0].name, choice === 'local' ? '版一' : '版二')
    assert.deepEqual(selected.pages[0].chapter, { title: '开场' })
    assert.ok(selected.pages.slice(1).every((p) => !p.adopted && !p.chapter))
    assert.ok(selected.pages.some((p) => p.story === '保留文字 A'))
    assert.ok(selected.pages.some((p) => p.story === '保留文字 B'))
  }
  assert.equal(a.pages[0].name, '版一')
  assert.equal(b.pages[0].name, '版二')
})

test('删除不同的最后两页无法通过校验，保留整份选择而不拼成空书', () => {
  const base = createProject()
  base.pages.push({ ...base.pages[0], id: randomUUID() })
  const a = structuredClone(base)
  const b = structuredClone(base)
  a.pages.shift()
  b.pages.pop()
  assert.match(compareProjects({ base, local: a, incoming: b }).blocked ?? '', /没有可用的页面/)
})

test('对比先显示分歧和作者改动，分组或筛选不会错选原行', () => {
  const value = { base: '', local: '', incoming: '' }
  const rows = [
    { index: 2, location: '素材 · 图一', field: '新增素材', side: 'incoming', ...value },
    { index: 3, location: '作品 / 主画布 / A', field: '高度', side: 'incoming', ...value },
    { index: 4, location: '页面 · P2 / 层一', field: '文字', side: 'local', ...value },
    { index: 6, location: '作品 / 主画布 / B', field: '水平位置', side: 'conflict', ...value },
    { index: 9, location: '素材 · 图二', field: '新增素材', side: 'incoming', ...value },
  ] as const
  const groups = groupFileChanges([...rows])
  assert.deepEqual(
    groups.map((g) => g.name),
    ['画布 · 主画布', '页面 · P2', '素材'],
  )
  assert.equal(groups[0].summary, '布局')
  assert.deepEqual(
    groups[0].changes.map((r) => r.index),
    [6, 3],
  )
  assert.equal(groups[2].changes.length, 2)
})

test('先于监控保存时，切页或修成相同内容不弹出对比', async (t) => {
  const { s, path, update, execute } = fixture(t)
  const ask = async (): Promise<never> => assert.fail('不应该打断')
  const old = readProjectArchive(path).project
  old.activePageId = old.pages[1].id
  execute({ type: 'project.rename', name: '修订稿' })
  update(old.name, old)
  assert.ok(await s.sync.saveWithReview(path, ask))
  assert.equal(readProjectArchive(path).project.name, '修订稿')
  execute({ type: 'project.rename', name: '再次修订' })
  const hash = update('再次修订', old)
  assert.ok(await s.sync.saveWithReview(path, ask))
  assert.equal(sha256(readFileSync(path)), hash)
  assert.equal(s.isDirty, false)
  assert.equal(s.sync.issue, undefined)
})
