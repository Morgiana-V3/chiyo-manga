/** 估算立绘有效范围，从原稿中提取前景并在工程里建立对应素材。 */
import sharp from 'sharp'

import { mediaLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { isLayerLocked } from '@/shared/layer/layers'
import { measureStandingInk } from '@/shared/asset/standing-figure'
import { layerPaperPoint } from '@/shared/panel/panel-geometry'
import { matteSchema, extractForeground } from '@/shared/artwork/foreground'
import type { ProjectStore } from '@/main/module/project'

/**
 * 根据透明通道测量去底人物的实际轮廓，素材尺寸变化时中止。
 * @example await measureFigure(store, id)
 */
export const measureFigure = async (store: ProjectStore, id: string) => {
  const source = store.project.assets.find((asset) => asset.id === id)
  if (!source?.matte) {
    throw new UserIssue('请选择去过白底的完整人物')
  }
  const { data, info } = await sharp(store.assetPath(id), {
    limitInputPixels: mediaLimits.cutoutPixels,
  })
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== source.width || info.height !== source.height || info.channels !== 1) {
    throw new UserIssue('人物素材的尺寸已变化，请重新选择', 'PROJECT_CHANGED')
  }
  return measureStandingInk(data, info.width, info.height)
}

/**
 * 创建绑定当前工程的去白底处理函数，提交前核对工程是否切换。
 * @example await foregroundService(store)({ input: recipe, revision, isSaving: false })
 */
export const foregroundService = (store: ProjectStore) => {
  let cached: { key: string; png: Buffer } | undefined
  let isRunning = false
  return async ({
    input,
    revision,
    isSaving,
    target,
  }: {
    input: unknown
    revision: number
    isSaving: boolean
    target?: { pageId: string; layerId: string; partial?: boolean }
  }) => {
    if (store.isBusy || isRunning || store.project.revision !== revision) {
      throw new UserIssue('工程正在变化，请重新预览', 'PROJECT_CHANGED')
    }
    const recipe = matteSchema.parse(input)
    if (recipe.marks.length || recipe.onlyMarkedBackground) {
      throw new UserIssue('仅支持自动去白底。局部修改请用 AI 修稿。')
    }
    const source = store.project.assets.find(
      (a) => a.id === recipe.sourceId && a.sha256 === recipe.sourceHash,
    )
    if (!source || source.matte) {
      throw new UserIssue('找不到原始画稿')
    }
    if (source.width * source.height > mediaLimits.cutoutPixels) {
      throw new UserIssue(
        '白底提取支持最多 ' + mediaLimits.cutoutPixels / 10000 + ' 万像素',
        'INVALID_INPUT',
      )
    }
    isRunning = true
    const projectId = store.project.id
    if (isSaving) {
      store.isBusy = true
      store.notify()
    }
    try {
      const key = JSON.stringify(recipe)
      if (!cached || cached.key !== key) {
        const { data, info } = await sharp(store.assetPath(source.id))
          .toColourspace('srgb')
          .ensureAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true })
        const rgba = extractForeground({
          rgba: data,
          width: info.width,
          height: info.height,
          recipe,
        })
        let hasInk = false
        let hasPaper = false
        for (let i = 3; i < rgba.length && !(hasInk && hasPaper); i += 4) {
          if (rgba[i]) {
            hasInk = true
          } else {
            hasPaper = true
          }
        }
        if (!hasInk) {
          throw new UserIssue('没有提取到可见前景，原稿保持不变。')
        }
        if (!hasPaper) {
          throw new UserIssue('画面边缘没有可分离的白底，可用 AI 修稿处理复杂背景。')
        }
        const png = await sharp(rgba, {
          raw: { width: info.width, height: info.height, channels: 4 },
        })
          .png()
          .toBuffer()
        cached = { key, png }
      }
      if (projectId !== store.project.id || revision !== store.project.revision) {
        throw new UserIssue('工程已变化，请重新预览', 'PROJECT_CHANGED')
      }
      if (isSaving && target) {
        const asset = await store.importImage(cached.png, 'artwork', {
          libraryRole: 'work',
          familyId: source.id,
          name: source.name.slice(0, 188) + ' · 破框前景',
          matte: recipe,
          recordHistory: true,
          commit: (project, asset) => {
            const page = project.pages.find((p) => p.id === target.pageId)
            const original = page?.layers.find((l) => l.id === target.layerId)
            if (
              project.revision !== revision ||
              !page ||
              original?.assetId !== source.id ||
              original.imageMask ||
              !original.parentId ||
              isLayerLocked(page.layers, original)
            ) {
              throw new UserIssue('画格内容已变化，请重新选择', 'PROJECT_CHANGED')
            }
            if (target.partial) {
              if (!original.breakoutMask) {
                throw new UserIssue('请先圈选破框区域')
              }
              original.breakoutMask.matteAssetId = asset.id
              return true
            }
            const [left, top, right, bottom] = original.sourceCrop ?? [0, 0, 1, 1]
            const scale = Math.max(
              original.width / (source.width * (right - left)),
              original.height / (source.height * (bottom - top)),
            )
            const width = source.width * scale
            const height = source.height * scale
            const [cx, cy] = layerPaperPoint(original, [
              original.width / 2 + ((1 - left - right) * width) / 2,
              original.height / 2 + ((1 - top - bottom) * height) / 2,
            ])
            const layer = {
              ...original,
              id: crypto.randomUUID(),
              name: asset.name,
              assetId: asset.id,
              sourceCrop: original.detailTone
                ? ([0, 0, 1, 1] as [number, number, number, number])
                : undefined,
              followArtVersion: false,
              breakout: true,
              breakoutMask: null,
              x: cx - width / 2,
              y: cy - height / 2,
              width,
              height,
            }
            page.layers.push(layer)
            if (page.id === project.activePageId) {
              project.selectedId = layer.id
            }
            return true
          },
        })
        return { assetId: asset?.id }
      }
      if (isSaving) {
        const asset = await store.importImage(cached.png, 'artwork', {
          libraryRole: 'work',
          familyId: source.id,
          name: source.name.slice(0, 190) + ' · 透明前景',
          provenance: '千代白底提取 · ' + source.name,
          matte: recipe,
        })
        return { assetId: asset.id }
      }
      const preview = await sharp(cached.png)
        .resize({ width: 1100, height: 740, fit: 'inside', withoutEnlargement: true })
        .png()
        .toBuffer()
      return { url: 'data:image/png;base64,' + preview.toString('base64') }
    } finally {
      isRunning = false
      if (isSaving) {
        store.isBusy = false
        store.notify()
      }
    }
  }
}
