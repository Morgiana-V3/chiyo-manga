import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, unzipSync } from 'fflate'
import sharp from 'sharp'

import { createProject } from '@/shared/model'
import { publicationService } from '@/main/module/export'

test('已签定 CBZ 由原 PNG 出灰度，保留来源 DPI，拒绝同文件、漏页及尺寸不符', async () => {
  const root = await mkdtemp(join(tmpdir(), 'chiyo-signed-'))
  try {
    const src = join(root, '原色.cbz')
    const dest = join(root, '灰度.cbz')
    const pg = { ...createProject().pages[0], width: 256, height: 256 }
    const pixels = await sharp({
      create: { width: 256, height: 256, channels: 3, background: { r: 167, g: 123, b: 82 } },
    })
      .withDensity(350)
      .png()
      .toBuffer()
    const data = zipSync({ '0001.png': pixels })
    await writeFile(src, data)
    await assert.rejects(publicationService.convertPublishedBook(src, src, [pg]), /覆盖/)
    assert.deepEqual(await readFile(src), Buffer.from(data))
    await writeFile(dest, 'previous')
    await assert.rejects(
      publicationService.convertPublishedBook(src, dest, [pg, { ...pg, id: crypto.randomUUID() }]),
      /页数/,
    )
    await assert.rejects(
      publicationService.convertPublishedBook(src, dest, [{ ...pg, width: 257 }]),
      /尺寸/,
    )
    assert.equal(await readFile(dest, 'utf8'), 'previous')
    await publicationService.convertPublishedBook(src, dest, [pg])
    const out = sharp(unzipSync(await readFile(dest))['0001.png'])
    assert.equal((await out.metadata()).density, 350)
    assert.equal((await out.metadata()).channels, 1)
    assert.equal((await out.toColourspace('b-w').raw().toBuffer())[0], 129)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
