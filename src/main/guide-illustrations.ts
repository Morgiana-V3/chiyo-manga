import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { guideFile, type ComicGuide } from '../shared/comic-guides'

export async function guideIllustrations(directory: string, guide: ComicGuide) {
  return Promise.all(
    (['before', 'after'] as const).map(async (stage) => {
      const source = await readFile(join(directory, guideFile(guide, stage)))
      const preview = await sharp(source)
        .resize({ width: 960, withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer()
      return {
        label: stage === 'before' ? '教学示例 · 修改前' : '教学示例 · 修改后',
        data: preview.toString('base64'),
      }
    }),
  )
}
