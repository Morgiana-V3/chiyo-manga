import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

import { encodeBookPage } from '@/main/module/export'
import { colorStats, grayPixels, residualCount } from '@/shared/export/gray-edition'
import { createProject } from '@/shared/model'

test('残色统计使用白纸上的可见 RGB，容差只改变计数，灰阶逐值保留', () => {
  const pixels = Uint8ClampedArray.from([
    255, 0, 0, 0, 20, 21, 23, 255, 0, 255, 0, 128, 0, 0, 255, 255,
  ])
  const stats = colorStats(pixels)
  assert.equal(stats.peakIndex, 3)
  assert.deepEqual(
    [0, 3, 16].map((t) => residualCount(stats, t)),
    [3, 2, 2],
  )
  assert.deepEqual(Array.from(grayPixels(new Uint8Array(pixels))), [255, 21, 219, 18])
  const ramp = Array.from({ length: 256 }, (_, i) => i)
  assert.deepEqual(
    Array.from(grayPixels(Uint8Array.from(ramp.flatMap((i) => [i, i, i, 255])))),
    ramp,
  )
})
test('灰度出版真实写出单通道带 DPI 的 PNG，线条、半透明叠白和中间灰阶保留', async () => {
  const rgba = Buffer.from([0, 0, 0, 255, 255, 0, 0, 255, 0, 255, 0, 128, 42, 42, 42, 255])
  const input = await sharp(rgba, { raw: { width: 4, height: 1, channels: 4 } })
    .png()
    .toBuffer()
  const pg = { ...createProject().pages[0], width: 4, height: 1, dpi: 350 }
  const result = await encodeBookPage({
    url: 'data:image/png;base64,' + input.toString('base64'),
    page: pg,
    index: 0,
    isGray: true,
  })
  const image = sharp(result)
  const { channels, density, space, hasAlpha } = await image.metadata()
  assert.deepEqual([channels, density, space, hasAlpha], [1, 350, 'b-w', false])
  assert.deepEqual(Array.from(await image.toColourspace('b-w').raw().toBuffer()), [0, 54, 219, 42])
})
