import type { Layer } from '../../shared/model'
import { layoutText } from '../../shared/text-layout'
import { fontFamily, fontWeight } from '../../shared/manga-fonts'
import { fontRevision } from './font-loader'
import { markOffset } from '../../shared/text-layout'

let context: CanvasRenderingContext2D | null

// The vertical presentation forms (FE10–FE16) use inconsistent bearings
// across system/fallback fonts. Measure the original upright mark instead.
// Keep the same alphabetic baseline and centred anchor in the exported SVG.
export function verticalMark(layer: Layer, text: string, size: number, extent: number) {
  if (!/^[，。、！？：；．｡､!?.,]$/u.test(text) || typeof document === 'undefined') return
  void fontRevision.value
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) return
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  const spec = `${fontWeight(layer)} ${size}px ${fontFamily(layer.fontFamily)}`
  if (context.font !== spec) context.font = spec
  const metrics = context.measureText(text)
  return markOffset(
    metrics,
    size,
    extent,
    layer.verticalLanguage === 'ja' && '，。、｡､'.includes(text),
  )
}

export function layoutBalloonText(
  layer: Layer,
  width = layer.width,
  height = layer.height,
  text = layer.text,
) {
  // Loaded faces can change line breaks without a project edit.
  void fontRevision.value
  if (typeof document === 'undefined') return layoutText(layer, width, height, text)
  context ??= document.createElement('canvas').getContext('2d')
  const family = fontFamily(layer.fontFamily)
  const weight = fontWeight(layer)
  return layoutText(layer, width, height, text, (s, size) => {
    if (!context) return Array.from(s).length * size
    const spec = `${weight} ${size}px ${family}`
    if (context.font !== spec) context.font = spec
    return context.measureText(s).width
  })
}
