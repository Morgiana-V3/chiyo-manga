import { ownerAnnotation } from '../shared/board'
import sharp from 'sharp'
import { readFile } from 'node:fs/promises'
import type { AiSettings, PageAnnotation } from '../shared/annotations'
import type { Layer, Page, Project } from '../shared/model'
import { panelVertices, type Point } from '../shared/panel-geometry'

export type RenderPanelInk = (pageId: string, panelId: string) => Promise<Buffer>

export function computeAnnotationTransform(
  sourceWidth: number,
  sourceHeight: number,
  targetWidth: number,
  targetHeight: number,
) {
  if (
    ![sourceWidth, sourceHeight, targetWidth, targetHeight].every(
      (n) => Number.isFinite(n) && n > 0,
    )
  )
    throw new Error('图像尺寸无效')
  const ratio = Math.min(3, Math.max(1 / 3, targetWidth / targetHeight))
  const w = Math.max(targetWidth, targetHeight * ratio)
  const h = w / ratio
  const scale = Math.min(1, 3840 / Math.max(w, h), Math.sqrt(8294400 / (w * h)))
  // Round down before fitting the content so rounding cannot exceed the pixel budget.
  let width = Math.max(16, Math.floor((w * scale) / 16) * 16)
  let height = Math.max(16, Math.floor((h * scale) / 16) * 16)
  width = Math.min(width, 3 * height)
  height = Math.min(height, 3 * width)
  const fit = Math.min(width / sourceWidth, height / sourceHeight)
  const innerWidth = Math.max(1, Math.round(sourceWidth * fit))
  const innerHeight = Math.max(1, Math.round(sourceHeight * fit))
  return {
    sourceWidth,
    sourceHeight,
    width,
    height,
    innerWidth,
    innerHeight,
    left: Math.floor((width - innerWidth) / 2),
    top: Math.floor((height - innerHeight) / 2),
  }
}
type Transform = ReturnType<typeof computeAnnotationTransform>

async function fitUpload(input: Buffer, t: Transform, mask = false) {
  return sharp(input)
    .resize(t.innerWidth, t.innerHeight, { fit: 'fill', kernel: mask ? 'nearest' : 'lanczos3' })
    .extend({
      left: t.left,
      top: t.top,
      right: t.width - t.innerWidth - t.left,
      bottom: t.height - t.innerHeight - t.top,
      background: '#fff',
    })
    .png()
    .toBuffer()
}

// Fill runs of pixel centres using half-open intersections. Shared edges and holes
// therefore agree exactly between the API mask and the local compositor.
function paintPolygon(
  buffer: Buffer,
  width: number,
  height: number,
  points: Point[],
  value: number,
) {
  const pixels = points.map(([x, y]) => [x * width, y * height])
  for (let y = 0; y < height; y++) {
    const row = y + 0.5
    const crossings: number[] = []
    for (let i = 0, j = pixels.length - 1; i < pixels.length; j = i++) {
      const [x1, y1] = pixels[j]
      const [x2, y2] = pixels[i]
      if (y1 > row !== y2 > row) crossings.push(x1 + ((row - y1) * (x2 - x1)) / (y2 - y1))
    }
    crossings.sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const start = Math.max(0, Math.ceil(crossings[i] - 0.5))
      const end = Math.min(width, Math.ceil(crossings[i + 1] - 0.5))
      if (start < end) buffer.fill(value, y * width + start, y * width + end)
    }
  }
}

export async function renderAnnotationMask(
  annotation: PageAnnotation,
  width: number,
  height: number,
  vertices: Point[],
) {
  const compositeAlphaBuffer = Buffer.alloc(width * height)
  const region = annotation.region
  if (annotation.mode === 'whole-panel') {
    compositeAlphaBuffer.fill(255)
  } else if (region.shape === 'polygon' && region.points) {
    paintPolygon(compositeAlphaBuffer, width, height, region.points, 255)
  } else if (region.shape === 'rect' && region.rect) {
    const [x, y, w, h] = region.rect
    paintPolygon(
      compositeAlphaBuffer,
      width,
      height,
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
      ],
      255,
    )
  } else if (region.shape === 'circle' && region.radius) {
    const [cx, cy] = [region.center[0] * width, region.center[1] * height]
    const r = region.radius * Math.min(width, height)
    for (let y = 0; y < height; y++) {
      const span = Math.sqrt(r * r - (y + 0.5 - cy) ** 2)
      if (!Number.isFinite(span)) continue
      const left = Math.max(0, Math.ceil(cx - span - 0.5))
      const right = Math.min(width, Math.floor(cx + span - 0.5) + 1)
      if (right > left) compositeAlphaBuffer.fill(255, y * width + left, y * width + right)
    }
  } else throw new Error('批注缺少编辑轮廓')
  for (const hole of region.holes ?? []) paintPolygon(compositeAlphaBuffer, width, height, hole, 0)
  const panel = Buffer.alloc(width * height)
  paintPolygon(panel, width, height, vertices, 255)
  const rgba = Buffer.alloc(width * height * 4, 255)
  for (let i = 0; i < panel.length; i++) {
    compositeAlphaBuffer[i] &= panel[i]
    rgba[i * 4 + 3] = 255 - compositeAlphaBuffer[i]
  }
  const openaiMaskPng = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
  return { openaiMaskPng, compositeAlphaBuffer }
}

export function annotationContext(project: Project, pageId: string, annotationId: string) {
  const page = project.pages.find((p) => p.id === pageId)
  const annotation = page?.annotations?.find((a) => a.id === annotationId)
  const panel = page?.layers.find((l) => l.kind === 'panel' && l.id === annotation?.panelId)
  if (!page || !annotation || !panel) throw new Error('请选择已绑定画格的批注')
  return { page, annotation, panel }
}

// Frames created by draft.cut carry exact native-pixel crops. A panel drawn
// later on an approved page instead samples the corresponding rotated page area.
async function cropPageDraft(path: string, page: Page, panel: Layer) {
  const image = sharp(path).resize(page.width, page.height, { fit: 'fill' }).png()
  const pagePng = await image.toBuffer()
  const rotated = await sharp(pagePng)
    .rotate(-panel.rotation, { background: '#fff' })
    .png()
    .toBuffer({ resolveWithObject: true })
  const angle = (-panel.rotation * Math.PI) / 180
  const x = panel.x + panel.width / 2 - page.width / 2
  const y = panel.y + panel.height / 2 - page.height / 2
  const width = Math.round(panel.width)
  const height = Math.round(panel.height)
  const left = Math.round(
    rotated.info.width / 2 + x * Math.cos(angle) - y * Math.sin(angle) - width / 2,
  )
  const top = Math.round(
    rotated.info.height / 2 + x * Math.sin(angle) + y * Math.cos(angle) - height / 2,
  )
  const sx = Math.max(0, left)
  const sy = Math.max(0, top)
  const w = Math.min(rotated.info.width, left + width) - sx
  const h = Math.min(rotated.info.height, top + height) - sy
  const canvas = sharp({ create: { width, height, channels: 4, background: '#fff' } })
  if (w > 0 && h > 0) {
    const crop = await sharp(rotated.data)
      .extract({ left: sx, top: sy, width: w, height: h })
      .png()
      .toBuffer()
    canvas.composite([{ input: crop, left: sx - left, top: sy - top }])
  }
  return canvas.png().toBuffer()
}

export async function prepareAnnotationEdit(
  project: Project,
  pageId: string,
  annotationId: string,
  assetPath: (id: string) => string,
  renderPanelInk: RenderPanelInk,
  settings: AiSettings,
) {
  const annotation = ownerAnnotation(project, pageId, annotationId)
  if (!annotation) throw new Error('批注不存在')
  let sourcePanelPng: Buffer
  let vertices: Point[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  let paperWidth: number
  let paperHeight: number
  if (annotation.cardSource) {
    const { assetId, view } = annotation.cardSource
    const source = sharp(assetPath(assetId))
    if (view)
      source.extract({ left: view.left, top: view.top, width: view.width, height: view.height })
    sourcePanelPng = await source.png().toBuffer()
    const dimensions = await sharp(sourcePanelPng).metadata()
    paperWidth = dimensions.width
    paperHeight = dimensions.height
  } else {
    const { page, panel } = annotationContext(project, pageId, annotationId)
    vertices = panelVertices(panel)
    paperWidth = panel.width
    paperHeight = panel.height
    if (annotation.sourceMode === 'canvas') {
      sourcePanelPng = await renderPanelInk(pageId, panel.id)
    } else {
      const frame = panel.draftFrame
      if (!page.approvedDraft) throw new Error('该页缺少已锚定的底稿')
      const path = assetPath(page.approvedDraft.assetId)
      if (frame) {
        const { left, top, width, height } = frame
        sourcePanelPng = await sharp(path).extract({ left, top, width, height }).png().toBuffer()
        vertices = frame.vertices
      } else {
        sourcePanelPng = await cropPageDraft(path, page, panel)
      }
    }
  }
  const { width, height } = await sharp(sourcePanelPng).metadata()
  const ratio = width / height
  let targetWidth = paperWidth
  let targetHeight = paperHeight
  if (/^gpt-image-1(?:[.-]|$)/.test(settings.model)) {
    targetWidth = ratio > Math.sqrt(1.5) ? 1536 : 1024
    targetHeight = ratio < 1 / Math.sqrt(1.5) ? 1536 : 1024
  } else {
    const upscale = Math.max(1, Math.sqrt(1048576 / (targetWidth * targetHeight)))
    targetWidth *= upscale
    targetHeight *= upscale
  }
  const transform = computeAnnotationTransform(width, height, targetWidth, targetHeight)
  const mask = await renderAnnotationMask(annotation, width, height, vertices)
  const openaiMaskPng = await fitUpload(mask.openaiMaskPng, transform, true)
  // Hide the neighbouring panels in the rectangular bounds of a draft polygon.
  const panelAlpha = Buffer.alloc(width * height)
  paintPolygon(panelAlpha, width, height, vertices, 255)
  const clipped = await sharp(sourcePanelPng)
    .flatten({ background: '#fff' })
    .removeAlpha()
    .joinChannel(panelAlpha, { raw: { width, height, channels: 1 } })
    .png()
    .toBuffer()
  const base = await sharp(clipped).flatten({ background: '#fff' }).png().toBuffer()
  const pictures = [{ name: '01-panel.png', data: await fitUpload(base, transform) }]
  const [x, y] = annotation.region.center.map((n) => Math.min(2, Math.floor(n * 3)))
  const position = [
    ['左上', '上方中央', '右上'],
    ['左侧中央', '中央', '右侧中央'],
    ['左下', '下方中央', '右下'],
  ][y][x]
  const lines = [
    settings.systemPrompt,
    '图 1 为原格。编辑模式：' +
      (annotation.mode === 'local' ? '仅蒙版透明区域' : '整格') +
      '。批注位置：' +
      position +
      '。',
  ]
  for (const [i, ref] of annotation.references.entries()) {
    const asset = project.assets.find((a) => a.id === ref.assetId)
    if (!asset) throw new Error('参考素材不存在')
    const view = asset.referenceViews?.find((v) => v.id === ref.viewId)
    if (ref.viewId && !view) throw new Error('参考局部取景不存在')
    const path = assetPath(asset.id)
    const data = view
      ? await sharp(path)
          .extract({ left: view.left, top: view.top, width: view.width, height: view.height })
          .png()
          .toBuffer()
      : await readFile(path)
    pictures.push({ name: String(i + 2).padStart(2, '0') + '-' + ref.role + '.png', data })
    lines.push(
      [
        '图 ' + (i + 2),
        ref.role,
        asset.name,
        view && '局部特写 ' + view.name,
        view?.requirement,
        ref.note,
      ]
        .filter(Boolean)
        .join(' · '),
    )
  }
  lines.push(
    '作者批注：' + annotation.prompt,
    '保留要求：' + (annotation.preserve || '保持未指示修改的内容。'),
  )
  lines.push(
    '保持画布和四周补白，画稿区域为 ' +
      [transform.left, transform.top, transform.innerWidth, transform.innerHeight].join(', ') +
      '。',
  )
  return {
    annotation,
    vertices,
    sourcePanelPng,
    transform,
    pictures,
    openaiMaskPng,
    compositeAlphaBuffer: mask.compositeAlphaBuffer,
    prompt: lines.join('\n'),
  }
}
export type PreparedAnnotationEdit = Awaited<ReturnType<typeof prepareAnnotationEdit>>

export async function restoreAnnotationEdit(returnedPng: Buffer, t: Transform) {
  const image = sharp(returnedPng, { limitInputPixels: 80000000 })
  const { width, height } = await image.metadata()
  const ratio = width / height
  const distance = (w: number, h: number) => Math.abs(Math.log(ratio / (w / h)))
  // Accept offline editors that return just the unpadded content.
  if (distance(t.sourceWidth, t.sourceHeight) + 0.01 < distance(t.width, t.height))
    return image
      .resize(t.sourceWidth, t.sourceHeight, { fit: 'cover', position: 'centre' })
      .png()
      .toBuffer()
  // Invert placement in returned-image coordinates before resampling, so the
  // resampling kernel never picks up colours from the padding.
  const scale = Math.max(t.width / width, t.height / height)
  const dx = (width - t.width / scale) / 2
  const dy = (height - t.height / scale) / 2
  const left = Math.max(0, Math.min(width - 1, Math.round(dx + t.left / scale)))
  const top = Math.max(0, Math.min(height - 1, Math.round(dy + t.top / scale)))
  const right = Math.min(width, Math.round(dx + (t.left + t.innerWidth) / scale))
  const bottom = Math.min(height, Math.round(dy + (t.top + t.innerHeight) / scale))
  return image
    .extract({ left, top, width: Math.max(1, right - left), height: Math.max(1, bottom - top) })
    .resize(t.sourceWidth, t.sourceHeight, { fit: 'fill' })
    .png()
    .toBuffer()
}

export async function compositeLocalEdit(
  sourcePanelPng: Buffer,
  returnedPng: Buffer,
  transform: Transform,
  compositeAlphaBuffer: Buffer,
) {
  const { sourceWidth: width, sourceHeight: height } = transform
  const raw = (png: Buffer) =>
    sharp(png).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const source = await raw(sourcePanelPng)
  if (
    source.info.width !== width ||
    source.info.height !== height ||
    compositeAlphaBuffer.length !== width * height
  )
    throw new Error('批注回贴尺寸不一致')
  const candidate = await raw(await restoreAnnotationEdit(returnedPng, transform))
  for (let i = 0; i < compositeAlphaBuffer.length; i++) {
    const alpha = compositeAlphaBuffer[i]
    if (!alpha) continue
    for (let channel = 0; channel < 4; channel++) {
      const j = i * 4 + channel
      source.data[j] = Math.round(
        (source.data[j] * (255 - alpha) + candidate.data[j] * alpha) / 255,
      )
    }
  }
  return sharp(source.data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer()
}

export async function callOpenAIAnnotationEdit(
  settings: AiSettings,
  prepared: PreparedAnnotationEdit,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
) {
  const form = new FormData()
  const png = (data: Buffer) => new Blob([Uint8Array.from(data)], { type: 'image/png' })
  for (const image of prepared.pictures) form.append('image[]', png(image.data), image.name)
  if (prepared.annotation.mode === 'local')
    form.append('mask', png(prepared.openaiMaskPng), 'mask.png')
  form.append('model', settings.model)
  form.append('quality', settings.quality)
  form.append('prompt', prepared.prompt)
  form.append('size', prepared.transform.width + 'x' + prepared.transform.height)
  form.append('output_format', 'png')
  const timeout = AbortSignal.timeout(600000)
  const requestSignal = signal ? AbortSignal.any([signal, timeout]) : timeout
  const key = settings.apiKey || process.env.OPENAI_API_KEY?.trim()
  if (!key) throw new Error('请先设置 API Key')
  const response = await fetchImpl(settings.baseUrl.replace(/\/$/, '') + '/images/edits', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + key },
    body: form,
    signal: requestSignal,
  })
  if (!response.ok) throw new Error('GPT 编辑请求失败（HTTP ' + response.status + '）')
  const { data } = (await response.json()) as { data?: { b64_json?: string; url?: string }[] }
  const result = data?.[0]
  if (result?.b64_json) return Buffer.from(result.b64_json, 'base64')
  if (result?.url) {
    const download = await fetchImpl(result.url, { signal: requestSignal })
    if (!download.ok) throw new Error('候选图下载失败（HTTP ' + download.status + '）')
    return Buffer.from(await download.arrayBuffer())
  }
  throw new Error('GPT 未返回候选图')
}

// Replace raw rows so even transparent source pixels survive a cropped-card edit exactly.
export async function restoreCardView(
  source: string,
  edit: Buffer,
  view: NonNullable<NonNullable<PageAnnotation['cardSource']>['view']>,
) {
  const { data, info } = await sharp(source)
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const patch = await sharp(edit)
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  if (
    patch.info.width !== view.width ||
    patch.info.height !== view.height ||
    view.left + view.width > info.width ||
    view.top + view.height > info.height
  )
    throw new Error('卡片取景与提交快照尺寸不符')
  for (let y = 0; y < view.height; y++)
    patch.data.copy(
      data,
      4 * ((view.top + y) * info.width + view.left),
      4 * y * view.width,
      4 * (y + 1) * view.width,
    )
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer()
}
