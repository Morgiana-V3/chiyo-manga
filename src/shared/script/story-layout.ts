/** 把整话剧本拆成镜头和对白，按分页与格数要求生成分镜草案。 */
import type { Page } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { makeLayer } from '@/shared/model'
import { defaultTail } from '@/shared/lettering/balloon-geometry'

type ScriptLine = {
  id: string
  text: string
  speaker: string
  designId?: string
  quotation?: string
}
export type ScriptShot = {
  /** 脚本镜头标识，编辑和拆分时用于区分来源。 */
  id: string
  /** 是否强制在本镜头前换页，默认按排版规则分页。 */
  pageBreakBefore?: boolean
  /** 此镜头对应的原始脚本文本。 */
  source: string
  /** 供分镜排版参考的画面指示，未填写时为空字符串。 */
  direction: string
  /** 按原文顺序提取的台词列表。 */
  lines: ScriptLine[]
}
const scriptLine = (text = ''): ScriptLine => {
  return { id: crypto.randomUUID(), speaker: '', text }
}

/**
 * 提取脚本中引号内的文字，并记录完整引文和原文偏移。
 * @example storyQuotations('她问：“要出发吗？”')
 */
export const storyQuotations = (source: string) => {
  const out: { text: string; quotation: string; start: number }[] = []
  for (const m of source.matchAll(/“([^”]*)”|「([^」]*)」|"([^"\n]+)"/gu)) {
    const text = (m[1] ?? m[2] ?? m[3]).trim()
    out.push({ text, quotation: m[0], start: m.index })
  }
  return out
}

/**
 * 将脚本拆成镜头段落并提取台词，空文本返回空数组。
 * @example const shots = parseStory(source)
 */
export const parseStory = (source: string): ScriptShot[] => {
  const text = source.replace(/\r\n?/g, '\n').trim()
  if (!text) return []
  const blocks = text.split(/\n[\t ]*\n+/)
  return blocks.map((source) => {
    const matches = storyQuotations(source)
    const lines = matches
      .filter((q) => q.text)
      .map((q) => ({ ...scriptLine(q.text), quotation: q.quotation }))
    let directionText = ''
    let start = 0
    for (const q of matches) {
      directionText += source.slice(start, q.start)
      start = q.start + q.quotation.length
    }
    const direction = (directionText + source.slice(start))
      .trim()
      .replace(/[：:]$/, '')
      .trim()
    return { id: crypto.randomUUID(), source, direction, lines }
  })
}

type Layout = 'strip' | 'grid'

/**
 * 从指定位置拆分脚本镜头，为新片段分配独立标识。
 * @example splitScriptShot(shot, index)
 */
export const splitScriptShot = (shot: ScriptShot, index: number): ScriptShot => {
  let cursor = 0
  let cut = -1
  for (const line of shot.lines.slice(0, index + 1)) {
    if (!line.quotation) {
      cut = -1
      continue
    }
    cut = shot.source.indexOf(line.quotation, cursor)
    if (cut >= 0) {
      cursor = cut + line.quotation.length
    }
  }
  const source = cut >= 0 ? shot.source.slice(cut) : ''
  if (cut >= 0) {
    shot.source = shot.source.slice(0, cut)
  }
  return { id: crypto.randomUUID(), source, direction: '', lines: shot.lines.splice(index) }
}

/**
 * 按纸张、布局、阅读方向和每页格数编排脚本页面。
 * @example scriptPages({ shots, paper, title, perPage, layout, isRtl })
 */
export const scriptPages = ({
  shots,
  paper,
  title,
  perPage,
  layout,
  isRtl,
}: {
  shots: ScriptShot[]
  paper: Page
  title: string
  perPage: number
  layout: Layout
  isRtl: boolean
}): Page[] => {
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 6) {
    throw new UserIssue('每页请选择一至六格')
  }
  const { width, height, margin, dpi } = paper
  const innerW = width - 2 * margin
  const innerH = height - 2 * margin
  const gap = Math.min(24, Math.round(Math.min(innerW, innerH) * 0.035))
  const pages: Page[] = []
  const groups: ScriptShot[][] = []
  for (const shot of shots) {
    const last = groups.at(-1)
    if (!last || last.length === perPage || shot.pageBreakBefore) {
      groups.push([shot])
    } else {
      last.push(shot)
    }
  }
  for (const group of groups) {
    const rows = layout === 'strip' ? group.length : Math.ceil(group.length / 2)
    const h = (innerH - gap * (rows - 1)) / rows
    const page: Page = {
      id: crypto.randomUUID(),
      name: groups.length > 1 ? `${title} · ${pages.length + 1}` : title,
      width,
      height,
      dpi,
      margin,
      printRenderer: 'software-v1',
      layers: [],
      story: group.map((s) => s.source).join('\n\n'),
    }
    let at = 0
    for (let row = 0; row < rows; row++) {
      const isSingle = layout === 'strip' || (group.length % 2 === 1 && row === 0)
      const columns = isSingle ? 1 : 2
      const w = (innerW - gap * (columns - 1)) / columns
      if (w < 32 || h < 32) {
        throw new UserIssue('画格空间不足，请减少每页格数或调整页面边距')
      }
      for (let col = 0; col < columns; col++) {
        const shot = group[at++]
        const x = margin + (isRtl ? columns - 1 - col : col) * (w + gap)
        const y = margin + row * (h + gap)
        const spoken = shot.lines.filter((l) => l.text.trim())
        const references = [...new Set(spoken.flatMap((l) => (l.designId ? [l.designId] : [])))]
        const panel = makeLayer('panel', {
          id: shot.id,
          name: `第 ${at} 格`,
          x,
          y,
          width: w,
          height: h,
          readingOrder: at,
          prompt: shot.direction,
          referenceIds: references,
          strokeWidth: Math.max(2, Math.round(Math.min(width, height) / 190)),
        })
        page.layers.push(panel)
        const pad = Math.min(18, w * 0.05, h * 0.05)
        const slot = (h - 2 * pad) / Math.max(1, spoken.length)
        if (spoken.length && slot < 18) {
          throw new UserIssue(`第 ${pages.length + 1} 页第 ${at} 格的对白太密，请另拆一格`)
        }
        for (const [i, line] of spoken.entries()) {
          const size = Math.max(12, Math.min(36, Math.round(width / 31)))
          const bw = Math.max(
            18,
            Math.min(
              w - 2 * pad,
              Math.max(w * 0.42, Math.min(w * 0.73, (Array.from(line.text).length + 2) * size)),
            ),
          )
          const bh = Math.max(
            12,
            Math.min(
              slot * 0.78,
              Math.max(
                48,
                (Math.ceil((Array.from(line.text).length * size) / (bw * 0.73)) + 1.2) * size,
              ),
            ),
          )
          const isRight = (i % 2 === 1) !== isRtl
          page.layers.push(
            makeLayer('balloon', {
              id: line.id,
              name: line.speaker.trim() ? `${line.speaker.trim()} · 对白` : '对白',
              speaker: line.speaker.trim() || undefined,
              speakerDesignId: line.designId,
              readingOrder: i + 1,
              text: line.text,
              parentId: panel.id,
              x: isRight ? x + w - pad - bw : x + pad,
              y: y + pad + i * slot,
              width: bw,
              height: bh,
              fontSize: size,
              textPadding: Math.min(9, bh * 0.07),
              autoFit: true,
              strokeWidth: Math.max(1.5, panel.strokeWidth * 0.6),
              tails: [defaultTail()],
              balloonStyle: 'oval',
              referenceIds: line.designId ? [line.designId] : [],
            }),
          )
        }
      }
    }
    if ((page.story?.length ?? 0) > 10000 || page.layers.length > 500) {
      throw new UserIssue('单页内容超过工程容量，请减少每页格数或分段处理')
    }
    pages.push(page)
  }
  return pages
}
