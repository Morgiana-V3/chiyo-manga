import { stat } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { Open } from 'unzipper'
import type { Page } from '../shared/model'
import { exportBook } from './book-export'

export async function differentFromSource(source: string, target: string) {
  const input = await stat(source, { bigint: true })
  const out = await stat(target, { bigint: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e
    return undefined
  })
  if (out && input.dev === out.dev && input.ino === out.ino)
    throw new Error('请另存为新文件，不能覆盖来源成稿')
}

export async function publishedPages(source: string, pages: Page[]) {
  const zip = await Open.file(source)
  const entries = new Map(zip.files.map((e) => [e.path, e]))
  const ids = new Map(pages.map((p, i) => [p.id, String(i + 1).padStart(4, '0') + '.png']))
  if (zip.files.length !== pages.length || [...ids.values()].some((name) => !entries.has(name)))
    throw new Error('请选择页数相同、按 0001.png 连续编号的千代出稿 CBZ')
  return async (id: string) => {
    const entry = entries.get(ids.get(id)!)!
    if (entry.type !== 'File' || entry.uncompressedSize > 256 * 1024 * 1024)
      throw new Error('成稿单页大小异常')
    const chunks: Buffer[] = []
    let size = 0
    const stream = entry.stream()
    try {
      for await (const data of stream) {
        const part = Buffer.from(data)
        size += part.length
        if (size > entry.uncompressedSize) throw new Error('成稿单页长度异常')
        chunks.push(part)
      }
    } finally {
      stream.destroy()
    }
    const bytes = Buffer.concat(chunks, size)
    if (size !== entry.uncompressedSize || crc32(bytes) !== entry.crc32)
      throw new Error('成稿 PNG 完整性校验失败')
    return bytes
  }
}

export async function convertPublishedBook(source: string, target: string, pages: Page[]) {
  await differentFromSource(source, target)
  await exportBook(target, pages, await publishedPages(source, pages), true)
}
