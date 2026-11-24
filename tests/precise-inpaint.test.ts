import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { generationInputSchema } from '../src/shared/model'
import { inpaintMask, prepareInfill, mergeInfill } from '../src/main/precise-inpaint'

test('精准重绘补齐尺寸，发送 8 像素网格，归档只采用原选区并保留外部透明像素', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-infill-'))
  try {
    const source = join(dir, 'base.png')
    const result = join(dir, 'result.png')
    const width = 75
    const height = 69
    await sharp({
      create: { width, height, channels: 4, background: { r: 20, g: 30, b: 40, alpha: 0.5 } },
    })
      .png()
      .toFile(source)
    await sharp({ create: { width: 128, height: 128, channels: 4, background: '#abcdef' } })
      .png()
      .toFile(result)
    const input = generationInputSchema.parse({
      prompt: '肩带',
      rectangles: [{ x: 8, y: 8, width: 1, height: 1 }],
    })
    const mask = await inpaintMask(input, width, height)
    const wire = await prepareInfill(source, mask, width, height)
    const padded = await sharp(Buffer.from(wire.image, 'base64')).metadata()
    assert.deepEqual([padded.width, padded.height], [128, 128])
    const bits = await sharp(Buffer.from(wire.mask, 'base64')).greyscale().raw().toBuffer()
    assert.equal(bits.filter((v) => v === 255).length, 64)
    assert.equal(bits[15 * 128 + 15], 255)
    const merged = await mergeInfill(source, result, mask, width, height)
    const original = await sharp(source).ensureAlpha().raw().toBuffer()
    const changed = (8 * width + 8) * 4
    original.set([171, 205, 239, 255], changed)
    assert.deepEqual(await sharp(merged).ensureAlpha().raw().toBuffer(), original)
    await assert.rejects(mergeInfill(source, source, mask, width, height), /返回尺寸异常/)
    await assert.rejects(
      inpaintMask({ ...input, rectangles: [{ x: 74, y: 68, width: 2, height: 1 }] }, width, height),
      /超出/,
    )
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
