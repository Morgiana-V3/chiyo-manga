import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { naiV5RecipeSchema } from '../shared/board'
import {
  inkRepairSchema,
  repairCrop,
  repairProviders,
  type InkRepair,
  type RepairCrop,
} from '../shared/ink-repair'
import { isLayerLocked, isLayerVisible } from '../shared/layers'
import type { AiSettings, Project } from '../shared/model'
import type { ImageMask } from '../shared/regions'
import { renderRegionMask } from './region-mask'
import { applyImageAction } from '../shared/region-actions'
import { cleanCredential, loadAiSettings, parseBaseUrl } from './ai-settings'
import { requestBananaImage } from './banana-image'
import { requestGptImage } from './gpt-image'
import { mainFetch } from './http'
import { preparePayload, requestNaiV5, type QueueOptions } from './nai-v5'
import type { ProjectStore } from './project-store'

const changed = '画稿或选区已变化，请重新圈选。'
function target(project: Project, req: InkRepair) {
  const page = project.pages.find((p) => p.id === req.pageId)
  const layer = page?.layers.find((l) => l.id === req.layerId && l.kind === 'image')
  const region = layer?.regions?.find((r) => r.id === req.regionId)
  const asset = project.assets.find((a) => a.id === req.assetId)
  if (
    !page ||
    !layer ||
    !region ||
    !asset ||
    layer.assetId !== asset.id ||
    region.inverted ||
    layer.imageMask ||
    isLayerLocked(page.layers, layer) ||
    !isLayerVisible(page.layers, layer)
  )
    throw new Error(changed)
  if (req.referenceId && !project.assets.some((a) => a.id === req.referenceId))
    throw new Error('参考图已移除，请重新选择。')
  return {
    page,
    region,
    asset,
    signature: JSON.stringify([asset.sha256, region.points, region.holes]),
  }
}

async function inputCrop(path: string, { rect, side, padX, padY }: RepairCrop) {
  const part = await sharp(path)
    .extract(rect)
    .flatten({ background: '#fff' })
    .grayscale()
    .png()
    .toBuffer()
  const square =
    rect.width === side && rect.height === side
      ? part
      : await sharp(part)
          .extend({
            left: padX,
            top: padY,
            right: side - rect.width - padX,
            bottom: side - rect.height - padY,
            background: '#fff',
          })
          .png()
          .toBuffer()
  return sharp(square).resize(1024, 1024).png().toBuffer()
}

// Keep the source outside the selection even if the saved asset is reused without its layer.
export async function mergeRepairTile(
  source: string | Buffer,
  tile: Buffer,
  rect: RepairCrop['rect'],
  { width, height }: { width: number; height: number },
  region: ImageMask,
) {
  const local = (points: ImageMask['points']): ImageMask['points'] =>
    points.map(([x, y]) => [
      (x * width - rect.left) / rect.width,
      (y * height - rect.top) / rect.height,
    ])
  const mask = await renderRegionMask(
    { points: local(region.points), holes: region.holes?.map(local) },
    rect.width,
    rect.height,
  )
  const alpha = await sharp(mask).greyscale().raw().toBuffer()
  const patch = await sharp(tile)
    .flatten({ background: '#fff' })
    .joinChannel(alpha, { raw: { width: rect.width, height: rect.height, channels: 1 } })
    .png()
    .toBuffer()
  return sharp(source)
    .composite([{ input: patch, left: rect.left, top: rect.top }])
    .png()
    .toBuffer()
}

async function request(
  req: InkRepair,
  crop: RepairCrop,
  input: Buffer,
  reference: Buffer | undefined,
  settings: AiSettings,
  token: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
) {
  const { provider, instruction, referenceId } = req
  const { left, top, right, bottom } = crop.subject
  const prompt = [
    'Make one local correction to the FIRST image, an inked black and white comic. Return that exact square, at the same scale and registration.',
    'Change only inside x=' +
      left +
      '% to ' +
      right +
      '%, y=' +
      top +
      '% to ' +
      bottom +
      '%, measured from the top left. Do not draw a selection box.',
    instruction,
    reference
      ? 'The second image is a design reference only. Keep the first image composition.'
      : '',
    'Preserve all other original details, exact clean contours, solid blacks, white paper, sparse regular screentones. No color, film grain, text, or new borders.',
  ].join('\n')
  if (provider === 'nai') {
    const recipe = naiV5RecipeSchema.parse({
      prompt: 'monochrome, greyscale, manga, clean ink lineart, screentone, ' + instruction,
      negative:
        'color, film grain, blurry, noise, text, watermark, speech bubble, panel border, jpeg artifacts',
      width: 1024,
      height: 1024,
      steps: 23,
      scale: 5,
      img2img: { assetId: req.assetId, strength: 0.36, noise: 0 },
      references: referenceId
        ? [{ assetId: referenceId, role: 'character', strength: 0.76, preferSameOutfit: true }]
        : [],
    })
    const payload = await preparePayload(recipe, {
      base: { path: input },
      references: reference ? [{ path: reference }] : [],
    })
    return requestNaiV5(payload, token, fetchImpl, signal)
  }
  const images = reference ? [input, reference] : [input]
  if (provider === 'banana') return requestBananaImage(prompt, images, token, fetchImpl, signal)
  const base = parseBaseUrl(settings.gptImageBaseUrl).href.replace(/\/+$/, '')
  return requestGptImage(
    base,
    token,
    { model: settings.gptImageModel, prompt, size: '1024x1024' },
    images,
    fetchImpl,
    signal,
  )
}

interface Edit {
  req: InkRepair
  controller: AbortController
  signature: string
  crop: RepairCrop
  release: () => void
  result?: Buffer
  saving?: boolean
}

export class InkRepairSession {
  private active?: Edit
  constructor(
    private readonly store: ProjectStore,
    private readonly options: QueueOptions = {},
  ) {
    const previous = store.onReplace
    store.onReplace = () => {
      this.cancel()
      previous()
    }
  }
  cancel(id?: string) {
    const job = this.active
    if (job && (!id || job.req.jobId === id)) {
      this.active = undefined
      job.controller.abort()
      job.release()
    }
  }
  private check(job: Edit, project = this.store.project) {
    if (this.active !== job || job.req.session !== this.store.projectSession)
      throw new Error('修稿已取消或工程已切换。')
    const current = target(project, job.req)
    if (current.signature !== job.signature) throw new Error(changed)
    return current
  }
  async preview(raw: unknown) {
    const req = inkRepairSchema.parse(raw)
    if (this.active) throw new Error('已有修稿正在进行，请先处理上一张。')
    if (this.store.busy || req.session !== this.store.projectSession)
      throw new Error('工程已切换或正在处理其他操作。')
    const { asset, region, signature } = target(this.store.project, req)
    const crop = repairCrop(asset, region)
    const job: Edit = {
      req,
      signature,
      crop,
      controller: new AbortController(),
      release: this.store.reserveBoardResult(),
    }
    this.active = job
    const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(240000)])
    let credential = ''
    try {
      const settings = this.options.settings?.() ?? loadAiSettings(this.store.directory)
      credential = cleanCredential(
        { nai: settings.naiToken, gpt: settings.gptImageApiKey, banana: settings.bananaApiKey }[
          req.provider
        ] ?? '',
      )
      if (!credential) throw new Error('请先配置 ' + repairProviders[req.provider] + ' 密钥')
      const original = await inputCrop(this.store.assetPath(req.assetId), crop)
      this.check(job)
      const ref = req.referenceId
        ? await sharp(this.store.assetPath(req.referenceId))
            .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
            .png()
            .toBuffer()
        : undefined
      this.check(job)
      const bytes = await request(
        req,
        crop,
        original,
        ref,
        settings,
        credential,
        this.options.fetchImpl ?? mainFetch,
        signal,
      )
      signal.throwIfAborted()
      const image = sharp(bytes, { limitInputPixels: 16777216 })
      const meta = await image.metadata()
      if (
        !['png', 'jpeg', 'webp'].includes(meta.format ?? '') ||
        meta.width !== meta.height ||
        meta.width < 256 ||
        (meta.pages ?? 1) !== 1
      )
        throw new Error('模型没有返回可对齐的方形图片，请重新生成。')
      job.result = await image
        .flatten({ background: '#fff' })
        .resize(1024, 1024)
        .grayscale()
        .png()
        .toBuffer()
      this.check(job)
      return 'data:image/png;base64,' + job.result.toString('base64')
    } catch (error) {
      const cancelled = job.controller.signal.aborted
      const timedOut = signal.aborted
      if (this.active === job) this.cancel(req.jobId)
      if (cancelled) throw new Error('已取消修稿。')
      if (timedOut) throw new Error('修稿超时，未自动重试。')
      let message = error instanceof Error ? error.message : '修稿失败，未改动原稿。'
      if (credential) message = message.replaceAll(credential, '[已隐藏]')
      throw new Error(
        message.replace(/data:image\/[^,\s]+;base64,[A-Za-z0-9+/=]+/gi, '[图片]').slice(0, 800),
      )
    }
  }
  async apply(id: string) {
    const job = this.active
    if (!job?.result || job.req.jobId !== id || job.saving || this.store.busy)
      throw new Error('当前没有可贴回的修稿。')
    this.check(job)
    const { req, crop } = job
    const { rect, side, padX, padY } = crop
    job.saving = true
    try {
      const tile = await sharp(job.result)
        .resize(side, side)
        .extract({ left: padX, top: padY, width: rect.width, height: rect.height })
        .png()
        .toBuffer()
      const current = this.check(job)
      const merged = await mergeRepairTile(
        this.store.assetPath(req.assetId),
        tile,
        rect,
        current.asset,
        current.region,
      )
      const { region } = this.check(job)
      const name = region.name.slice(0, 160) + ' · ' + repairProviders[req.provider] + ' 修稿'
      const asset = await this.store.importImage(merged, 'artwork', {
        name,
        provenance: repairProviders[req.provider] + ' 局部修稿',
        libraryRole: 'work',
        recordHistory: true,
        commit: (project, item) => {
          const { page } = this.check(job, project)
          if (this.store.busy) throw new Error('工程忙，请稍后重试。')
          job.release()
          const newLayerId = randomUUID()
          applyImageAction(project, page, {
            type: 'image.patch',
            pageId: page.id,
            id: req.layerId,
            sourceAssetId: req.assetId,
            assetId: item.id,
            regionId: req.regionId,
            newLayerId,
          })
          const patch = page.layers.find((l) => l.id === newLayerId)!
          patch.name = name
          patch.grayscale = true
          if (
            req.referenceId &&
            !patch.referenceIds.includes(req.referenceId) &&
            patch.referenceIds.length < 30
          )
            patch.referenceIds.push(req.referenceId)
          if (project.activePageId === page.id) project.selectedId = newLayerId
          return true
        },
      })
      if (!asset) throw new Error(changed)
      this.cancel(id)
      return this.store.state()
    } finally {
      job.saving = false
    }
  }
}
