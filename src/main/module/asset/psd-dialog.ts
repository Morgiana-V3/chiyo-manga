/** 让作者选择分层文件，先返回图层预览，再按确认结果导入当前工程。 */
import { dialog } from 'electron'
import { basename } from 'node:path'

import { UserIssue } from '@/shared/outcome'
import type { DesktopContext } from '@/main/module/project'

import { psdService } from './psd-import'

/**
 * 注册 PSD 文件选择、结构预览和导入命令。
 * @example registerPsdImport(desktop)
 */
export const registerPsdImport = ({ window, store, registerRequest }: DesktopContext) => {
  let selection:
    | {
        projectId: string
        revision: number
        sourceName: string
        bytes: Buffer
        preview: ReturnType<typeof psdService.inspectPsd>
      }
    | undefined
  const ready = () => {
    if (store.isBusy || store.isEditing) {
      throw new UserIssue('请先完成当前编辑操作', 'WORKSPACE_BUSY')
    }
  }
  registerRequest('psd:preview', async () => {
    ready()
    const picked = await dialog.showOpenDialog(window, {
      title: '导入 PSD 画稿',
      properties: ['openFile'],
      filters: [{ name: 'Photoshop 画稿', extensions: ['psd'] }],
    })
    if (picked.canceled || !picked.filePaths[0]) {
      return null
    }
    ready()
    selection = undefined
    const { id: projectId, revision } = store.project
    const path = picked.filePaths[0]
    const bytes = await psdService.readPsdFile(path)
    const preview = psdService.inspectPsd(bytes, path)
    if (store.project.id !== projectId || store.project.revision !== revision) {
      throw new UserIssue('工程已修改，请重新选择 PSD', 'PROJECT_CHANGED')
    }
    selection = { projectId, revision, bytes, preview, sourceName: basename(path).slice(0, 200) }
    return preview
  })
  registerRequest('psd:import', async (_event, ticket: unknown, mode: unknown) => {
    ready()
    const current = selection
    if (
      !current ||
      current.preview.ticket !== ticket ||
      current.projectId !== store.project.id ||
      current.revision !== store.project.revision ||
      (mode !== 'layers' && mode !== 'merged')
    ) {
      throw new UserIssue('工程已修改，请重新选择 PSD', 'PROJECT_CHANGED')
    }
    store.isBusy = true
    store.notify()
    try {
      const { page, images } = await psdService.buildPsdPage(current.bytes, current.preview, mode)
      if (store.project.id !== current.projectId || store.project.revision !== current.revision) {
        throw new UserIssue('工程已修改，请重新选择 PSD', 'PROJECT_CHANGED')
      }
      store.importLayeredPage(page, images, current.sourceName)
      selection = undefined
    } finally {
      store.isBusy = false
      store.notify()
    }
    return store.state()
  })
}
