import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, mkdtemp, readdir, writeFile, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'

import { writeOfflineBook, readingManifest } from '@/main/module/export'
import {
  defaultPrintSettings,
  manuscriptExportSettings,
  editionFilename,
} from '@/shared/export/print-edition'
import { createProject, makeLayer } from '@/shared/model'

const template = async () => ({
  html: await readFile('src/main/offline/reader.html', 'utf8'),
  program: await readFile('src/main/offline/reader.js', 'utf8'),
})
const edition = (option: Record<string, unknown> = {}) => {
  return manuscriptExportSettings.parse({
    format: 'html',
    name: '试读',
    first: 1,
    last: 1,
    gray: true,
    print: defaultPrintSettings,
    ...option,
  })
}
const makeBook = () => {
  const project = createProject('未公开的工程名')
  const first = project.pages[0]
  const panel = makeLayer('panel', {
    x: 8,
    y: 16,
    width: 360,
    height: 480,
    name: '画格名',
    prompt: '私有分镜说明',
  })
  const words = makeLayer('balloon', {
    x: 32,
    y: 56,
    width: 128,
    height: 144,
    text: '角色对白',
    parentId: panel.id,
  })
  Object.assign(first, { width: 384, height: 512, name: '页名', layers: [panel, words] })
  const more = () => ({ ...first, id: crypto.randomUUID(), layers: [] })
  project.pages.push(
    { ...more(), adopted: false },
    more(),
    more(),
    { ...more(), width: 768, spread: true },
    more(),
  )
  return project
}
const ink = (background = '#fff') => {
  return sharp({ create: { width: 384, height: 512, channels: 3, background } })
    .png()
    .toBuffer()
}
test('试读按原装订方向保留对页，截断选区不泄露选区外页面，跨页保持完整', () => {
  const book = makeBook()
  const manifest = readingManifest(book, edition({ last: 5 }))
  assert.deepEqual(
    manifest.pages.map(({ number, end, pair }) => [number, end, pair]),
    [
      [1, 1, [0]],
      [2, 2, [2, 1]],
      [3, 3, [2, 1]],
      [4, 5, [3]],
      [6, 6, [4]],
    ],
  )
  assert.deepEqual(manifest.pages[3].frames, [{ crop: [0, 0, 768, 512] }])
  book.binding = { direction: 'ltr', firstPageSingle: true }
  const left = readingManifest(book, edition({ first: 2, last: 4 }))
  assert.deepEqual(
    left.pages.map((p) => p.pair),
    [[0, 1], [0, 1], [2]],
  )
  const trim = readingManifest(book, edition({ first: 3, last: 4 }))
  assert.deepEqual(
    trim.pages.map((p) => p.pair),
    [[0], [1]],
  )
  assert.equal(trim.pages[0].number, 3)
  assert.throws(() => readingManifest(book, edition({ last: 6 })), /范围/)
  assert.throws(() => readingManifest(book, edition({ first: 2, last: 1 })), /范围/)
  assert.equal(editionFilename(edition({ name: '分镜' }), book.name), '分镜 · 试读.html')
})
test('分镜说明与双版本需明确选择，纯画稿禁止夹带说明或对白版', () => {
  const book = makeBook()
  book.pages[0].chapter = 'cover'
  book.pages[1].chapter = { title: '备选章节' }
  book.pages[2].chapter = { title: '开场' }
  book.pages[4].chapter = { title: '第二章' }
  const serial = readingManifest(
    book,
    edition({ last: 3, includeNotes: true, includeChapters: true }),
  )
  assert.deepEqual(serial.series, [
    { start: 0, kind: 'cover', title: '封面' },
    { start: 1, kind: 'chapter', title: '开场' },
  ])
  const range = readingManifest(book, edition({ first: 3, last: 5, includeChapters: true }))
  assert.deepEqual(range.series, [
    { start: 0, kind: 'start', title: '开头' },
    { start: 1, kind: 'chapter', title: '第二章' },
  ])
  assert.deepEqual(
    range.pages.map((p) => [p.number, p.end]),
    [
      [2, 2],
      [3, 4],
      [5, 5],
    ],
  )
  assert.doesNotMatch(JSON.stringify(range), /开场|备选章节|封面/)
  const clipped = readingManifest(book, edition({ first: 2, last: 2, includeChapters: true }))
  assert.deepEqual(clipped.series, [{ start: 0, kind: 'chapter', title: '开场' }])
  assert.deepEqual(
    serial.pages.map((p) => [p.number, p.section]),
    [
      [0, 0],
      [1, 1],
      [2, 1],
    ],
  )
  assert.match(JSON.stringify(serial), /私有分镜说明/)
  assert.doesNotMatch(JSON.stringify(serial), /角色对白|未公开的工程名/)
  const settings = edition({
    artOnly: true,
    includeNotes: true,
    includeArt: true,
    includeChapters: true,
  })
  assert.equal(settings.includeNotes, false)
  assert.equal(settings.includeArt, false)
  for (const options of [edition(), settings]) {
    const copy = readingManifest(book, options)
    assert.deepEqual(copy.series, [])
    assert.equal(copy.notes, false)
    assert.equal(copy.includeArt, false)
    assert.doesNotMatch(JSON.stringify(copy), /角色对白|画格名|私有分镜说明|页名|未公开的工程名/)
  }
})
test('离线稿为单文件，脚本哈希与实际内容相符，书名与说明不能插入脚本，重复无字页只写一次', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'chiyo-reader-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const file = join(work, '示例.html')
  const book = makeBook()
  const tpl = await template()
  const name = '</script><img src=x onerror="fake()">'
  book.pages[0].layers[0].prompt = name
  const calls: [string, boolean][] = []
  const a = await ink('#f00')
  const b = await ink()
  await writeOfflineBook({
    destination: file,
    project: book,
    options: edition({ name, includeNotes: true, includeArt: true, last: 2 }),
    render: async (id, bare) => {
      calls.push([id, bare])
      return !bare && id === book.pages[0].id ? a : b
    },
    template: { ...tpl, program: tpl.program.replace(/\r?\n/g, '\r\n') },
  })
  assert.deepEqual(
    calls,
    [0, 2].flatMap((n) => [
      [book.pages[n].id, false],
      [book.pages[n].id, true],
    ]),
  )
  const content = await readFile(file, 'utf8')
  assert.doesNotMatch(content, /PROGRAM_HASH|<img src=x|角色对白|未公开的工程名/)
  const program = content.match(/<script>([\s\S]*?)<\/script>/)![1]
  assert.equal(program, tpl.program.replace(/\r\n?/g, '\n'))
  assert.ok(
    content.includes(
      "script-src 'sha256-" + createHash('sha256').update(program).digest('base64') + "'",
    ),
  )
  const data = JSON.parse(
    content.match(/<script id="sheets" type="application\/json">([\s\S]+?)<\/script>/)![1],
  )
  assert.equal(data.title, name)
  assert.equal(data.pages[0].frames[0].note, name)
  const assets = Array.from(
    content.matchAll(/<script id="([ap]\d+)" type="application\/octet-stream">([^<]+)<\/script>/g),
  )
  assert.deepEqual(
    assets.map((m) => m[1]),
    ['p0', 'a0', 'p1'],
  )
  for (const m of assets) {
    const { channels, width, height } = await sharp(Buffer.from(m[2], 'base64')).metadata()
    assert.deepEqual([channels, width, height], [1, 384, 512])
  }
})
test('渲染失败保留原稿并清理临时文件，纯画稿只调用无字渲染', async (t) => {
  const work = await mkdtemp(join(tmpdir(), 'chiyo-reader-'))
  t.after(() => rm(work, { recursive: true, force: true }))
  const file = join(work, '示例.html')
  const book = makeBook()
  const tpl = await template()
  await writeFile(file, '原稿')
  await assert.rejects(
    writeOfflineBook({
      destination: file,
      project: book,
      options: edition({ includeArt: true }),
      render: async (_, bare) => {
        if (bare) {
          throw Error('无字页失败')
        }
        return ink()
      },
      template: tpl,
    }),
    /无字页失败/,
  )
  assert.deepEqual(await readdir(work), ['示例.html'])
  assert.equal(await readFile(file, 'utf8'), '原稿')
  const calls: boolean[] = []
  await writeOfflineBook({
    destination: file,
    project: book,
    options: edition({ artOnly: true, includeArt: true }),
    render: async (_, bare) => {
      calls.push(bare)
      return ink()
    },
    template: tpl,
  })
  assert.deepEqual(calls, [true])
  assert.doesNotMatch(await readFile(file, 'utf8'), /私有分镜说明|id="a0"/)
})
