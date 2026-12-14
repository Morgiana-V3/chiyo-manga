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

function v5ReferenceSize(width: number, height: number) {
  let size = { width: 1024, height: 1024 }
  let distance = Infinity
  for (let long = 1024; long <= 4096; long += 64) {
    const short = Math.floor(1048576 / long / 64) * 64
    const candidate =
      width >= height ? { width: long, height: short } : { width: short, height: long }
    const difference = Math.abs(
      Math.log(width / height) - Math.log(candidate.width / candidate.height),
    )
    if (difference < distance) {
      distance = difference
      size = candidate
    }
  }
  return size
}

export async function prepareV5Image(
  path: string | Buffer,
  crop?: PixelRect,
  target?: { width: number; height: number },
) {
  const image = sharp(path)
  const meta = await image.metadata()
  if (crop) {
    if (!fitsImage(crop, meta)) {
      throw new Error('参考取景超出原图')
    }
    image.extract({ left: crop.left, top: crop.top, width: crop.width, height: crop.height })
  }
  const size = target ?? v5ReferenceSize(crop?.width ?? meta.width, crop?.height ?? meta.height)
  return image
    .resize({ ...size, fit: target ? 'fill' : 'cover', position: 'centre' })
    .removeAlpha()
    .png()
    .toBuffer()
}
