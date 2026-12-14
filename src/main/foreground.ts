import { isLayerLocked } from '../shared/layers'
import { measureStandingInk } from '../shared/standing-figure'
import { layerPaperPoint } from '../shared/panel-geometry'
import sharp from 'sharp'
import { matteSchema, extractForeground } from '../shared/foreground'
import type { ProjectStore } from './project-store'

export async function measureFigure(store: ProjectStore, id: string) {
  const source = store.project.assets.find((asset) => asset.id === id)
  if (!source?.matte) throw new Error('请选择去过白底的完整人物')
  const { data, info } = await sharp(store.assetPath(id), { limitInputPixels: 12000000 })
    .extractChannel('alpha')
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (info.width !== source.width || info.height !== source.height || info.channels !== 1)
    throw new Error('人物素材的尺寸已变化，请重新选择')
  return measureStandingInk(data, info.width, info.height)
}

export function foregroundService(store: ProjectStore) {
  let cached: { key: string; png: Buffer } | undefined
  let running = false
  return async (
    input: unknown,
    revision: number,
    save: boolean,
    target?: { pageId: string; layerId: string; partial?: boolean },
  ) => {
    if (store.busy || running || store.project.revision !== revision)
      throw new Error('工程正在变化，请重新预览')
    const recipe = matteSchema.parse(input)
    if (recipe.marks.length || recipe.onlyMarkedBackground)
      throw new Error('仅支持自动去白底。局部修改请用 AI 修稿。')
    const source = store.project.assets.find(
      (a) => a.id === recipe.sourceId && a.sha256 === recipe.sourceHash,
    )
    if (!source || source.matte) throw new Error('找不到原始画稿')
    if (source.width * source.height > 12000000) throw new Error('白底提取支持最多 1200 万像素')
    running = true
    const projectId = store.project.id
    if (save) {
      store.busy = true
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
        const rgba = extractForeground(data, info.width, info.height, recipe)
        let hasInk = false
        let hasPaper = false
        for (let i = 3; i < rgba.length && !(hasInk && hasPaper); i += 4) {
          if (rgba[i]) hasInk = true
          else hasPaper = true
        }
        if (!hasInk) throw new Error('没有提取到可见前景，原稿保持不变。')
        if (!hasPaper) throw new Error('画面边缘没有可分离的白底，可用 AI 修稿处理复杂背景。')
        const png = await sharp(rgba, {
          raw: { width: info.width, height: info.height, channels: 4 },
        })
          .png()
          .toBuffer()
        cached = { key, png }
      }
      if (projectId !== store.project.id || revision !== store.project.revision)
        throw new Error('工程已变化，请重新预览')
      if (save && target) {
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
            )
              throw new Error('画格内容已变化，请重新选择')
            if (target.partial) {
              if (!original.breakoutMask) throw new Error('请先圈选破框区域')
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
            if (page.id === project.activePageId) project.selectedId = layer.id
            return true
          },
        })
        return { assetId: asset?.id }
      }
      if (save) {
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
      running = false
      if (save) {
        store.busy = false
        store.notify()
      }
    }
  }
}
