/** 注册批注、修稿与两种生图任务。窗口重载时撤销未完成的修稿预览。 */

import { app, dialog } from 'electron'
import { z } from 'zod'

import { productionPath, type DesktopContext } from '@/main/module/project'
import { mainFetch } from '@/main/lib/http'
import { chooseImage } from '@/main/lib/image-picker'

import { AnnotationQueue } from './annotation-queue'
import { GptImageQueue } from './gpt-image'
import { InkRepairSession } from './ink-repair'
import { NaiV5Queue } from './nai-v5'

const uuid = z.string().uuid()

/**
 * 注册图片生成、批注修稿和预览相关的桌面命令。
 * @example registerImageTasks(desktop)
 */
const registerImageTasks = ({ registerRequest, window, store, renderPng }: DesktopContext) => {
  const queue = new AnnotationQueue(store, {
    fetchImpl: mainFetch,
    renderPanelInk: (pageId, panelId) =>
      renderPng({ pageId: uuid.parse(pageId), panelId: uuid.parse(panelId), view: 'edit-ink' }),
    chooseExportPath: async (defaultPath) => {
      const result = await dialog.showSaveDialog(window, {
        title: '导出批注编辑包',
        defaultPath: productionPath({
          desktop: app.getPath('desktop'),
          title: store.project.name,
          file: defaultPath,
          section: '素材',
        }),
        filters: [{ name: '编辑包', extensions: ['zip'] }],
      })
      return result.filePath ?? null
    },
    chooseResultPath: () => chooseImage(window, '导入批注返图'),
  })
  const naiQueue = new NaiV5Queue(store)
  const gptQueue = new GptImageQueue(store)
  const repairs = new InkRepairSession(store)
  registerRequest('ink:repair-preview', (_event, request) => repairs.preview(request))
  registerRequest('ink:repair-apply', (_event, id) => repairs.apply(uuid.parse(id)))
  registerRequest('ink:repair-cancel', (_event, id) => repairs.cancel(uuid.parse(id)))
  gptQueue.recover()
  registerRequest('board:run-gpt-image', (_event, id) => gptQueue.runCard(uuid.parse(id)))
  registerRequest('board:cancel-gpt-image', (_event, id) =>
    gptQueue.cancel(uuid.optional().parse(id)),
  )
  naiQueue.recover()
  registerRequest('board:run-nai-v5', (_event, id) => naiQueue.runCard(uuid.parse(id)))
  registerRequest('board:cancel-nai-v5', (_event, id) => naiQueue.cancel(uuid.optional().parse(id)))
  registerRequest('annotation:enqueue', (_event, pageId, ids) =>
    queue.enqueue(uuid.parse(pageId), z.array(uuid).min(1).max(200).parse(ids)),
  )
  registerRequest('annotation:cancel', (_event, id, pageId) =>
    queue.cancel(uuid.optional().parse(id), uuid.optional().parse(pageId)),
  )
  registerRequest('annotation:export-pack', (_event, pageId, id) =>
    queue.exportPack(uuid.parse(pageId), uuid.parse(id)),
  )
  registerRequest('annotation:import-result', (_event, pageId, id) =>
    queue.importResult(uuid.parse(pageId), uuid.parse(id)),
  )
  window.webContents.on('did-start-loading', () => repairs.cancel())
  window.on('closed', () => repairs.cancel())
  return { recoverAnnotations: () => queue.recover() }
}
export { registerImageTasks }
