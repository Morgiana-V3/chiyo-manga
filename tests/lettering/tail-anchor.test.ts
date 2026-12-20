import test from 'node:test'
import assert from 'node:assert/strict'

import { assetSchema, createProject, makeLayer } from '@/shared/model'
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import { anchorAtTip, paperPoint, resolveAnchor } from '@/shared/lettering/tail-anchor'
import { applyAction } from '@/shared/actions'
import { captureLayer, createPasteAction } from '@/shared/layer/layer-copy'
import type { Point } from '@/shared/panel/panel-geometry'

const fixture = () => {
  const p = createProject()
  const id = crypto.randomUUID()
  const asset = assetSchema.parse({
    id,
    familyId: id,
    kind: 'artwork',
    name: '正面',
    width: 800,
    height: 600,
    sha256: '0'.repeat(64),
    sourceName: 'a.png',
    createdAt: 'today',
  })
  p.assets.push(asset)
  const panel = makeLayer('panel', { x: 0, y: 0, width: 600, height: 600 })
  const image = makeLayer('image', {
    x: 120,
    y: 150,
    width: 360,
    height: 240,
    sourceCrop: [0.2, 0.1, 0.9, 0.8],
    assetId: id,
    parentId: panel.id,
    rotation: 31,
  })
  const bubble = makeLayer('balloon', {
    x: 240,
    y: 280,
    width: 110,
    height: 80,
    rotation: -22,
    tails: [defaultTail()],
    parentId: panel.id,
  })
  const tail = bubble.tails![0]
  tail.tip = [0.5, -0.125]
  tail.anchor = anchorAtTip({ balloon: bubble, tail, image, asset })
  p.pages[0].layers.push(panel, image, bubble)
  return { p, asset, panel, image, bubble, tail }
}
const close = (a: Point, b: Point) => {
  assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8)
}
test('说话人落点保留旋转取景中的原图坐标，重排气泡与人物后追踪同一处', () => {
  const { p, image, asset, bubble, tail } = fixture()
  const point = paperPoint(bubble, [tail.tip[0] * bubble.width, tail.tip[1] * bubble.height])
  close(
    resolveAnchor({ page: p.pages[0], assets: [asset], balloon: bubble, anchor: tail.anchor! })
      .tip!,
    tail.tip,
  )
  let next = applyAction({
    input: p,
    action: { type: 'layer.update', id: image.id, patch: { x: image.x + 25 } },
  })
  next = applyAction({
    input: next,
    action: {
      type: 'layer.update',
      id: bubble.id,
      patch: { width: 144, x: 160, rotation: 44 },
    },
  })
  const changed = next.pages[0].layers.find((l) => l.id === bubble.id)!
  const tip = changed.tails![0].tip
  close(paperPoint(changed, [tip[0] * changed.width, tip[1] * changed.height]), [
    point[0] + 25,
    point[1],
  ])
  assert.deepEqual(changed.tails![0].anchor, tail.anchor)
  const a = tail.anchor!
  assert.match(
    resolveAnchor({
      page: { ...p.pages[0], layers: [{ ...image, sourceCrop: [0, 0, 0.05, 0.05] }] },
      assets: [asset],
      balloon: bubble,
      anchor: a,
    }).issue!,
    /取景/,
  )
  assert.match(
    resolveAnchor({
      page: { ...p.pages[0], layers: [{ ...image, visible: false }] },
      assets: [asset],
      balloon: bubble,
      anchor: a,
    }).issue!,
    /隐藏/,
  )
  assert.match(
    resolveAnchor({
      page: { ...p.pages[0], layers: [{ ...image, assetId: crypto.randomUUID() }] },
      assets: [asset],
      balloon: bubble,
      anchor: a,
    }).issue!,
    /版本/,
  )
  const masked = {
    ...image,
    imageMask: {
      points: [
        [0, 0],
        [0.1, 0],
        [0, 0.1],
      ] as Point[],
    },
  }
  assert.match(
    resolveAnchor({
      page: { ...p.pages[0], layers: [masked] },
      assets: [asset],
      balloon: bubble,
      anchor: a,
    }).issue!,
    /蒙版/,
  )
})
test('复制格框与切分后尾尖跟随复制的画稿，单独复制气泡或删除人物保留最后尾尖', () => {
  const { p, panel, image, bubble, tail } = fixture()
  const group = createPasteAction({
    copy: captureLayer({ project: p, id: panel.id }),
    folderId: null,
    isDuplicate: true,
  })
  const copy = applyAction({ input: p, action: group })
  const added = copy.pages[0].layers.filter((l) => l.parentId === group.selectedId)
  assert.equal(
    added.find((l) => l.kind === 'balloon')!.tails![0].anchor!.layerId,
    added.find((l) => l.kind === 'image')!.id,
  )
  const loose = createPasteAction({
    copy: captureLayer({ project: p, id: bubble.id }),
  }).layers.find((l) => l.kind === 'balloon')!.tails![0]
  assert.deepEqual(loose.tip, tail.tip)
  assert.equal(loose.anchor, undefined)
  const newImage = crypto.randomUUID()
  const newBubble = crypto.randomUUID()
  const divided = applyAction({
    input: p,
    action: {
      type: 'panel.split',
      id: panel.id,
      newPanelId: crypto.randomUUID(),
      from: [300, 0],
      to: [300, 600],
      gap: 8,
      childIds: { [image.id]: newImage, [bubble.id]: newBubble },
    },
  })
  assert.equal(
    divided.pages[0].layers.find((l) => l.id === newBubble)!.tails![0].anchor!.layerId,
    newImage,
  )
  const removed = applyAction({ input: p, action: { type: 'layer.remove', id: image.id } })
  const cleared = removed.pages[0].layers.find((l) => l.id === bubble.id)!.tails![0]
  assert.equal(cleared.anchor, undefined)
  assert.deepEqual(cleared.tip, tail.tip)
})
