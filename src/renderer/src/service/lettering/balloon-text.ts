/** 计算气泡内的逐行文字布局，按书写方向调整标点和字位。 */
import type { Layer } from '@/shared/model'
import { layoutText, markOffset } from '@/shared/lettering/text-layout'
import { fontFamily, fontWeight } from '@/shared/lettering/manga-fonts'

import { fontRevision } from './font-loader'

let context: CanvasRenderingContext2D | null

// 不同字体的竖排标点字距不一致。测量正立原字符，并让 SVG 输出沿用相同的字母基线和居中锚点。
/**
 * 根据字形和排版尺寸定位竖排文字中的标点。
 * @example verticalMark({ layer, text, size, extent })
 */
export const verticalMark = ({
  layer,
  text,
  size,
  extent,
}: {
  layer: Layer
  text: string
  size: number
  extent: number
}) => {
  if (!/^[，。、！？：；．｡､!?.,]$/u.test(text) || typeof document === 'undefined') return
  void fontRevision.value
  context ??= document.createElement('canvas').getContext('2d')
  if (!context) return
  context.textAlign = 'center'
  context.textBaseline = 'alphabetic'
  const spec = `${fontWeight(layer)} ${size}px ${fontFamily(layer.fontFamily)}`
  if (context.font !== spec) {
    context.font = spec
  }
  const metrics = context.measureText(text)
  return markOffset({
    metrics,
    size,
    extent,
    isUpperRight: layer.verticalLanguage === 'ja' && '，。、｡､'.includes(text),
  })
}

/**
 * 根据气泡可用尺寸计算文字的分行及绘制位置。
 * @example layoutBalloonText({ layer, width, height, text })
 */
export const layoutBalloonText = ({
  layer,
  width = layer.width,
  height = layer.height,
  text = layer.text,
}: {
  layer: Layer
  width?: number
  height?: number
  text?: string
}) => {
  // 工程内容没有变化时，异步加载的字体仍可能改变换行位置。
  void fontRevision.value
  if (typeof document === 'undefined') return layoutText({ layer, width, height, text })
  context ??= document.createElement('canvas').getContext('2d')
  const family = fontFamily(layer.fontFamily)
  const weight = fontWeight(layer)
  return layoutText({
    layer,
    width,
    height,
    text,
    measure: (s, size) => {
      if (!context) return Array.from(s).length * size
      const spec = `${weight} ${size}px ${family}`
      if (context.font !== spec) {
        context.font = spec
      }
      return context.measureText(s).width
    },
  })
}
