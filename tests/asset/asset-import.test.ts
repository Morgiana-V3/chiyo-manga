/** 在临时工程中验证素材逐项导入和写盘失败的回滚边界。 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import test, { type TestContext } from 'node:test'
import {
  mkdtempSync,
  mkdirSync,
  rmdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
  readdirSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

import { ProjectStore } from '@/main/module/project'

const setup = async (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-import-'))
  t.after(() => {
    rmSync(root, { recursive: true, force: true })
  })
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const png = await sharp({ create: { width: 4, height: 6, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  const first = join(root, '前.png')
  const broken = join(root, '坏图.png')
  const last = join(root, '后.png')
  writeFileSync(first, png)
  writeFileSync(broken, 'broken')
  writeFileSync(last, png)
  return { store, first, broken, last, root }
}

test('素材导入无法保存工程时，撤销记录、版本、活动和素材文件都恢复', async (t) => {
  const { store, first, root } = await setup(t)
  const before = structuredClone(store.project)
  store.persist = () => {
    throw new Error('模拟恢复文件不可写')
  }
  await assert.rejects(store.importImage(first, 'artwork'), /模拟恢复文件不可写/)
  assert.deepEqual(store.project, before)
  assert.deepEqual(readdirSync(join(root, 'assets')), [])
  assert.equal(store.past.length, 0)
  assert.equal(store.activities.length, 0)
})

test('一张损坏图片不会阻止后面的素材。提示只包含序号和可操作的说明', async (t) => {
  const { store, first, broken, last, root } = await setup(t)
  const summary = await store.importLibraryImages({
    paths: [first, broken, last, first],
    kind: 'artwork',
  })
  assert.equal(summary.imported, 3)
  assert.equal(summary.failed, 1)
  assert.equal(summary.firstFailure?.position, 2)
  assert.ok(summary.firstFailure?.message)
  assert.ok(!JSON.stringify(summary).includes(root))
  assert.deepEqual(
    store.project.assets.map((a) => a.name),
    ['前', '后', '前'],
  )
  assert.equal(readdirSync(join(root, 'assets')).length, 3)
  assert.equal(store.past.length, 3)
})

test('素材选择被取消时没有成功项，全部失败也不能虚报成功', async (t) => {
  const { store, broken } = await setup(t)
  assert.deepEqual(await store.importLibraryImages({ paths: [], kind: 'artwork' }), {
    imported: 0,
    failed: 0,
  })
  const failed = await store.importLibraryImages({ paths: [broken, broken], kind: 'artwork' })
  assert.equal(failed.imported, 0)
  assert.equal(failed.failed, 2)
  assert.equal(store.project.assets.length, 0)
  assert.equal(store.past.length, 0)
})

test('恢复文件无法备份时保留内容、脏标记与历史，解除占用后可以继续提交同一操作', async (t) => {
  const { root, store } = await setup(t)
  const file = join(root, 'recovery.json')
  const backup = file + '.bak'
  const before = structuredClone(store.project)
  store.persist()
  const saved = readFileSync(file, 'utf8')
  const notify = t.mock.fn()
  store.notify = notify
  const request = {
    input: { type: 'project.rename', name: '修订稿' },
    operationId: randomUUID(),
    expectedRevision: store.project.revision,
  }
  mkdirSync(backup)
  assert.throws(() => store.execute(request))
  assert.equal(store.isDirty, false)
  assert.deepEqual(store.project, before)
  assert.equal(store.past.length, 0)
  assert.equal(store.future.length, 0)
  assert.equal(store.activities.length, 0)
  assert.equal(store.operations.size, 0)
  assert.equal(notify.mock.callCount(), 0)
  assert.equal(readFileSync(file, 'utf8'), saved)
  assert.ok(!readdirSync(root).some((name) => name.endsWith('.tmp')))
  rmdirSync(backup)
  store.execute(request)
  assert.equal(store.project.name, '修订稿')
  assert.equal(notify.mock.callCount(), 1)
  assert.equal(store.past.length, 1)
  assert.equal(readFileSync(backup, 'utf8'), saved)
  const reloaded = new ProjectStore(root, store.runtime)
  assert.equal(reloaded.project.name, '修订稿')
  assert.equal(reloaded.isDirty, true)
})

test('通知前台失败不会撤回已写入的素材，也不会让磁盘工程指向丢失的文件', async (t) => {
  const { root, store, first } = await setup(t)
  t.mock.method(console, 'warn', () => {})
  store.notify = () => {
    throw new Error('窗口已关闭')
  }
  await store.importImage(first, 'artwork')
  const reloaded = new ProjectStore(root, store.runtime)
  // JSON 落盘会省略没有值的可选字段。
  assert.deepEqual(reloaded.project.assets, JSON.parse(JSON.stringify(store.project.assets)))
  assert.equal(reloaded.project.assets.length, 1)
  assert.ok(readFileSync(reloaded.assetPath(reloaded.project.assets[0].id)).length > 0)
})
