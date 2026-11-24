import sharp from 'sharp'
import { matteSchema, extractForeground } from '../shared/foreground'
import type { ProjectStore } from './project-store'

export function foregroundService(store: ProjectStore) {
  let cached: { key: string; png: Buffer } | undefined
  let running = false
  return async (input: unknown, revision: number, save: boolean) => {
    if (store.busy || running || store.project.revision !== revision)
      throw new Error('工程正在变化，请重新预览')
    const recipe = matteSchema.parse(input)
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
        const png = await sharp(rgba, {
          raw: { width: info.width, height: info.height, channels: 4 },
        })
          .png()
          .toBuffer()
        cached = { key, png }
      }
      if (projectId !== store.project.id || revision !== store.project.revision)
        throw new Error('工程已变化，请重新预览')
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
