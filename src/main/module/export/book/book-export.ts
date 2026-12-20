/** 按书稿顺序编码单页图像，写出漫画归档并保留页面分辨率。 */
import { randomUUID } from 'node:crypto'
import { openSync, closeSync, writeFileSync, renameSync } from 'node:fs'
import { Zip, ZipPassThrough } from 'fflate'
import sharp from 'sharp'

import { atomicFile } from '@/main/lib/atomic-file'
import { UserIssue } from '@/shared/outcome'
import { isAdoptedPage, type Page } from '@/shared/model'
import { grayPixels } from '@/shared/export/gray-edition'

/**
 * 按漫画页尺寸编码输出 PNG，可选择灰度模式。
 * @example await encodeBookPage({ url, page, index, isGray })
 */
export const encodeBookPage = async ({
  url,
  page,
  index,
  isGray,
}: {
  url: string | Buffer
  page: Page
  index: number
  isGray: boolean
}) => {
  const head = 'data:image/png;base64,'
  if (typeof url === 'string' && !url.startsWith(head)) {
    throw new UserIssue(`第 ${index + 1} 页渲染失败`)
  }
  const raster = sharp(
    typeof url === 'string' ? Buffer.from(url.slice(head.length), 'base64') : url,
  )
  const meta = await raster.metadata()
  if (meta.format !== 'png' || meta.width !== page.width || meta.height !== page.height) {
    throw new UserIssue(`第 ${index + 1} 页的输出尺寸异常`)
  }
  if (!isGray) return raster.withMetadata({ density: page.dpi }).png().toBuffer()
  const rgba = await raster.toColourspace('srgb').ensureAlpha().raw().toBuffer()
  return sharp(grayPixels(rgba), { raw: { width: page.width, height: page.height, channels: 1 } })
    .toColourspace('b-w')
    .withDensity(Buffer.isBuffer(url) ? (meta.density ?? page.dpi) : page.dpi)
    .png()
    .toBuffer()
}

/**
 * 依次渲染漫画页并将整册写入指定位置。
 * @example await bookExportService.exportBook({ destination, pages, renderPage, isGray: true })
 */
const exportBook = async ({
  destination,
  pages,
  renderPage,
  isGray = false,
}: {
  destination: string
  pages: Page[]
  renderPage: (id: string) => Promise<string | Buffer>
  isGray?: boolean
}): Promise<void> => {
  await writeBook(destination, pages, async (page, index) =>
    encodeBookPage({ url: await renderPage(page.id), page, index, isGray: isGray }),
  )
}

/**
 * 将已编码的页图按成册顺序写入归档。
 * @example await bookExportService.writeBook(destination, pages, encoded)
 */
const writeBook = async (
  destination: string,
  pages: Page[],
  encoded: (page: Page, index: number) => Promise<Buffer>,
): Promise<void> => {
  return writePngArchive(destination, async (add) => {
    for (const [index, page] of pages.filter(isAdoptedPage).entries()) {
      add(String(index + 1).padStart(4, '0') + '.png', await encoded(page, index))
    }
  })
}

/**
 * 按需接收 PNG 并写入压缩包，生成失败时保留原目标。
 * @example await bookExportService.writePngArchive(destination, produce)
 */
const writePngArchive = async (
  destination: string,
  produce: (add: (name: string, bytes: Buffer) => void) => Promise<void>,
): Promise<void> => {
  const temp = destination + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx')
  try {
    try {
      let size = 0
      const archive = new Zip((error, chunk) => {
        if (error) {
          throw error
        }
        size += chunk.length
        if (size >= 0xffffffff) {
          throw new UserIssue('图片总量超过 4 GiB，请分段导出')
        }
        writeFileSync(fd, chunk)
      })
      await produce((name, bytes) => {
        const entry = new ZipPassThrough(name)
        archive.add(entry)
        entry.push(bytes, true)
      })
      archive.end()
    } finally {
      closeSync(fd)
    }
    renameSync(temp, destination)
  } catch (error) {
    atomicFile.discardTemporary(temp)
    throw error
  }
}

/**
 * 按书稿顺序编码页面和写入整册归档。
 * @example await bookExportService.exportBook({ destination, pages, renderPage, isGray: true })
 */
const bookExportService = { exportBook, writeBook, writePngArchive }

export { bookExportService }
