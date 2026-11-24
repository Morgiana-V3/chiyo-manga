import sharp from 'sharp'
import { fitsImage, type PixelRect } from '../shared/model'

export async function paddedReference(path: string | Buffer, crop?: PixelRect) {
  const image = sharp(path)
  const meta = await image.metadata()
  if (crop) {
    if (!fitsImage(crop, meta)) throw new Error('参考取景超出原图')
    image.extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
  }
  const ratio = (crop?.width ?? meta.width) / (crop?.height ?? meta.height)
  const sizes = [
    [1024, 1536],
    [1536, 1024],
    [1472, 1472],
  ]
  const [width, height] = sizes.sort(
    (a, b) => Math.abs(a[0] / a[1] - ratio) - Math.abs(b[0] / b[1] - ratio),
  )[0]
  return image
    .flatten({ background: '#000' })
    .resize(width, height, { fit: 'contain', background: '#000' })
    .png()
    .toBuffer()
}
