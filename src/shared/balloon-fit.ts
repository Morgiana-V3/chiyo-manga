import type { Layer } from './model'
import { balloonInset, layoutText } from './text-layout'

// Fit the body around the existing line breaks. The original rectangle is the
// envelope set by the artist. No expansion over adjoining faces / panel edges.
export function canFitBalloon(l: Layer) {
  return (
    l.kind === 'balloon' &&
    !!l.balloonStyle &&
    l.balloonStyle !== 'borderless' &&
    !l.lobes?.length &&
    !l.outline &&
    !l.soundCurve
  )
}

export function balloonFit(
  layer: Layer,
  layout: typeof layoutText = layoutText,
  keepTip = true,
): Partial<Layer> | undefined {
  if (!canFitBalloon(layer) || !layer.text.trim()) return
  const b = layout(layer)
  if (b.overflow || !b.lines.length) return
  const longest = Math.max(...b.extents)
  const across = b.lineHeight * b.lines.length
  const pad = layer.textPadding ?? 14
  const note = layer.balloonStyle === 'caption'
  const fraction = 1 - 2 * balloonInset(layer)
  const minimum = (note ? 1.98 : 2.55) * b.size
  // The safety rectangle is only an inner bound. Give single characters a
  // nearly square label, and keep enough paper around the first / last glyph.
  const cover = (used: number, margin: number) =>
    Math.ceil(Math.max((used + 2 * pad) / fraction, used + margin * b.size, minimum))
  let along = cover(longest, note ? 1 : 1.45)
  let cross = cover(across, note ? 0.67 : 1.18)
  if (b.lines.length === 1 && longest <= b.advance) along = cross = Math.max(along, cross)
  const width = Math.min(layer.width, layer.vertical ? cross : along)
  const height = Math.min(layer.height, layer.vertical ? along : cross)
  if (width === layer.width && height === layer.height) return
  const next: Partial<Layer> = {
    width,
    height,
    x: layer.x + (layer.width - width) / 2,
    y: layer.y + (layer.height - height) / 2,
  }
  // Both rectangles rotate about the same centre. A user-drawn or anchored tip
  // must stay on the same point of the page. New unpinned tails scale with the body.
  if (layer.tails?.length && (keepTip || layer.tails.some((t) => t.anchor))) {
    const tails: NonNullable<Layer['tails']> = []
    for (const t of layer.tails) {
      if (!keepTip && !t.anchor) {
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
  const after = layout({ ...layer, ...next })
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

// Leave deliberate pauses alone unless the letterer explicitly accepts a preview.
// Minor variations are normal. Only surface a whole character of spare space
// taking up at least a quarter of one dimension.
export function spacingSuggestion(layer: Layer, layout: typeof layoutText = layoutText) {
  const patch = balloonFit(layer, layout)
  if (!patch?.width || !patch.height) return
  const large = (old: number, next: number) => old - next >= Math.max(layer.fontSize, old * 0.25)
  if (large(layer.width, patch.width) || large(layer.height, patch.height)) return patch
}
