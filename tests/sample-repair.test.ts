import { test } from 'node:test'
import assert from 'node:assert/strict'

import { rectangle } from '@/renderer/src/service/art-region'

import { edgePixels, medianTone, sampleGeometry } from './fixtures/sample-repair'
import { nearestTexture } from './fixtures/texture-match'

test('取样偏移受原图边界限制，四边建议保留整块遮罩且不会复制待修内容', () => {
  const size = { width: 200, height: 140 }
  const mask = { points: rectangle([0.125, 0.25], [0.25, 0.75]) }
  const g = sampleGeometry(size, mask)
  assert.deepEqual(g.pick(100, 30), { dx: 63, dy: -35 })
  assert.deepEqual(g.offset(-120, 55), { dx: -25, dy: 35 })
  assert.deepEqual(g.offset(154, -160), { dx: 150, dy: -35 })
  assert.equal(g.valid({ dx: 0, dy: 0 }), false)
  assert.equal(g.valid({ dx: 2.5, dy: 9 }), false)
  assert.deepEqual(g.nearby, [{ name: '右侧', dx: 27, dy: 0 }])
  assert.ok(g.nearby.every(g.valid))
  assert.equal(sampleGeometry(size, { ...mask, inverted: true }).nearby.length, 0)
})

test('顺时针与逆时针的取样点都在轮廓外。色调校准忽略透明像素和孤立的墨点', () => {
  const box = rectangle([0.25, 0.25], [0.75, 0.75])
  for (const ring of [box, [...box].reverse()]) {
    const pixels = edgePixels({ width: 120, height: 120, points: ring })
    assert.ok(pixels.length >= 100 && pixels.length <= 384)
    assert.ok(pixels.every(([x, y]) => x < 30 || x >= 90 || y < 30 || y >= 90))
  }
  const data = new Uint8ClampedArray([
    90, 102, 103, 255, 89, 100, 102, 255, 89, 100, 102, 255, 255, 255, 255, 255, 0, 0, 0, 245, 80,
    105, 103, 255, 79, 103, 102, 255, 79, 103, 102, 255, 0, 0, 0, 255, 250, 250, 250, 255,
  ])
  assert.deepEqual(medianTone(data), [10, -3, 0])
  assert.deepEqual(medianTone(new Uint8ClampedArray(8)), [0, 0, 0])
})

test('匹配纹理能在周期网点中找到相位一致的非重叠位置，不取待修块或透明区域', () => {
  const width = 128
  const height = 128
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const isDamaged = x >= 56 && x < 72 && y >= 56 && y < 72
      const ink = (x % 8 < 3 && y % 8 < 3) || isDamaged ? 0 : 255
      data.set([ink, ink, ink, 255], (y * width + x) * 4)
    }
  }
  const mask = { points: rectangle([56 / width, 56 / height], [72 / width, 72 / height]) }
  const out = nearestTexture({ width, height, data }, mask)!
  assert.ok(out)
  assert.equal(Math.abs(out.dx) % 8, 0)
  assert.equal(Math.abs(out.dy) % 8, 0)
  assert.ok(Math.abs(out.dx) >= 18 || Math.abs(out.dy) >= 18)
  for (let y = 56; y < 72; y++) {
    for (let x = 56; x < 72; x++) {
      assert.equal(data[((y + out.dy) * width + x + out.dx) * 4], x % 8 < 3 && y % 8 < 3 ? 0 : 255)
    }
  }
  assert.equal(nearestTexture({ width, height, data }, { ...mask, inverted: true }), undefined)
  assert.equal(
    nearestTexture({ width, height, data }, { points: rectangle([0, 0], [1, 1]) }),
    undefined,
  )
  data.fill(0)
  assert.equal(nearestTexture({ width, height, data }, mask), undefined)
})

test('接缝包含明显断线时保留手工取样，不强行给出纹理建议', () => {
  const width = 128
  const height = 128
  const data = new Uint8ClampedArray(width * height * 4).fill(255)
  const mask = { points: rectangle([0.375, 0.375], [0.625, 0.625]) }
  assert.ok(nearestTexture({ width, height, data }, mask))
  for (let y = 42; y < 86; y++) {
    for (let x = 42; x < 86; x++) {
      if (x < 48 || x >= 80 || y < 48 || y >= 80) {
        data.set([0, 0, 0, 255], (y * width + x) * 4)
      }
    }
  }
  assert.equal(nearestTexture({ width, height, data }, mask), undefined)
})
