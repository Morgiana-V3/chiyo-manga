/** 生成试读页序、画格阅读范围和嵌入图片，写出独立可打开的离线书稿。 */
import { createHash, randomUUID } from 'node:crypto'
import { openSync, writeFileSync, renameSync, closeSync } from 'node:fs'

import { atomicFile } from '@/main/lib/atomic-file'
import { UserIssue } from '@/shared/outcome'
import { bookChapters, bookLayout, defaultBinding } from '@/shared/book/book-spreads'
import type { Page, Project } from '@/shared/model'
import { printProject, type ManuscriptExportSettings } from '@/shared/export/print-edition'
import { readingPanels } from '@/shared/panel/panel-order'
import { readerCrop, readerOutlines, siblingOutlines } from '@/shared/book/reader-frames'
import { storyboardTechniques } from '@/shared/library/storyboard-techniques'

import { encodeBookPage } from './book-export'

export type ReaderTemplate = {
  /** 打包试读文件的阅读器页面模板。 */
  html: string
  /** 离线阅读器内嵌的脚本源码。 */
  program: string
}
const panelManifest = ({
  page,
  project,
  isNotes,
}: {
  page: Page
  project: Project
  isNotes: boolean
}) => {
  const frames = readingPanels(page, (project.binding ?? defaultBinding).direction)
  const whole = [0, 0, page.width, page.height]
  if (!frames.length) return [{ crop: whole }]
  return frames.map((frame) => {
    const region = readerCrop(page, frame)
    const compact = ({ points, stroke }: ReturnType<typeof readerOutlines>[number]) => ({
      stroke,
      points: points.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10]),
    })
    const cuts = readerOutlines({ page, frame }).map(compact)
    const adjacent = siblingOutlines(page, frame, region)
    return {
      ...(adjacent.length ? { adjacent: adjacent.map(compact) } : {}),
      crop: [region.x, region.y, region.width, region.height],
      cuts,
      art: readerOutlines({ page, frame, isArtOnly: true }).length,
      ...(isNotes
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

// 只输出明确选中的可见页面，防止将原工程、素材名、台词原文、配方或编辑状态写入试读文件。
/**
 * 根据工程和阅读选项生成离线试读目录。
 * @example readingManifest(project, options)
 */
export const readingManifest = (project: Project, options: ManuscriptExportSettings) => {
  const layout = bookLayout(printProject({ project, isArtOnly: options.artOnly }))
  const selected = layout.pages.slice(options.first - 1, options.last)
  if (
    options.format !== 'html' ||
    options.first < 1 ||
    !selected.length ||
    selected.length !== options.last - options.first + 1
  ) {
    throw new UserIssue('试读范围超出书稿')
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
    if (items.length === 2) {
      for (const i of items) {
        pairs[i] = items
      }
    }
  }
  const isNotes = !options.artOnly && !!options.includeNotes
  // 原生跨页占用两个印刷页码，不能直接用画页索引作为页码。
  const pages = selected.map(({ page, start, end }, i) => ({
    number: start - offset,
    end: end - offset,
    width: page.width,
    height: page.height,
    pair: pairs[i],
    section: series.filter((chapter) => i >= chapter.start).length - 1,
    frames: panelManifest({ page, project, isNotes: isNotes }),
  }))
  return {
    title: options.name.trim() || project.name,
    direction: (project.binding ?? defaultBinding).direction,
    pages,
    series,
    includeArt: !options.artOnly && !!options.includeArt,
    notes: isNotes,
    artOnly: !!options.artOnly,
  }
}

/**
 * 渲染试读页面并将图像与阅读模板打包为离线文件。
 * @example await writeOfflineBook({ destination, project, options, render, template })
 */
export const writeOfflineBook = async ({
  destination,
  project,
  options,
  render,
  template,
}: {
  destination: string
  project: Project
  options: ManuscriptExportSettings
  render: (id: string, artOnly: boolean) => Promise<string | Buffer>
  template: ReaderTemplate
}) => {
  const manifest = readingManifest(project, options)
  const pages = bookLayout(project).pages.slice(options.first - 1, options.last)
  const client = template.program.replace(/\r\n?/g, '\n')
  const hash = createHash('sha256').update(client).digest('base64')
  const [before, after] = template.html.split('<!-- chiyo-edition -->')
  if (!before || !after || !before.includes('PROGRAM_HASH')) {
    throw new UserIssue('试读模板缺失')
  }
  const temp = destination + '.' + randomUUID() + '.tmp'
  const fd = openSync(temp, 'wx')
  try {
    try {
      writeFileSync(fd, before.replace('PROGRAM_HASH', hash))
      const details = JSON.stringify(manifest).replaceAll('<', '\\u003c')
      writeFileSync(fd, '<script id="sheets" type="application/json">' + details + '</script>\n')
      // 即使书稿很长，也只在内存中保留最多两页的编码结果。
      const image = (id: string, bytes: Buffer) => {
        writeFileSync(fd, '<script id="' + id + '" type="application/octet-stream">')
        writeFileSync(fd, bytes.toString('base64'))
        writeFileSync(fd, '</script>\n')
      }
      for (const [i, { page }] of pages.entries()) {
        const ink = await encodeBookPage({
          url: await render(page.id, !!options.artOnly),
          page,
          index: i,
          isGray: options.gray,
        })
        image('p' + i, ink)
        if (manifest.includeArt) {
          const bare = await encodeBookPage({
            url: await render(page.id, true),
            page,
            index: i,
            isGray: options.gray,
          })
          if (!bare.equals(ink)) {
            image('a' + i, bare)
          }
        }
      }
      writeFileSync(fd, '<script>' + client + '</script>' + after)
    } finally {
      closeSync(fd)
    }
    renameSync(temp, destination)
  } catch (error) {
    atomicFile.discardTemporary(temp)
    throw error
  }
}
