import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import type { Project } from '../shared/model'
import { editContext } from '../shared/draft-studio'
import type { PanelEdit } from '../shared/draft-schema'

export function editSize(width: number, height: number, sourceWidth: number, sourceHeight: number) {
  const ratio = sourceWidth / sourceHeight
  const scale = Math.max(
    width / sourceWidth,
    height / sourceHeight,
    Math.sqrt(
      1048576 / (Math.max(sourceWidth, sourceHeight / 3) * Math.max(sourceHeight, sourceWidth / 3)),
    ),
  )
  const innerWidth = Math.ceil(sourceWidth * scale)
  const innerHeight = Math.ceil(sourceHeight * scale)
  const w = Math.ceil(Math.max(innerWidth, innerHeight / 3) / 16) * 16
  const h = Math.ceil(Math.max(innerHeight, innerWidth / 3) / 16) * 16
  if (w > 3840 || h > 3840 || w * h > 8294400)
    throw new Error('该格超出单次 GPT 编辑的像素尺寸，请调整出版尺寸或细分画格')
  return {
    width: w,
    height: h,
    innerWidth,
    innerHeight,
    left: Math.floor((w - innerWidth) / 2),
    top: Math.floor((h - innerHeight) / 2),
    ratio,
  }
}
export async function preparePanel(
  project: Project,
  request: PanelEdit,
  path: (id: string) => string,
  renderCanvas?: () => Promise<Buffer>,
) {
  const ctx = editContext(project, request)
  const { frame, panel, page, refs } = ctx
  const { left, top, width, height } = frame
  const output = editSize(panel.width, panel.height, width, height)
  const polygon = frame.vertices.map(([x, y]) => [x * width, y * height].join(',')).join(' ')
  const mask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><polygon points="${polygon}" fill="white"/></svg>`,
  )
  let extracted: Buffer
  if (ctx.source === 'canvas') {
    if (!renderCanvas || request.source !== 'canvas') throw new Error('缺少本格墨稿')
    extracted = await renderCanvas()
    const info = await sharp(extracted).metadata()
    if (
      info.width !== width ||
      info.height !== height ||
      createHash('sha256').update(extracted).digest('hex') !== request.sourceHash
    )
      throw new Error('本格像素与预览不一致，请刷新取景')
  } else {
    extracted = await sharp(path(ctx.draft.id))
      .extract({ left, top, width, height })
      .png()
      .toBuffer()
  }
  const masked = await sharp(extracted)
    .ensureAlpha()
    .composite([{ input: mask, blend: 'dest-in' }])
    .png()
    .toBuffer()
  const paddedWidth = Math.max(width, Math.round((width * output.width) / output.innerWidth))
  const paddedHeight = Math.max(height, Math.round((height * output.height) / output.innerHeight))
  const dx = paddedWidth - width
  const dy = paddedHeight - height
  const base = await sharp(masked)
    .flatten({ background: '#fff' })
    .extend({
      left: Math.floor(dx / 2),
      right: Math.ceil(dx / 2),
      top: Math.floor(dy / 2),
      bottom: Math.ceil(dy / 2),
      background: '#fff',
    })
    .png()
    .toBuffer()
  const pictures = [{ name: '01-panel.png', data: base }]
  const lines = [
    ctx.source === 'canvas'
      ? 'Edit the manga ink in image 1 according to the artist instructions. Keep the framing, positions, untouched ink, line weight, black/white balance and screentone spacing except where the instructions request changes. Preserve white padding. Lettering will be composited separately. Do not add panels, captions or borders.'
      : 'Edit only the single manga panel shown in image 1. Its camera, gesture, silhouettes, overlap, subject positions, white space and any outer white padding are approved by the artist. Retain them. Do not add panels, captions or borders. Draw a clean high-resolution replacement, preserving the base line weight, black/white balance and screentone spacing at the intended page scale.',
  ]
  for (const [i, a] of refs.entries()) {
    pictures.push({
      name: String(i + 2).padStart(2, '0') + '-' + a.kind + '.png',
      data: await readFile(path(a.id)),
    })
    lines.push(
      `Image ${i + 2}: ${a.kind === 'style' ? 'shared visual style and screentone reference' : 'identity / object design reference'} — ${a.name}. ${a.notes}`,
    )
  }
  if (page.approvedDraft?.toneLpi) {
    if (pictures.length >= 16) throw new Error('使用网点标尺时最多可选 14 张参考，包括画风母版')
    const lpi = page.approvedDraft.toneLpi
    const period = ((page.dpi / lpi) * output.innerWidth) / panel.width
    const side = 384
    const data = Buffer.alloc(side * side)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const u = (x + y) / (Math.SQRT2 * period)
        const v = (y - x) / (Math.SQRT2 * period)
        const distance = Math.hypot(u - Math.round(u), v - Math.round(v))
        const radius = [0.21, 0.34, 0.47][Math.min(2, Math.floor(x / (side / 3)))]
        data[y * side + x] = Math.round(
          255 * Math.max(0, Math.min(1, (distance - radius) * period + 0.5)),
        )
      }
    pictures.push({
      name: 'tone-guide.png',
      data: await sharp(data, { raw: { width: side, height: side, channels: 1 } })
        .png()
        .toBuffer(),
    })
    lines.push(
      'The last image is a 1:1 screentone gauge, never a character or content reference. Match its dot spacing in the output image: ' +
        lpi +
        ' LPI at final ' +
        page.dpi +
        ' dpi, 45 degrees, approximately ' +
        period.toFixed(2) +
        ' px spacing on the returned image. Do not draw the swatch itself.',
    )
  }
  lines.push(
    'Artist instructions: ' + request.instruction,
    `Output canvas ${output.width} × ${output.height} px; preserve the panel content rectangle (${output.left}, ${output.top}, ${output.innerWidth}, ${output.innerHeight}).`,
  )
  const prompt = lines.join('\n')
  if (prompt.length > 32000) throw new Error('设定说明太长，请缩短所选素材的文字说明')
  const manifest = {
    version: 1,
    projectId: project.id,
    page: page.name,
    panel: panel.name,
    request,
    output,
    images: pictures.map((v) => ({
      file: v.name,
      sha256: createHash('sha256').update(v.data).digest('hex'),
    })),
    prompt,
  }
  return { pictures, prompt, manifest, output }
}
export async function cropEdited(bytes: Buffer, output: ReturnType<typeof editSize>) {
  const meta = await sharp(bytes, { limitInputPixels: 80000000 }).metadata()
  if (meta.width !== output.width || meta.height !== output.height)
    throw new Error(
      `返图是 ${meta.width} × ${meta.height} px，请按本次任务的 ${output.width} × ${output.height} px 返图，避免拉伸和放大`,
    )
  return sharp(bytes)
    .extract({
      left: output.left,
      top: output.top,
      width: output.innerWidth,
      height: output.innerHeight,
    })
    .png()
    .toBuffer()
}
export async function openAIEdit(
  key: string,
  prepared: Awaited<ReturnType<typeof preparePanel>>,
  send: typeof fetch = fetch,
) {
  const form = new FormData()
  for (const image of prepared.pictures)
    form.append(
      'image[]',
      new Blob([Uint8Array.from(image.data)], { type: 'image/png' }),
      image.name,
    )
  form.append('model', 'gpt-image-2')
  form.append('quality', 'high')
  form.append('size', prepared.output.width + 'x' + prepared.output.height)
  form.append('prompt', prepared.prompt)
  form.append('output_format', 'png')
  const response = await send('https://api.openai.com/v1/images/edits', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key },
    body: form,
    signal: AbortSignal.timeout(600000),
  })
  if (!response.ok)
    throw new Error(
      'GPT 编辑请求失败（HTTP ' + response.status + '），请核对 API Key、额度及模型权限。',
    )
  const data = (await response.json()) as { data?: { b64_json?: string }[] }
  if (!data.data?.[0]?.b64_json)
    throw new Error('GPT 未返回 PNG 数据，请核对服务端记录后再决定是否重试')
  return Buffer.from(data.data[0].b64_json, 'base64')
}
