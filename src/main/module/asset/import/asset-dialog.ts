/** 处理素材库、画布图片、底稿和字体导入，在选择文件后核对当前工程。 */

import { dialog } from 'electron'
import { isAbsolute, join } from 'node:path'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { techniqueArt } from '@/shared/library/technique-art'
import { guideById, guideFile } from '@/shared/library/comic-guides'
import { techniqueById } from '@/shared/library/storyboard-techniques'
import { boardCoordinate } from '@/shared/board/element'
import { isReference } from '@/shared/script/draft-studio'
import { assetKinds } from '@/shared/model'
import type { DesktopContext } from '@/main/module/project'
import { chooseImage } from '@/main/lib/image-picker'
import { foregroundService, measureFigure } from '@/main/module/asset/image/foreground'

const uuid = z.string().uuid()

/**
 * 注册素材导入和参考资料选取命令，将结果交给工程存储。
 * @example registerAssetDialog(desktop)
 */
const registerAssetDialog = ({
  registerRequest,
  window,
  store,
  referenceDirectory,
}: DesktopContext) => {
  registerRequest('assets:prune-unused', () => store.pruneUnusedWorkAssets({ isUndoable: true }))
  registerRequest('board:fill-image', async (_event, rawId, rawBoardId, rawPath) => {
    const id = uuid.parse(rawId)
    const boardId = uuid.optional().parse(rawBoardId)
    if (rawPath !== undefined) {
      const path = z.string().max(32767).refine(isAbsolute).parse(rawPath)
      return store.fillBoardImageFile({ itemId: id, path, boardId })
    }
    const session = store.projectSession
    const result = await dialog.showOpenDialog(window, {
      title: '上传图片',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (result.canceled || !result.filePaths.length) {
      return store.state()
    }
    return store.fillBoardImageFile({ itemId: id, path: result.filePaths[0], boardId, session })
  })
  registerRequest('board:import-image', async (_event, rawX, rawY, rawBoardId) => {
    const x = boardCoordinate.parse(rawX)
    const y = boardCoordinate.parse(rawY)
    const boardId = uuid.optional().parse(rawBoardId)
    const session = store.projectSession
    const result = await dialog.showOpenDialog(window, {
      title: '导入画布图片',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    })
    if (result.canceled) return store.state()
    return store.importBoardImages({ paths: result.filePaths, x, y, session, boardId })
  })
  registerRequest('board:import-technique', (_event, projectId, techniqueId, x, y, boardId) => {
    if (uuid.parse(projectId) !== store.project.id) {
      throw new UserIssue('当前工程已切换，请重新拖入', 'PROJECT_CHANGED')
    }
    const id = z.string().max(80).parse(techniqueId)
    const guide = guideById.get(id)
    const technique = techniqueById.get(id)
    const art = technique && techniqueArt[technique.id]
    const sources = guide
      ? (['before', 'after'] as const).map((stage) => ({
          path: join(referenceDirectory, guideFile(guide, stage)),
          name: guide.name + (stage === 'before' ? ' · 修改前' : ' · 修改后'),
          provenance: '漫画资料库 · ' + guide.group + ' · ' + guide.name,
        }))
      : []
    if (technique && art) {
      sources.push({
        path: join(referenceDirectory, art.file),
        name: technique.name,
        provenance: '分镜资料库 · ' + technique.name,
      })
    }
    if (!sources.length) {
      throw new UserIssue('这项资料尚无可导入的示例图')
    }
    return store.importBoardImages({
      paths: sources,
      x: boardCoordinate.parse(x),
      y: boardCoordinate.parse(y),
      session: store.projectSession,
      boardId: uuid.optional().parse(boardId),
    })
  })
  registerRequest('board:import-files', (_event, paths, x, y, boardId) =>
    store.importBoardImages({
      paths: z.array(z.string().max(32767).refine(isAbsolute)).max(300).parse(paths),
      x: boardCoordinate.parse(x),
      y: boardCoordinate.parse(y),
      session: store.projectSession,
      boardId: uuid.optional().parse(boardId),
    }),
  )
  registerRequest('page:import-draft', async () => {
    const session = store.projectSession
    const pageId = store.project.activePageId
    const path = await chooseImage(window, '导入并锚定整页底稿')
    if (!path) return { ...store.state(), draftImported: false }
    return { ...(await store.importDraftPage(path, pageId, session)), draftImported: true }
  })
  registerRequest('fonts:import', async (_event, pageId, layerId, revision) => {
    const session = store.projectSession
    const choice = await dialog.showOpenDialog(window, {
      properties: ['openFile'],
      filters: [{ name: '漫画字体', extensions: ['ttf', 'otf', 'woff2'] }],
    })
    if (choice.canceled) return store.state()
    if (store.projectSession !== session) {
      throw new UserIssue('工程已切换', 'PROJECT_CHANGED')
    }
    return store.importFont({
      path: choice.filePaths[0],
      pageId: uuid.parse(pageId),
      layerId: uuid.parse(layerId),
      revision: z.number().int().parse(revision),
    })
  })
  const foreground = foregroundService(store)
  registerRequest('assets:measure-figure', (_event, id) => measureFigure(store, uuid.parse(id)))
  registerRequest('assets:foreground', (_event, recipe, revision, save, target) =>
    foreground({
      input: recipe,
      revision: z.number().int().parse(revision),
      isSaving: z.boolean().parse(save),
      target: z
        .object({ pageId: uuid, layerId: uuid, partial: z.boolean().optional() })
        .optional()
        .parse(target),
    }),
  )
  registerRequest('assets:import', async (_event, kind, familyId, role, rawOrigin) => {
    const originBoardId = z
      .union([z.literal('default'), uuid])
      .optional()
      .parse(rawOrigin)
    if (
      originBoardId &&
      originBoardId !== 'default' &&
      !store.project.boards?.some((board) => board.id === originBoardId)
    ) {
      throw new UserIssue('画布不存在')
    }
    const parsed = z.enum(assetKinds).parse(kind)
    const family = z.string().uuid().optional().parse(familyId)
    const requestedRole = z.enum(['reference', 'work']).optional().parse(role) ?? 'reference'
    const previous =
      family &&
      (store.project.assets.find((a) => a.id === family) ??
        store.project.assets.find((a) => a.familyId === family))
    let libraryRole = requestedRole
    if (previous) {
      libraryRole = isReference(store.project, previous) ? 'reference' : 'work'
    }
    if (store.isBusy) {
      throw new UserIssue('正在执行方案，请稍候', 'WORKSPACE_BUSY')
    }
    let importSummary
    store.isBusy = true
    store.notify()
    try {
      const result = await dialog.showOpenDialog(window, {
        title: libraryRole === 'work' ? '导入已有画稿' : '导入参考素材',
        filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        properties: ['openFile', 'multiSelections'],
      })
      if (!result.canceled) {
        importSummary = await store.importLibraryImages({
          paths: result.filePaths,
          kind: parsed,
          options: { familyId: family, libraryRole, originBoardId },
        })
      }
    } finally {
      store.isBusy = false
      store.notify()
    }
    return { ...store.state(), importSummary }
  })
}
export { registerAssetDialog }
