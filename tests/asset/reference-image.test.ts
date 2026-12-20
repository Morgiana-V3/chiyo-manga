import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'

import { paddedReference, prepareV5Image } from '@/main/module/asset'
import { createProject, type Asset, generationInputSchema } from '@/shared/model'
import { applyAction } from '@/shared/actions'

test('V5 底图按取景框居中等比裁切，横竖改幅均不挤压主体', async () => {
  const source = Buffer.from(
    '<svg width="330" height="200" xmlns="http://www.w3.org/2000/svg">' +
      '<rect width="330" height="200" fill="black"/>' +
      '<circle cx="200" cy="100" r="35" fill="white"/></svg>',
  )
  const crop = { left: 80, top: 20, width: 240, height: 160 }
  for (const [width, height] of [
    [1088, 960],
    [512, 896],
    [1024, 512],
  ]) {
    const output = await prepareV5Image(source, crop, { width, height })
    const { data, info } = await sharp(output)
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [width, height])
    const row = data.subarray((height / 2) * width, (height / 2 + 1) * width)
    const col = Array.from({ length: height }, (_, y) => data[y * width + width / 2])
    for (const pixels of [row, col]) {
      const bright = Array.from(pixels, (v) => v > 127)
      const start = bright.indexOf(true)
      const end = bright.lastIndexOf(true)
      assert.ok(Math.abs(start + end + 1 - pixels.length) <= 2)
      const diameter = 70 * Math.max(width / crop.width, height / crop.height)
      assert.ok(Math.abs(end - start + 1 - diameter) <= 2)
    }
  }
})

test('先按原图像素取景，再按区块比例补黑边，邻近设定不会进入发送图', async () => {
  const raw = Buffer.alloc(12 * 8 * 3)
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 12; x++) {
      raw[(y * 12 + x) * 3 + (x < 4 ? 1 : 0)] = 255
    }
  }
  const png = await sharp(raw, { raw: { width: 12, height: 8, channels: 3 } })
    .png()
    .toBuffer()
  const prepared = await paddedReference(png, { left: 0, top: 0, width: 4, height: 8 })
  const { data, info } = await sharp(prepared)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.equal(info.width, 1024)
  assert.equal(info.height, 1536)
  assert.deepEqual([...data.subarray(0, 3)], [0, 0, 0])
  const center = (info.width * 768 + 512) * 3
  assert.deepEqual([...data.subarray(center, center + 3)], [0, 255, 0])
  assert.equal(
    data.some((v, i) => i % 3 === 0 && v > 0),
    false,
  )
  await assert.rejects(paddedReference(png, { left: 11, top: 0, width: 2, height: 4 }), /超出/)
})
test('修改或删除素材取景后，旧生成记录保留其实际发送时的裁框', () => {
  const p = createProject()
  const asset: Asset = {
    id: crypto.randomUUID(),
    familyId: crypto.randomUUID(),
    kind: 'prop',
    name: '娃娃',
    width: 200,
    height: 180,
    notes: '',
    sha256: 'a'.repeat(64),
    adopted: true,
    version: 1,
    sourceName: '',
    provenance: '',
    createdAt: '',
  }
  p.assets.push(asset)
  const v = { id: crypto.randomUUID(), name: '玻璃前', left: 10, top: 10, width: 100, height: 80 }
  const q = applyAction({ input: p, action: { type: 'asset.view.set', id: asset.id, view: v } })
  const input = generationInputSchema.parse({
    prompt: 'plush',
    referenceIds: [asset.id],
    referenceCrops: [{ ...v, assetId: asset.id }],
  })
  q.generations.push({
    id: crypto.randomUUID(),
    createdAt: '',
    status: 'succeeded',
    input,
    sourceRevision: 0,
    message: '',
    receipt: '',
  })
  const edited = applyAction({
    input: q,
    action: { type: 'asset.view.set', id: asset.id, view: { ...v, left: 33 } },
  })
  assert.equal(edited.assets[0].referenceViews?.[0].left, 33)
  const removed = applyAction({
    input: edited,
    action: { type: 'asset.view.remove', id: asset.id, viewId: v.id },
  })
  assert.equal(removed.generations[0].input.referenceCrops?.[0].left, 10)
  assert.throws(
    () =>
      applyAction({
        input: q,
        action: { type: 'asset.view.set', id: asset.id, view: { ...v, left: 110 } },
      }),
    /边界/,
  )
})
