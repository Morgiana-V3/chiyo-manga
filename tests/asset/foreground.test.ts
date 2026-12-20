import test from 'node:test'
import assert from 'node:assert/strict'

import { extractForeground, whitePaperMatte, type Matte } from '@/shared/artwork/foreground'

test('连通白底区分两个人物、白衣和窄线缝，修正保留源透明度', () => {
  const width = 32
  const height = 20
  const pixels = new Uint8Array(width * height * 4).fill(255)
  const pixel = (x: number, y: number) => (y * width + x) * 4
  const ink = (x: number, y: number, light = 15) => {
    pixels.fill(light, pixel(x, y), pixel(x, y) + 3)
  }
  for (const left of [3, 18]) {
    for (let x = left; x <= left + 9; x++) {
      ink(x, 4)
      ink(x, 14)
    }
    for (let y = 4; y <= 14; y++) {
      ink(left, y)
      ink(left + 9, y)
    }
  }
  ink(8, 4, 255)
  ink(2, 9, 150)
  pixels[pixel(7, 8) + 3] = 65
  const config: Matte = {
    sourceId: '7cb7f2a2-8786-4526-b564-b30d189e3062',
    sourceHash: '0'.repeat(64),
    threshold: 210,
    gap: 1,
    marks: [],
  }
  const mask = (m: Matte) => extractForeground({ rgba: pixels, width, height, recipe: m })
  const base = mask(config)
  assert.equal(base[pixel(0, 0) + 3], 0)
  assert.equal(base[pixel(9, 9) + 3], 255)
  assert.equal(base[pixel(22, 9) + 3], 255)
  assert.equal(mask({ ...config, gap: 0 })[pixel(9, 9) + 3], 0)
  assert.ok(base[pixel(2, 9) + 3] > 0 && base[pixel(2, 9) + 3] < 200)
  const mark = (x: number, y: number, mode: Matte['marks'][number]['mode']) => ({
    x: x / (width - 1),
    y: y / (height - 1),
    radius: 0.03,
    mode,
  })
  const fixed = mask({
    ...config,
    marks: [mark(22, 9, 'clearArea'), mark(7, 8, 'erase'), mark(7, 8, 'protect')],
  })
  assert.equal(fixed[pixel(22, 9) + 3], 0)
  assert.equal(fixed[pixel(8, 8) + 3], 255)
  assert.equal(fixed[pixel(7, 8) + 3], 65)
  assert.equal(pixels[pixel(0, 0) + 3], 255)
})

test('自动去白底按画幅封合断线，白色爪尖不随背景消失', () => {
  const source = {
    id: '7cb7f2a2-8786-4526-b564-b30d189e3062',
    sha256: 'a'.repeat(64),
    width: 896,
    height: 1152,
  }
  const recipe = whitePaperMatte(source)
  assert.equal(whitePaperMatte({ ...source, width: 320 }).gap, 1)
  assert.equal(whitePaperMatte({ ...source, width: 2800, height: 2400 }).gap, 3)
  const w = 32
  const h = 32
  const pixels = new Uint8Array(w * h * 4).fill(255)
  const at = (x: number, y: number) => (w * y + x) * 4
  for (let i = 6; i <= 26; i++) {
    for (const [x, y] of [
      [i, 6],
      [6, i],
      [26, i],
      [i, 26],
    ]) {
      if (y === 6 && x >= 14 && x <= 16) {
        continue
      }
      pixels.fill(0, at(x, y), at(x, y) + 3)
    }
  }
  const result = extractForeground({ rgba: pixels, width: w, height: h, recipe })
  assert.equal(result[at(15, 15) + 3], 255)
  assert.equal(result[at(15, 1) + 3], 0)
  assert.equal(
    extractForeground({ rgba: pixels, width: w, height: h, recipe: { ...recipe, gap: 1 } })[
      at(15, 15) + 3
    ],
    0,
  )
})

test('指定背景点允许白色前景跨出纸边，触边皮肤保持不透明', () => {
  const w = 12
  const h = 8
  const pixels = new Uint8Array(w * h * 4).fill(255)
  for (let y = 0; y < h; y++) {
    for (const x of [3, 8]) {
      pixels.fill(0, (y * w + x) * 4, (y * w + x) * 4 + 3)
    }
  }
  const recipe: Matte = {
    sourceId: '7cb7f2a2-8786-4526-b564-b30d189e3062',
    sourceHash: '0'.repeat(64),
    threshold: 220,
    gap: 0,
    marks: [
      { mode: 'clearArea', x: 0, y: 0, radius: 0.01 },
      { mode: 'clearArea', x: 1, y: 0, radius: 0.01 },
    ],
  }
  const at = (img: Uint8Array, x: number, y: number) => img[(y * w + x) * 4 + 3]
  const old = extractForeground({ rgba: pixels, width: w, height: h, recipe })
  const result = extractForeground({
    rgba: pixels,
    width: w,
    height: h,
    recipe: { ...recipe, onlyMarkedBackground: true },
  })
  assert.equal(at(old, 5, 7), 0)
  assert.equal(at(result, 5, 7), 255)
  assert.equal(at(result, 1, 4), 0)
  assert.equal(at(result, 10, 4), 0)
})
