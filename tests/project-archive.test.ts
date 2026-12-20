import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import { strToU8, unzipSync, zipSync } from 'fflate'

import {
  projectArchiveSource,
  readProjectArchive,
  sha256,
  projectFile,
  writeProjectZip,
} from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import { assetSchema, createProject, makeLayer, publicationPages } from '@/shared/model'

const fixture = (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-archive-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const project = createProject('稿件往返')
  const file = join(root, 'book.chiyo')
  const id = randomUUID()
  const key = 'assets/' + id + '.png'
  const data = Buffer.from('panel-' + id)
  const asset = assetSchema.parse({
    id,
    familyId: id,
    name: '插图',
    kind: 'artwork',
    width: 1,
    height: 1,
    sha256: sha256(data),
    sourceName: '图.png',
    createdAt: '',
  })
  project.assets.push(asset)
  mkdirSync(join(root, 'assets'))
  writeFileSync(join(root, key), data)
  return { root, file, project, key, data }
}

test('逐项打包兼容常规 ZIP，读入时只提取需要的素材', (t) => {
  const { root, file, project, key, data } = fixture(t)
  const digest = projectFile.writeSnapshot({
    path: file,
    source: projectArchiveSource(project, root),
  })
  assert.equal(digest, projectFile.readSnapshot(file).sha256)
  assert.deepEqual(Buffer.from(unzipSync(readFileSync(file))[key]), data)
  const book = readProjectArchive(file)
  assert.deepEqual(book.project, project)
  book.copyAssets(
    () => false,
    () => assert.fail('不需要的素材不应重复写入'),
  )
  const extracted: string[] = []
  book.copyAssets(
    (name, hash) => name === key && hash === sha256(data),
    (name, bytes) => {
      extracted.push(name)
      assert.deepEqual(bytes, data)
    },
  )
  assert.deepEqual(extracted, [key])
  writeFileSync(join(root, key), 'bad cache')
  assert.throws(
    () =>
      projectFile.writeSnapshot({
        path: file,
        source: projectArchiveSource(project, root),
        expected: digest,
      }),
    /本机素材/,
  )
  assert.equal(projectFile.readSnapshot(file).sha256, digest)
  assert.ok(!readdirSync(root).some((n) => n.endsWith('.tmp')))
})

test('旧工程可读，破损或被换过的图不能混进当前画稿', (t) => {
  const { file, project, key, data } = fixture(t)
  const legacy = (data: Uint8Array) =>
    zipSync(
      { 'project.json': strToU8(JSON.stringify(project)), [key]: data },
      { level: 6, comment: 'old book' },
    )
  writeFileSync(file, legacy(data))
  const book = readProjectArchive(file)
  assert.deepEqual(book.project, project)
  writeFileSync(file, legacy(strToU8('changed')))
  assert.throws(() => readProjectArchive(file), /损坏/)
  assert.throws(
    () =>
      book.copyAssets(
        () => true,
        () => assert.fail('不应提取错误内容'),
      ),
    /损坏/,
  )
})

test('拒绝重复条目、被截断的目录、被更改的内容与单项异常体积', (t) => {
  const { root, file, project, key, data } = fixture(t)
  const manifest = Buffer.from(JSON.stringify(project))
  writeProjectZip(file, [
    ['project.json', manifest],
    [key, data],
    [key, data],
  ])
  assert.throws(() => readProjectArchive(file), /损坏/)
  projectFile.writeSnapshot({ path: file, source: projectArchiveSource(project, root) })
  const zip = readFileSync(file)
  writeFileSync(file, zip.subarray(0, zip.length - 6))
  assert.throws(() => readProjectArchive(file), /损坏/)
  const altered = Buffer.from(zip)
  const start = altered.indexOf(data)
  assert.ok(start > 0)
  altered[start] ^= 1
  writeFileSync(file, altered)
  assert.throws(() => readProjectArchive(file), /损坏/)
  const entry = zip.readUInt32LE(zip.length - 6)
  zip.writeUInt32LE(1024 ** 3 + 1, entry + 24)
  writeFileSync(file, zip)
  assert.throws(() => readProjectArchive(file), /单个文件/)
})

test('整册保留多轮试排和历史图，超过旧数量上限仍能在原页复制备选', (t) => {
  const { file, project, data } = fixture(t)
  const source = project.pages[0]
  const template = project.assets[0]
  project.assets = Array.from({ length: 2001 }, () => {
    const id = randomUUID()
    return { ...template, id, familyId: id }
  })
  source.layers.push(makeLayer('image', { assetId: project.assets.at(-1)!.id }))
  source.variantGroupId = source.id
  source.adopted = true
  for (let i = 0; i < 300; i++) {
    project.pages.push({ ...source, layers: [], id: randomUUID(), adopted: false })
  }
  function* entries(): Generator<[string, Uint8Array]> {
    yield ['project.json', Buffer.from(JSON.stringify(project))]
    for (const asset of project.assets) {
      yield ['assets/' + asset.id + '.png', data]
    }
  }
  writeProjectZip(file, entries())
  const restored = readProjectArchive(file).project
  assert.deepEqual(restored, project)
  const newPageId = randomUUID()
  const next = applyAction({
    input: restored,
    action: {
      type: 'page.duplicate-variant',
      sourcePageId: source.id,
      newPageId,
    },
  })
  assert.deepEqual(publicationPages(next), publicationPages(project))
  assert.equal(next.pages.length, 302)
  assert.equal(next.pages.at(-1)!.id, newPageId)
  assert.equal(next.pages.at(-1)!.layers[0].assetId, source.layers[0].assetId)
  assert.deepEqual(next.assets, project.assets)
})

// 写入数 GiB 实际数据并回读最后一条 ZIP64 记录。仅显式启用，避免常规测试占满小磁盘。
test(
  '实际保存与读取跨过 512 MiB、1 GiB 与 4 GiB 的整册',
  { skip: process.env.CHIYO_TEST_LARGE_ARCHIVE !== '1' },
  (t) => {
    const { file, project } = fixture(t)
    const sample = Buffer.alloc(8 * 1024 ** 2, 71)
    const item = project.assets[0]
    const hash = sha256(sample)
    project.assets = Array.from({ length: 514 }, () => {
      const id = randomUUID()
      return { ...item, id, familyId: id, sha256: hash }
    })
    function* entries(): Generator<[string, Uint8Array]> {
      yield ['project.json', Buffer.from(JSON.stringify(project))]
      for (const a of project.assets) {
        yield ['assets/' + a.id + '.png', sample]
      }
    }
    const digest = writeProjectZip(file, entries())
    assert.ok(statSync(file).size > 2 ** 32)
    assert.equal(projectFile.readSnapshot(file).sha256, digest)
    const book = readProjectArchive(file)
    assert.deepEqual(book.project, project)
    const end = 'assets/' + project.assets.at(-1)!.id + '.png'
    const found: string[] = []
    book.copyAssets(
      (k) => k === end,
      (k, bytes) => {
        found.push(k)
        assert.equal(sha256(bytes), hash)
      },
    )
    assert.deepEqual(found, [end])
  },
)
