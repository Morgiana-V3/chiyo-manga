/** 校验社交平台输出选项，根据尺寸限制规划长图切段和图集页序。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { folioLabel } from '@/shared/book/book-spreads'
import type { publicationPages } from '@/shared/book/page-order'

// 参数描述制作预设，平台或账号的实际限制可能不同。归档只写原稿序号，避免带出私有页名和章节名。
export const socialModes = [
  'strip',
  'weibo',
  'portrait',
  'story',
  'kuaikan',
  'webtoon',
  'tapas',
] as const
type SocialMode = (typeof socialModes)[number]
export const socialSettings = z.object({
  /** 平台或图片组合方式的预设标识。 */
  preset: z.enum(socialModes),
  /** 输出图宽度，单位为像素，固定规格由预设决定。 */
  width: z.number().int().min(320).max(2160),
  /** 单张输出图的高度上限，单位为像素。 */
  maxHeight: z.number().int().min(640).max(24000),
  /** 竖向拼页的间距，单位为像素。 */
  gap: z.number().int().min(0).max(500),
  /** 是否在新章节起始处切分。 */
  chapters: z.boolean(),
  /** 是否将封面单独输出。 */
  cover: z.boolean(),
  /** 作者指定在其后切分的页标识，初始为空列表。 */
  after: z.array(z.string().min(1).max(100)).max(100),
  /** 每组的图片数量上限，初值按发布预设选择。 */
  perGroup: z.number().int().min(1).max(100),
})
export type SocialSettings = z.infer<typeof socialSettings>
export const socialPresets = {
  strip: {
    name: '通用长图',
    width: 1200,
    height: 7200,
    group: 100,
    tip: '按页宽竖向拼接，只在整页之间切分。已有白边时，页间距可设为 0。',
  },
  weibo: {
    name: '微博 · 长图',
    width: 1200,
    height: 14400,
    group: 9,
    tip: '建议按九图分组，单图小于 20 MB。长图在信息流中可能折叠，请点开查看。',
  },
  portrait: {
    name: '小红书 · 3∶4 图集',
    width: 1080,
    height: 1440,
    group: 12,
    tip: '推荐 3∶4 等比留白，一页一张。按章节分组，每组张数可按发布端调整。',
  },
  story: {
    name: '抖音 · 9∶16 图集',
    width: 1080,
    height: 1920,
    group: 30,
    tip: '竖屏留白，一页一张。开放平台图文接口每次最多 30 张，单图 20 MB。',
  },
  kuaikan: {
    name: '快看 · 邮箱投稿',
    width: 1280,
    height: 9600,
    group: 100,
    tip: '投稿要求宽 1280 px、RGB、300 DPI。长度不限，此处仅按设定高度分段。另需准备人设和大纲。',
  },
  webtoon: {
    name: 'WEBTOON · 分片',
    width: 800,
    height: 1280,
    group: 100,
    tip: '每张宽 800 px、高不超过 1280 px。按整页缩放，过高的原稿会在两侧留白。',
  },
  tapas: {
    name: '940 px · 条漫校样',
    width: 940,
    height: 8000,
    group: 100,
    tip: '宽 940 px，单图小于 10 MB。Tapas 不接受 AI 生成内容，AI 漫画请仅用于尺寸校样。',
  },
} as const

/**
 * 读取社交平台出图预设的初始设置，默认采用条漫模式。
 * @example socialPreset('strip')
 */
export const socialPreset = (preset: SocialMode = 'strip'): SocialSettings => {
  const spec = socialPresets[preset]
  return {
    preset,
    width: spec.width,
    maxHeight: spec.height,
    gap: 0,
    cover: true,
    chapters: preset !== 'weibo' && preset !== 'webtoon',
    after: [],
    perGroup: spec.group,
  }
}

/**
 * 将发布设置换算为实际输出格式和画面限制。
 * @example socialFormat(s)
 */
export const socialFormat = (s: SocialSettings) => {
  const spec = socialPresets[s.preset]
  const isCards = s.preset === 'story' || s.preset === 'portrait'
  const isFixed = isCards || s.preset === 'webtoon'
  const width = s.preset === 'strip' || s.preset === 'weibo' ? s.width : spec.width
  const height = isFixed ? spec.height : s.maxHeight
  const groupLimit = s.preset === 'story' ? 30 : 100
  let byteLimit = 0
  if (s.preset === 'weibo' || s.preset === 'story') {
    byteLimit = 20_000_000
  }
  if (s.preset === 'tapas') {
    byteLimit = 10_000_000
  }
  return {
    cards: isCards,
    fixed: isFixed,
    width,
    height,
    groupLimit,
    group: Math.min(s.perGroup, groupLimit),
    byteLimit,
  }
}
type Sheets = ReturnType<typeof publicationPages>
type SocialPart = {
  id: string
  index: number
  top: number
  left: number
  width: number
  height: number
}
export type SocialImage = {
  /** 发布批次序号，从一开始。 */
  group: number
  /** 输出图片宽度，单位为像素。 */
  width: number
  /** 输出图片高度，单位为像素。 */
  height: number
  /** 方便作者核对发布顺序的显示名称。 */
  label: string
  /** 组成该输出图的各个原稿片段。 */
  parts: SocialPart[]
}
export type SocialPlan = {
  /** 按发布顺序生成的全部图片计划。 */
  images: SocialImage[]
  /** 按平台限制拆分后的批次数量。 */
  groups: number
  /** 最高一张输出图的高度，单位为像素。 */
  tallest: number
  /** 为满足平台限制是否对原定尺寸进行了缩小。 */
  reduced: boolean
}

// 优先使用最少的完整页分段。段数相同时最小化高度平方和，避免最后一段只剩一张孤页。
const balance = (heights: number[], gap: number, limit: number) => {
  const best = [{ count: 0, cost: 0, from: 0 }]
  for (let end = 1; end <= heights.length; end++) {
    let h = 0
    let choice = { count: Infinity, cost: Infinity, from: 0 }
    for (let start = end - 1; start >= 0; start--) {
      h += heights[start] + (start === end - 1 ? 0 : gap)
      if (h > limit) {
        break
      }
      const count = best[start].count + 1
      const cost = best[start].cost + h * h
      if (count < choice.count || (count === choice.count && cost < choice.cost)) {
        choice = { count, cost, from: start }
      }
    }
    best.push(choice)
  }
  const cuts: number[] = []
  for (let end = heights.length; end > 0; end = best[end].from) {
    cuts.unshift(end)
  }
  return cuts
}

/**
 * 根据书稿和平台要求规划长图拼接与分段。
 * @example planSocial(sheets, options)
 */
export const planSocial = (sheets: Sheets, options: SocialSettings): SocialPlan => {
  const s = socialSettings.parse(options)
  if (!sheets.length) {
    throw new UserIssue('请先选择书稿范围')
  }
  const { width, height, cards: isCards, fixed: isFixed, group } = socialFormat(s)
  if (width * height > 32_000_000) {
    throw new UserIssue('单张长图最多 3200 万像素，请降低宽度或高度上限', 'INVALID_INPUT')
  }
  const after = new Set(s.after)
  const images: SocialImage[] = []
  let isReduced = false
  let current = 1
  let inGroup = 0
  const parts = sheets.map(({ page, start, end }, i) => {
    const natural = Math.max(1, Math.round((page.height * width) / page.width))
    if (natural > height && !isFixed) {
      throw new UserIssue(
        folioLabel(start, end) + ' 等比缩放后为 ' + natural + ' px，请提高高度上限或减小宽度',
      )
    }
    const h = Math.min(height, natural)
    const w =
      natural > height
        ? Math.max(1, Math.min(width, Math.round((page.width * h) / page.height)))
        : width
    if (w < width) {
      isReduced = true
    }
    return { index: i, id: page.id, top: 0, left: Math.floor((width - w) / 2), width: w, height: h }
  })
  const cover = (i: number) => sheets[i]?.start === 1 && sheets[i].page.chapter === 'cover'
  const newGroup = () => {
    if (inGroup) {
      current++
      inGroup = 0
    }
  }
  const add = (from: number, end: number) => {
    if (inGroup >= group) {
      newGroup()
    }
    const slice = parts.slice(from, end)
    let y = 0
    for (const [i, part] of slice.entries()) {
      if (i) {
        y += s.gap
      }
      part.top = isCards ? Math.floor((height - part.height) / 2) : y
      y += part.height
    }
    images.push({
      group: current,
      width,
      height: isCards ? height : y,
      label: folioLabel(sheets[from].start, sheets[end - 1].end),
      parts: slice,
    })
    inGroup++
  }
  let from = 0
  for (let i = 0; i < sheets.length; i++) {
    const isChapter = s.chapters && !!sheets[i + 1]?.page.chapter && !(cover(i) && !s.cover)
    const isCut = after.has(sheets[i].page.id)
    if (isFixed) {
      add(i, i + 1)
      // 即使封面后一页开始新章节，封面也要留在第一组图集。
      if (isCut || (isChapter && !cover(i))) {
        newGroup()
      }
    } else if (i === sheets.length - 1 || isCut || isChapter || (cover(i) && s.cover)) {
      const heights = parts.slice(from, i + 1).map((p) => p.height)
      let pos = from
      for (const end of balance(heights, s.gap, height)) {
        add(pos, from + end)
        pos = from + end
      }
      from = i + 1
    }
  }
  return {
    images,
    groups: images.at(-1)!.group,
    tallest: Math.max(...images.map((image) => image.height)),
    reduced: isReduced,
  }
}

/**
 * 按发布计划和分段序号生成输出文件名。
 * @example socialFilename(plan, i)
 */
export const socialFilename = (plan: SocialPlan, i: number) => {
  const image = plan.images[i]
  const order = String(i + 1).padStart(3, '0')
  const group = plan.groups > 1 ? String(image.group).padStart(3, '0') + '/' : ''
  return group + order + '_' + image.label.replace('–', '-') + '.png'
}
