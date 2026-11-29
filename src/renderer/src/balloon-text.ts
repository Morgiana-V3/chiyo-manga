import type { Layer } from '../../shared/model'
import { layoutText } from '../../shared/text-layout'
import { fontFamily, fontWeight } from '../../shared/manga-fonts'
import { fontRevision } from './font-loader'

let context: CanvasRenderingContext2D | null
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
