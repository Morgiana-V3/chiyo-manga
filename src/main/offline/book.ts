import { createHash, randomUUID } from 'node:crypto'
import { openSync, writeFileSync, renameSync, closeSync, unlinkSync } from 'node:fs'
import { bookChapters, bookLayout, defaultBinding } from '../../shared/book-spreads'
import { type Page, type Project } from '../../shared/model'
import { printProject, type ManuscriptExportSettings } from '../../shared/print-edition'
import { readingPanels } from '../../shared/panel-order'
import { readerCrop, readerOutlines, siblingOutlines } from '../../shared/reader-frames'
import { storyboardTechniques } from '../../shared/storyboard-techniques'
import { encodeBookPage } from '../book-export'

export interface ReaderTemplate {
  html: string
  program: string
}
function panelManifest(page: Page, project: Project, notes: boolean) {
  const frames = readingPanels(page, (project.binding ?? defaultBinding).direction)
  const whole = [0, 0, page.width, page.height]
  if (!frames.length) return [{ crop: whole }]
  return frames.map((frame) => {
    const region = readerCrop(page, frame)
    const compact = ({ points, stroke }: ReturnType<typeof readerOutlines>[number]) => ({
      stroke,
      points: points.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
    })
    const cuts = readerOutlines(page, frame).map(compact)
    const adjacent = siblingOutlines(page, frame, region)
    return {
      ...(adjacent.length ? { adjacent: adjacent.map(compact) } : {}),
      crop: [region.x, region.y, region.width, region.height],
      cuts,
      art: readerOutlines(page, frame, true).length,
      ...(notes
        ? {
            name: frame.name,
            note: frame.prompt,
            tools: frame.storyboardTechniques?.map(
              (tag) => storyboardTechniques.find((entry) => entry.id === tag.id)?.name ?? tag.title,
            ),
          }
        : {}),
    }
  })
}

// Only explicitly selected visible pages are printed. Never serialize the
// original document, asset names, speech text, board recipes or editor state.
export function readingManifest(project: Project, options: ManuscriptExportSettings) {
  const layout = bookLayout(printProject(project, options.artOnly))
  const selected = layout.pages.slice(options.first - 1, options.last)
  if (
    options.format !== 'html' ||
    options.first < 1 ||
    !selected.length ||
    selected.length !== options.last - options.first + 1
  ) {
    throw new Error('试读范围超出书稿')
  }
  const publishChapters = options.includeChapters && !options.artOnly
  const series = publishChapters ? bookChapters(selected, project.binding) : []
  const offset =
    series.length && bookChapters(layout.pages, project.binding)[0]?.kind === 'cover' ? 1 : 0
  const index = new Map(selected.map((leaf, i) => [leaf.page.id, i]))
  const pairs = selected.map((_, i) => [i])
  for (const group of layout.spreads) {
    const items = group.slots.flatMap((slot) => {
      const i = slot && index.get(slot.page.id)
      return typeof i === 'number' ? [i] : []
    })
    if (items.length === 2) for (const i of items) pairs[i] = items
  }
  const notes = !options.artOnly && !!options.includeNotes
  // Sheet indexes and printed folios differ when a native spread is present.
  const pages = selected.map(({ page, start, end }, i) => ({
    number: start - offset,
    end: end - offset,
    width: page.width,
    height: page.height,
    pair: pairs[i],
    section: series.filter((chapter) => i >= chapter.start).length - 1,
    frames: panelManifest(page, project, notes),
  }))
  return {
    title: options.name.trim() || project.name,
    direction: (project.binding ?? defaultBinding).direction,
    pages,
    series,
    includeArt: !options.artOnly && !!options.includeArt,
    notes,
    artOnly: !!options.artOnly,
  }
}

export async function writeOfflineBook(
  destination: string,
  project: Project,
  options: ManuscriptExportSettings,
  render: (id: string, artOnly: boolean) => Promise<string | Buffer>,
  template: ReaderTemplate,
) {
  const manifest = readingManifest(project, options)
  const pages = bookLayout(project).pages.slice(options.first - 1, options.last)
  const client = template.program.replace(/\r\n?/g, '\n')
  const hash = createHash('sha256').update(client).digest('base64')
  const [before, after] = template.html.split('<!-- chiyo-edition -->')
  if (!before || !after || !before.includes('PROGRAM_HASH')) throw new Error('试读模板缺失')
  const temp = destination + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx')
  try {
    try {
      writeFileSync(fd, before.replace('PROGRAM_HASH', hash))
      const details = JSON.stringify(manifest).replaceAll('<', '\\u003c')
      writeFileSync(fd, '<script id="sheets" type="application/json">' + details + '</script>\n')
      // Keep at most two encoded pages in memory, even on a long manuscript.
      const image = (id: string, bytes: Buffer) => {
        writeFileSync(fd, '<script id="' + id + '" type="application/octet-stream">')
        writeFileSync(fd, bytes.toString('base64'))
        writeFileSync(fd, '</script>\n')
      }
      for (const [i, { page }] of pages.entries()) {
        const ink = await encodeBookPage(
          await render(page.id, !!options.artOnly),
          page,
          i,
          options.gray,
        )
        image('p' + i, ink)
        if (manifest.includeArt) {
          const bare = await encodeBookPage(await render(page.id, true), page, i, options.gray)
          if (!bare.equals(ink)) image('a' + i, bare)
        }
      }
      writeFileSync(fd, '<script>' + client + '</script>' + after)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, destination)
  } catch (error) {
    unlinkSync(temp)
    throw error
  }
}
