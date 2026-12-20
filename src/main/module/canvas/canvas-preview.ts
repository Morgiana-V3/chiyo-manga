/** 按查询目标提取素材、画稿或镜头预览，转换为助手可读取的图像内容。 */
import sharp from 'sharp'

import {
  cameraScene,
  outputAsset,
  isGenerationCard,
  type BoardElement as CanvasItem,
} from '@/shared/board/element'
import type { Project } from '@/shared/model'
import type { ProjectStore } from '@/main/module/project'

import { cameraPng } from './scene-inspection'

export type ImagePart = {
  /** 模型消息中的图片片段标记。 */
  type: 'image_url'
  /** 视觉请求所用的地址与细节选项。 */
  image_url: {
    /** 图片地址，也可使用内嵌图像数据。 */
    url: string
    /** 低分辨率或由服务自动选择细节。 */
    detail: 'low' | 'auto'
  }
}

/**
 * 将镜头预览编码为可随视觉请求发送的低精度图片消息。
 * @example await shotImage(scene)
 */
export const shotImage = async (scene: ReturnType<typeof cameraScene>): Promise<ImagePart> => {
  const { data } = await cameraPng({ scene, edge: 512 })
  return { type: 'image_url', image_url: { url: 'data:image/png;base64,' + data, detail: 'low' } }
}

/**
 * 按节点类型渲染预览，无独立画面的节点返回 undefined。
 * @example await renderPreview({ item, store, project, renderPage })
 */
export const renderPreview = async ({
  item,
  store,
  project,
  renderPage,
}: {
  item: CanvasItem
  store: ProjectStore
  project: Project
  renderPage?: (pageId: string) => Promise<string>
}): Promise<ImagePart | undefined> => {
  if (item.kind === 'camera') return shotImage(cameraScene(project, item))
  if (item.kind === 'portal' || item.kind === 'blocking' || item.kind === 'review') return
  if (item.kind === 'text') {
    return undefined
  }
  let image: ReturnType<typeof sharp>
  if (item.kind === 'image') {
    if (!item.assetId) {
      return undefined
    }
    image = sharp(store.assetPath(item.assetId))
    const asset = project.assets.find((asset) => asset.id === item.assetId)
    const crop = asset?.referenceViews?.find((view) => view.id === item.viewId)
    if (crop) {
      const { left, top, width, height } = crop
      image.extract({ left, top, width, height })
    }
  } else if (isGenerationCard(item)) {
    const assetId = outputAsset(item)
    if (!assetId) return undefined
    image = sharp(store.assetPath(assetId))
  } else {
    if (!renderPage) {
      return undefined
    }
    const data = await renderPage(item.pageId)
    const prefix = 'data:image/png;base64,'
    if (!data.startsWith(prefix) || data.length > 100 * 1024 * 1024) {
      return undefined
    }
    image = sharp(Buffer.from(data.slice(prefix.length), 'base64'))
  }
  const preview = await image
    .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#fff' })
    .jpeg({ quality: 75 })
    .toBuffer()
  return {
    type: 'image_url',
    image_url: { url: 'data:image/jpeg;base64,' + preview.toString('base64'), detail: 'low' },
  }
}
