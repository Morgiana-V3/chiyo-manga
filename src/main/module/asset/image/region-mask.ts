/** 把归一化选区及其孔洞转换成指定像素尺寸的黑白蒙版。 */
import sharp from 'sharp'

import { UserIssue } from '@/shared/outcome'
import { maskSvg, type ImageMask } from '@/shared/artwork/regions'

/**
 * 将局部重绘选区栅格化为指定像素尺寸的遮罩。
 * @example await renderRegionMask(mask, 1024, 1536)
 */
export const renderRegionMask = async (
  mask: ImageMask,
  width: number,
  height: number,
): Promise<Buffer> => {
  if (width * height > 80000000) {
    throw new UserIssue('图片尺寸过大', 'INVALID_INPUT')
  }
  return sharp(Buffer.from(maskSvg(mask, width, height)))
    .flatten({ background: '#000000' })
    .removeAlpha()
    .greyscale()
    .threshold(128)
    .png()
    .toBuffer()
}
