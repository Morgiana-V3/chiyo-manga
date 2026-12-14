import sharp from 'sharp'
import type { publicationPages } from '../shared/model'
import {
  planSocial,
  socialFormat,
  socialFilename,
  type SocialSettings,
  type SocialImage,
} from '../shared/social-edition'
import { encodeBookPage, writePngArchive } from './book-export'

type Sheets = ReturnType<typeof publicationPages>
type Raster = (id: string) => Promise<string | Buffer>

// Render only the current strip and one source page at a time. No book-sized
// bitmap and no lossy intermediate file, including for 1:1 screened artwork.
async function compose(
  image: SocialImage,
  sheets: Sheets,
  render: Raster,
  gray: boolean,
  rgbPrint: boolean,
) {
  const channels = gray ? 1 : 3
  const output = Buffer.alloc(image.width * image.height * channels, 255)
  for (const part of image.parts) {
    const sheet = sheets[part.index]
    const encoded = await encodeBookPage(await render(part.id), sheet.page, part.index, gray)
    const raster = sharp(encoded).flatten({ background: '#fff' })
    if (part.width !== sheet.page.width || part.height !== sheet.page.height)
      raster.resize(part.width, part.height, { fit: 'fill', kernel: 'lanczos3' })
    const pixels = await raster
      .toColourspace(gray ? 'b-w' : 'srgb')
      .removeAlpha()
      .raw()
      .toBuffer()
    const stride = part.width * channels
    if (pixels.length !== stride * part.height) throw new Error('长图像素格式异常，请检查原画')
    const offset = (part.top * image.width + part.left) * channels
    if (part.width === image.width) pixels.copy(output, offset)
    else
      for (let y = 0; y < part.height; y++)
        pixels.copy(output, offset + y * image.width * channels, y * stride, (y + 1) * stride)
  }
  return sharp(output, { raw: { width: image.width, height: image.height, channels } })
    .toColourspace(gray && !rgbPrint ? 'b-w' : 'srgb')
    .withDensity(rgbPrint ? 300 : sheets[image.parts[0].index].page.dpi)
    .png()
    .toBuffer()
}

export async function writeSocialBook(
  destination: string,
  sheets: Sheets,
  settings: SocialSettings,
  render: Raster,
  gray = true,
) {
  const plan = planSocial(sheets, settings)
  const { byteLimit } = socialFormat(settings)
  await writePngArchive(destination, async (add) => {
    for (const [index, image] of plan.images.entries()) {
      const png = await compose(image, sheets, render, gray, settings.preset === 'kuaikan')
      if (byteLimit && png.length >= byteLimit) {
        throw new Error(
          image.label +
            ' 的图片达到 ' +
            byteLimit / 1_000_000 +
            ' MB，请在页间增加断点或减小导出尺寸',
        )
      }
      add(socialFilename(plan, index), png)
    }
  })
  return plan
}
