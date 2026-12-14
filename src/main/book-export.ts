import { randomUUID } from 'node:crypto'
import { openSync, closeSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { Zip, ZipPassThrough } from 'fflate'
import sharp from 'sharp'
import { isAdoptedPage, type Page } from '../shared/model'

import { grayPixels } from '../shared/gray-edition'

export async function encodeBookPage(
  url: string | Buffer,
  page: Page,
  index: number,
  gray: boolean,
) {
  const head = 'data:image/png;base64,'
  if (typeof url === 'string' && !url.startsWith(head))
    throw new Error(`第 ${index + 1} 页渲染失败`)
  const raster = sharp(
    typeof url === 'string' ? Buffer.from(url.slice(head.length), 'base64') : url,
  )
  const meta = await raster.metadata()
  if (meta.format !== 'png' || meta.width !== page.width || meta.height !== page.height)
    throw new Error(`第 ${index + 1} 页的输出尺寸异常`)
  if (!gray) return raster.withMetadata({ density: page.dpi }).png().toBuffer()
  const rgba = await raster.toColourspace('srgb').ensureAlpha().raw().toBuffer()
  return sharp(grayPixels(rgba), { raw: { width: page.width, height: page.height, channels: 1 } })
    .toColourspace('b-w')
    .withDensity(Buffer.isBuffer(url) ? (meta.density ?? page.dpi) : page.dpi)
    .png()
    .toBuffer()
}

export async function exportBook(
  destination: string,
  pages: Page[],
  renderPage: (id: string) => Promise<string | Buffer>,
  gray = false,
): Promise<void> {
  await writeBook(destination, pages, async (page, index) =>
    encodeBookPage(await renderPage(page.id), page, index, gray),
  )
}

export async function writeBook(
  destination: string,
  pages: Page[],
  encoded: (page: Page, index: number) => Promise<Buffer>,
): Promise<void> {
  return writePngArchive(destination, async (add) => {
    for (const [index, page] of pages.filter(isAdoptedPage).entries()) {
      add(String(index + 1).padStart(4, '0') + '.png', await encoded(page, index))
    }
  })
}

export async function writePngArchive(
  destination: string,
  produce: (add: (name: string, bytes: Buffer) => void) => Promise<void>,
): Promise<void> {
  const temp = destination + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx')
  try {
    try {
      let size = 0
      const archive = new Zip((error, chunk) => {
        if (error) throw error
        size += chunk.length
        if (size >= 0xffffffff) throw new Error('图片总量超过 4 GiB，请分段导出')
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
    unlinkSync(temp)
    throw error
  }
}
