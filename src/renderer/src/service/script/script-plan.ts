/** 根据说话人、原句和画格范围生成剧本排字方案与来源标识。 */
import { UserIssue, outcome } from '@/shared/outcome'
import { defaultTail } from '@/shared/lettering/balloon-geometry'
import { visiblePrintLayers } from '@/shared/asset/design-features'
import { isLayerLocked } from '@/shared/layer/layers'
import { letteringOutline } from '@/shared/lettering/dialogue'
import { makeLayer, type Layer, type Page, type StoryLink } from '@/shared/model'
import { layerPaperPoint, panelVertices, type Point } from '@/shared/panel/panel-geometry'
import { readingPanels, type Direction } from '@/shared/panel/panel-order'
import type { ScriptEntry } from '@/shared/script/script-lines'
import { validSoundText } from '@/shared/lettering/sound-lettering'
import { arrangeSound, soundType, suggestSound } from '@/shared/lettering/sound-presets'
import { lineSnapshot, resolveStoryAnchor, storyAnchor } from '@/shared/script/story-links'
import { layoutBalloonText } from '@/renderer/src/service/lettering'

type Box = {
  left: number
  top: number
  right: number
  bottom: number
}
type Request = {
  row: ScriptEntry
  panelId: string
  point?: { x: number; y: number }
}
export type PlacedLine = {
  /** 放置脚本台词后得到的图层。 */
  layer: Layer
  /** 台词与脚本原文的定位关联。 */
  link: StoryLink
}

const bounds = (points: Point[], pad = 0): Box => {
  const x = points.map((p) => p[0])
  const y = points.map((p) => p[1])
  return {
    left: Math.min(...x) - pad,
    right: Math.max(...x) + pad,
    top: Math.min(...y) - pad,
    bottom: Math.max(...y) + pad,
  }
}

const span = (points: Point[], y: number) => {
  let left = Infinity
  let right = -Infinity
  for (const [i, [x1, y1]] of points.entries()) {
    const [x2, y2] = points[(i + 1) % points.length]
    if (y1 === y2 || y < Math.min(y1, y2) || y > Math.max(y1, y2)) {
      continue
    }
    const x = x1 + ((y - y1) * (x2 - x1)) / (y2 - y1)
    left = Math.min(left, x)
    right = Math.max(right, x)
  }
  return { left, right }
}

// 凸画格内取文字块上沿和下沿两个区间的交集，即使格边倾斜也能让四角留在框内。
const position = ({
  page,
  panel,
  layer,
  used,
  direction,
  point,
}: {
  page: Page
  panel: Layer
  layer: Layer
  used: Box[]
  direction: Direction
  point?: Request['point']
}) => {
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
  for (let i = 1; i < 20; i++) {
    ys.add(top + ((bottom - top) * i) / 20)
  }
  const obstacles = used.filter(
    (b) => b.right > box.left && b.left < box.right && b.top < box.bottom && b.bottom > box.top,
  )
  for (const b of obstacles) {
    if (b.bottom >= top && b.bottom <= bottom) {
      ys.add(b.bottom)
    }
    if (b.top - h >= top && b.top - h <= bottom) {
      ys.add(b.top - h)
    }
  }
  let best: { x: number; y: number; score: number } | undefined
  for (const y of ys) {
    const a = span(vertices, y)
    const b = span(vertices, y + h)
    const left = Math.max(0, a.left, b.left)
    const right = Math.min(page.width, a.right, b.right) - w
    if (left > right) {
      continue
    }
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
      if (x < left || x > right || row.some((o) => o.left < x + w && o.right > x)) {
        continue
      }
      const score = point
        ? Math.hypot(x - desired, y - startY)
        : y - top + 0.28 * (direction === 'rtl' ? box.right - x - w : x - box.left)
      if (!best || score < best.score) {
        best = { x, y, score }
      }
      if (score === 0) {
        break
      }
    }
    if (best?.score === 0) {
      break
    }
  }
  if (best) return { ...layer, x: best.x - shape.left, y: best.y - shape.top }
}

const lineLayer = ({
  row,
  panel,
  direction,
  isVertical: vertical,
}: {
  row: ScriptEntry
  panel: Layer
  direction: Direction
  isVertical?: boolean
}) => {
  const isCaption = row.speaker === '旁白'
  const isSound = ['拟声', '拟声字'].includes(row.speaker)
  if (isSound && !validSoundText(row.text)) {
    throw new UserIssue('拟声字需要 1 至 96 个单行字符')
  }
  const tail = defaultTail()
  const style = isCaption ? 'caption' : 'organic'
  if (direction === 'rtl') {
    tail.tip[0] = 1 - tail.tip[0]
    tail.bend[0] = 1 - tail.bend[0]
  }
  return makeLayer(isSound ? 'text' : 'balloon', {
    x: 0,
    y: 0,
    parentId: panel.id,
    folderId: panel.folderId,
    name: row.speaker ? row.speaker + ' · 原文' : '原句台词',
    text: row.text,
    speaker: isCaption || isSound ? '' : row.speaker,
    balloonStyle: isSound ? undefined : style,
    tails: isCaption || isSound ? undefined : [tail],
    autoFit: !isSound,
    balanceDialogue: !isSound,
    textPadding: 10,
    ...(vertical !== undefined && !isSound ? { vertical } : {}),
    ...(isSound ? { ...soundType(suggestSound(row.text)), strokeWidth: 0 } : {}),
  })
}

const candidate = (base: Layer, scale: number) => {
  const units = Array.from(base.text).length
  const size = base.fontSize * scale
  if (base.soundCurve) {
    const compact = arrangeSound({
      ...base,
      fontSize: Math.max(10, Math.round(size * 1.35)),
    })
    return { ...compact, x: 0, y: 0 }
  }
  const isCaption = base.balloonStyle === 'caption'
  const columns = Math.min(14, Math.max(3, Math.ceil(Math.sqrt(units * 2.4))))
  const rows = Math.max(1, Math.ceil(units / columns))
  const inset = isCaption ? 1 : 0.7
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

/**
 * 按阅读方向安排多条脚本台词，分别记录可执行修改和无法放置的原因。
 * @example planScriptLines({ page, requests, direction, isVertical })
 */
export const planScriptLines = ({
  page,
  requests,
  direction,
  isVertical: vertical,
}: {
  page: Page
  requests: Request[]
  direction: Direction
  isVertical?: boolean
}) => {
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
      if (!panel || isLayerLocked(page.layers, panel)) {
        throw new UserIssue('画格已隐藏或锁定')
      }
      if (page.layers.length + entries.length >= 500) {
        throw new UserIssue('本页图层已达上限')
      }
      if (source.slice(row.from, row.from + row.text.length) !== row.text) {
        throw new UserIssue('原文已变更')
      }
      const anchor = storyAnchor(source, row.from, row.from + row.text.length)
      if (resolveStoryAnchor(source, anchor) !== row.from) {
        throw new UserIssue('重复原句无法区分，请补充上下文')
      }
      const base = lineLayer({ row, panel, direction, isVertical: vertical })
      let layer: Layer | undefined
      for (const scale of [1, 0.88, 0.76, 0.64, 0.52, 0.4]) {
        const trial = candidate(base, scale)
        if (trial.width > page.width || trial.height > page.height) {
          continue
        }
        const found = position({ page, panel, layer: trial, used: obstacles, direction, point })
        if (!found) {
          continue
        }
        if (!found.soundCurve) {
          const fit = layoutBalloonText({ layer: found })
          if (fit.overflow || fit.size < 10) {
            continue
          }
        }
        layer = found
        break
      }
      if (!layer) {
        throw new UserIssue('空间不足，请换格或拆短台词')
      }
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
      failed.set(row.from, outcome.fromIssue(e, '无法安排这句台词').message)
    }
  }
  return { entries, failed }
}
