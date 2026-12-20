/** 校验印刷与整册输出设置，换算纸张尺寸、出血范围和页面输出几何。 */
import { z } from 'zod'

import type { Project, Page } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { artworkLayers, visiblePrintLayers } from '@/shared/layer/layers'

import { socialSettings, socialPresets, socialPreset } from './social-edition'

export const printSettings = z.object({
  /** 按原稿物理尺寸或统一纸张出图，初始为原稿尺寸。 */
  paper: z.enum(['native', 'uniform']),
  /** 统一纸张宽度，单位为毫米，初始值 70。 */
  width: z.number().min(10).max(1500),
  /** 统一纸张高度，单位为毫米，初始值 100。 */
  height: z.number().min(10).max(1500),
  /** 画面与纸张的适配方式，初始为 inside。 */
  fit: z.enum(['inside', 'contain', 'cover']),
  /** 画面内缩量，单位为毫米，初始值 2。 */
  inset: z.number().min(0).max(100),
  /** 裁切线外的出血量，单位为毫米，初始值 0。 */
  bleed: z.number().min(0).max(20),
  /** 是否添加裁切标记，初始关闭。 */
  marks: z.boolean(),
  /** 统一纸张时是否为跨页使用双倍宽度。 */
  doubleSpread: z.boolean().optional(),
})
export type PrintSettings = z.infer<typeof printSettings>
export const manuscriptExportSettings = z
  .object({
    /** 整册输出格式，可选漫画压缩包、PDF、阅读器、离线网页或社交图片。 */
    format: z.enum(['cbz', 'pdf', 'reader', 'html', 'social']),
    /** 社交图片的尺寸与分组设置，省略时采用默认发布预设。 */
    social: socialSettings.optional(),
    /** 离线网页是否公开章节目录，纯画稿模式关闭。 */
    includeChapters: z.boolean().optional(),
    /** 离线网页是否附带备注，纯画稿模式关闭。 */
    includeNotes: z.boolean().optional(),
    /** 离线网页是否额外附带无字稿，纯画稿模式关闭。 */
    includeArt: z.boolean().optional(),
    /** 是否只输出无字画稿。 */
    artOnly: z.boolean().optional(),
    /** 导出起始序号，从 1 开始。 */
    first: z.number().int().min(1).max(100),
    /** 导出结束序号，包含该页。 */
    last: z.number().int().min(1).max(100),
    /** 是否转为灰度输出。 */
    gray: z.boolean(),
    /** 导出时使用的作品名称。 */
    name: z.string().trim().max(150),
    /** 纸张和印刷设置，非印刷格式使用相应默认值。 */
    print: printSettings,
  })
  .transform((o) => {
    if (o.format === 'social')
      return { ...o, social: o.social ?? socialPreset(), print: { ...defaultPrintSettings } }
    if (o.format === 'html')
      return {
        ...o,
        includeChapters: !o.artOnly && !!o.includeChapters,
        includeNotes: !o.artOnly && !!o.includeNotes,
        includeArt: !o.artOnly && !!o.includeArt,
        print: { ...defaultPrintSettings },
      }
    if (o.format === 'reader') return { ...o, print: { ...defaultPrintSettings } }
    return o
  })
export type ManuscriptExportSettings = z.infer<typeof manuscriptExportSettings>
export const defaultPrintSettings: PrintSettings = {
  paper: 'native',
  width: 70,
  height: 100,
  fit: 'inside',
  inset: 2,
  bleed: 0,
  marks: false,
}
// 书稿检查、校样和正式渲染共用同一批入选页。
/**
 * 生成用于输出的工程，未选择纯画面模式时沿用原工程。
 * @example printProject({ project, isArtOnly: true })
 */
export const printProject = ({
  project,
  isArtOnly: artOnly,
}: {
  project: Project
  isArtOnly?: boolean
}): Project => {
  if (!artOnly) return project
  return {
    ...project,
    pages: project.pages.map((page) => {
      const layers = artworkLayers(page.layers, 'sample-art')
      return {
        ...page,
        layers,
        storyLinks: page.storyLinks?.filter(
          (link) => link.mode === 'visual' && layers.some((l) => l.id === link.targetId),
        ),
      }
    }),
  }
}

/**
 * 判断页面是否有需要检查残留颜色的内容。
 * @example needsColorCheck(page)
 */
export const needsColorCheck = (page: Page) => {
  const tinted = (hex: string) => hex !== 'none' && !/^#([0-9a-f]{2})\1\1$/i.test(hex)
  return visiblePrintLayers(page).some(
    (l) =>
      !!l.sceneCamera ||
      !!l.screenPhoto ||
      (l.kind === 'image' && !l.grayscale) ||
      (l.soundCurve && tinted(l.soundCurve.border)) ||
      tinted(l.stroke) ||
      tinted(l.fill),
  )
}

/**
 * 根据成稿导出格式选择文件扩展名。
 * @example editionExtension(format)
 */
export const editionExtension = (format: ManuscriptExportSettings['format']) => {
  if (format === 'social') return 'zip'
  return format === 'reader' ? 'pdf' : format
}

/**
 * 结合导出设置和作品标题生成交付文件名。
 * @example editionFilename(settings, title)
 */
export const editionFilename = (settings: ManuscriptExportSettings, title: string) => {
  const ext = '.' + editionExtension(settings.format)
  const raw =
    (settings.name || title)
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/[. ]+$/, '')
      .replace(/\.(cbz|pdf|html?|zip)$/i, '') || '书稿'
  let suffix = settings.format === 'reader' ? ' · 阅读版' : ''
  if (settings.format === 'html') {
    suffix = ' · 试读'
  }
  if (settings.format === 'social') {
    suffix = ' · ' + socialPresets[settings.social?.preset ?? 'strip'].name
  }
  if (settings.artOnly) {
    suffix += ' · 无字稿'
  }
  return (raw.endsWith(suffix) ? raw : raw + suffix) + ext
}

export type PressPage = {
  /** 成稿页面的显示名称。 */
  name: string
  /** 成稿原始宽度，单位为像素。 */
  width: number
  /** 成稿原始高度，单位为像素。 */
  height: number
  /** 计算印刷尺寸时使用的每英寸点数。 */
  dpi: number
  /** 源图未标明密度时是否采用备用分辨率。 */
  fallbackDpi: boolean
  /** 源图实际颜色空间是否为灰度。 */
  gray: boolean
  // 以源图像素边界为准，右边界和下边界不包含在范围中。
  /** 墨迹范围的左、上、右、下像素边界，右下为开区间，全白页为 null。 */
  ink: [number, number, number, number] | null
  /** 印刷校样使用的 PNG 缩略图数据地址。 */
  thumbnail: string
  /** 用于核对源页是否被修改的内容摘要。 */
  hash: string
}
export type PressBook = {
  /** 本轮印刷预检票据，导出时与源文件配对使用。 */
  ticket: string
  /** 已选择的成稿归档文件名。 */
  name: string
  /** 按印刷顺序排列的源页信息。 */
  pages: PressPage[]
}

/**
 * 将页面尺寸和印刷设置换算为出血及裁切范围。
 * @example pressGeometry(page, settings)
 */
export const pressGeometry = (
  page: Pick<PressPage, 'width' | 'height' | 'dpi' | 'ink'> & { spread?: boolean },
  settings: PrintSettings,
) => {
  const b = settings.bleed
  const originalW = (page.width * 25.4) / page.dpi
  const originalH = (page.height * 25.4) / page.dpi
  const trimW =
    settings.paper === 'native'
      ? originalW - 2 * b
      : settings.width * (page.spread && settings.doubleSpread ? 2 : 1)
  const trimH = settings.paper === 'native' ? originalH - 2 * b : settings.height
  if (Math.min(trimW, trimH) <= 0) {
    throw new UserIssue('出血宽度超过原稿可裁范围')
  }
  const bleedW = trimW + 2 * b
  const bleedH = trimH + 2 * b
  const isInside = settings.paper === 'uniform' && settings.fit === 'inside'
  const availableW = isInside ? trimW - 2 * settings.inset : bleedW
  const availableH = isInside ? trimH - 2 * settings.inset : bleedH
  if (Math.min(availableW, availableH) <= 0) {
    throw new UserIssue('页内留白超过净裁尺寸')
  }
  const scale =
    settings.paper === 'native'
      ? 25.4 / page.dpi
      : (settings.fit === 'cover' ? Math.max : Math.min)(
          availableW / page.width,
          availableH / page.height,
        )
  const imageW = page.width * scale
  const imageH = page.height * scale
  const slug = settings.marks ? 7 : 0
  const bleedX = slug
  const trimX = slug + b
  const x = slug + (bleedW - imageW) / 2
  const y = slug + (bleedH - imageH) / 2
  const ink = page.ink
  const isOutside =
    !!ink &&
    (x + ink[0] * scale < trimX - 1e-7 ||
      y + ink[1] * scale < trimX - 1e-7 ||
      x + ink[2] * scale > trimX + trimW + 1e-7 ||
      y + ink[3] * scale > trimX + trimH + 1e-7)
  return {
    trimW,
    trimH,
    bleedW,
    bleedH,
    mediaW: bleedW + 2 * slug,
    mediaH: bleedH + 2 * slug,
    bleedX,
    trimX,
    x,
    y,
    imageW,
    imageH,
    effectiveDpi: 25.4 / scale,
    outside: isOutside,
  }
}
export type PressGeometry = ReturnType<typeof pressGeometry>

/**
 * 根据印刷几何信息计算裁切线段。
 * @example cropLines(g)
 */
export const cropLines = (g: PressGeometry) => {
  const left = g.trimX
  const right = left + g.trimW
  const top = g.trimX
  const bottom = top + g.trimH
  const edge = g.bleedX
  return [top, bottom]
    .flatMap((y) => [
      [edge - 6, y, edge - 1, y],
      [g.mediaW - edge + 1, y, g.mediaW - edge + 6, y],
    ])
    .concat(
      [left, right].flatMap((x) => [
        [x, edge - 6, x, edge - 1],
        [x, g.mediaH - edge + 1, x, g.mediaH - edge + 6],
      ]),
    )
}
