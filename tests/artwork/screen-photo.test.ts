import test from 'node:test'
import assert from 'node:assert/strict'

import { createProject, makeLayer, assetSchema, generationInputSchema } from '@/shared/model'
import { applyAction } from '@/shared/actions'
import { projectScreen, screenPhotoSchema, type ScreenPhoto } from '@/shared/artwork/screen-photo'

const quad: ScreenPhoto = {
  assetId: crypto.randomUUID(),
  corners: [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ],
  zoom: 1,
  focus: [0.5, 0.5],
  follow: true,
}
test('平直屏幕逐像素还原原图，透视四边形外透明，交叉四角被拒绝', () => {
  const data = new Uint8ClampedArray(8 * 8 * 4)
  for (let i = 0; i < 64; i++) {
    data.set([(i % 8) * 25, Math.floor(i / 8) * 28, 117, 255], i * 4)
  }
  const source = { width: 8, height: 8, data }
  const flat = projectScreen({ width: 8, height: 8, spec: quad, source })
  assert.deepEqual(flat.pixels, data)
  const slanted = projectScreen({
    width: 36,
    height: 32,
    spec: {
      ...quad,
      corners: [
        [0.25, 0.12],
        [0.89, 0.18],
        [0.95, 0.9],
        [0.08, 0.78],
      ],
    },
    source,
  })
  assert.equal(slanted.pixels[3], 0)
  const center = 4 * (Math.floor(slanted.oh / 2) * slanted.ow + Math.floor(slanted.ow / 2))
  assert.equal(slanted.pixels[center + 3], 255)
  assert.ok(slanted.pixels[center] > 55 && slanted.pixels[center] < 125)
  assert.equal(
    screenPhotoSchema.safeParse({
      ...quad,
      corners: [
        [0, 0],
        [1, 1],
        [1, 0],
        [0, 1],
      ],
    }).success,
    false,
  )
})
test('窄屏按焦点取景，半透明素材按覆盖率采样', () => {
  const src = { width: 4, height: 2, data: new Uint8ClampedArray(32) }
  for (let i = 0; i < 8; i++) {
    src.data.set([20 + 50 * (i % 4), 0, 0, 255], 4 * i)
  }
  const left = projectScreen({
    width: 2,
    height: 2,
    spec: { ...quad, focus: [0, 0.5] },
    source: src,
  })
  const right = projectScreen({
    width: 2,
    height: 2,
    spec: { ...quad, focus: [1, 0.5] },
    source: src,
  })
  assert.equal(left.pixels[0], 20)
  assert.equal(right.pixels[0], 120)
  src.data.set([0, 234, 234, 0], 0)
  const sample = projectScreen({
    width: 4,
    height: 4,
    spec: { ...quad, focus: [0, 0.5] },
    source: src,
  })
  assert.equal(sample.pixels[4], 70)
  assert.equal(sample.pixels[5], 0)
  assert.ok(sample.pixels[7] > 0 && sample.pixels[7] < 255)
})

test('采用旧版局部修稿后全书订阅位置更新，固定版本保持原样', () => {
  const p = createProject()
  const original = crypto.randomUUID()
  const next = crypto.randomUUID()
  const host = crypto.randomUUID()
  for (const id of [original, next, host]) {
    p.assets.push(
      assetSchema.parse({
        id,
        familyId: id,
        name: id,
        kind: 'artwork',
        width: 160,
        height: 240,
        sha256: 'a'.repeat(64),
        sourceName: 'photo.png',
        createdAt: 'now',
      }),
    )
  }
  p.generations.push({
    id: crypto.randomUUID(),
    input: generationInputSchema.parse({ sourceAssetId: original, prompt: '局部修稿' }),
    status: 'succeeded',
    createdAt: 'now',
    sourceRevision: 0,
    resultAssetId: next,
    message: '',
    receipt: '',
  })
  const base = makeLayer('image', { assetId: original, followArtVersion: true })
  const independent = makeLayer('image', { assetId: original })
  p.pages[0].layers.push(base, independent)
  const other = createProject().pages[0]
  p.pages.push(other)
  const screen = makeLayer('image', { assetId: host, screenPhoto: { ...quad, assetId: original } })
  const fixed = makeLayer('image', {
    assetId: host,
    screenPhoto: { ...quad, assetId: original, follow: false },
  })
  other.layers.push(screen, fixed)
  const changed = applyAction({
    input: p,
    action: { type: 'asset.update', id: next, patch: { adopted: true } },
  })
  assert.equal(changed.assets.find((a) => a.id === next)?.familyId, original)
  assert.equal(changed.assets.find((a) => a.id === next)?.version, 2)
  const art = changed.pages[0].layers.find((l) => l.id === base.id)
  assert.equal(art?.assetId, next)
  assert.deepEqual(art?.imageVersions, [original])
  assert.equal(changed.pages[0].layers.find((l) => l.id === independent.id)?.assetId, original)
  assert.equal(changed.pages[1].layers.find((l) => l.id === screen.id)?.screenPhoto?.assetId, next)
  assert.equal(
    changed.pages[1].layers.find((l) => l.id === fixed.id)?.screenPhoto?.assetId,
    original,
  )
  assert.equal(p.assets[1].familyId, next)
})

test('完整显示横图时竖屏留白，左右两端都保留且外侧仍透明', () => {
  const data = new Uint8ClampedArray(4 * 2 * 4)
  for (let i = 0; i < 8; i++) {
    data.set([(i % 4) * 60, 0, 0, 255], i * 4)
  }
  const r = projectScreen({
    width: 4,
    height: 8,
    spec: { ...quad, fit: 'contain', zoom: 3, focus: [1, 1] },
    source: { width: 4, height: 2, data },
  })
  const pixel = (x: number, y: number) =>
    Array.from(r.pixels.slice((y * 4 + x) * 4, (y * 4 + x + 1) * 4))
  assert.deepEqual(pixel(0, 0), [255, 255, 255, 255])
  assert.deepEqual(pixel(3, 7), [255, 255, 255, 255])
  assert.deepEqual(pixel(0, 3), [0, 0, 0, 255])
  assert.deepEqual(pixel(3, 4), [180, 0, 0, 255])
  assert.equal(
    screenPhotoSchema.safeParse({
      ...quad,
      occlusion: [
        [0, 0],
        [0.5, 0.5],
        [1, 1],
      ],
    }).success,
    false,
  )
})
