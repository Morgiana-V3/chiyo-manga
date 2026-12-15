import type { Asset, Layer, Page, ScriptCorrection, StoryLink } from './model'
import { scriptIndex, type ScriptEntry } from './script-entries'
import { isLayerLocked } from './layers'
import { speakerDesign, speakerName } from './lettering'
import {
  lineSnapshot,
  linkedScriptPosition,
  linkedTargets,
  resolveStoryAnchor,
  storyAnchor,
  storyLinkIssue,
} from './story-links'
import { validSoundText } from './sound-lettering'
import { soundEdit } from './sound-presets'

// A manually linked excerpt can be shorter than a line, or outside the
// dialogue entirely. Retain that exact range when confirming an adaptation.
function originalExcerpt(page: Page, link: StoryLink) {
  if (link.scriptSpeaker !== undefined) return
  const from = resolveStoryAnchor(page.story ?? '', link.anchor)
  if (from < 0 || scriptIndex(page).byStart.get(from)?.text === link.anchor.text) return
  return { from, text: link.anchor.text, speaker: '' }
}

export function scriptDifferences(page: Page) {
  const layers = new Map(page.layers.map((layer) => [layer.id, layer]))
  const visible = new Set(linkedTargets(page, 'literal').map((l) => l.id))
  const entries = scriptIndex(page).byStart
  return (page.storyLinks ?? []).flatMap((link) => {
    if (link.mode === 'visual') return []
    const issue = storyLinkIssue(page, link)
    if (!issue) return []
    const layer = layers.get(link.targetId)
    const excerpt = originalExcerpt(page, link)
    return [
      {
        link,
        layer,
        issue,
        visible: visible.has(link.targetId),
        locked: !!layer && isLayerLocked(page.layers, layer),
        excerpt,
        entry: excerpt ?? entries.get(linkedScriptPosition(page, link)),
      },
    ]
  })
}

function useLine(layer: Layer, entry: ScriptEntry, assets: Asset[]) {
  if (layer.lobes?.length) throw new Error('连体气泡请逐段校改，或保留成页文字')
  if (layer.soundCurve && !validSoundText(entry.text))
    throw new Error('拟声字只支持 1 至 96 个单行字符')
  const updated = { ...layer, ...soundEdit(layer, { text: entry.text }) }
  const speaker = entry.speaker
  if (
    speaker &&
    !['旁白', '拟声', '拟声字'].includes(speaker) &&
    layer.kind === 'balloon' &&
    layer.balloonStyle !== 'caption'
  ) {
    const was = speakerName(layer)
    if (was !== speaker && speakerDesign(layer, assets))
      throw new Error('此句绑定了人物设计稿，请先核对说话人')
    if (layer.name === was + ' · 原文' || layer.name === was + ' · 对白')
      updated.name = speaker + layer.name.slice(was.length)
    updated.speaker = speaker
  }
  return updated
}

// Used for both the paper preview and the command. Never touch the original
// layer until all choices can be applied to the same source and composition.
export function reconcileScript(page: Page, assets: Asset[], edits: ScriptCorrection[]): Page {
  const links = new Map((page.storyLinks ?? []).map((link) => [link.id, link]))
  const layers = new Map(page.layers.map((layer) => [layer.id, layer]))
  const selected = new Set(edits.map((edit) => edit.id))
  if (selected.size !== edits.length) throw new Error('同一条对应只能处理一次')
  const taken = new Set<number>()
  for (const link of links.values()) {
    if (link.mode !== 'visual' && layers.has(link.targetId) && !selected.has(link.id))
      taken.add(linkedScriptPosition(page, link))
  }
  const visible = new Set(linkedTargets(page, 'literal').map((l) => l.id))
  const { source, byStart } = scriptIndex(page)
  const changed = new Map<string, ScriptCorrection['mode']>()
  for (const edit of edits) {
    const link = links.get(edit.id)
    if (!link || link.mode === 'visual') throw new Error('原句对应已变更，请重新核对')
    const layer = layers.get(link.targetId)
    if (layer && isLayerLocked(page.layers, layer))
      throw new Error('请先解锁「' + layer.name + '」')
    if (edit.mode === 'unlink') {
      links.delete(link.id)
      continue
    }
    if (!layer || !visible.has(layer.id)) throw new Error('成页文字已移除或隐藏，只能解除对应')
    if (changed.has(layer.id) && (edit.mode === 'literal' || changed.get(layer.id) === 'literal'))
      throw new Error('同一条成页台词只能采用一句剧本')
    if (
      edit.mode === 'literal' &&
      [...links.values()].some((l) => l.targetId === layer.id && !selected.has(l.id))
    )
      throw new Error('这条台词对应多句剧本，请先解除多余的对应')
    if (taken.has(edit.from)) throw new Error('这句剧本已对应其他台词')
    const original = originalExcerpt(page, link)
    const excerpt = original?.from === edit.from ? original : undefined
    const entry = excerpt ?? byStart.get(edit.from)
    if (!entry) throw new Error('请重新选择剧本中的原句')
    const next = edit.mode === 'literal' ? useLine(layer, entry, assets) : layer
    const revised: StoryLink = {
      ...link,
      mode: edit.mode,
      anchor: storyAnchor(source, entry.from, entry.from + entry.text.length),
      scriptSpeaker: excerpt ? undefined : entry.speaker,
      snapshot: lineSnapshot(next),
    }
    changed.set(layer.id, edit.mode)
    layers.set(layer.id, next)
    taken.add(edit.from)
    links.set(link.id, revised)
  }
  const result = { ...page, layers: [...layers.values()], storyLinks: [...links.values()] }
  for (const link of result.storyLinks) {
    if (!selected.has(link.id)) continue
    const issue = storyLinkIssue(result, link)
    if (issue) throw new Error(issue)
  }
  return result
}
