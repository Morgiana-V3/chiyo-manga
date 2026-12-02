import { computed } from 'vue'
import { defaultTail } from '../../../shared/balloon-geometry'
import { isLayerLocked } from '../../../shared/layers'
import { makeLayer, type Layer } from '../../../shared/model'
import { defaultSoundCurve, validSoundText } from '../../../shared/sound-lettering'
import { lineSnapshot, resolveStoryAnchor, storyAnchor } from '../../../shared/story-links'
import { storyQuotations } from '../../../shared/story-layout'
import { error, execute, page, state } from '../editor'

export const scriptLineMime = 'application/x-chiyo-script-line'

function extractLines(source: string) {
  const quotations = storyQuotations(source)
  const rows = quotations.flatMap(({ text, quotation, start }) => {
    if (!text) {
      return []
    }
    const from = start + quotation.indexOf(text, 1)
    const prefix = source.slice(source.lastIndexOf('\n', start - 1) + 1, start)
    const speaker = prefix.match(/^\s*(.{1,100}?)[：:]\s*$/u)?.[1]?.trim() ?? ''
    return [{ text, from, speaker }]
  })
  for (const match of source.matchAll(/^[\t ]*([^\r\n：:]{1,100})[：:][\t ]*([^\r\n]+)$/gmu)) {
    const text = match[2].trim()
    const from = match.index + match[0].lastIndexOf(match[2]) + match[2].indexOf(text)
    if (
      text &&
      !rows.some((row) => row.from >= match.index && row.from < match.index + match[0].length)
    ) {
      rows.push({ text, from, speaker: match[1].trim() })
    }
  }
  return rows.sort((a, b) => a.from - b.from)
}

export const scriptLines = computed(() => {
  const source = page.value?.story ?? ''
  const links = page.value?.storyLinks ?? []
  const layerIds = new Set(page.value?.layers.map((layer) => layer.id))
  const placed = new Set(
    links
      .filter((link) => layerIds.has(link.targetId))
      .map((link) => resolveStoryAnchor(source, link.anchor)),
  )
  return extractLines(source).map((entry) => ({ ...entry, placed: placed.has(entry.from) }))
})

export async function placeScriptLine(
  offset: number,
  panel: Layer,
  point?: { x: number; y: number },
) {
  const target = page.value
  const row = scriptLines.value.find((entry) => entry.from === offset && !entry.placed)
  const source = target?.story
  if (!target || !row || !source || state.value?.busy || isLayerLocked(target.layers, panel)) {
    return
  }
  const caption = row.speaker === '旁白'
  const sound = row.speaker === '拟声' || row.speaker === '拟声字'
  if (sound && !validSoundText(row.text)) {
    error.value = '拟声字需要 1 至 96 个单行字符'
    return
  }
  const balloonStyle = caption ? 'caption' : 'organic'
  const width = Math.min(300, Math.max(8, panel.width * 0.75))
  const height = Math.min(180, Math.max(8, panel.height * 0.58))
  const x = Math.max(
    panel.x,
    Math.min(panel.x + panel.width - width, (point?.x ?? panel.x + panel.width / 2) - width / 2),
  )
  const y = Math.max(
    panel.y,
    Math.min(
      panel.y + panel.height - height,
      (point?.y ?? panel.y + panel.height / 3) - height / 2,
    ),
  )
  const layer = makeLayer(sound ? 'text' : 'balloon', {
    x,
    y,
    width,
    height,
    rotation: panel.rotation,
    parentId: panel.id,
    folderId: panel.folderId,
    name: row.speaker ? row.speaker + ' · 原文' : '原句台词',
    text: row.text,
    speaker: caption || sound ? '' : row.speaker,
    balloonStyle: sound ? undefined : balloonStyle,
    tails: caption || sound ? undefined : [defaultTail()],
    autoFit: !sound,
    soundCurve: sound ? defaultSoundCurve('impact') : undefined,
  })
  const revision = state.value?.project.revision
  await execute(
    {
      type: 'story.place',
      pageId: target.id,
      layer,
      link: {
        id: crypto.randomUUID(),
        targetId: layer.id,
        mode: 'literal',
        anchor: storyAnchor(source, row.from, row.from + row.text.length),
        snapshot: lineSnapshot(layer),
        note: '',
      },
    },
    revision,
  )
  return !error.value
}
