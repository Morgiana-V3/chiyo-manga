import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

import { applyAction } from '@/shared/actions'
import { createProject, makeLayer, type Asset, type Action } from '@/shared/model'
import { imagePoint, type Region } from '@/shared/artwork/regions'
import { renderRegionMask } from '@/main/module/asset'
import { designCutout } from '@/shared/asset/design-cutout'
import { assetUsages } from '@/shared/asset/asset-usage'
import { layerPaperPoint, type Point } from '@/shared/panel/panel-geometry'
import {
  addLassoSample,
  canDrawRegion,
  drawRegion,
  rectangle,
  regionBoundary,
  regionShape,
  simplifyContour,
} from '@/renderer/src/service/artwork'

const setup = () => {
  const project = createProject()
  const asset: Asset = {
    id: crypto.randomUUID(),
    familyId: crypto.randomUUID(),
    name: '原图',
    kind: 'artwork',
    notes: '',
    version: 1,
    adopted: false,
    width: 200,
    height: 100,
    sha256: '0'.repeat(64),
    sourceName: 'original.png',
    createdAt: '',
    provenance: '',
  }
  project.assets.push(asset)
  const layer = makeLayer('image', { assetId: asset.id, x: 0, y: 0, width: 100, height: 100 })
  project.pages[0].layers.push(layer)
  const region: Region = {
    id: crypto.randomUUID(),
    name: '人物',
    kind: 'character',
    state: '睡衣',
    notes: '保留姿势',
    referenceIds: [],
    points: [
      [0.25, 0.2],
      [0.75, 0.2],
      [0.75, 0.8],
      [0.25, 0.8],
    ],
  }
  return { project, asset, layer, region }
}
test('跨页使用位置保留版本、草稿和选区来源，并能定位到准确图层', () => {
  const { project, asset, layer, region } = setup()
  const next = { ...asset, id: crypto.randomUUID(), version: 2 }
  project.assets.push(next)
  const folder = makeLayer('group', { draft: true, visible: false })
  const copy = makeLayer('image', {
    folderId: folder.id,
    assetId: next.id,
    regions: [{ ...region, referenceIds: [asset.id] }],
  })
  const second = { ...project.pages[0], id: crypto.randomUUID(), layers: [folder, copy] }
  project.pages.push(second)
  const usages = assetUsages(project, next)
  assert.deepEqual(
    usages.map((u) => [u.pageNumber, u.kind, u.otherVersion, u.draft, u.hidden]),
    [
      [1, '画稿', true, false, false],
      [2, '画稿', false, true, true],
      [2, '选区参考', true, true, true],
    ],
  )
  assert.equal(usages[2].regionId, region.id)
  const location = { type: 'page.select' as const, id: second.id, layerId: copy.id }
  assert.equal(applyAction({ input: project, action: location }).selectedId, copy.id)
  assert.throws(() => applyAction({ input: project, action: { ...location, layerId: layer.id } }))
})

test('取样修补沿用原格和遮罩，阻止越界、反选、陈旧底稿与锁定操作', () => {
  const { project, layer, asset, region } = setup()
  layer.rotation = 18
  layer.sourceCrop = [0.1, 0.1, 0.8, 0.9]
  region.holes = [
    [
      [0.4, 0.4],
      [0.45, 0.4],
      [0.42, 0.45],
    ],
  ]
  layer.regions = [region]
  const action: Action = {
    type: 'layer.extract',
    id: layer.id,
    regionId: region.id,
    sourceAssetId: asset.id,
    newLayerId: crypto.randomUUID(),
    sample: { dx: -9, dy: 8, tone: [-2, 0, 3] },
  }
  const patch = applyAction({ input: project, action }).pages[0].layers[1]
  assert.deepEqual(patch.sample, action.sample)
  assert.deepEqual(patch.imageMask?.holes, region.holes)
  assert.deepEqual(patch.sourceCrop, layer.sourceCrop)
  assert.equal(patch.rotation, 18)
  assert.throws(
    () =>
      applyAction({ input: project, action: { ...action, sourceAssetId: crypto.randomUUID() } }),
    /底稿/,
  )
  assert.throws(
    () =>
      applyAction({
        input: project,
        action: { ...action, sample: { ...action.sample!, dx: 100 } },
      }),
    /超出/,
  )
  region.inverted = true
  assert.throws(() => applyAction({ input: project, action }), /无效/)
  region.inverted = false
  layer.locked = true
  assert.throws(() => applyAction({ input: project, action }), /锁定/)
})

test('选区转换考虑 cover 裁切、缩放与旋转', () => {
  const { layer, asset } = setup()
  assert.deepEqual(imagePoint(layer, asset, [0, 50]), [0.25, 0.5])
  assert.deepEqual(imagePoint(layer, asset, [100, 50]), [0.75, 0.5])
  assert.deepEqual(imagePoint({ ...layer, rotation: 90 }, asset, [50, 0]), [0.25, 0.5])
})
test('设计稿贴片按原始像素宽高比缩放，保留版本、遮罩和落点', () => {
  const { asset, project, region } = setup()
  const page = project.pages[0]
  const id = crypto.randomUUID()
  const image = designCutout({
    asset,
    page,
    points: region.points,
    focus: [0.2, 0.3],
    width: 50,
    isGrayscale: true,
    id,
  })!
  assert.equal(image.assetId, asset.id)
  assert.equal(image.grayscale, true)
  assert.deepEqual(image.imageMask?.points, region.points)
  assert.deepEqual(image.referenceIds, [asset.id])
  assert.ok(Math.abs(image.height - 30) < 1e-10)
  assert.equal(image.x + image.width / 2, page.width * 0.2)
  assert.equal(image.y + image.height / 2, page.height * 0.3)
  assert.equal(
    designCutout({ asset, page, points: [], focus: [0.2, 0.3], width: 50, isGrayscale: true, id }),
    undefined,
  )
})
test('选区存储、独立提取与原图保留；锁定和引用校验', () => {
  const { project, layer, region } = setup()
  const saved = applyAction({
    input: project,
    action: { type: 'region.set', id: layer.id, region },
  })
  assert.equal(project.pages[0].layers[0].regions, undefined)
  const extracted = applyAction({
    input: saved,
    action: {
      type: 'layer.extract',
      id: layer.id,
      regionId: region.id,
      newLayerId: crypto.randomUUID(),
    },
  })
  assert.equal(extracted.pages[0].layers.length, 2)
  assert.deepEqual(extracted.pages[0].layers[1].imageMask?.points, region.points)
  assert.equal(extracted.pages[0].layers[0].assetId, layer.assetId)
  assert.throws(
    () =>
      applyAction({
        input: saved,
        action: {
          type: 'region.set',
          id: layer.id,
          region: { ...region, referenceIds: [crypto.randomUUID()] },
        },
      }),
    /素材/,
  )
  const locked = applyAction({
    input: saved,
    action: { type: 'layer.update', id: layer.id, patch: { locked: true } },
  })
  assert.throws(
    () =>
      applyAction({
        input: locked,
        action: { type: 'region.remove', id: layer.id, regionId: region.id },
      }),
    /未锁定/,
  )
})
test('同源特写保留原件、目标格与旋转后的选区坐标', () => {
  const { project, layer, asset, region } = setup()
  const panel = makeLayer('panel', { x: 0, y: 0, width: 100, height: 100, rotation: 90 })
  project.pages[0].layers.push(panel)
  const saved = applyAction({
    input: project,
    action: { type: 'region.set', id: layer.id, region },
  })
  const action: Action = {
    type: 'region.to-panel',
    id: layer.id,
    regionId: region.id,
    sourceAssetId: asset.id,
    newLayerId: crypto.randomUUID(),
    panelId: panel.id,
  }
  const result = applyAction({ input: saved, action })
  const detail = result.pages[0].layers[2]
  assert.equal(detail.assetId, asset.id)
  assert.equal(detail.parentId, panel.id)
  assert.equal(detail.id, result.selectedId)
  assert.deepEqual(detail.sourceCrop, [0.25, 0.2, 0.75, 0.8])
  assert.deepEqual(imagePoint(detail, asset, [50, 0]), [0.35, 0.5])
  assert.deepEqual(result.assets, saved.assets)
  assert.deepEqual(result.pages[0].layers[0], saved.pages[0].layers[0])
  assert.throws(
    () => applyAction({ input: saved, action: { ...action, sourceAssetId: crypto.randomUUID() } }),
    /变化/,
  )
  assert.throws(
    () => applyAction({ input: saved, action: { ...action, panelId: layer.id } }),
    /漫画格/,
  )
  const inverted = applyAction({
    input: saved,
    action: {
      type: 'region.set',
      id: layer.id,
      region: { ...region, inverted: true },
    },
  })
  assert.throws(() => applyAction({ input: inverted, action }), /正选/)
})
test('候选采用保持几何与选区，保留历史，拒绝陈旧版本与不匹配尺寸', () => {
  const { project, asset, layer, region } = setup()
  const next = { ...asset, id: crypto.randomUUID(), name: '候选' }
  project.assets.push(next)
  const saved = applyAction({
    input: project,
    action: { type: 'region.set', id: layer.id, region },
  })
  const action: Action = {
    type: 'image.replace',
    id: layer.id,
    sourceAssetId: asset.id,
    assetId: next.id,
  }
  const result = applyAction({ input: saved, action })
  assert.equal(result.pages[0].layers[0].assetId, next.id)
  assert.deepEqual(result.pages[0].layers[0].regions, [region])
  assert.deepEqual(result.pages[0].layers[0].imageVersions, [asset.id])
  assert.equal(result.pages[0].layers[0].width, layer.width)
  assert.throws(() => applyAction({ input: result, action }), /已经变化/)
  project.assets[1].width = 300
  assert.throws(() => applyAction({ input: project, action }), /像素尺寸/)
})
test('局部核对记录只写入指定页面，保留同页其他记录并验证参考素材', () => {
  const { project, asset } = setup()
  const pageId = project.activePageId
  const action: Extract<Action, { type: 'proof.set' }> = {
    type: 'proof.set',
    pageId,
    proof: {
      id: crypto.randomUUID(),
      referenceId: asset.id,
      referenceHash: asset.sha256,
      pageHash: '1'.repeat(64),
      referenceFocus: [0.25, 0.7],
      pageFocus: [0.55, 0.3],
      referenceSpan: 198,
      pageSpan: 90,
      verdict: 'revise',
      note: '复核发夹轮廓',
    },
  }
  const first = applyAction({ input: project, action })
  const second = { ...action.proof, id: crypto.randomUUID(), note: '核对手提包' }
  const both = applyAction({ input: first, action: { ...action, proof: second } })
  const updated = applyAction({
    input: both,
    action: { ...action, proof: { ...action.proof, verdict: 'match' } },
  })
  assert.equal(updated.pages[0].proofs?.length, 2)
  assert.deepEqual(
    applyAction({ input: updated, action: { type: 'proof.remove', pageId, id: action.proof.id } })
      .pages[0].proofs,
    [second],
  )
  assert.throws(
    () => applyAction({ input: first, action: { ...action, pageId: crypto.randomUUID() } }),
    /页面已切换/,
  )
  assert.throws(
    () =>
      applyAction({
        input: first,
        action: {
          ...action,
          proof: { ...action.proof, referenceId: crypto.randomUUID() },
        },
      }),
    /设计稿不存在/,
  )
})
test('实际 PNG 蒙版像素验证：白色选区、黑色挖空及反选', async () => {
  const { region } = setup()
  region.holes = [
    [
      [0.4, 0.4],
      [0.6, 0.4],
      [0.6, 0.6],
      [0.4, 0.6],
    ],
  ]
  for (const isInverted of [false, true]) {
    const png = await renderRegionMask({ ...region, inverted: isInverted }, 200, 100)
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true })
    const pixel = (x: number, y: number) => data[(y * info.width + x) * info.channels]
    assert.equal(pixel(60, 30), isInverted ? 0 : 255)
    assert.equal(pixel(100, 50), isInverted ? 255 : 0)
    assert.equal(pixel(5, 5), isInverted ? 255 : 0)
    assert.equal(info.width, 200)
    assert.equal(info.height, 100)
  }
})

test('原稿圈选跟随旋转与取景，框选跨过格间留白时只取本格内的画面', () => {
  const { project, asset, layer } = setup()
  const page = project.pages[0]
  Object.assign(layer, { x: 50, y: 50, rotation: 28, sourceCrop: [0.1, 0.2, 0.6, 0.8] })
  const box = rectangle([10, 20], [80, 90]).map((p) => layerPaperPoint(layer, p))
  const r = drawRegion({
    layer,
    asset,
    boundary: regionBoundary(page, layer),
    points: box,
    zoom: 0.35,
  })
  assert.equal(r.points.length, 4)
  for (const p of box) {
    const [u, v] = imagePoint(layer, asset, p)
    assert.ok(r.points.some(([x, y]) => Math.hypot(u - x, v - y) < 1e-7))
  }
  layer.rotation = 0
  delete layer.sourceCrop
  const panel = makeLayer('panel', { x: 100, y: 50, width: 100, height: 100 })
  const group = makeLayer('group', { parentId: panel.id })
  layer.folderId = group.id
  page.layers.unshift(panel, group)
  const boundary = regionBoundary(page, layer)
  const clipped = drawRegion({
    layer,
    asset,
    boundary,
    points: rectangle([20, 20], [260, 260]),
    zoom: 0.5,
  })
  assert.deepEqual(clipped.points, rectangle([0.5, 0], [0.75, 1]))
  assert.throws(
    () => drawRegion({ layer, asset, boundary, points: rectangle([20, 20], [40, 40]), zoom: 1 }),
    /当前画稿/u,
  )
  assert.ok(canDrawRegion(page, layer))
  for (const key of ['draft', 'locked'] as const) {
    group[key] = true
    assert.equal(canDrawRegion(page, layer), false)
    group[key] = false
  }
  group.visible = false
  assert.equal(canDrawRegion(page, layer), false)
})

test('重叠挖空只扣除一次，保护无交集、挖空全部以及反选的源区域', () => {
  const { project, asset, layer } = setup()
  const boundary = regionBoundary(project.pages[0], layer)
  const edit = (box: Point[], r?: Region) =>
    drawRegion({ layer, asset, boundary, points: box, zoom: 1, existing: r })
  const start = edit(rectangle([10, 10], [90, 90]))
  const one = edit(rectangle([30, 30], [60, 60]), start)
  const both = edit(rectangle([40, 40], [70, 70]), one)
  assert.equal(both.id, start.id)
  assert.equal(start.holes, undefined)
  assert.equal(both.holes?.length, 2)
  assert.equal(regionShape({ points: both.points, holes: both.holes })[0].length, 2)
  assert.equal(regionShape({ points: both.points, holes: both.holes, isInverted: true }).length, 2)
  assert.throws(() => edit(rectangle([43, 43], [55, 55]), both), /当前选区/u)
  assert.throws(() => edit(rectangle([1, 1], [99, 99]), one), /移除整个选区/u)
  assert.throws(() => edit(rectangle([15, 15], [22, 22]), { ...one, inverted: true }), /恢复正选/u)
  assert.throws(
    () =>
      edit([
        [5, 6],
        [5, 7],
      ]),
    /圈出/u,
  )
})

test('长笔迹保留末段与拐角，选区名称修改不重排列表，过期底稿不能提取', () => {
  const points: Point[] = []
  for (let i = 0; i <= 4800; i++) {
    addLassoSample(points, [i, Math.sin(i / 80) * 15], 1)
  }
  const smooth = simplifyContour(points, 0.5)
  assert.ok(smooth.length <= 512 && smooth.length > 12)
  assert.equal(smooth[0][0], 0)
  assert.equal(smooth.at(-1)![0], 4800)
  const { project, layer, region } = setup()
  layer.regions = [region, { ...region, id: crypto.randomUUID(), name: '选区 2' }]
  const updated = applyAction({
    input: project,
    action: {
      type: 'region.set',
      id: layer.id,
      region: { ...region, name: '重命名' },
    },
  })
  assert.deepEqual(
    updated.pages[0].layers[0].regions?.map((r) => r.name),
    ['重命名', '选区 2'],
  )
  assert.throws(
    () =>
      applyAction({
        input: updated,
        action: {
          type: 'layer.extract',
          id: layer.id,
          regionId: region.id,
          newLayerId: crypto.randomUUID(),
          sourceAssetId: crypto.randomUUID(),
        },
      }),
    /底稿已变化/u,
  )
})
