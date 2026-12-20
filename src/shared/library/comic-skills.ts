/** 将漫画知识整理为可引用的技能条目，支持分类、关联阅读、检索和文本导出。 */
import { UserIssue } from '@/shared/outcome'

import { guideById, guideFile } from './comic-guides'
import notes from './comic-notes.generated.json'
import { comicTopics, type ComicCategory } from './comic-topics'
import { guideStudies } from './library-curation'
import { techniqueById, techniqueSources } from './storyboard-techniques'
import { techniqueArt } from './technique-art'

export type ComicSkill = {
  /** 漫画技能的唯一标识。 */
  id: string
  /** 资料库内展示的技能名称。 */
  name: string
  /** 技能所属分类。 */
  category: ComicCategory
  /** 与制作问题对应的主题。 */
  topic: string
  /** 区分笔记、对比和示例等资料类型。 */
  kind: 'note' | 'comparison' | 'example'
  /** 列表中的内容摘要。 */
  summary: string
  /** 技能阅读正文。 */
  body: string
  /** 按词检索时使用的补充信息。 */
  keywords: string
  /** 预览图地址，未配置时不展示图片。 */
  thumbnail?: string
  /** 关联条目的标识，空数组表示无关联。 */
  related: readonly string[]
}

const readingLinks: Record<string, [string, ...string[]]> = {
  'note-first-break': [
    '审稿 复盘 审稿模板 割裂 断片 补格 漏格 无剧本试读 连贯性 不连贯 跨格 衔接 断点 误读',
    'note-one-moment',
    'note-reading-path',
    'guide-cause',
  ],
  'note-one-moment': [
    '因果 合并 同框 拆格 怎么补格 补一格 动作结果 动作与反应',
    'guide-contact',
    'action-outcome',
    'note-weight',
  ],
  'note-space': [
    '瞬移 空间 站位 方位 方向 定场 转场 地标 跳轴 换机位 手的方向 大场景',
    'establish-space',
    'guide-route',
    'axis-change',
  ],
  'note-offscreen': [
    '画外动作 瞬移 多人 追逐 位移 交互 打斗',
    'ensemble-reestablish',
    'cooperative-blocking',
    'note-weight',
  ],
  'note-perception': [
    '声源 画外音 前置 预警 信息差 反应',
    'guide-witness',
    'character-knowledge',
    'guide-cause',
  ],
  'note-time': [
    '过夜 时间流逝 昼夜 天亮 转场 过渡',
    'same-place-time',
    'guide-shift',
    'time-ellipsis',
  ],
  'note-closeup': [
    '特写 插格 无效镜头 无效插格 铺垫 伏笔 情绪递进 高潮',
    'identity-clue',
    'script-depth',
    'emphasis',
  ],
  'note-reading-path': [
    '读序 漏读 翻页 手机 条漫 双页 排版',
    'wide-panel-placement',
    'double-spread',
    'scroll-reveal',
  ],
  'note-inertia': [
    '动作 力度 速度感 打击感 重心 运动方向',
    'motion-phases',
    'parallel-speed-lines',
    'impact-star',
  ],
  'note-weight': [
    '多人交互 双人互动 肢体 受力 接触 推开 位移 背人 体态 重量 支点 手的方向',
    'guide-ground',
    'guide-contact',
    'cooperative-blocking',
  ],
  'note-restraint': [
    '表演 夸张 神态 幅度 反应 情绪',
    'anticipation-reaction',
    'emotion-reversal',
    'dialogue-pauses',
  ],
  'note-sound': [
    '拟声词 音效字 字形 字重 拉长 物体 材质 声音',
    'sound-graphic',
    'guide-tone',
    'sound-bridge',
  ],
}

const buildSkill = (id: string, category: ComicCategory, topic: string): ComicSkill => {
  const base = { id, category, topic }
  const guide = guideById.get(id)
  if (guide) {
    return {
      ...base,
      kind: 'comparison',
      name: guide.name,
      summary: guide.symptom,
      keywords: [guide.keywords, guide.before, guide.after, guide.review].join(' '),
      thumbnail: guideFile(guide, 'after'),
      related: guideStudies[id] ?? [],
      body: [
        '## 可以这样改',
        guide.steps.map((step, index) => index + 1 + '. ' + step).join('\n'),
        '## 改完再读一遍',
        guide.check,
        '## 什么时候可以例外',
        guide.exception,
      ].join('\n\n'),
    }
  }

  const technique = techniqueById.get(id)
  if (technique) {
    const art = techniqueArt[id]
    return {
      ...base,
      kind: 'example',
      name: technique.name,
      summary: technique.use,
      keywords: [...technique.aliases, art?.compare?.question, art?.caption].join(' '),
      thumbnail: art?.file,
      related: [],
      body: [
        '## 逐格画法',
        technique.beats
          .map(({ title, direction }, i) => i + 1 + '. **' + title + '**　' + direction)
          .join('\n'),
        '## 检查画面',
        technique.caution,
      ].join('\n\n'),
    }
  }

  const source = notes[id as keyof typeof notes]
  if (!source) {
    throw new UserIssue('漫画技巧目录中没有对应资料 ' + id)
  }
  const [heading, summary, ...sections] = source.split('\n\n')
  const [keywords = '', ...related] = readingLinks[id] ?? []
  return {
    ...base,
    kind: 'note',
    name: heading.slice(2),
    summary,
    body: sections.join('\n\n'),
    keywords,
    related,
  }
}

export const comicSkills = comicTopics.flatMap(({ name, topics }) =>
  topics.flatMap((topic) => topic.ids.map((id) => buildSkill(id, name, topic.name))),
)
export const skillById = new Map(comicSkills.map((entry) => [entry.id, entry]))
export const comicCategories = comicTopics.map(({ name, description, topics }) => ({
  name,
  description,
  count: topics.reduce((sum, topic) => sum + topic.ids.length, 0),
  topics: topics.map((topic) => topic.name),
}))

// 一个案例可用于讲解多项技法，但只保留一个主归类。
/**
 * 查找与当前资料关联的漫画技能。
 * @example relatedSkills(item)
 */
export const relatedSkills = (item: ComicSkill) => {
  const ids = new Set([
    ...item.related,
    ...comicSkills.filter((entry) => entry.related.includes(item.id)).map((entry) => entry.id),
  ])
  return [...ids].flatMap((id) => skillById.get(id) ?? [])
}

/**
 * 整理技能的可搜索关键词。
 * @example skillKeywords(entry)
 */
export const skillKeywords = (entry: ComicSkill) => {
  const synonyms = entry.topic === '拟声与音量' ? '拟声词 拟声字 音效字' : ''
  return [entry.id, entry.category, entry.topic, synonyms, entry.summary, entry.keywords].join(' ')
}

const searchIndex = comicSkills.map((entry) => ({
  entry,
  name: entry.name.toLowerCase(),
  terms: skillKeywords(entry).toLowerCase(),
  body: entry.body.toLowerCase(),
}))

/**
 * 根据检索词、分类和主题筛选漫画技能。
 * @example findComicSkills(query, category, topic)
 */
export const findComicSkills = (query = '', category = '', topic = '') => {
  const text = query.toLowerCase().trim()
  const terms = text.split(/\s+/u).filter(Boolean)
  const isExactId = skillById.has(text)
  const hits: { entry: ComicSkill; score: number }[] = []
  for (const { entry, name, terms: metadata, body } of searchIndex) {
    if ((category && entry.category !== category) || (topic && entry.topic !== topic)) {
      continue
    }
    if (isExactId && entry.id !== text) {
      continue
    }
    let score = name === text ? 10 : 0
    for (const word of terms) {
      if (name.includes(word)) {
        score += 4
      } else if (metadata.includes(word)) {
        score += 2
      } else if (!body.includes(word)) {
        score = -1
        break
      }
    }
    if (score >= 0) {
      hits.push({ entry, score })
    }
  }
  return hits.sort((a, b) => b.score - a.score).map(({ entry }) => entry)
}

// 阅读器中的插图支持交互。复制文章或提供给只读助手时一起附上文字说明，方便没有原图的环境使用。
/**
 * 将漫画技能条目转换为 Markdown 阅读内容。
 * @example skillMarkdown(entry)
 */
export const skillMarkdown = (entry: ComicSkill) => {
  const parts = ['# ' + entry.name, entry.summary, entry.body]
  const guide = guideById.get(entry.id)
  if (guide) {
    parts.push(
      '## 前后对照',
      '**修改前**　' + guide.before,
      '**修改后**　' + guide.after,
      '## 审稿提示',
      guide.review,
    )
  }
  const technique = techniqueById.get(entry.id)
  if (technique) {
    const art = techniqueArt[entry.id]
    if (art) {
      parts.push('## 图例', art.caption)
    }
    for (const variant of art?.compare?.variants ?? []) {
      parts.push('**' + variant.label + '**　' + variant.note)
    }
    if (technique.sources.length) {
      parts.push(
        '## 参考来源',
        technique.sources
          .map((key) => {
            const { label, url } = techniqueSources[key]
            return '- ' + label + '　' + url
          })
          .join('\n'),
      )
    }
  }
  return parts.join('\n\n')
}
