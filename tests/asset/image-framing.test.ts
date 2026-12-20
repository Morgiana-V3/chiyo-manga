import assert from 'node:assert/strict'
import test from 'node:test'

import { imageFraming, centered, sameFraming } from '@/renderer/src/service/artwork'
import { applyAction } from '@/shared/actions'
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import { reframedMask } from '@/shared/artwork/breakout'
import { actionSchema, assetSchema, createProject, makeLayer, type Layer } from '@/shared/model'
import { layerPaperPoint, type Point } from '@/shared/panel/panel-geometry'
import { imagePoint } from '@/shared/artwork/regions'
import { anchorAtTip, resolveAnchor } from '@/shared/lettering/tail-anchor'

const fixture = (width = 1800, height = 1200) => {
  const project = createProject()
  const id = crypto.randomUUID()
  const asset = assetSchema.parse({
    id,
    familyId: id,
    kind: 'artwork',
    name: '画稿',
    width,
    height,
    sha256: '0'.repeat(64),
    sourceName: 'art.png',
    createdAt: 'today',
  })
  project.assets.push(asset)
  const panel = makeLayer('panel', { x: 100, y: 140, width: 800, height: 400 })
  const image = makeLayer('image', {
    x: 100,
    y: 140,
    width: 800,
    height: 400,
    parentId: panel.id,
    assetId: id,
  })
  const page = project.pages[0]
  page.layers.push(panel, image)
  return { project, page, asset, panel, image }
}
const near = (a: Point, b: Point) => {
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8, JSON.stringify([a, b]))
}
test('取景按真实居中铺满范围初始化，旧版任意比例裁切重新打开不漂移', () => {
  const crops: Layer['sourceCrop'][] = [
    undefined,
    [0, 0, 1, 1],
    [0.02, 0.35, 0.39, 0.61],
    [0.2, 0.2, 0.201, 0.201],
  ]
  for (const [w, h] of [
    [1024, 2048],
    [2048, 1024],
    [1600, 1200],
  ]) {
    const { image, asset } = fixture(w, h)
    image.rotation = 17
    for (const sourceCrop of crops) {
      image.sourceCrop = sourceCrop
      const model = imageFraming(image, asset)
      const next = { ...image, sourceCrop: model.crop(model.initial) }
      for (const x of [0, 0.5, 1]) {
        for (const y of [0, 0.5, 1]) {
          const point = layerPaperPoint(image, [x * image.width, y * image.height])
          near(imagePoint(image, asset, point), imagePoint(next, asset, point))
        }
      }
      assert.ok(sameFraming(model.initial, imageFraming(next, asset).initial))
      assert.ok(
        sameFraming(
          centered,
          imageFraming({ ...image, sourceCrop: model.crop(centered) }, asset).initial,
        ),
      )
    }
  }
})
test('滚轮以光标下的原图位置为中心，拖动旋转图层时跟手且四边不露底', () => {
  const { image, asset } = fixture()
  for (const rotation of [0, -90, 24, 135]) {
    image.rotation = rotation
    const model = imageFraming(image, asset)
    const p = layerPaperPoint(image, [268, 149])
    const q: Point = [p[0] + 15, p[1] - 29]
    const target = imagePoint(image, asset, p)
    const zoom = model.resize(model.initial, 2.25, p)
    near(imagePoint({ ...image, sourceCrop: model.crop(zoom) }, asset, p), target)
    const moved = model.pan(zoom, p, q)
    near(imagePoint({ ...image, sourceCrop: model.crop(moved) }, asset, q), target)
    const max = model.resize(moved, 100)
    assert.equal(max.zoom, 16)
    assert.equal(model.resize(max, 0).zoom, 1)
    for (const dx of [-1e6, 1e6]) {
      for (const dy of [-1e6, 1e6]) {
        const [l, t, r, b] = model.crop(model.pan(max, [0, 0], [dx, dy]))
        assert.ok(l >= 0 && t >= 0 && r <= 1 && b <= 1 && l < r && t < b)
        assert.ok(Math.abs(((r - l) * asset.width) / ((b - t) * asset.height) - 2) < 1e-9)
      }
    }
  }
})
test('提交取景只改图片视窗，破框轮廓和气泡落点与预览一致，原图及快照保持不变', () => {
  const { project, asset, image, panel, page } = fixture()
  image.breakoutMask = {
    polygons: [
      [
        [0.3, 0.4],
        [0.55, 0.3],
        [0.5, 0.8],
      ],
    ],
  }
  const bubble = makeLayer('balloon', {
    x: 430,
    y: 200,
    width: 200,
    height: 100,
    tails: [defaultTail()],
    parentId: panel.id,
  })
  const tail = bubble.tails![0]
  tail.tip = [0.5, 1.1]
  tail.anchor = anchorAtTip({ balloon: bubble, tail, image, asset })
  page.layers.push(bubble)
  const model = imageFraming(image, asset)
  const sourceCrop = model.crop(model.pan(model.resize(centered, 1.35), [0, 0], [30, 14]))
  const preview = { ...image, sourceCrop }
  const snapshot = structuredClone(project)
  const next = applyAction({
    input: project,
    action: actionSchema.parse({
      type: 'layer.update',
      id: image.id,
      pageId: page.id,
      patch: { sourceCrop, followArtVersion: false },
    }),
  })
  const layers = next.pages[0].layers
  assert.deepEqual(project, snapshot)
  assert.equal(next.revision, project.revision + 1)
  assert.deepEqual(next.assets, project.assets)
  assert.deepEqual(
    layers.find((l) => l.id === panel.id),
    panel,
  )
  assert.deepEqual(
    layers.find((l) => l.id === image.id)?.breakoutMask,
    reframedMask(image, preview, asset),
  )
  const tip = layers.find((l) => l.id === bubble.id)!.tails![0].tip
  assert.notDeepEqual(tip, tail.tip)
  near(
    tip,
    resolveAnchor({
      page: { ...page, layers: [panel, preview, bubble] },
      assets: [asset],
      balloon: bubble,
      anchor: tail.anchor,
    }).tip!,
  )
})
