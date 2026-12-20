/** 从当前构图渲染画稿或裁取局部样本。校验来源画页、画格、版本和取样区域。 */

import { z } from 'zod'
import sharp from 'sharp'
import { createHash } from 'node:crypto'

import { UserIssue } from '@/shared/outcome'
import { sampleRequestSchema, fitsImage } from '@/shared/model'
import { artworkLayers, isLayerVisible } from '@/shared/layer/layers'
import type { DesktopContext } from '@/main/module/project'

/**
 * 注册将构图渲染为图片素材的命令。
 * @example registerCompositionCapture(desktop)
 */
const registerCompositionCapture = ({ registerRequest, store, renderPng }: DesktopContext) => {
  registerRequest(
    'composition:capture',
    async (_event, pageId, revision, panelId, mode, rawSample) => {
      const view = z
        .enum(['visible', 'draft', 'sample-art', 'sample-final'])
        .default('visible')
        .parse(mode)
      const sample = sampleRequestSchema.optional().parse(rawSample)
      if (!!sample !== (view === 'sample-art' || view === 'sample-final')) {
        throw new UserIssue('取样方式与区域不匹配')
      }
      if (store.isBusy || (!sample && store.isEditing)) {
        throw new UserIssue('请先完成当前编辑操作', 'WORKSPACE_BUSY')
      }
      const page = store.project.pages.find((p) => p.id === pageId)
      if (!page || page.id !== store.project.activePageId || revision !== store.project.revision) {
        throw new UserIssue('工程已变化，请重新取景', 'PROJECT_CHANGED')
      }
      const panel = page.layers.find((layer) => layer.kind === 'panel' && layer.id === panelId)
      if (panelId !== undefined && !panel) {
        throw new UserIssue('未找到所选格框')
      }
      if (
        view === 'draft' &&
        !artworkLayers(page.layers, view).some(
          (l) => l.kind !== 'group' && isLayerVisible(page.layers, l),
        )
      ) {
        throw new UserIssue('请先将草稿图层或文件夹设为可见')
      }
      store.isBusy = true
      store.notify()
      try {
        const png = await renderPng({ pageId: page.id, panelId: panel?.id, view })
        if (sample && (view === 'sample-art' || view === 'sample-final')) {
          if (!panel) {
            throw new UserIssue('请选择来源画格')
          }
          const sourceWidth = Math.round(panel.width)
          const sourceHeight = Math.round(panel.height)
          if (!fitsImage(sample.rect, { width: sourceWidth, height: sourceHeight })) {
            throw new UserIssue('取样区域超出原格')
          }
          if (createHash('sha256').update(png).digest('hex') !== sample.previewHash) {
            throw new UserIssue('取样预览已变化，请重新打开', 'PROJECT_CHANGED')
          }
          const cropped = await sharp(png).extract(sample.rect).png().toBuffer()
          const pixels = await sharp(cropped).toColourspace('srgb').ensureAlpha().raw().toBuffer()
          return await store.importImage(cropped, sample.kind, {
            name: sample.name,
            provenance: '成稿取样 · ' + page.name + ' · ' + panel.name,
            panelSample: {
              pageId: page.id,
              panelId: panel.id,
              pageName: page.name,
              panelName: panel.name,
              sourceWidth,
              sourceHeight,
              rect: sample.rect,
              view,
              pixelHash: createHash('sha256').update(pixels).digest('hex'),
            },
          })
        }
        return await store.importImage(png, 'artwork', {
          libraryRole: 'work',
          name: ((panel?.name ?? page.name) + ' · 构图草稿').slice(0, 200),
          provenance: `千代可见画面 · ${page.name} · v${revision}`,
        })
      } finally {
        store.isBusy = false
        store.notify()
      }
    },
  )
}
export { registerCompositionCapture }
