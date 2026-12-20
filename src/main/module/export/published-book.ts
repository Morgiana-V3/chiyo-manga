/** 读取已确认的出版页，校验输入与目标路径后按指定格式转换。 */
import { stat } from 'node:fs/promises'
import { crc32 } from 'node:zlib'
import { Open } from 'unzipper'

import { UserIssue } from '@/shared/outcome'
import type { Page } from '@/shared/model'

import { bookExportService } from './book-export'

/**
 * 核对来源和目标文件，指向同一文件时拒绝继续。
 * @example await publicationService.isDifferentFromSource(source, target)
 */
const differentFromSource = async (source: string, target: string) => {
  const input = await stat(source, { bigint: true })
  const out = await stat(target, { bigint: true }).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') {
      throw e
    }
    return undefined
  })
  if (out && input.dev === out.dev && input.ino === out.ino) {
    throw new UserIssue('请另存为新文件，不能覆盖来源成稿')
  }
}

/**
 * 校验成稿归档的页数和编号，返回按页标识读取原图的方法。
 * @example const readPage = await publicationService.getPublishedPages(source, pages)
 */
const publishedPages = async (source: string, pages: Page[]) => {
  const zip = await Open.file(source)
  const entries = new Map(zip.files.map((e) => [e.path, e]))
  const ids = new Map(pages.map((p, i) => [p.id, String(i + 1).padStart(4, '0') + '.png']))
  if (zip.files.length !== pages.length || [...ids.values()].some((name) => !entries.has(name))) {
    throw new UserIssue('请选择页数相同、按 0001.png 连续编号的千代出稿 CBZ')
  }
  return async (id: string) => {
    const entry = entries.get(ids.get(id)!)!
    if (entry.type !== 'File' || entry.uncompressedSize > 256 * 1024 * 1024) {
      throw new UserIssue('成稿单页大小异常')
    }
    const chunks: Buffer[] = []
    let size = 0
    const stream = entry.stream()
    try {
      for await (const data of stream) {
        const part = Buffer.from(data)
        size += part.length
        if (size > entry.uncompressedSize) {
          throw new UserIssue('成稿单页长度异常')
        }
        chunks.push(part)
      }
    } finally {
      stream.destroy()
    }
    const bytes = Buffer.concat(chunks, size)
    if (size !== entry.uncompressedSize || crc32(bytes) !== entry.crc32) {
      throw new UserIssue('成稿 PNG 完整性校验失败')
    }
    return bytes
  }
}

/**
 * 根据已发布成稿转换输出，保留源文件。
 * @example await publicationService.convertPublishedBook(source, target, pages)
 */
const convertPublishedBook = async (source: string, target: string, pages: Page[]) => {
  await differentFromSource(source, target)
  await bookExportService.exportBook({
    destination: target,
    pages,
    renderPage: await publishedPages(source, pages),
    isGray: true,
  })
}

/**
 * 读取已发布的成稿页图，校验转换输出路径。
 * @example const readPage = await publicationService.getPublishedPages(source, pages)
 */
const publicationService = {
  isDifferentFromSource: differentFromSource,
  getPublishedPages: publishedPages,
  convertPublishedBook,
}

export { publicationService }
