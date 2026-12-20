/** 对照定稿和当前书稿，校验并复用未改页的原图，重新编码有变化的页面。 */
import sharp from 'sharp'

import { UserIssue } from '@/shared/outcome'
import { adoptedPages, type Page, type Project, type ReprintPage } from '@/shared/model'
import { encodeBookPage, bookExportService } from '@/main/module/export/book/book-export'
import { publicationService } from '@/main/module/export/book/published-book'

const printInputs = (page: Page, project: Project) => {
  const ids = new Set(
    page.layers
      .flatMap((l) => [l.assetId, l.screenPhoto?.assetId, l.sceneCamera?.assetId])
      .filter(Boolean),
  )
  const sources = project.assets
    .filter((a) => ids.has(a.id))
    .map((a) => [a.id, a.sha256, a.width, a.height])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])))
  return JSON.stringify([
    page.width,
    page.height,
    page.dpi,
    page.printRenderer,
    page.layers.map((layer) => ({ ...layer, referenceIds: undefined })),
    sources,
  ])
}

const comparePublished = async ({
  original,
  current,
  page,
  number,
}: {
  original: Buffer
  current: Buffer
  page: Page
  number: number
}) => {
  if (original.equals(current)) return 0
  const old = sharp(original)
  const meta = await old.metadata()
  if (
    meta.format !== 'png' ||
    meta.width !== page.width ||
    meta.height !== page.height ||
    meta.density !== page.dpi ||
    meta.space !== 'srgb' ||
    meta.depth !== 'uchar' ||
    (meta.pages ?? 1) !== 1
  ) {
    throw new UserIssue(`旧版第 ${number} 页的原色格式、尺寸或分辨率与工程不一致`)
  }
  const pixels = (image: ReturnType<typeof sharp>) =>
    image.toColourspace('srgb').ensureAlpha().raw().toBuffer()
  const [a, b] = await Promise.all([pixels(old), pixels(sharp(current))])
  const isLegacy =
    !page.printRenderer && !page.layers.some((l) => l.screenPhoto || l.sceneCamera || l.surfaceText)
  let changed = 0
  for (let i = 0; i < a.length; i += 4) {
    const delta = Math.max(
      Math.abs(a[i] - b[i]),
      Math.abs(a[i + 1] - b[i + 1]),
      Math.abs(a[i + 2] - b[i + 2]),
    )
    if (a[i + 3] !== b[i + 3] || delta > (isLegacy ? 1 : 0)) {
      throw new UserIssue(`旧版第 ${number} 页与当前画面不符，请核对旧工程和原色 CBZ 是否配套`)
    }
    if (delta) {
      changed++
    }
  }
  return changed
}

/**
 * 对比两版工程的印刷内容，复用未改页并重新渲染有变化的页面。
 * @example await exportReprint({ previous, current, source, destination, render })
 */
export const exportReprint = async ({
  previous,
  current,
  source,
  destination,
  render,
}: {
  previous: Project
  current: Project
  source: string
  destination: string
  render: (id: string) => Promise<string>
}) => {
  if (previous.id !== current.id) {
    throw new UserIssue('旧版与当前工程的作品标识不同')
  }
  await publicationService.isDifferentFromSource(source, destination)
  const oldPages = adoptedPages(previous)
  const published = await publicationService.getPublishedPages(source, oldPages)
  const byId = new Map(oldPages.map((page, index) => [page.id, { page, index }]))
  const records: ReprintPage[] = []
  await bookExportService.writeBook(destination, current.pages, async (page, index) => {
    const old = byId.get(page.id)
    const fresh = await encodeBookPage({ url: await render(page.id), page, index, isGray: false })
    const entry: ReprintPage = {
      number: index + 1,
      name: page.name,
      previous: old ? old.index + 1 : undefined,
      result: old ? 'changed' : 'new',
      differingPixels: 0,
    }
    records.push(entry)
    if (!old || printInputs(old.page, previous) !== printInputs(page, current)) return fresh
    const original = await published(old.page.id)
    entry.differingPixels = await comparePublished({
      original,
      current: fresh,
      page,
      number: old.index + 1,
    })
    entry.result = 'retained'
    return original
  })
  return { file: destination, pages: records }
}
