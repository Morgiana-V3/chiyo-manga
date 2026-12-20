/** 接受桌面导出请求，校验目标与版本，交给对应的图片或书稿编码器。 */
import { basename } from 'node:path'
import { app, dialog } from 'electron'
import sharp from 'sharp'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { adoptedPages } from '@/shared/model'
import { atomicFile } from '@/main/lib/atomic-file'
import { productionPath, type DesktopContext } from '@/main/module/project'
import { renderRegionMask } from '@/main/module/asset'

import { publicationService } from './published-book'
import { encodeBookPage, bookExportService } from './book-export'

const pngInput = z
  .string()
  .max(100 * 1024 * 1024)
  .regex(/^data:image\/png;base64,/)

/**
 * 注册画布、选区、单页和整册导出命令，保存对话框取消时返回 null。
 * @example registerExportDialog(desktop)
 */
const registerExportDialog = ({ window, store, registerRequest, renderPage }: DesktopContext) => {
  registerRequest('panel:export-png', async (_event, dataUrl, defaultName) => {
    const data = pngInput.parse(dataUrl)
    const name = basename(z.string().max(240).optional().parse(defaultName) || '画布').replace(
      /[<>:"/\\|?*]/g,
      '_',
    )
    const result = await dialog.showSaveDialog(window, {
      title: '导出 PNG',
      defaultPath: productionPath({
        desktop: app.getPath('desktop'),
        title: store.project.name,
        file: name.replace(/\.png$/i, '') + '.png',
        section: '素材',
      }),
      filters: [{ name: 'PNG', extensions: ['png'] }],
    })
    if (!result.filePath) return null
    const png = await sharp(Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'))
      .png()
      .toBuffer()
    atomicFile.replace(result.filePath, png)
    return result.filePath
  })
  registerRequest('region:export', async (_event, layerId, regionId) => {
    if (store.isBusy) {
      throw new UserIssue('当前操作尚未结束', 'WORKSPACE_BUSY')
    }
    z.string().uuid().parse(layerId)
    z.string().uuid().parse(regionId)
    const layer = store.project.pages
      .flatMap((page) => page.layers)
      .find((entry) => entry.id === layerId)
    const region = layer?.regions?.find((entry) => entry.id === regionId)
    const asset = store.project.assets.find((entry) => entry.id === layer?.assetId)
    if (!region || !asset) {
      throw new UserIssue('画稿选区不存在')
    }
    store.isBusy = true
    store.notify()
    try {
      const result = await dialog.showSaveDialog(window, {
        title: '导出原图尺寸蒙版',
        defaultPath: productionPath({
          desktop: app.getPath('desktop'),
          title: store.project.name,
          file: `${region.name.replace(/[<>:"/\\|?*]/g, '_')}-mask.png`,
          section: '素材',
        }),
        filters: [{ name: 'PNG 蒙版', extensions: ['png'] }],
      })
      if (result.canceled || !result.filePath) return null
      atomicFile.replace(result.filePath, await renderRegionMask(region, asset.width, asset.height))
      return result.filePath
    } finally {
      store.isBusy = false
      store.notify()
    }
  })
  registerRequest('book:export', async (_event, options) => {
    if (store.isBusy || store.isEditing) {
      throw new UserIssue('请先完成当前编辑操作', 'WORKSPACE_BUSY')
    }
    const edition = z
      .object({
        projectId: z.string().uuid(),
        revision: z.number().int().nonnegative(),
        pageId: z.string().uuid().optional(),
        fromBook: z.boolean().optional(),
      })
      .optional()
      .parse(options)
    const project = store.project
    if (edition && (project.id !== edition.projectId || project.revision !== edition.revision)) {
      throw new UserIssue('作品有改动，请重新查看灰度校样', 'PROJECT_CHANGED')
    }
    const page = edition?.pageId ? project.pages.find((p) => p.id === edition.pageId) : undefined
    if (edition?.pageId && !page) {
      throw new UserIssue('校样页不存在')
    }
    const pages = adoptedPages(project)
    store.isBusy = true
    store.notify()
    try {
      let source: string | undefined
      if (edition?.fromBook) {
        if (page) {
          throw new UserIssue('已出稿转换需要整册')
        }
        const pick = await dialog.showOpenDialog(window, {
          title: '选择作为灰度来源的原色千代 CBZ',
          properties: ['openFile'],
          filters: [{ name: '原色千代 CBZ', extensions: ['cbz'] }],
        })
        if (pick.canceled || !pick.filePaths[0]) return null
        source = pick.filePaths[0]
      }
      const title = page ? '导出单页灰度 PNG' : '导出整册漫画'
      const name = (source ? basename(source, '.cbz') : (page?.name ?? project.name)).replace(
        /[<>:"/\\|?*]/g,
        '_',
      )
      const result = await dialog.showSaveDialog(window, {
        title,
        defaultPath: productionPath({
          desktop: app.getPath('desktop'),
          title: project.name,
          file: name + (edition ? '-灰度' : '') + (page ? '.png' : '.cbz'),
          section: page ? '漫画原页' : undefined,
        }),
        filters: page
          ? [{ name: '灰度 PNG', extensions: ['png'] }]
          : [{ name: '漫画书归档', extensions: ['cbz'] }],
      })
      if (result.canceled || !result.filePath) return null
      const render = (id: string): Promise<string> => renderPage({ pageId: id })
      if (page) {
        atomicFile.replace(
          result.filePath,
          await encodeBookPage({
            url: await render(page.id),
            page,
            index: project.pages.indexOf(page),
            isGray: true,
          }),
        )
      } else if (source) {
        await publicationService.convertPublishedBook(source, result.filePath, pages)
      } else {
        await bookExportService.exportBook({
          destination: result.filePath,
          pages,
          renderPage: render,
          isGray: !!edition,
        })
      }
      store.log('导出', page ? `已导出灰度页：${page.name}` : `整册已导出，共 ${pages.length} 页`)
      store.persist()
      return result.filePath
    } finally {
      store.isBusy = false
      store.notify()
    }
  })
  registerRequest('page:export', async (_event, dataUrl) => {
    if (store.isBusy) {
      throw new UserIssue('当前操作尚未结束', 'WORKSPACE_BUSY')
    }
    store.isBusy = true
    store.notify()
    try {
      const data = pngInput.parse(dataUrl)
      const result = await dialog.showSaveDialog(window, {
        title: '导出漫画页',
        defaultPath: productionPath({
          desktop: app.getPath('desktop'),
          title: store.project.name,
          file: store.project.name + '.png',
          section: '素材',
        }),
        filters: [{ name: 'PNG 图片', extensions: ['png'] }],
      })
      if (result.canceled || !result.filePath) {
        return null
      }
      const page = store.project.pages.find((entry) => entry.id === store.project.activePageId)!
      atomicFile.replace(
        result.filePath,
        await sharp(Buffer.from(data.split(',')[1], 'base64'))
          .withMetadata({ density: page.dpi })
          .png()
          .toBuffer(),
      )
      store.log('导出', `已导出 ${result.filePath}`)
      store.persist()
      return result.filePath
    } finally {
      store.isBusy = false
      store.notify()
    }
  })
}

export { registerExportDialog }
