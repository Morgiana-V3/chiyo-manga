import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync } from 'fflate'
import sharp from 'sharp'

import {
  printProject,
  needsColorCheck,
  editionFilename,
  manuscriptExportSettings,
  pressGeometry,
  defaultPrintSettings,
  cropLines,
} from '@/shared/export/print-edition'
import { pressService } from '@/main/module/export'
import { createProject, makeLayer } from '@/shared/model'

test('无字稿预检和取景共用可印刷画层，原稿剧本与文字保留', () => {
  const book = createProject('夹页')
  const paper = book.pages[0]
  paper.layers = [
    makeLayer('panel'),
    makeLayer('image', { grayscale: true }),
    makeLayer('balloon', { text: '你好', stroke: '#123456' }),
    makeLayer('text', { text: '咚' }),
    makeLayer('stroke', { draft: true }),
  ]
  assert.equal(needsColorCheck(paper), true)
  const clone = printProject({ project: book, isArtOnly: true })
  assert.deepEqual(
    clone.pages[0].layers.map((l) => l.kind),
    ['panel', 'image'],
  )
  assert.equal(needsColorCheck(clone.pages[0]), false)
  assert.equal(paper.layers.length, 5)
  assert.equal(printProject({ project: book, isArtOnly: false }), book)
  paper.layers[1].grayscale = false
  assert.equal(needsColorCheck(printProject({ project: book, isArtOnly: true }).pages[0]), true)
})
test('阅读版保留原图比例和书签，忽略上一次印刷的出血与裁切标记', async (t) => {
  const book = createProject('试读')
  const page = book.pages[0]
  const print = { ...defaultPrintSettings, paper: 'uniform', marks: true, bleed: 3 }
  const base = { first: 1, last: 1, gray: true, name: '试读.pdf', print }
  const reading = manuscriptExportSettings.parse({ ...base, format: 'reader' })
  const press = manuscriptExportSettings.parse({ ...base, format: 'pdf' })
  const raw = manuscriptExportSettings.parse({ ...base, format: 'cbz', artOnly: true })
  assert.deepEqual(reading.print, defaultPrintSettings)
  assert.deepEqual(press.print, print)
  assert.equal(editionFilename(reading, book.name), '试读 · 阅读版.pdf')
  assert.equal(editionFilename(press, book.name), '试读.pdf')
  assert.equal(editionFilename(raw, book.name), '试读 · 无字稿.cbz')
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-pdf-read-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const pdf = join(dir, 'sample.pdf')
  const pg = { ...page, ink: null, gray: true }
  const ink = await sharp({
    create: { width: page.width, height: page.height, channels: 3, background: '#fff' },
  })
    .toColourspace('b-w')
    .png()
    .toBuffer()
  await pressService.writePressPdf({
    target: pdf,
    project: book,
    pages: [page],
    proofPages: [pg],
    settings: reading.print,
    read: async () => ink,
    isReading: true,
  })
  const data = (await readFile(pdf)).toString('latin1')
  assert.match(data, /\/SinglePage/)
  assert.match(data, /\/Outlines/)
  assert.match(data, /\/DeviceGray/)
  const [trim, bleed] = ['TrimBox', 'BleedBox'].map(
    (k) => data.split('/' + k + ' [')[1].split(']')[0],
  )
  assert.equal(bleed, trim)
})

test('原稿、统一净裁及出血使用真实毫米，裁切标记留在出血之外', () => {
  const pg = {
    width: 600,
    height: 1000,
    dpi: 254,
    ink: [20, 20, 580, 980] as [number, number, number, number],
  }
  const native = pressGeometry(pg, { ...defaultPrintSettings, bleed: 2, marks: true })
  assert.equal(native.trimW, 56)
  assert.equal(native.trimH, 96)
  assert.equal(native.mediaW, 74)
  assert.equal(native.outside, false)
  const settings = {
    ...defaultPrintSettings,
    paper: 'uniform' as const,
    fit: 'contain' as const,
    width: 70,
    height: 100,
    bleed: 3,
    marks: true,
  }
  const fit = pressGeometry(pg, settings)
  const fill = pressGeometry(pg, { ...settings, fit: 'cover' })
  assert.ok(fit.imageW < fit.bleedW && Math.abs(fit.imageH - fit.bleedH) < 1e-8)
  assert.equal(fit.outside, true)
  assert.ok(fill.imageH > fill.bleedH)
  assert.equal(fill.trimW, 70)
  assert.equal(cropLines(fit).length, 8)
  assert.throws(() => pressGeometry({ ...pg, width: 20 }, { ...settings, paper: 'native' }), /出血/)
})
test('印刷 PDF 根据确认的 CBZ 逐页无损嵌入；替换原稿或异常时保留已有目标', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-print-'))
  try {
    const p = createProject('口袋本')
    const pg = p.pages[0]
    pg.width = 256
    pg.height = 256
    pg.dpi = 300
    const source = join(dir, 'book.cbz')
    const dest = join(dir, 'book.pdf')
    const img = (n: number) =>
      sharp({ create: { width: 256, height: 256, channels: 3, background: { r: n, g: n, b: n } } })
        .toColourspace('b-w')
        .withDensity(350)
        .png()
        .toBuffer()
    await writeFile(source, zipSync({ '0001.png': await img(130) }))
    const book = await pressService.inspectPressBook(source, p)
    assert.equal(book.pages[0].dpi, 350)
    assert.equal(book.pages[0].gray, true)
    await pressService.exportPressPdf({
      source,
      target: dest,
      project: p,
      book,
      options: defaultPrintSettings,
    })
    const original = await readFile(dest)
    assert.ok(original.toString('latin1').includes('/DeviceGray'))
    assert.ok(original.toString('latin1').includes('/TrimBox'))
    await assert.rejects(
      pressService.exportPressPdf({
        source,
        target: source,
        project: p,
        book,
        options: defaultPrintSettings,
      }),
      /覆盖/,
    )
    await writeFile(source, zipSync({ '0001.png': await img(145) }))
    await assert.rejects(
      pressService.exportPressPdf({
        source,
        target: dest,
        project: p,
        book,
        options: defaultPrintSettings,
      }),
      /已变/,
    )
    assert.deepEqual(await readFile(dest), original)
    assert.deepEqual((await readdir(dir)).sort(), ['book.cbz', 'book.pdf'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
