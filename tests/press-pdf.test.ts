import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync } from 'fflate'
import sharp from 'sharp'
import { pressGeometry, defaultPrintSettings, cropLines } from '../src/shared/print-edition'
import { inspectPressBook, exportPressPdf } from '../src/main/press-pdf'
import { createProject } from '../src/shared/model'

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
    const book = await inspectPressBook(source, p)
    assert.equal(book.pages[0].dpi, 350)
    assert.equal(book.pages[0].gray, true)
    await exportPressPdf(source, dest, p, book, defaultPrintSettings)
    const original = await readFile(dest)
    assert.ok(original.toString('latin1').includes('/DeviceGray'))
    assert.ok(original.toString('latin1').includes('/TrimBox'))
    await assert.rejects(exportPressPdf(source, source, p, book, defaultPrintSettings), /覆盖/)
    await writeFile(source, zipSync({ '0001.png': await img(145) }))
    await assert.rejects(exportPressPdf(source, dest, p, book, defaultPrintSettings), /已变/)
    assert.deepEqual(await readFile(dest), original)
    assert.deepEqual((await readdir(dir)).sort(), ['book.cbz', 'book.pdf'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
