import { type SurfaceText, findWhiteSurfaces, surfaceLines } from '../../shared/surface-text'
import { assetUrl } from './editor'

export async function blankAreas(id: string) {
  const response = await fetch(assetUrl(id))
  if (!response.ok) throw new Error('无法读取底稿')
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
    for (let i = 0; i < gray.length; i++)
      gray[i] = Math.min(data[i * 4], data[i * 4 + 1], data[i * 4 + 2], data[i * 4 + 3])
    return findWhiteSurfaces(gray, w, h)
  } finally {
    source.close()
  }
}

// Transparent ink means a thumb, a crease or even the paper tone comes from
// the original art. Never turn a whole panel into a regenerated bitmap.
export function surfaceInk(spec: SurfaceText) {
  const phone = spec.kind === 'call' || spec.kind === 'search'
  const canvas = document.createElement('canvas')
  const width = (canvas.width = phone ? 720 : 1584)
  const height = (canvas.height = phone ? 1472 : 960)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const black = '#101010'
  ctx.fillStyle = black
  ctx.strokeStyle = black
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  function print(
    value: string,
    x: number,
    y: number,
    size: number,
    maxWidth: number,
    weight = 400,
    align: CanvasTextAlign = 'left',
    serif = false,
  ) {
    if (!value) return
    const family = serif
      ? '"Source Han Serif SC","SimSun",serif'
      : '"Source Han Sans SC","Microsoft YaHei",sans-serif'
    ctx.font = weight + ' ' + size + 'px ' + family
    const line = ctx.measureText(value)
    if (line.width > maxWidth)
      ctx.font = weight + ' ' + (size * maxWidth) / line.width + 'px ' + family
    ctx.textBaseline = 'middle'
    ctx.textAlign = align
    ctx.fillText(value, x, y)
  }
  function stroke(x1: number, y1: number, x2: number, y2: number, width: number) {
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.moveTo(x1, y1)
    ctx.lineTo(x2, y2)
    ctx.stroke()
  }
  function circle(x: number, y: number, r: number, fill = false) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    if (fill) ctx.fill()
    else ctx.stroke()
  }
  function callButton(x: number, hangup: boolean) {
    ctx.save()
    ctx.translate(x, height * 0.819)
    ctx.lineWidth = 8
    circle(0, 0, 87, !hangup)
    ctx.fillStyle = hangup ? black : '#fff'
    if (hangup) ctx.rotate(Math.PI * 0.75)
    ctx.fill(
      new Path2D(
        'M -41 -50 Q -54 -48 -54 -32 C -52 4 -4 51 33 53 Q 48 55 52 43 L 55 21 Q 55 17 50 16 L 24 8 Q 19 6 16 11 L 9 22 Q -13 10 -23 -10 L -11 -18 Q -8 -20 -9 -25 L -17 -49 Q -18 -54 -24 -53 Z',
      ),
    )
    ctx.restore()
  }
  const lines = surfaceLines(spec.content)
  if (spec.kind === 'call') {
    print(spec.title, width / 2, 391, 167, 580, 700, 'center')
    print('来电', width / 2, 578, 69, 510, 400, 'center')
    callButton(177, false)
    callButton(543, true)
  } else if (spec.kind === 'search') {
    ctx.lineWidth = 6
    ctx.beginPath()
    ctx.roundRect(35, 150, 650, 206, 95)
    ctx.stroke()
    ctx.lineWidth = 12
    circle(113, 241, 36)
    stroke(138, 268, 169, 298, 12)
    print(spec.title, 206, 256, 115, 420, 700)
    print('搜索结果', 52, 465, 57, 460, 700)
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
        print(label.slice(0, cut).join(''), 329, y + (second ? 60 : 95), 62, 353, 700)
        if (second) print(second, 329, y + 140, 62, 353, 700)
      } else {
        stroke(338, y + 33, 658, y + 33, 15)
        stroke(338, y + 91, i === 0 ? 568 : 625, y + 91, 13)
        stroke(338, y + 162, 476, y + 162, 6)
      }
    }
  } else if (spec.kind === 'form') {
    print(spec.title, width / 2, 135, 66, 1290, 700, 'center', true)
    stroke(105, 211, 1479, 211, 4)
    print(lines[0], 125, 333, 77, 1336, 700)
    const choices = lines.slice(1)
    const row = Math.min(158, (spec.signedBy ? 356 : 470) / choices.length)
    const size = Math.min(69, row * 0.58)
    choices.forEach((choice, i) => {
      const y = 420 + (i + 0.5) * row
      ctx.lineWidth = 5
      ctx.strokeRect(154, y - size * 0.48, size * 0.96, size * 0.96)
      if (spec.checked === i) {
        // The two strokes join inside the square and rise above its top edge.
        ctx.lineWidth = Math.max(6, size * 0.13)
        ctx.beginPath()
        ctx.moveTo(154 + size * 0.12, y - size * 0.02)
        ctx.lineTo(154 + size * 0.41, y + size * 0.29)
        ctx.quadraticCurveTo(154 + size * 0.82, y - size * 0.36, 154 + size * 1.38, y - size * 0.78)
        ctx.stroke()
      }
      print(choice, 266, y, size, 1170)
    })
    if (spec.signedBy) {
      print('签名', 918, 835, 48, 150, 400, 'left', true)
      stroke(1048, 889, 1454, 889, 3)
      ctx.save()
      ctx.translate(1252, 822)
      ctx.rotate(-0.056)
      ctx.textAlign = 'center'
      ctx.font = '82px "KaiTi","STKaiti","Noto Serif CJK SC",serif'
      if (ctx.measureText(spec.signedBy).width > 375)
        ctx.font =
          (82 * 375) / ctx.measureText(spec.signedBy).width +
          'px "KaiTi","STKaiti","Noto Serif CJK SC",serif'
      ctx.fillText(spec.signedBy, 0, 0)
      ctx.restore()
    }
  } else {
    print(spec.title, width / 2, 150, 94, 1330, 700, 'center', true)
    const row = Math.min(150, 593 / Math.max(1, lines.length))
    lines.forEach((line, i) =>
      print(line, 136, 265 + (i + 0.5) * row, Math.min(78, 0.78 * row), 1305, 400, 'left', true),
    )
  }
  return ctx.getImageData(0, 0, width, height)
}
