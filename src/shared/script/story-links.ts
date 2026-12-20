/** 通过原文片段和位置标识找回剧本来源，维护台词与画面说明的关联。 */
import type { Layer, Page, StoryAnchor, StoryLink } from '@/shared/schema/project'
import { UserIssue } from '@/shared/outcome'
import { letteringParts, speakerName } from '@/shared/lettering/dialogue'
import { visiblePrintLayers } from '@/shared/asset/design-features'

import { scriptIndex } from './script-entries'

export type { StoryLink } from '@/shared/model'

const offsets = (story: string, text: string) => {
  const hits: number[] = []
  if (!text) return hits
  for (let i = story.indexOf(text); i >= 0; i = story.indexOf(text, i + 1)) {
    hits.push(i)
  }
  return hits
}

/**
 * 为选中的原文片段建立包含前后文的定位信息。
 * @example storyAnchor(story, from, to)
 */
export const storyAnchor = (story: string, from: number, to: number): StoryAnchor => {
  const text = story.slice(from, to)
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to > story.length ||
    !text.trim()
  ) {
    throw new UserIssue('请在原文中选取片段')
  }
  return {
    at: from,
    text,
    before: story.slice(Math.max(0, from - 32), from),
    after: story.slice(to, to + 32),
    unique: offsets(story, text).length === 1,
  }
}

/**
 * 利用引文和前后文在新脚本中定位原句，无法唯一定位时返回负值。
 * @example const offset = resolveStoryAnchor(story, anchor)
 */
export const resolveStoryAnchor = (story: string, a: StoryAnchor) => {
  const hits = offsets(story, a.text)
  const matches = hits.filter(
    (i) =>
      (a.before ? story.slice(0, i).endsWith(a.before) : i === 0) &&
      (a.after
        ? story.slice(i + a.text.length).startsWith(a.after)
        : i + a.text.length === story.length),
  )
  if (matches.length === 1) return matches[0]
  if (hits.length === 1 && a.unique) return hits[0]
  return -1
}

/**
 * 记录文字图层当前内容，用于后续判断原文是否已修改。
 * @example lineSnapshot(l)
 */
export const lineSnapshot = (l: Layer) => {
  return JSON.stringify([l.kind, speakerName(l), ...letteringParts(l)])
}

// 扩写后的句子可能仍包含完整旧引语。在作者决定保留哪一版前，先为原句保留位置。
/**
 * 定位已关联台词在本页脚本中的位置。
 * @example linkedScriptPosition(page, link)
 */
export const linkedScriptPosition = (page: Page, link: StoryLink) => {
  const at = resolveStoryAnchor(page.story ?? '', link.anchor)
  if (at < 0 || link.scriptSpeaker === undefined || link.mode === 'visual') return at
  const index = scriptIndex(page)
  if (index.byStart.has(at)) return at
  return (
    index.rows.find(
      (entry) => entry.from < at && at + link.anchor.text.length <= entry.from + entry.text.length,
    )?.from ?? at
  )
}

/**
 * 更新页面脚本并重新核对已有的原文关联。
 * @example updateStory(page, '她穿过站台。')
 */
export const updateStory = (page: Page, text: string) => {
  if (page.story === text) return
  // 旧书稿只升级完全匹配的整行关联。任意摘录和画面引用仍锚定到原始片段。
  for (const link of page.storyLinks ?? []) {
    if (link.mode === 'visual' || link.scriptSpeaker !== undefined) {
      continue
    }
    const at = resolveStoryAnchor(page.story ?? '', link.anchor)
    const entry = scriptIndex(page).byStart.get(at)
    if (entry?.text === link.anchor.text) {
      link.scriptSpeaker = entry.speaker
    }
  }
  page.story = text
}
const literal = (s: string) => {
  return s
    .replace(/^[“「"]([\s\S]*)[”」"]$/u, '$1')
    .replace(/[\r\n]/gu, '')
    .trim()
}

/**
 * 按关联模式筛选可与原文建立联系的可见图层。
 * @example linkedTargets(page, mode)
 */
export const linkedTargets = (page: Page, mode: StoryLink['mode']) => {
  return visiblePrintLayers(page).filter((l) =>
    mode === 'visual' ? l.kind === 'panel' : l.kind === 'balloon' || l.kind === 'text',
  )
}

/**
 * 检查脚本引用和画面标记是否仍然有效。
 * @example storyLinkIssue(page, link, visualHash)
 */
export const storyLinkIssue = (page: Page, link: StoryLink, visualHash?: string) => {
  const at = resolveStoryAnchor(page.story ?? '', link.anchor)
  if (at < 0) return '原文已改或重句无法定位'
  const layer = linkedTargets(page, link.mode).find((l) => l.id === link.targetId)
  if (!layer) return '对应图层已移除或未出稿'
  if (link.mode === 'visual')
    return visualHash !== undefined && visualHash !== link.snapshot ? '画格已变，需复核' : ''
  if (link.scriptSpeaker !== undefined) {
    const entry = scriptIndex(page).byStart.get(at)
    if (!entry || entry.text !== link.anchor.text) return '剧本原句已修改'
    if (entry.speaker !== link.scriptSpeaker) return '剧本说话人已修改'
  }
  if (lineSnapshot(layer) !== link.snapshot) return '台词或说话人已变，需复核'
  if (
    link.mode === 'literal' &&
    literal(link.anchor.text) !== literal(letteringParts(layer).join(''))
  )
    return '成页文字与原句不同'
  return ''
}

/**
 * 按已关联片段计算原文覆盖量、总量和各段范围。
 * @example storyCoverage(story, anchors)
 */
export const storyCoverage = (story: string, anchors: StoryAnchor[]) => {
  const mask = new Uint8Array(story.length)
  for (const a of anchors) {
    const at = resolveStoryAnchor(story, a)
    if (at >= 0) {
      mask.fill(1, at, at + a.text.length)
    }
  }
  let total = 0
  let covered = 0
  let offset = 0
  const segments: { start: number; text: string; covered: boolean }[] = []
  for (const c of story) {
    const isMarked = !!mask[offset]
    const last = segments.at(-1)
    if (last?.covered === isMarked) {
      last.text += c
    } else {
      segments.push({ start: offset, text: c, covered: isMarked })
    }
    if (/[\p{L}\p{N}\p{S}]/u.test(c)) {
      total++
      if (isMarked) {
        covered++
      }
    }
    offset += c.length
  }
  return { covered, total, segments }
}
