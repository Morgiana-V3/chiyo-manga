import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { RecentProjects } from '@/main/module/project'

const setup = (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-recents-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const archive = (i: number) => {
    const path = join(root, '作品-' + i + '.chiyo')
    writeFileSync(path, 'fixture-' + i)
    return path
  }
  return { root, archive }
}
test('最近工程按路径去重，重启保留顺序，移除与清空仅影响记录', async (t) => {
  const { root, archive } = setup(t)
  const history = new RecentProjects(root)
  const paths = Array.from({ length: 12 }, (_, i) => archive(i))
  for (const path of paths) {
    history.record(path, '同名漫画')
  }
  const entries = await history.list(paths[11])
  assert.equal(entries.length, 10)
  assert.equal(entries[0].current, true)
  assert.deepEqual(
    entries.map((e) => e.path),
    paths.slice(2).reverse(),
  )
  history.record(paths[3], '新标题')
  const restored = new RecentProjects(root)
  const list = await restored.list(paths[11])
  assert.equal(list.length, 10)
  assert.equal(list[0].id, entries[8].id)
  assert.equal(list[0].name, '新标题')
  assert.equal(await restored.pathFor(list[0].id, paths[11]), paths[3])
  await assert.rejects(restored.pathFor(list[0].id, paths[3]), /已经打开/)
  await assert.rejects(restored.pathFor(paths[3], null), /记录已变化/)
  restored.remove(list[0].id)
  await assert.rejects(restored.pathFor(list[0].id, null), /记录已变化/)
  restored.clear()
  assert.deepEqual(await new RecentProjects(root, { path: paths[11], name: '恢复' }).list(null), [])
  assert.ok(paths.every((p) => existsSync(p)))
  assert.equal(readFileSync(paths[3], 'utf8'), 'fixture-3')
})
test('近期列表首次升级带入已知路径，缺失文件不打开，历史损坏不阻塞启动', async (t) => {
  const { root, archive } = setup(t)
  const current = archive(1)
  const history = new RecentProjects(root, { path: current, name: '归来' })
  const missing = join(root, '已移动.chiyo')
  history.record(missing, '另一本')
  history.record('relative.chiyo', '相对')
  history.record(join(root, '非工程.png'), '图片')
  const list = await history.list(current)
  assert.equal(list.length, 2)
  assert.equal(list[0].available, false)
  assert.equal(list[1].available, true)
  await assert.rejects(history.pathFor(list[0].id, current), /无法访问/)
  writeFileSync(join(root, 'recent-projects.json'), 'not JSON')
  const restored = new RecentProjects(root)
  assert.deepEqual(await restored.list(null), [])
  assert.equal(restored.record(current, '再次打开'), true)
  assert.equal((await restored.list(null)).length, 1)
})
