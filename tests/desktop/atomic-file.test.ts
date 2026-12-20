/** 检查同目录写入中断、覆盖和仅新建路径，确保失败不破坏旧文件。 */
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { atomicFile } from '@/main/lib/atomic-file'

const fixture = (context: TestContext) => {
  const directory = mkdtempSync(join(tmpdir(), 'chiyo-publish-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  return { directory, file: join(directory, '分镜.png') }
}

test('同一目录完成导出后才更新目标，两种写入均不遗留临时文件', (context) => {
  const { directory, file } = fixture(context)
  atomicFile.create(file, Buffer.from('第一版'))
  assert.equal(readFileSync(file, 'utf8'), '第一版')
  assert.throws(() => atomicFile.create(file, '另一个进程的版本'), { code: 'EEXIST' })
  assert.equal(readFileSync(file, 'utf8'), '第一版')
  atomicFile.replace(file, '确认版本')
  assert.equal(readFileSync(file, 'utf8'), '确认版本')
  assert.deepEqual(readdirSync(directory), ['分镜.png'])
})

test('写入或改名失败时清理临时文件并保留旧数据', (context) => {
  const { directory, file } = fixture(context)
  writeFileSync(file, '旧稿')
  // 模拟临时文件已打开但写入失败，随后再覆盖不可替换的目录。
  assert.throws(() => atomicFile.replace(file, {} as Uint8Array))
  assert.equal(readFileSync(file, 'utf8'), '旧稿')
  const occupied = join(directory, '占用目录')
  mkdirSync(occupied)
  assert.throws(() => atomicFile.replace(occupied, Buffer.from('新稿')))
  assert.deepEqual(readdirSync(directory).sort(), ['分镜.png', '占用目录'])
})

test('保留上一版备份，备份位置被占用时不能改动原件', (context) => {
  const { directory, file } = fixture(context)
  const backup = file + '.bak'
  atomicFile.replace(file, '初版', { backup })
  assert.deepEqual(readdirSync(directory), ['分镜.png'])
  atomicFile.replace(file, '二版', { backup })
  atomicFile.replace(file, '三版', { backup })
  assert.equal(readFileSync(backup, 'utf8'), '二版')
  const occupied = join(directory, '占用')
  mkdirSync(occupied)
  assert.throws(() => atomicFile.replace(file, '四版', { backup: occupied }))
  assert.equal(readFileSync(file, 'utf8'), '三版')
  assert.equal(readFileSync(backup, 'utf8'), '二版')
  assert.deepEqual(readdirSync(directory).sort(), ['分镜.png', '分镜.png.bak', '占用'])
})

test('异步发布大文件支持替换，在写入或改名失败时不遗留临时文件', async (context) => {
  const { directory, file } = fixture(context)
  await atomicFile.replaceAsync(file, Buffer.alloc(1024 * 1024))
  await atomicFile.replaceAsync(file, '最新')
  await assert.rejects(atomicFile.replaceAsync(file, {} as Uint8Array))
  assert.equal(readFileSync(file, 'utf8'), '最新')
  const occupied = join(directory, '占用')
  mkdirSync(occupied)
  await assert.rejects(atomicFile.replaceAsync(occupied, '内容'))
  assert.deepEqual(readdirSync(directory).sort(), ['分镜.png', '占用'])
})
