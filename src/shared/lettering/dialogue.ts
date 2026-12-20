/** 组合对白气泡的字框、轮廓和多段形状，计算纸面排字与裁切所需的路径。 */
import type { Asset, Layer, Page } from '@/shared/schema/project'
import type { Point } from '@/shared/polygon'
import { artworkLayers, isLayerVisible, orderedLayers } from '@/shared/layer/layers'
import { layerPaperPoint } from '@/shared/panel/panel-geometry'
import { readingPanels, type Direction } from '@/shared/panel/panel-order'
import { storyQuotations } from '@/shared/script/story-layout'

import {
  outlineNodes,
  balloonBody,
  balloonStyles,
  balloonPolygons,
  balloonPath,
} from './balloon-geometry'

export const dialogueStyles = {
  ...balloonStyles,
  burst: '爆发',
  radio: '电波',
  tremble: '颤抖',
  borderless: '无框光晕',
} as const

/**
 * 判断气泡是否需要按样式轮廓调整排字。
 * @example profiledBalloon(layer)
 */
export const profiledBalloon = (layer: Layer) => {
  if (layer.balloonInk) return false
  return (
    layer.balloonStyle === 'burst' ||
    layer.balloonStyle === 'radio' ||
    layer.balloonStyle === 'tremble'
  )
}

// 沿八节点可编辑曲线取样，使轮廓跟随节点变化和尺寸调整。
/**
 * 计算文字排版所用的气泡内部轮廓。
 * @example dialogueContour(layer)
 */
export const dialogueContour = (layer: Layer): Point[] => {
  const body = balloonBody(layer)
  if (!profiledBalloon(layer)) {
    return body
  }
  return body
    .map(([x, y], index) => {
      let scale = 1
      if (layer.balloonStyle === 'burst') {
        scale = index % 3 === 0 ? 1 : 0.76 + 0.045 * Math.sin(index * 2.1)
      } else if (layer.balloonStyle === 'radio') {
        const phase = index % 12
        scale = phase < 5 ? 0.93 : 1
        if (phase === 5) {
          scale = 0.83
        }
        // 用短促的闪电状折线分隔直线段。
        if (![0, 4, 5, 6, 11].includes(phase)) {
          return undefined
        }
      } else {
        scale = 0.96 + 0.026 * Math.sin(index * 1.17) + 0.014 * Math.sin(index * 2.3)
      }
      return [0.5 + (x - 0.5) * scale, 0.5 + (y - 0.5) * scale] as Point
    })
    .filter((point): point is Point => point !== undefined)
}

const dialogueGeometry = (layer: Layer): Layer => {
  if (layer.balloonStyle === 'borderless') {
    return { ...layer, tails: [] }
  }
  if (!profiledBalloon(layer)) {
    return layer
  }
  const contour = dialogueContour(layer)
  // 带轮廓的主体与尾巴和连体气泡一起合并。内部核心完全位于可见轮廓内，供尾巴锚定。
  return {
    ...layer,
    outline: outlineNodes(layer).map(([x, y]) => [0.5 + (x - 0.5) * 0.1, 0.5 + (y - 0.5) * 0.1]),
    lobes: [
      { x: 0, y: 0, width: 1, height: 1, text: '', contour },
      ...(layer.lobes ?? []).map((lobe) => ({ ...lobe, contour: lobe.contour ?? contour })),
    ],
  }
}

/**
 * 计算对白气泡的多边形区域，可按需纳入尾巴。
 * @example dialoguePolygons({ layer, hasTails })
 */
export const dialoguePolygons = ({
  layer,
  hasTails = true,
}: {
  layer: Layer
  hasTails?: boolean
}) => {
  return balloonPolygons({ layer: dialogueGeometry(layer), hasTails: hasTails })
}

/**
 * 按气泡样式生成主体和可选尾巴的绘制路径。
 * @example dialoguePath({ layer, hasTails })
 */
export const dialoguePath = ({ layer, hasTails = true }: { layer: Layer; hasTails?: boolean }) => {
  return balloonPath({ layer: dialogueGeometry(layer), hasTails: hasTails })
}

/**
 * 取得排字时需要避让的轮廓。
 * @example letteringOutline(layer)
 */
export const letteringOutline = (layer: Layer): Point[] => {
  const points: Point[] =
    layer.kind === 'balloon'
      ? dialoguePolygons({ layer }).flat(2)
      : [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ]
  return points.map(([x, y]) => layerPaperPoint(layer, [x * layer.width, y * layer.height]))
}

/**
 * 取得说话人名称，兼容按对白图层名标记的角色。
 * @example speakerName(layer)
 */
export const speakerName = (layer: Layer) => {
  return layer.speaker ?? layer.name.match(/^(.+?)\s*·\s*对白$/u)?.[1].trim() ?? ''
}

/**
 * 优先读取明确指定的角色设定，否则根据素材推断。
 * @example speakerDesign(layer, assets)
 */
export const speakerDesign = (layer: Layer, assets: Asset[]) => {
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

/**
 * 根据气泡各瓣与主体的先后关系排列文字块。
 * @example letteringBlocks(layer)
 */
export const letteringBlocks = (layer: Layer) => {
  const lobes = layer.lobes ?? []
  return [...lobes.filter((l) => l.beforeBody), layer, ...lobes.filter((l) => !l.beforeBody)]
}

/**
 * 按阅读顺序取出每个排字块的文字。
 * @example letteringParts(layer)
 */
export const letteringParts = (layer: Layer): string[] => {
  return letteringBlocks(layer).map((block) => block.text)
}

/**
 * 汇总排字文字、说话人和阅读顺序，未指定顺序时记为 null。
 * @example const before = letteringValues(layer)
 */
export const letteringValues = (layer: Layer) => {
  return {
    parts: letteringParts(layer),
    speaker: speakerName(layer),
    order: layer.readingOrder ?? null,
  }
}

/**
 * 按页面阅读方向整理对白和说明文字。
 * @example pageLettering(page, 'rtl')
 */
export const pageLettering = (page: Page, direction?: Direction) => {
  const layers = artworkLayers(page.layers, 'final')
  const byId = new Map(layers.map((l) => [l.id, l]))
  const printed = (l: Layer) => {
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
  const panels = direction
    ? readingPanels(page, direction)
    : scene.filter((l) => l.kind === 'panel').sort(byOrder)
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
const letteringKind = (l: Layer) => {
  if (l.soundCurve) return '拟声字'
  if (l.balloonStyle === 'caption') return '旁白'
  if (l.kind === 'balloon' || speakerName(l)) return '对白'
  return '文字'
}
type Entry = ReturnType<typeof pageLettering>[number]
const normalize = (s: string) => {
  return s.replace(/[\r\n]/gu, '').trim()
}

/**
 * 比较脚本引语和已排对白，找出需要校对的差异。
 * @example auditDialogue(story, entries)
 */
export const auditDialogue = (story: string, entries: Entry[]) => {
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
        if (!target.startsWith(combined)) {
          break
        }
        if (combined === target) {
          for (let k = i; k <= j; k++) {
            used.add(k)
          }
          return { start: i, end: j }
        }
      }
    }
    return undefined
  })
  return quotes.map((text, i) => {
    const found = matches[i]
    if (!found) return { text, status: '未逐字对应', layerId: undefined, layerIds: [] }
    const isReversed = matches.some(
      (other, j) => other && (other.start - found.start) * (j - i) < 0,
    )
    return {
      text,
      status: isReversed ? '顺序有变' : '顺序相符',
      layerId: speech[found.start].id,
      layerIds: speech.slice(found.start, found.end + 1).map((e) => e.id),
    }
  })
}
