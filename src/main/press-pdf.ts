import { bookSpreads, defaultBinding } from '../shared/book-spreads'
import { createHash, randomUUID } from 'node:crypto'
import { basename } from 'node:path'
import { open, rename, rm } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import PDFDocument from 'pdfkit'
import sharp from 'sharp'
import { adoptedPages, type Page, type Project } from '../shared/model'
import {
  cropLines,
  pressGeometry,
  printSettings,
  type PressBook,
  type PressPage,
  type PrintSettings,
} from '../shared/print-edition'
import { differentFromSource, publishedPages } from './published-book'

const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
export async function inspectPressBook(source: string, project: Project): Promise<PressBook> {
  const adopted = adoptedPages(project)
  const read = await publishedPages(source, adopted)
  const pages: PressPage[] = []
  for (const [i, p] of adopted.entries()) {
    const bytes = await read(p.id)
    const raster = sharp(bytes)
    const m = await raster.metadata()
    if (m.format !== 'png' || m.width !== p.width || m.height !== p.height || m.depth !== 'uchar')
      throw new Error(`第 ${i + 1} 页需为与工程同尺寸的 8 位 PNG`)
    const dpi = m.density ?? p.dpi
    if (!Number.isFinite(dpi) || dpi <= 0) throw new Error(`第 ${i + 1} 页的分辨率无效`)
    const image = raster.flatten({ background: '#fff' }).toColourspace('srgb')
    const thumb = await image
      .clone()
      .resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer()
    const { data, info } = await image.raw().toBuffer({ resolveWithObject: true })
    let left = p.width
    let top = p.height
    let right = 0
    let bottom = 0
    for (let y = 0; y < p.height; y++)
      for (let x = 0; x < p.width; x++) {
        const n = (y * p.width + x) * info.channels
        if (data[n] >= 245 && data[n + 1] >= 245 && data[n + 2] >= 245) continue
        left = Math.min(left, x)
        top = Math.min(top, y)
        right = Math.max(right, x + 1)
        bottom = y + 1
      }
    pages.push({
      name: p.name,
      width: p.width,
      height: p.height,
      dpi,
      fallbackDpi: !m.density,
      gray: m.space === 'b-w',
      ink: right ? [left, top, right, bottom] : null,
      hash: digest(bytes),
      thumbnail: 'data:image/png;base64,' + thumb.toString('base64'),
    })
  }
  return { ticket: randomUUID(), name: basename(source), pages }
}

const pt = (mm: number) => (mm * 72) / 25.4
export async function exportPressPdf(
  source: string,
  target: string,
  project: Project,
  book: PressBook,
  options: PrintSettings,
) {
  const settings = printSettings.parse(options)
  const adopted = adoptedPages(project)
  if (book.pages.length !== adopted.length) throw new Error('定稿页数已变，请重选 CBZ')
  await differentFromSource(source, target)
  const read = await publishedPages(source, adopted)
  await writePressPdf(target, project, adopted, book.pages, settings, async (page, index) => {
    const bytes = await read(page.id)
    if (digest(bytes) !== book.pages[index].hash) {
      throw new Error('第 ' + (index + 1) + ' 页成稿自预览后已变，请重选 CBZ')
    }
    return bytes
  })
}

export async function writePressPdf(
  target: string,
  project: Project,
  pages: Page[],
  proofPages: (Pick<PressPage, 'width' | 'height' | 'dpi' | 'ink' | 'gray'> & {
    spread?: boolean
  })[],
  settings: PrintSettings,
  read: (page: Page, index: number) => Promise<Buffer>,
  reading = false,
) {
  const layouts = proofPages.map((page) => pressGeometry(page, settings))
  const binding = project.binding ?? defaultBinding
  const firstIndex = project.pages.indexOf(pages[0])
  const leftFirst =
    bookSpreads(project, binding).find((pair) => pair.includes(firstIndex))?.[0] === firstIndex
  const boundLayout = leftFirst ? 'twoPageLeft' : 'twoPageRight'
  const pdfOptions = {
    autoFirstPage: false,
    bufferPages: false,
    displayTitle: true,
    pdfVersion: '1.7' as const,
    pageLayout: reading ? 'singlePage' : boundLayout,
    info: { Title: project.name, Creator: '千代 · Chiyo Manga' },
  }
  const doc = new PDFDocument(pdfOptions)
  // PDFKit exposes the display-title preferences as a catalog reference.
  const catalog = doc as typeof doc & {
    _root: { data: { ViewerPreferences: { data: Record<string, unknown> } } }
  }
  Object.assign(catalog._root.data.ViewerPreferences.data, {
    Direction: binding.direction === 'rtl' ? 'R2L' : 'L2R',
    PrintScaling: 'None',
  })
  const temp = target + '.' + randomUUID() + '.tmp'
  const handle = await open(temp, 'wx')
  const finished = pipeline(doc, handle.createWriteStream())
  void finished.catch(() => {})
  try {
    for (const [i, page] of pages.entries()) {
      if (doc.destroyed) {
        throw new Error('输出已中断')
      }
      const bytes = await read(page, i)
      const proof = proofPages[i]
      const g = layouts[i]
      doc.addPage({ size: [pt(g.mediaW), pt(g.mediaH)], margin: 0 })
      if (reading) doc.outline.addItem(i + 1 + '　' + page.name)
      const box = (edge: number, w: number, h: number) => [edge, edge, edge + w, edge + h].map(pt)
      Object.assign(doc.page.dictionary.data, {
        TrimBox: box(g.trimX, g.trimW, g.trimH),
        BleedBox: box(g.bleedX, g.bleedW, g.bleedH),
        CropBox: box(0, g.mediaW, g.mediaH),
      })
      const profile = (await sharp(bytes).metadata()).icc
      if (
        profile &&
        profile.length >= 128 &&
        profile.toString('ascii', 16, 20) === (proof.gray ? 'GRAY' : 'RGB ')
      ) {
        const ref = doc.ref({
          N: proof.gray ? 1 : 3,
          Alternate: proof.gray ? 'DeviceGray' : 'DeviceRGB',
        })
        ref.end(profile)
        const page = doc.page as typeof doc.page & { colorSpaces: Record<string, unknown> }
        page.colorSpaces[proof.gray ? 'DefaultGray' : 'DefaultRGB'] = ['ICCBased', ref]
      }
      doc.save().rect(pt(g.bleedX), pt(g.bleedX), pt(g.bleedW), pt(g.bleedH)).clip()
      doc.image(bytes, pt(g.x), pt(g.y), { width: pt(g.imageW), height: pt(g.imageH) }).restore()
      if (settings.marks) {
        doc.save().lineWidth(0.25).addContent('0 G')
        for (const [x, y, x2, y2] of cropLines(g)) doc.moveTo(pt(x), pt(y)).lineTo(pt(x2), pt(y2))
        doc.stroke().restore()
      }
    }
    doc.end()
    await finished
    await rename(temp, target)
  } catch (e) {
    doc.destroy()
    await finished.catch(() => {})
    await rm(temp, { force: true })
    throw e
  }
}
