/** 按技法或教程编号读取本地示例图，按原图像素坐标裁出对照画面。 */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

import { guideFile, type ComicGuide } from '@/shared/library/comic-guides'

/**
 * 读取指导案例中用于比较修改前后效果的插图。
 * @example await guideIllustrations(directory, guide)
 */
export const guideIllustrations = async (directory: string, guide: ComicGuide) => {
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
