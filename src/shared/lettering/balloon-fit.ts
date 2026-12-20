/** 根据排字占用范围估算气泡的可用空间，给出收紧留白和调整间距的建议。 */
import type { Layer } from '@/shared/schema/project'

import { balloonInset, layoutText } from './text-layout'

// 保持原有断行，把气泡限制在作者设定的外框内，避免扩张后盖住邻近人脸或格边。
/**
 * 判断气泡是否支持按文字自动调整大小。
 * @example canFitBalloon(l)
 */
export const canFitBalloon = (l: Layer) => {
  return (
    l.kind === 'balloon' &&
    !!l.balloonStyle &&
    l.balloonStyle !== 'borderless' &&
    !l.lobes?.length &&
    !l.outline &&
    !l.soundCurve
  )
}

/**
 * 根据文字试排生成气泡尺寸修改，可选择保留尾尖位置。
 * @example balloonFit({ layer, layout, isTipPreserved })
 */
export const balloonFit = ({
  layer,
  layout = layoutText,
  isTipPreserved = true,
}: {
  layer: Layer
  layout?: typeof layoutText
  isTipPreserved?: boolean
}): Partial<Layer> | undefined => {
  if (!canFitBalloon(layer) || !layer.text.trim()) return
  const b = layout({ layer })
  if (b.overflow || !b.lines.length) return
  const longest = Math.max(...b.extents)
  const across = b.lineHeight * b.lines.length
  const pad = layer.textPadding ?? 14
  const isNote = layer.balloonStyle === 'caption'
  const fraction = 1 - 2 * balloonInset(layer)
  const minimum = (isNote ? 1.98 : 2.55) * b.size
  // 安全框只约束内部空间。单个字尽量使用接近正方形的框，并给首尾文字留出纸白。
  const cover = (used: number, margin: number) =>
    Math.ceil(Math.max((used + 2 * pad) / fraction, used + margin * b.size, minimum))
  let along = cover(longest, isNote ? 1 : 1.45)
  let cross = cover(across, isNote ? 0.67 : 1.18)
  if (b.lines.length === 1 && longest <= b.advance) {
    along = cross = Math.max(along, cross)
  }
  const width = Math.min(layer.width, layer.vertical ? cross : along)
  const height = Math.min(layer.height, layer.vertical ? along : cross)
  if (width === layer.width && height === layer.height) return
  const next: Partial<Layer> = {
    width,
    height,
    x: layer.x + (layer.width - width) / 2,
    y: layer.y + (layer.height - height) / 2,
  }
  // 两个矩形绕同一中心旋转。手绘或锚定的尾尖保持纸面位置，未固定的新尾巴随气泡缩放。
  if (layer.tails?.length && (isTipPreserved || layer.tails.some((t) => t.anchor))) {
    const tails: NonNullable<Layer['tails']> = []
    for (const t of layer.tails) {
      if (!isTipPreserved && !t.anchor) {
        tails.push(t)
        continue
      }
      const tip: [number, number] = [
        0.5 + ((t.tip[0] - 0.5) * layer.width) / width,
        0.5 + ((t.tip[1] - 0.5) * layer.height) / height,
      ]
      if (tip.some((v) => v < -4 || v > 5)) return
      tails.push({ ...t, tip })
    }
    next.tails = tails
  }
  const after = layout({ layer: { ...layer, ...next } })
  if (
    after.overflow ||
    after.size !== b.size ||
    after.lines.length !== b.lines.length ||
    after.lines.some(
      (line, i) => line.map((v) => v.text).join('') !== b.lines[i].map((v) => v.text).join(''),
    )
  )
    return
  return next
}

// 只有多出一整字且达到该方向四分之一的留白才提示调整，作者确认前保留有意安排的停顿。
/**
 * 仅当气泡可明显收紧时返回尺寸建议，其余情况返回 undefined。
 * @example spacingSuggestion(layer, layout)
 */
export const spacingSuggestion = (layer: Layer, layout: typeof layoutText = layoutText) => {
  const patch = balloonFit({ layer, layout })
  if (!patch?.width || !patch.height) return
  const large = (old: number, next: number) => old - next >= Math.max(layer.fontSize, old * 0.25)
  if (large(layer.width, patch.width) || large(layer.height, patch.height)) return patch
}
