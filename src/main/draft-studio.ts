import { ipcMain, dialog, type BrowserWindow } from 'electron'
import { readFile, writeFile, rename, unlink, stat } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { zipSync, strToU8, strFromU8, unzipSync } from 'fflate'
import { z } from 'zod'
import { isDeepStrictEqual } from 'node:util'
import { panelEditSchema } from '../shared/draft-schema'
import type { ProjectStore } from './project-store'
import { preparePanel, cropEdited, openAIEdit } from './panel-edit'

export function registerDraftStudio(win: () => BrowserWindow, store: ProjectStore) {
  let key = process.env.OPENAI_API_KEY?.trim() ?? ''
  ipcMain.handle('studio:key', (_e, value?: string) => {
    if (value !== undefined) key = z.string().max(2048).parse(value).trim()
    return !!key
  })
  const pick = async (title: string, extensions: string[]) => {
    const chosen = await dialog.showOpenDialog(win(), {
      title,
      properties: ['openFile'],
      filters: [{ name: title, extensions }],
    })
    return chosen.canceled ? undefined : chosen.filePaths[0]
  }
  async function exclusive<T>(task: () => Promise<T>) {
    if (store.busy) throw new Error('请等待当前操作完成')
    store.busy = true
    store.notify()
    try {
      return await task()
    } finally {
      store.busy = false
      store.notify()
    }
  }
  ipcMain.handle('studio:import-draft', () =>
    exclusive(async () => {
      const f = await pick('导入待审整页底稿', ['png', 'jpg', 'jpeg', 'webp'])
      return f
        ? store.importImage(f, 'artwork', { libraryRole: 'work', provenance: '作者导入整页草稿' })
        : null
    }),
  )
  ipcMain.handle('studio:edit', (_e, raw, revision, requestedMode) =>
    exclusive(async () => {
      const mode = z.enum(['api', 'export', 'import']).parse(requestedMode)
      const request = panelEditSchema.parse(raw)
      if (revision !== store.project.revision) throw new Error('工程已变化，请重新选择画格')
      if (mode === 'api' && !key) throw new Error('请先设置本次会话的 OpenAI API Key')
      const prepared = await preparePanel(
        store.project,
        request,
        (id) => store.assetPath(id),
        async () => {
          const url = await win().webContents.executeJavaScript(
            `window.chiyoRenderPage(${JSON.stringify(request.pageId)},${JSON.stringify(request.panelId)},"edit-ink")`,
          )
          const prefix = 'data:image/png;base64,'
          if (typeof url !== 'string' || !url.startsWith(prefix))
            throw new Error('本格墨稿渲染失败')
          return Buffer.from(url.slice(prefix.length), 'base64')
        },
      )
      if (mode === 'export') {
        const dest = await dialog.showSaveDialog(win(), {
          title: '保存 GPT 单格编辑包',
          defaultPath: 'GPT-' + prepared.manifest.panel.replace(/[<>:"/\\|?*]/g, '_') + '.zip',
          filters: [{ name: '单格编辑包', extensions: ['zip'] }],
        })
        if (dest.canceled || !dest.filePath) return null
        const files: Record<string, Uint8Array> = {
          'task.json': strToU8(JSON.stringify(prepared.manifest, null, 2)),
          'prompt.txt': strToU8(prepared.prompt),
        }
        for (const p of prepared.pictures) files[p.name] = p.data
        const tmp = dest.filePath + '.' + randomUUID() + '.tmp'
        try {
          await writeFile(tmp, zipSync(files, { level: 0 }), { flag: 'wx' })
          await rename(tmp, dest.filePath)
        } finally {
          await unlink(tmp).catch(() => {})
        }
        return { file: dest.filePath }
      }
      let result: Buffer
      if (mode === 'import') {
        const task = await pick('选择该画格导出的编辑包', ['zip'])
        if (!task) return null
        if ((await stat(task)).size > 512 * 1024 * 1024) throw new Error('编辑包过大')
        const contents = unzipSync(await readFile(task), {
          filter: (e) => e.name === 'task.json' && e.originalSize < 512 * 1024,
        })
        const received = contents['task.json'] && JSON.parse(strFromU8(contents['task.json']))
        if (received && typeof received === 'object') {
          received.page = prepared.manifest.page
          received.panel = prepared.manifest.panel
        }
        if (!isDeepStrictEqual(received, JSON.parse(JSON.stringify(prepared.manifest))))
          throw new Error('编辑包与本格底稿、参考图或修改要求不一致')
        const f = await pick('选择 GPT 单格返图', ['png', 'webp', 'jpg', 'jpeg'])
        if (!f) return null
        if ((await stat(f)).size > 50 * 1024 * 1024) throw new Error('返图文件过大')
        result = await readFile(f)
      } else result = await openAIEdit(key, prepared)
      const png = await cropEdited(result, prepared.output)
      const asset = await store.importImage(png, 'artwork', {
        name: prepared.manifest.panel + ' · 替换候选',
        libraryRole: 'work',
        panelEdit: request,
        provenance: mode === 'api' ? 'OpenAI Images Edits / gpt-image-2' : '作者回传单格编辑包结果',
      })
      return { assetId: asset.id }
    }),
  )
}
