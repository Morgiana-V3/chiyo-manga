import sharp from 'sharp'
import { maskSvg, type ImageMask } from '../shared/regions'
export async function renderRegionMask(
  mask: ImageMask,
  width: number,
  height: number,
): Promise<Buffer> {
  if (width * height > 80000000) throw new Error('图片尺寸过大')
  return sharp(Buffer.from(maskSvg(mask, width, height)))
    .flatten({ background: '#000000' })
    .removeAlpha()
    .greyscale()
    .threshold(128)
    .png()
    .toBuffer()
}
