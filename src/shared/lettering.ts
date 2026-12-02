import type { Asset, Layer, Page } from './model'
import { artworkLayers, isLayerVisible, orderedLayers } from './layers'
import { storyQuotations } from './story-layout'

export function speakerName(layer: Layer) {
  return layer.speaker ?? layer.name.match(/^(.+?)\s*·\s*对白$/u)?.[1].trim() ?? ''
}
export function speakerDesign(layer: Layer, assets: Asset[]) {
  if (layer.speakerDesignId !== undefined) return layer.speakerDesignId
  const name = speakerName(layer)
  const found = assets.filter(
    (a) =>
      a.kind === 'character' &&
      layer.referenceIds.includes(a.id) &&
      a.name.replace(/\s*[-·]\s*设计稿$/u, '') === name,
  )
  return found.length === 1 ? found[0].id : null
}
export function letteringBlocks(layer: Layer) {
  const lobes = layer.lobes ?? []
  return [...lobes.filter((l) => l.beforeBody), layer, ...lobes.filter((l) => !l.beforeBody)]
}
export function letteringParts(layer: Layer): string[] {
  return letteringBlocks(layer).map((block) => block.text)
}
export function letteringValues(layer: Layer) {
  return {
    parts: letteringParts(layer),
    speaker: speakerName(layer),
    order: layer.readingOrder ?? null,
  }
}

export function pageLettering(page: Page) {
  const layers = artworkLayers(page.layers, 'final')
  const byId = new Map(layers.map((l) => [l.id, l]))
  function printed(l: Layer) {
    if (!isLayerVisible(layers, l)) return false
    let ancestor: Layer | undefined = l
    while (ancestor) {
      if (!ancestor.opacity) return false
      ancestor = ancestor.folderId ? byId.get(ancestor.folderId) : undefined
    }
    return true
  }
  const scene = orderedLayers(layers)
  const byOrder = (a: Layer, b: Layer) => (a.readingOrder ?? 501) - (b.readingOrder ?? 501)
  const panels = scene.filter((l) => l.kind === 'panel').sort(byOrder)
  const rank = new Map(panels.map((p, i) => [p.id, i]))
  return scene
    .filter((l) => (l.kind === 'balloon' || l.kind === 'text') && printed(l))
    .map((l) => {
      const panel = l.parentId ? byId.get(l.parentId) : undefined
      const kind = letteringKind(l)
      return { layer: l, panel, kind, speaker: speakerName(l), parts: letteringParts(l) }
    })
    .sort(
      (a, b) =>
        (rank.get(a.panel?.id ?? '') ?? panels.length) -
          (rank.get(b.panel?.id ?? '') ?? panels.length) || byOrder(a.layer, b.layer),
    )
}
function letteringKind(l: Layer) {
  if (l.soundCurve) return '拟声字'
  if (l.balloonStyle === 'caption') return '旁白'
  if (l.kind === 'balloon' || speakerName(l)) return '对白'
  return '文字'
}
type Entry = ReturnType<typeof pageLettering>[number]
function normalize(s: string) {
  return s.replace(/[\r\n]/gu, '').trim()
}
export function auditDialogue(story: string, entries: Entry[]) {
  const quotes = storyQuotations(story)
    .map((q) => q.text)
    .filter(Boolean)
  const speech = entries
    .filter((e) => e.kind === '对白')
    .map((e) => ({ id: e.layer.id, text: normalize(e.parts.join('')) }))
    .filter((e) => e.text)
  const script = quotes.map(normalize)
  const printed = speech.map((e) => e.text)
  const starts: number[] = []
  let length = 0
  for (const s of printed) {
    starts.push(length)
    length += s.length
  }
  if (script.length && script.join('') === printed.join('')) {
    let position = 0
    return quotes.map((text, i) => {
      const at = position
      position += script[i].length
      const layerIds = speech
        .filter((e, j) => starts[j] < position && starts[j] + e.text.length > at)
        .map((e) => e.id)
      return { text, status: '顺序相符', layerId: layerIds[0], layerIds }
    })
  }
  const used = new Set<number>()
  const matches = script.map((target) => {
    for (let i = 0; i < speech.length; i++) {
      let combined = ''
      for (let j = i; j < speech.length && !used.has(j); j++) {
        combined += speech[j].text
        if (!target.startsWith(combined)) break
        if (combined === target) {
          for (let k = i; k <= j; k++) used.add(k)
          return { start: i, end: j }
        }
      }
    }
    return undefined
  })
  return quotes.map((text, i) => {
    const found = matches[i]
    if (!found) return { text, status: '未逐字对应', layerId: undefined, layerIds: [] }
    const reversed = matches.some((other, j) => other && (other.start - found.start) * (j - i) < 0)
    return {
      text,
      status: reversed ? '顺序有变' : '顺序相符',
      layerId: speech[found.start].id,
      layerIds: speech.slice(found.start, found.end + 1).map((e) => e.id),
    }
  })
}
