import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'

import { bookExportService } from '@/main/module/export'
import { createProject } from '@/shared/model'

test('整册导出中途尺寸异常保留已有目标并清理暂存文件', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-book-'))
  try {
    const target = join(dir, '漫画.cbz')
    await writeFile(target, 'previous')
    const base = createProject().pages[0]
    const page = { ...base, width: 256, height: 256 }
    const second = { ...page, id: crypto.randomUUID(), width: 300 }
    const png = await sharp({
      create: { width: 256, height: 256, channels: 3, background: '#fff' },
    })
      .png()
      .toBuffer()
    const ids: string[] = []
    await assert.rejects(
      bookExportService.exportBook({
        destination: target,
        pages: [page, second],
        renderPage: async (id) => {
          ids.push(id)
          return 'data:image/png;base64,' + png.toString('base64')
        },
      }),
      /第 2 页/,
    )
    assert.deepEqual(ids, [page.id, second.id])
    assert.equal(await readFile(target, 'utf8'), 'previous')
    assert.deepEqual(await readdir(dir), ['漫画.cbz'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
