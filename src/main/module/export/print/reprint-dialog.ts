/** 选择上一版工程和定稿文件，核对再版范围和输出位置后生成新版。 */
import { app, dialog } from 'electron'

import { UserIssue } from '@/shared/outcome'
import { productionPath, type DesktopContext, readProjectArchive } from '@/main/module/project'
import { publicationService } from '@/main/module/export/book/published-book'

import { exportReprint } from './reprint'

/**
 * 注册基于旧版成稿更新整册的命令。
 * @example registerReprint(desktop)
 */
export const registerReprint = ({ window, store, registerRequest, renderPage }: DesktopContext) => {
  registerRequest('book:reprint', async (_e, id: string, revision: number) => {
    if (store.isBusy || store.isEditing) {
      throw new UserIssue('请先完成当前编辑操作', 'WORKSPACE_BUSY')
    }
    const current = store.project
    if (current.id !== id || current.revision !== revision) {
      throw new UserIssue('工程已有改动，请重新打开续版出稿', 'PROJECT_CHANGED')
    }
    store.isBusy = true
    store.notify()
    try {
      const pick = async (title: string, ext: string) => {
        const result = await dialog.showOpenDialog(window, {
          title,
          properties: ['openFile'],
          filters: [{ name: title, extensions: [ext] }],
        })
        return result.canceled ? undefined : result.filePaths[0]
      }
      const previousFile = await pick('选择上一次出版时保存的千代工程', 'chiyo')
      if (!previousFile) return null
      const previous = readProjectArchive(previousFile).project
      if (previous.id !== current.id) {
        throw new UserIssue('旧版与当前工程的作品标识不同')
      }
      const source = await pick('选择与旧工程配套的原色 CBZ', 'cbz')
      if (!source) return null
      const target = await dialog.showSaveDialog(window, {
        title: '保存续版漫画',
        defaultPath: productionPath({
          desktop: app.getPath('desktop'),
          title: current.name,
          file: current.name.replace(/[<>:"/\\|?*]/g, '_') + '-续版.cbz',
        }),
        filters: [{ name: '漫画书归档', extensions: ['cbz'] }],
      })
      if (target.canceled || !target.filePath) return null
      const file = target.filePath
      await publicationService.isDifferentFromSource(previousFile, file)
      if (store.filePath) {
        await publicationService.isDifferentFromSource(store.filePath, file)
      }
      const result = await exportReprint({
        previous,
        current,
        source,
        destination: file,
        render: (id) => renderPage({ pageId: id }),
      })
      store.log(
        '导出',
        `续版已导出，沿用 ${result.pages.filter((r) => r.result === 'retained').length} 页定稿`,
      )
      store.persist()
      return result
    } finally {
      store.isBusy = false
      store.notify()
    }
  })
}
