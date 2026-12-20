import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, unzipSync } from 'fflate'
import sharp from 'sharp'

import { createProject } from '@/shared/model'
import { exportReprint } from '@/main/module/export'

test('续版按画页标识继承旧 PNG，重排、修改、新增、撤页独立处理，旧光栅舍入可追溯', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-reedition-'))
  try {
    const before = createProject()
    const base = { ...before.pages[0], width: 256, height: 256, dpi: 300, printRenderer: undefined }
    before.pages = [
      base,
      ...['第二页', '第三页'].map((name) => ({ ...base, id: crypto.randomUUID(), name })),
    ]
    const after = structuredClone(before)
    after.pages = [
      { ...before.pages[1], name: '改名并前移' },
      { ...base, layers: [...base.layers.map((l, i) => (i === 0 ? { ...l, opacity: 0.8 } : l))] },
      { ...base, id: crypto.randomUUID() },
    ]
    if (!base.layers.length) {
      after.pages[1].dpi = 350
    }
    const png = async (v: number, density = 300) => {
      const data = Buffer.alloc(256 * 256 * 3, 192)
      data[0] = v
      return sharp(data, { raw: { width: 256, height: 256, channels: 3 } })
        .withMetadata({ density })
        .png()
        .toBuffer()
    }
    const bytes = await png(192)
    const slight = await png(191)
    const different = await png(104)
    const old = join(root, 'old.cbz')
    const out = join(root, 'out.cbz')
    await writeFile(old, zipSync({ '0001.png': bytes, '0002.png': slight, '0003.png': bytes }))
    const render = async () => 'data:image/png;base64,' + bytes.toString('base64')
    const report = await exportReprint({
      previous: before,
      current: after,
      source: old,
      destination: out,
      render,
    })
    assert.deepEqual(
      report.pages.map((r) => [r.result, r.previous, r.differingPixels]),
      [
        ['retained', 2, 1],
        ['changed', 1, 0],
        ['new', undefined, 0],
      ],
    )
    const result = unzipSync(await readFile(out))
    assert.deepEqual(Buffer.from(result['0001.png']), slight)
    await assert.rejects(
      exportReprint({ previous: before, current: after, source: old, destination: old, render }),
      /覆盖/,
    )
    await assert.rejects(
      exportReprint({
        previous: { ...before, id: crypto.randomUUID() },
        current: after,
        source: old,
        destination: out,
        render,
      }),
      /作品标识/,
    )
    const prior = await readFile(out)
    await writeFile(old, zipSync({ '0001.png': bytes, '0002.png': different, '0003.png': bytes }))
    await assert.rejects(
      exportReprint({ previous: before, current: after, source: old, destination: out, render }),
      /不符/,
    )
    assert.deepEqual(await readFile(out), prior)
    before.pages[1].printRenderer = 'software-v1'
    after.pages[0].printRenderer = 'software-v1'
    await writeFile(old, zipSync({ '0001.png': bytes, '0002.png': slight, '0003.png': bytes }))
    await assert.rejects(
      exportReprint({ previous: before, current: after, source: old, destination: out, render }),
      /不符/,
    )
    assert.deepEqual(await readFile(out), prior)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
