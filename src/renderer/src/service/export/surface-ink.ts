/** 计算承载面上可用的留白区域并生成贴合表面的文字墨迹。 */
import { UserIssue } from '@/shared/outcome'
import { type SurfaceText, findWhiteSurfaces, surfaceLines } from '@/shared/artwork/surface-text'
import { assetUrl } from '@/renderer/src/service/editor'

/**
 * 读取底稿灰度图并找出可放置内容的白色区域。
 * @example await blankAreas(id)
 */
export const blankAreas = async (id: string) => {
  const response = await fetch(assetUrl(id))
  if (!response.ok) {
    throw new UserIssue('无法读取底稿')
  }
  const source = await createImageBitmap(await response.blob())
  try {
    const canvas = document.createElement('canvas')
    const scale = Math.min(1, 900 / Math.max(source.width, source.height))
    const w = (canvas.width = Math.max(1, Math.round(source.width * scale)))
    const h = (canvas.height = Math.max(1, Math.round(source.height * scale)))
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!
    ctx.drawImage(source, 0, 0, w, h)
    const { data } = ctx.getImageData(0, 0, w, h)
    const gray = new Uint8Array(w * h)
    for (let i = 0; i < gray.length; i++) {
      gray[i] = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3])
    }
    return findWhiteSurfaces(gray, w, h)
  } finally {
    source.close()
  }
}

// 文字以透明墨迹叠加，保留底稿的手指遮挡、纸张折痕和底色，避免重绘整格。
/**
 * 将屏幕或物件上的文字绘制为可贴合表面的图像。
 * @example surfaceInk(spec)
 */
export const surfaceInk = (spec: SurfaceText) => {
  const isPhone = spec.kind === 'call' || spec.kind === 'search'
  const canvas = document.createElement('canvas')
  const width = (canvas.width = isPhone ? 720 : 1584)
  const height = (canvas.height = isPhone ? 1472 : 960)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const black = '#101010'
  ctx.fillStyle = black
  ctx.strokeStyle = black
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const print = ({
    value,
    x,
    y,
    size,
    maxWidth,
    weight = 400,
    align = 'left',
    isSerif = false,
  }: {
    value: string
    x: number
    y: number
    size: number
    maxWidth: number
    weight?: number
    align?: CanvasTextAlign
    isSerif?: boolean
  }) => {
    if (!value) return
    const family = isSerif
      ? '"Source Han Serif SC","SimSun",serif'
      : '"Source Han Sans SC","Microsoft YaHei",sans-serif'
    ctx.font = weight + ' ' + size + 'px ' + family
    const line = ctx.measureText(value)
    if (line.width > maxWidth) {
      ctx.font = weight + ' ' + (size * maxWidth) / line.width + 'px ' + family
    }
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    ctx.fillText(value, x, y)
  }
  const stroke = ({
    x1,
    y1,
    x2,
    y2,
    width,
  }: {
    x1: number
    y1: number
    x2: number
    y2: number
    width: number
  }) => {
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  const circle = ({
    x,
    y,
    r,
    isFill = false,
  }: {
    x: number
    y: number
    r: number
    isFill?: boolean
  }) => {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    if (isFill) {
      ctx.fill()
    } else {
      ctx.stroke()
    }
  }
  const callButton = ({ x, isHangup }: { x: number; isHangup: boolean }) => {
    ctx.save()
    ctx.translate(x, height * 0.819)
    ctx.lineWidth = 8
    circle({ x: 0, y: 0, r: 87, isFill: !isHangup })
    ctx.fillStyle = isHangup ? black : '#fff'
    if (isHangup) {
      ctx.rotate(Math.PI * 0.75)
    }
    ctx.fill(
      new Path2D(
        'M -41 -50 Q -54 -48 -54 -32 C -52 4 -4 51 33 53 Q 48 55 52 43 L 55 21 Q 55 17 50 16 L 24 8 Q 19 6 16 11 L 9 22 Q -13 10 -23 -10 L -11 -18 Q -8 -20 -9 -25 L -17 -49 Q -18 -54 -24 -53 Z',
      ),
    )
    ctx.restore()
  }
  const lines = surfaceLines(spec.content)
  if (spec.kind === 'call') {
    print({
      value: spec.title,
      x: width / 2,
      y: 391,
      size: 167,
      maxWidth: 580,
      weight: 700,
      align: 'center',
    })
    print({
      value: '来电',
      x: width / 2,
      y: 578,
      size: 69,
      maxWidth: 510,
      weight: 400,
      align: 'center',
    })
    callButton({ x: 177, isHangup: false })
    callButton({ x: 543, isHangup: true })
  } else if (spec.kind === 'search') {
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.roundRect(35, 150, 650, 206, 95)
    ctx.stroke()
    ctx.lineWidth = 12
    circle({ x: 113, y: 241, r: 36 })
    stroke({ x1: 138, y1: 268, x2: 169, y2: 298, width: 12 })
    print({ value: spec.title, x: 206, y: 256, size: 115, maxWidth: 420, weight: 700 })
    print({ value: '搜索结果', x: 52, y: 465, size: 57, maxWidth: 460, weight: 700 })
    const count = lines.length || 3
    for (let i = 0; i < count; i++) {
      const y = 550 + i * 265
      ctx.lineWidth = 5
      ctx.strokeRect(54, y, 240, 189)
      ctx.beginPath()
      ctx.moveTo(150, y + 54)
      ctx.lineTo(215, y + 94)
      ctx.lineTo(150, y + 135)
      ctx.fill()
      if (lines[i]) {
        const label = Array.from(lines[i])
        const cut = label.length <= 6 ? label.length : Math.ceil(label.length / 2)
        const second = label.slice(cut).join('')
        print({
          value: label.slice(0, cut).join(''),
          x: 329,
          y: y + (second ? 60 : 95),
          size: 62,
          maxWidth: 353,
          weight: 700,
        })
        if (second) {
          print({ value: second, x: 329, y: y + 140, size: 62, maxWidth: 353, weight: 700 })
        }
      } else {
        stroke({ x1: 338, y1: y + 33, x2: 658, y2: y + 33, width: 15 })
        stroke({ x1: 338, y1: y + 91, x2: i === 0 ? 568 : 625, y2: y + 91, width: 13 })
        stroke({ x1: 338, y1: y + 162, x2: 476, y2: y + 162, width: 6 })
      }
    }
  } else if (spec.kind === 'form') {
    print({
      value: spec.title,
      x: width / 2,
      y: 135,
      size: 66,
      maxWidth: 1290,
      weight: 700,
      align: 'center',
      isSerif: true,
    })
    stroke({ x1: 105, y1: 211, x2: 1479, y2: 211, width: 4 })
    print({ value: lines[0], x: 125, y: 333, size: 77, maxWidth: 1336, weight: 700 })
    const choices = lines.slice(1)
    const row = Math.min(158, (spec.signedBy ? 356 : 470) / choices.length)
    const size = Math.min(69, row * 0.58)
    choices.forEach((choice, i) => {
      const y = 420 + (i + 0.5) * row
      ctx.lineWidth = 5
      ctx.strokeRect(154, y - size * 0.48, size * 0.96, size * 0.96)
      if (spec.checked === i) {
        // 两道笔画在方框内相接，并向上伸出顶边。
        ctx.lineWidth = Math.max(6, size * 0.13)
        ctx.beginPath()
        ctx.moveTo(154 + size * 0.12, y - size * 0.02)
        ctx.lineTo(154 + size * 0.41, y + size * 0.29)
        ctx.quadraticCurveTo(154 + size * 0.82, y - size * 0.36, 154 + size * 1.38, y - size * 0.78)
        ctx.stroke()
      }
      print({ value: choice, x: 266, y, size, maxWidth: 1170 })
    })
    if (spec.signedBy) {
      print({
        value: '签名',
        x: 918,
        y: 835,
        size: 48,
        maxWidth: 150,
        weight: 400,
        align: 'left',
        isSerif: true,
      })
      stroke({ x1: 1048, y1: 889, x2: 1454, y2: 889, width: 3 })
      ctx.save()
      ctx.translate(1252, 822)
      ctx.rotate(-0.056)
      ctx.textAlign = 'center'
      ctx.font = '82px "KaiTi","STKaiti","Noto Serif CJK SC",serif'
      if (ctx.measureText(spec.signedBy).width > 375) {
        ctx.font =
          (82 * 375) / ctx.measureText(spec.signedBy).width +
          'px "KaiTi","STKaiti","Noto Serif CJK SC",serif'
      }
      ctx.fillText(spec.signedBy, 0, 0)
      ctx.restore()
    }
  } else {
    print({
      value: spec.title,
      x: width / 2,
      y: 150,
      size: 94,
      maxWidth: 1330,
      weight: 700,
      align: 'center',
      isSerif: true,
    })
    const row = Math.min(150, 593 / Math.max(1, lines.length))
    lines.forEach((line, i) =>
      print({
        value: line,
        x: 136,
        y: 265 + (i + 0.5) * row,
        size: Math.min(78, 0.78 * row),
        maxWidth: 1305,
        weight: 400,
        align: 'left',
        isSerif: true,
      }),
    )
  }
  return ctx.getImageData(0, 0, width, height)
}
