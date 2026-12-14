import { defaultTail } from '../../../shared/balloon-geometry'
import { visiblePrintLayers } from '../../../shared/design-features'
import { isLayerLocked } from '../../../shared/layers'
import { letteringOutline } from '../../../shared/lettering'
import { makeLayer, type Layer, type Page, type StoryLink } from '../../../shared/model'
import { layerPaperPoint, panelVertices, type Point } from '../../../shared/panel-geometry'
import { readingPanels, type Direction } from '../../../shared/panel-order'
import type { ScriptEntry } from '../../../shared/script-lines'
import { defaultSoundCurve, fitSoundBounds, validSoundText } from '../../../shared/sound-lettering'
import { lineSnapshot, resolveStoryAnchor, storyAnchor } from '../../../shared/story-links'
import { layoutBalloonText } from '../balloon-text'

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}
interface Request {
  row: ScriptEntry
  panelId: string
  point?: { x: number; y: number }
}
export interface PlacedLine {
  layer: Layer
  link: StoryLink
}

function bounds(points: Point[], pad = 0): Box {
  const x = points.map((p) => p[0])
  const y = points.map((p) => p[1])
  return {
    left: Math.min(...x) - pad,
    right: Math.max(...x) + pad,
    top: Math.min(...y) - pad,
    bottom: Math.max(...y) + pad,
  }
}

function span(points: Point[], y: number) {
  let left = Infinity
  let right = -Infinity
  for (const [i, [x1, y1]] of points.entries()) {
    const [x2, y2] = points[(i + 1) % points.length]
    if (y1 === y2 || y < Math.min(y1, y2) || y > Math.max(y1, y2)) continue
    const x = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  return { left, right }
}

// The frame is convex. Intersecting its spans at the top and bottom of the
// proposed block keeps every corner inside, including on a diagonal split.
function position(
  page: Page,
  panel: Layer,
  layer: Layer,
  used: Box[],
  direction: Direction,
  point?: Request['point'],
) {
  const vertices = panelVertices(panel).map(([x, y]) =>
    layerPaperPoint(panel, [x * panel.width, y * panel.height]),
  )
  const box = bounds(vertices)
  const pad = Math.max(6, Math.ceil((panel.strokeWidth + layer.strokeWidth) / 2) + 3)
  const shape = bounds(letteringOutline(layer), pad)
  const w = shape.right - shape.left
  const h = shape.bottom - shape.top
  const top = Math.max(0, box.top)
  const bottom = Math.min(page.height, box.bottom) - h
  if (bottom < top || box.right - box.left < w) return
  const startY = point ? point.y + shape.top - layer.height / 2 : top
  const ys = new Set([Math.min(bottom, Math.max(top, startY)), top, bottom])
  for (let i = 1; i < 20; i++) ys.add(top + ((bottom - top) * i) / 20)
  const obstacles = used.filter(
    (b) => b.right > box.left && b.left < box.right && b.top < box.bottom && b.bottom > box.top,
  )
  for (const b of obstacles) {
    if (b.bottom >= top && b.bottom <= bottom) ys.add(b.bottom)
    if (b.top - h >= top && b.top - h <= bottom) ys.add(b.top - h)
  }
  let best: { x: number; y: number; score: number } | undefined
  for (const y of ys) {
    const a = span(vertices, y)
    const b = span(vertices, y + h)
    const left = Math.max(0, a.left, b.left)
    const right = Math.min(page.width, a.right, b.right) - w
    if (left > right) continue
    const row = obstacles.filter((o) => o.bottom > y && o.top < y + h)
    const leading = direction === 'rtl' ? right : left
    const desired = point ? point.x + shape.left - layer.width / 2 : leading
    const xs = [
      Math.min(right, Math.max(left, desired)),
      left,
      right,
      ...row.flatMap((o) => [o.left - w, o.right]),
    ]
    for (const x of xs) {
      if (x < left || x > right || row.some((o) => o.left < x + w && o.right > x)) continue
      const score = point
        ? Math.hypot(x - desired, y - startY)
        : y - top + 0.28 * (direction === 'rtl' ? box.right - x - w : x - box.left)
      if (!best || score < best.score) best = { x, y, score }
      if (score === 0) break
    }
    if (best?.score === 0) break
  }
  if (best) return { ...layer, x: best.x - shape.left, y: best.y - shape.top }
}

function lineLayer(row: ScriptEntry, panel: Layer, direction: Direction, vertical?: boolean) {
  const caption = row.speaker === '旁白'
  const sound = ['拟声', '拟声字'].includes(row.speaker)
  if (sound && !validSoundText(row.text)) throw new Error('拟声字需要 1 至 96 个单行字符')
  const tail = defaultTail()
  const style = caption ? 'caption' : 'organic'
  if (direction === 'rtl') {
    tail.tip[0] = 1 - tail.tip[0]
    tail.bend[0] = 1 - tail.bend[0]
  }
  return makeLayer(sound ? 'text' : 'balloon', {
    x: 0,
    y: 0,
    parentId: panel.id,
    folderId: panel.folderId,
    name: row.speaker ? row.speaker + ' · 原文' : '原句台词',
    text: row.text,
    speaker: caption || sound ? '' : row.speaker,
    balloonStyle: sound ? undefined : style,
    tails: caption || sound ? undefined : [tail],
    autoFit: !sound,
    balanceDialogue: !sound,
    textPadding: 10,
    ...(vertical !== undefined && !sound ? { vertical } : {}),
    ...(sound ? { soundCurve: defaultSoundCurve(), fontFamily: 'sfx-impact', strokeWidth: 0 } : {}),
  })
}

function candidate(base: Layer, scale: number) {
  const units = Array.from(base.text).length
  const size = base.fontSize * scale
  if (base.soundCurve) {
    const compact = fitSoundBounds({
      ...base,
      fontSize: Math.max(10, Math.round(size * 1.35)),
      width: Math.max(74, units * size * 1.7),
      height: Math.max(50, size * 3),
    })
    return { ...compact, x: 0, y: 0 }
  }
  const caption = base.balloonStyle === 'caption'
  const columns = Math.min(14, Math.max(3, Math.ceil(Math.sqrt(units * 2.4))))
  const rows = Math.max(1, Math.ceil(units / columns))
  const inset = caption ? 1 : 0.7
  const padding = Math.max(4, Math.round(10 * scale))
  const across = Math.ceil((size * columns * 1.03 + padding * 2) / inset)
  const down = Math.ceil((size * rows * 1.36 + padding * 2) / inset)
  return {
    ...base,
    textPadding: padding,
    width: base.vertical ? down : across,
    height: base.vertical ? across : down,
  }
}

export function planScriptLines(
  page: Page,
  requests: Request[],
  direction: Direction,
  vertical?: boolean,
) {
  const panels = new Map(readingPanels(page, direction).map((p) => [p.id, p]))
  const obstacles = visiblePrintLayers(page)
    .filter((l) => l.kind === 'balloon' || l.kind === 'text')
    .map((l) => bounds(letteringOutline(l), l.strokeWidth / 2 + 3))
  const entries: PlacedLine[] = []
  const failed = new Map<number, string>()
  const source = page.story ?? ''
  for (const { row, panelId, point } of requests) {
    try {
      const panel = panels.get(panelId)
      if (!panel || isLayerLocked(page.layers, panel)) throw new Error('画格已隐藏或锁定')
      if (page.layers.length + entries.length >= 500) throw new Error('本页图层已达上限')
      if (source.slice(row.from, row.from + row.text.length) !== row.text)
        throw new Error('原文已变更')
      const anchor = storyAnchor(source, row.from, row.from + row.text.length)
      if (resolveStoryAnchor(source, anchor) !== row.from)
        throw new Error('重复原句无法区分，请补充上下文')
      const base = lineLayer(row, panel, direction, vertical)
      let layer: Layer | undefined
      for (const scale of [1, 0.88, 0.76, 0.64, 0.52, 0.4]) {
        const trial = candidate(base, scale)
        if (trial.width > page.width || trial.height > page.height) continue
        const found = position(page, panel, trial, obstacles, direction, point)
        if (!found) continue
        if (!found.soundCurve) {
          const fit = layoutBalloonText(found)
          if (fit.overflow || fit.size < 10) continue
        }
        layer = found
        break
      }
      if (!layer) throw new Error('空间不足，请换格或拆短台词')
      obstacles.push(bounds(letteringOutline(layer), layer.strokeWidth / 2 + 3))
      entries.push({
        layer,
        link: {
          id: crypto.randomUUID(),
          targetId: layer.id,
          mode: 'literal',
          scriptSpeaker: row.speaker,
          anchor,
          snapshot: lineSnapshot(layer),
          note: '',
        },
      })
    } catch (e) {
      failed.set(row.from, e instanceof Error ? e.message : '无法安排这句台词')
    }
  }
  return { entries, failed }
}
