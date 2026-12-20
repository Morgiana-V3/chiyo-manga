/** 按社交平台的分段方案组合页面，写出长图或分卷图集。 */
import sharp from 'sharp'

import { UserIssue } from '@/shared/outcome'
import type { publicationPages } from '@/shared/model'
import {
  planSocial,
  socialFormat,
  socialFilename,
  type SocialSettings,
  type SocialImage,
} from '@/shared/export/social-edition'

import { encodeBookPage, bookExportService } from './book-export'

type Sheets = ReturnType<typeof publicationPages>
type Raster = (id: string) => Promise<string | Buffer>

// 每次只合成当前分段和一个源页面，避免创建整本位图。原尺寸网点稿也要保留无损像素。
const compose = async ({
  image,
  sheets,
  render,
  isGray,
  isRgbPrint,
}: {
  image: SocialImage
  sheets: Sheets
  render: Raster
  isGray: boolean
  isRgbPrint: boolean
}) => {
  const channels = isGray ? 1 : 3
  const output = Buffer.alloc(image.width * image.height * channels, 255)
  for (const part of image.parts) {
    const sheet = sheets[part.index]
    const encoded = await encodeBookPage({
      url: await render(part.id),
      page: sheet.page,
      index: part.index,
      isGray: isGray,
    })
    const raster = sharp(encoded).flatten({ background: '#fff' })
    if (part.width !== sheet.page.width || part.height !== sheet.page.height) {
      raster.resize(part.width, part.height, { fit: 'fill', kernel: 'lanczos3' })
    }
    const pixels = await raster
      .toColourspace(isGray ? 'b-w' : 'srgb')
      .removeAlpha()
      .raw()
      .toBuffer()
    const stride = part.width * channels
    if (pixels.length !== stride * part.height) {
      throw new UserIssue('长图像素格式异常，请检查原画', 'INVALID_INPUT')
    }
    const offset = (part.top * image.width + part.left) * channels
    if (part.width === image.width) {
      pixels.copy(output, offset)
    } else {
      for (let y = 0; y < part.height; y++) {
        pixels.copy(output, offset + y * image.width * channels, y * stride, (y + 1) * stride)
      }
    }
  }
  return sharp(output, { raw: { width: image.width, height: image.height, channels } })
    .toColourspace(isGray && !isRgbPrint ? 'b-w' : 'srgb')
    .withDensity(isRgbPrint ? 300 : sheets[image.parts[0].index].page.dpi)
    .png()
    .toBuffer()
}

/**
 * 按发布尺寸和分组顺序渲染社交平台用图。
 * @example await writeSocialBook({ destination, sheets, settings, render, isGray })
 */
export const writeSocialBook = async ({
  destination,
  sheets,
  settings,
  render,
  isGray = true,
}: {
  destination: string
  sheets: Sheets
  settings: SocialSettings
  render: Raster
  isGray?: boolean
}) => {
  const plan = planSocial(sheets, settings)
  const { byteLimit } = socialFormat(settings)
  await bookExportService.writePngArchive(destination, async (add) => {
    for (const [index, image] of plan.images.entries()) {
      const png = await compose({
        image,
        sheets,
        render,
        isGray: isGray,
        isRgbPrint: settings.preset === 'kuaikan',
      })
      if (byteLimit && png.length >= byteLimit) {
        throw new UserIssue(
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
