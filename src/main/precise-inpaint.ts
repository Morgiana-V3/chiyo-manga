import sharp from 'sharp'
import type { GenerationInput } from '../shared/model'
import { renderRegionMask } from './region-mask'

export async function inpaintMask(input: GenerationInput, width: number, height: number) {
  if (input.mask) return renderRegionMask(input.mask, width, height)
  const rectangles = input.rectangles.map((rect) => {
    if (rect.x + rect.width > width || rect.y + rect.height > height)
      throw new Error('重绘选区超出原图边界')
    return `<rect x="${rect.x}" y="${rect.y}" width="${rect.width}" height="${rect.height}" fill="white"/>`
  })
  return sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="black"/>${rectangles.join('')}</svg>`,
    ),
  )
    .removeAlpha()
    .greyscale()
    .png()
    .toBuffer()
}

export async function prepareInfill(
  source: string,
  mask: Buffer,
  width: number,
  height: number,
  guideGray?: number,
) {
  const paddedWidth = Math.ceil(width / 64) * 64
  const paddedHeight = Math.ceil(height / 64) * 64
  const exact = await sharp(mask).greyscale().raw().toBuffer()
  const cellsWide = paddedWidth / 8
  const cells = Buffer.alloc((cellsWide * paddedHeight) / 8)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (exact[y * width + x]) cells[(y >> 3) * cellsWide + (x >> 3)] = 255
    }
  }
  if (!cells.includes(255)) throw new Error('请选择至少一个可见像素进行重绘')
  const wireMask = await sharp(cells, {
    raw: { width: cellsWide, height: paddedHeight / 8, channels: 1 },
  })
    .resize(paddedWidth, paddedHeight, { kernel: 'nearest' })
    .png()
    .toBuffer()
  let base = sharp(source).flatten({ background: '#fff' })
  if (guideGray !== undefined) {
    const rgb = await base.toColourspace('srgb').removeAlpha().raw().toBuffer()
    for (let i = 0; i < exact.length; i++) {
      if (exact[i]) rgb.fill(guideGray, i * 3, i * 3 + 3)
    }
    base = sharp(rgb, { raw: { width, height, channels: 3 } })
  }
  const image = await base
    .extend({
      top: 0,
      left: 0,
      right: paddedWidth - width,
      bottom: paddedHeight - height,
      extendWith: 'copy',
    })
    .png()
    .toBuffer()
  return { image: image.toString('base64'), mask: wireMask.toString('base64') }
}

export async function mergeInfill(
  source: string,
  generated: string,
  mask: Buffer,
  width: number,
  height: number,
) {
  const meta = await sharp(generated).metadata()
  if (meta.width !== Math.ceil(width / 64) * 64 || meta.height !== Math.ceil(height / 64) * 64)
    throw new Error('局部重绘返回尺寸异常，原始返图已保留')
  const rgba = (path: string) => sharp(path).toColourspace('srgb').ensureAlpha()
  const [base, candidate, exact] = await Promise.all([
    rgba(source).raw().toBuffer(),
    rgba(generated).extract({ left: 0, top: 0, width, height }).raw().toBuffer(),
    sharp(mask).greyscale().raw().toBuffer(),
  ])
  for (let i = 0; i < exact.length; i++) {
    if (exact[i]) candidate.copy(base, i * 4, i * 4, i * 4 + 4)
  }
  return sharp(base, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
}
