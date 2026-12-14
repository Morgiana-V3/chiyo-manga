export type { StoryAnchor, StoryLink } from './model'
import type { Layer, Page, StoryAnchor, StoryLink } from './model'
import { letteringParts, speakerName } from './lettering'
import { visiblePrintLayers } from './design-features'
import { scriptIndex } from './script-entries'
export const linkModes = { literal: '原句台词', adapt: '改写台词', visual: '画面交代' } as const
function offsets(story: string, text: string) {
  const hits: number[] = []
  if (!text) return hits
  for (let i = story.indexOf(text); i >= 0; i = story.indexOf(text, i + 1)) hits.push(i)
  return hits
}
export function storyAnchor(story: string, from: number, to: number): StoryAnchor {
  const text = story.slice(from, to)
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to > story.length ||
    !text.trim()
  )
    throw new Error('请在原文中选取片段')
  return {
    at: from,
    text,
    before: story.slice(Math.max(0, from - 32), from),
    after: story.slice(to, to + 32),
    unique: offsets(story, text).length === 1,
  }
}
export function resolveStoryAnchor(story: string, a: StoryAnchor) {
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
export function lineSnapshot(l: Layer) {
  return JSON.stringify([l.kind, speakerName(l), ...letteringParts(l)])
}

// An extended sentence may still contain the complete old quotation. Reserve
// its slot while the author decides which text to keep.
export function linkedScriptPosition(page: Page, link: StoryLink) {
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

export function updateStory(page: Page, text: string) {
  if (page.story === text) return
  // Upgrade only exact whole-line links from older manuscripts. Keep arbitrary
  // excerpts and visual references anchored to their original fragments.
  for (const link of page.storyLinks ?? []) {
    if (link.mode === 'visual' || link.scriptSpeaker !== undefined) continue
    const at = resolveStoryAnchor(page.story ?? '', link.anchor)
    const entry = scriptIndex(page).byStart.get(at)
    if (entry?.text === link.anchor.text) link.scriptSpeaker = entry.speaker
  }
  page.story = text
}
function literal(s: string) {
  return s
    .replace(/^[“「"]([\s\S]*)[”」"]$/u, '$1')
    .replace(/[\r\n]/gu, '')
    .trim()
}
export function linkedTargets(page: Page, mode: StoryLink['mode']) {
  return visiblePrintLayers(page).filter((l) =>
    mode === 'visual' ? l.kind === 'panel' : l.kind === 'balloon' || l.kind === 'text',
  )
}
export function storyLinkIssue(page: Page, link: StoryLink, visualHash?: string) {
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
export function storyCoverage(story: string, anchors: StoryAnchor[]) {
  const mask = new Uint8Array(story.length)
  for (const a of anchors) {
    const at = resolveStoryAnchor(story, a)
    if (at >= 0) mask.fill(1, at, at + a.text.length)
  }
  let total = 0
  let covered = 0
  let offset = 0
  const segments: { start: number; text: string; covered: boolean }[] = []
  for (const c of story) {
    const marked = !!mask[offset]
    const last = segments.at(-1)
    if (last?.covered === marked) last.text += c
    else segments.push({ start: offset, text: c, covered: marked })
    if (/[\p{L}\p{N}\p{S}]/u.test(c)) {
      total++
      if (marked) covered++
    }
    offset += c.length
  }
  return { covered, total, segments }
}
