import { balloonNegative } from '../shared/empty-balloon'
import { randomInt } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { unzipSync } from 'fflate'
import {
  allBoardItems,
  generatedCardHeight,
  shotPrompt,
  needsPanelDescription,
  resolveBlocking,
  findNaiV5Card,
  naiV5RecipeSchema,
  type NaiV5Recipe,
  type GenerationCard,
  type NaiV5Reference,
} from '../shared/board'
import { maxProjectAssets, type AiSettings, type Project } from '../shared/model'
import { stagedSubjects } from '../shared/standing-guide'
import { blockingSubjects, type BlockingLayout, type BlockingLink } from '../shared/scene-blocking'
import { cameraComposition } from '../shared/camera-composition'
import { obstaclePrompt } from '../shared/scene-obstacles'
import { draftCaptions } from '../shared/novel-draft'
import { mainFetch } from './http'
import { serviceError } from './ai-connection-test'
import { cleanCredential, loadAiSettings } from './ai-settings'
import { prepareV5Image } from './reference-image'
import { stageGuideImage } from './stage-guide'
import type { ProjectStore } from './project-store'

function referenceCaption({ role, preferSameOutfit }: NaiV5Reference) {
  if (role === 'outfit') {
    return 'costume'
  }
  if (role === 'character' && preferSameOutfit) {
    return 'character_mainoutfit'
  }
  return role
}
function referenceSources(
  project: Project,
  recipe: NaiV5Recipe,
  assetPath: (id: string) => string,
) {
  function resolve(ref: Pick<NaiV5Reference, 'assetId' | 'viewId'>) {
    const asset = project.assets.find((a) => a.id === ref.assetId)
    const view = ref.viewId ? asset?.referenceViews?.find((v) => v.id === ref.viewId) : undefined
    if (!asset || (ref.viewId && !view)) {
      throw new Error('精确参考素材或取景不存在')
    }
    return { path: assetPath(asset.id), view: view && { ...view } }
  }
  return {
    references: recipe.references.map(resolve),
    base: recipe.img2img && resolve(recipe.img2img),
  }
}
export async function buildNaiV5Payload(
  project: Project,
  recipe: NaiV5Recipe,
  assetPath: (id: string) => string,
) {
  const parsed = naiV5RecipeSchema.parse(recipe)
  return preparePayload(parsed, referenceSources(project, parsed, assetPath))
}
export async function preparePayload(
  recipe: NaiV5Recipe,
  sources: {
    references: { path: string | Buffer; view?: import('../shared/model').PixelRect }[]
    base?: { path: string | Buffer; view?: import('../shared/model').PixelRect }
  },
  blocking?: BlockingLayout,
  sceneGuide?: BlockingLink['sceneGuide'],
) {
  const { model, negative, subjects, references, width, height, steps, scale, seed } = recipe
  const images = await Promise.all(
    sources.references.map(async ({ path, view }) => {
      return (await prepareV5Image(path, view)).toString('base64')
    }),
  )
  if (sceneGuide && (sources.base || recipe.img2img))
    throw new Error('已选择 V5 底图，请先取消灰模参考或移除原底图')
  const base = sceneGuide
    ? await stageGuideImage(blocking, { width, height }, sceneGuide.treatment)
    : sources.base &&
      (await prepareV5Image(sources.base.path, sources.base.view, { width, height }))
  const settings = sceneGuide ? { strength: sceneGuide.strength, noise: sceneGuide.noise ?? 0 } : recipe.img2img
  const effectiveSeed = seed ?? randomInt(0x100000000)
  const shot = blocking?.lens ? cameraComposition({ ...blocking, lens: blocking.lens }) : undefined
  const scenery = shot?.instruction ?? (blocking && obstaclePrompt(blocking))
  // A connected 3D camera supplies framing and angle. Preserve the
  // original recipe, including manual camera settings for disconnect.
  const camera = recipe.camera
  const prompt =
    shot && camera
      ? shotPrompt({ ...recipe, camera: { beat: camera.beat, travel: camera.travel } })
      : shotPrompt(recipe)
  const { input, ...captions } = draftCaptions({
    prompt: scenery ? [scenery, prompt].filter(Boolean).join('\n\n') : prompt,
    negative: balloonNegative(negative, recipe.emptyBalloon),
    subjects: stagedSubjects(
      blocking ? blockingSubjects(recipe, blocking, shot) : subjects,
      recipe.plane,
    ),
  })
  return {
    model,
    input,
    action: base ? 'img2img' : 'generate',
    parameters: {
      params_version: 3,
      cfg_rescale: 0,
      sm: false,
      sm_dyn: false,
      dynamic_thresholding: false,
      legacy: false,
      legacy_v3_extend: false,
      deliberate_euler_ancestral_bug: false,
      prefer_brownian: true,
      ...(base && settings
        ? {
            image: base.toString('base64'),
            strength: settings.strength,
            noise: settings.noise,
            extra_noise_seed: (effectiveSeed + 0xffffffff) >>> 0,
          }
        : {}),
      width,
      height,
      steps,
      scale,
      seed: effectiveSeed,
      sampler: 'k_euler_ancestral',
      noise_schedule: 'karras',
      n_samples: 1,
      qualityToggle: false,
      ucPreset: 3,
      ...captions,
      ...(images.length
        ? {
            director_reference_images: images,
            director_reference_descriptions: references.map((ref) => ({
              caption: {
                base_caption: referenceCaption(ref),
                char_captions: [],
              },
              legacy_uc: false,
            })),
            director_reference_strength_values: references.map((ref) => ref.strength),
            director_reference_secondary_strength_values: references.map(() => 0),
            director_reference_information_extracted: references.map(() => 1),
          }
        : {}),
    },
  }
}

const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const maxResponseBytes = 32 * 1024 * 1024
const maxPngBytes = 30 * 1024 * 1024

export async function readBoundedResponse(
  response: Response,
  limit = maxResponseBytes,
  message = 'NovelAI 返回数据超过 32MB 限制',
): Promise<Buffer> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    await response.body?.cancel()
    throw new Error(message)
  }
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength > limit) {
      throw new Error(message)
    }
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      if (!value) {
        continue
      }
      total += value.byteLength
      if (total > limit) {
        await reader.cancel()
        throw new Error(message)
      }
      chunks.push(value)
    }
  } finally {
    reader.releaseLock()
  }
  return Buffer.concat(chunks, total)
}

function responsePng(bytes: Buffer) {
  if (bytes.subarray(0, 8).equals(pngHeader)) {
    if (bytes.byteLength > maxPngBytes) {
      throw new Error('NovelAI 返回 PNG 超过 30MB 限制')
    }
    return bytes
  }
  let found = false
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (found || !entry.name.toLowerCase().endsWith('.png') || entry.originalSize > maxPngBytes) {
        return false
      }
      found = true
      return true
    },
  })
  const png = Buffer.from(Object.values(files)[0] ?? [])
  if (png.byteLength > maxPngBytes) {
    throw new Error('NovelAI 解压 PNG 超过 30MB 限制')
  }
  if (!png.subarray(0, 8).equals(pngHeader)) {
    throw new Error('NovelAI 回执中未找到 PNG')
  }
  return png
}

interface Job {
  cardId: string
  session: number
  controller: AbortController
  request: BoardImageRequest
  originBoardId: string
  releaseSlot?: () => void
}

export interface BoardImageRequest {
  token: string
  name: string
  provenance: string
  generate(fetchImpl: typeof fetch, signal: AbortSignal): Promise<Buffer>
}
export interface QueueOptions {
  settings?: () => AiSettings
  fetchImpl?: typeof fetch
}

export class BoardImageQueue<Card extends GenerationCard> {
  private pending: Job[] = []
  private running = new Set<Job>()

  constructor(
    private readonly store: ProjectStore,
    private readonly options: QueueOptions,
    private readonly findCard: (project: Project, id: string) => Card | undefined,
    private readonly createRequest: (
      card: Card,
      settings: AiSettings,
      project: Project,
      path: (id: string) => string,
    ) => BoardImageRequest,
    private readonly kind: Card['kind'],
  ) {
    const removed = store.onBoardCardRemoved
    store.onBoardCardRemoved = (id) => {
      removed(id)
      this.cancel(id)
    }
    const previous = store.onReplace
    store.onReplace = () => {
      previous()
      this.recover()
    }
  }

  runCard(cardId: string) {
    const project = this.store.project
    const card = this.findCard(project, cardId)
    if (!card) {
      throw new Error('生图卡片不存在')
    }
    if (
      [...this.pending, ...this.running].some((job) => job.cardId === cardId && this.active(job))
    ) {
      throw new Error('此卡片已有生成任务')
    }
    this.checkCapacity()
    const job: Job = {
      cardId,
      session: this.store.projectSession,
      controller: new AbortController(),
      originBoardId:
        project.boards?.find((board) => board.items.some((item) => item.id === cardId))?.id ??
        'default',
      request: this.createRequest(
        structuredClone(card),
        this.options.settings?.() ?? loadAiSettings(this.store.directory),
        project,
        (id) => this.store.assetPath(id),
      ),
    }
    this.setStatus(cardId, 'queued')
    this.pending.push(job)
    queueMicrotask(() => this.pump())
    return this.store.state()
  }

  private checkCapacity() {
    if (this.store.project.assets.length >= maxProjectAssets - 5) {
      throw new Error('素材槽位不足，请先清理未引用工作图')
    }
  }

  private active(job: Job) {
    return job.session === this.store.projectSession && !job.controller.signal.aborted
  }
  private hasStatus(job: Job, status: GenerationCard['status']) {
    if (!this.active(job)) {
      return false
    }
    if (this.findCard(this.store.project, job.cardId)?.status === status) {
      return true
    }
    // A card removed while waiting can still exist in an undo snapshot.
    this.store.syncBoardHistory(job.cardId, 'idle')
    return false
  }

  private setStatus(id: string, status: GenerationCard['status'], error?: string) {
    this.store.updateCurrent((project) => {
      const card = this.findCard(project, id)
      if (!card) {
        return false
      }
      card.status = status
      if (error) {
        card.errorMessage = error
      } else {
        delete card.errorMessage
      }
      return true
    })
    this.store.syncBoardHistory(id, status, error)
  }

  private pump() {
    while (this.running.size < 2 && this.pending.length) {
      const job = this.pending.shift()!
      this.running.add(job)
      void this.run(job).finally(() => {
        this.running.delete(job)
        this.pump()
      })
    }
  }

  private async run(job: Job) {
    const { cardId } = job
    try {
      if (!this.hasStatus(job, 'queued')) {
        return
      }
      this.setStatus(cardId, 'running')
      this.checkCapacity()
      job.releaseSlot = this.store.reserveBoardResult()
      const signal = AbortSignal.any([job.controller.signal, AbortSignal.timeout(240000)])
      const bytes = await job.request.generate(this.options.fetchImpl ?? mainFetch, signal)
      if (!this.hasStatus(job, 'running')) {
        return
      }
      const asset = await this.store.importImage(bytes, 'artwork', {
        libraryRole: 'work',
        originBoardId: job.originBoardId,
        name: job.request.name,
        provenance: job.request.provenance,
        commit: (project, result) => {
          const card = this.findCard(project, cardId)
          if (!this.active(job) || card?.status !== 'running') {
            return false
          }
          job.releaseSlot?.()
          card.runAssetIds = [...card.runAssetIds, result.id].slice(-50)
          card.displayedAssetId = result.id
          card.height = generatedCardHeight(card.width, result)
          card.status = 'idle'
          delete card.errorMessage
          return true
        },
      })
      if (this.active(job)) {
        this.store.syncBoardHistory(cardId, 'idle', undefined, asset ?? undefined)
      }
    } catch (error) {
      if (this.hasStatus(job, 'running')) {
        const message = error instanceof Error ? error.message : '生图请求失败'
        this.setStatus(
          cardId,
          'failed',
          message.replaceAll(job.request.token, '[已隐藏]').slice(0, 1000),
        )
      }
    } finally {
      job.releaseSlot?.()
    }
  }

  cancel(cardId?: string) {
    for (const job of [...this.pending, ...this.running]) {
      if (cardId && job.cardId !== cardId) {
        continue
      }
      if (this.active(job)) {
        this.setStatus(job.cardId, 'idle')
      }
      job.controller.abort()
      job.releaseSlot?.()
    }
    this.pending = this.pending.filter((job) => !job.controller.signal.aborted)
    return this.store.state()
  }

  recover() {
    for (const job of [...this.pending, ...this.running]) {
      if (this.active(job)) {
        this.store.syncBoardHistory(job.cardId, 'idle')
      }
      job.controller.abort()
      job.releaseSlot?.()
    }
    this.pending = []
    const recovered: GenerationCard[] = []
    this.store.updateCurrent((project) => {
      for (const card of allBoardItems(project)) {
        if (card.kind !== this.kind || !('status' in card)) {
          continue
        }
        if (card.status === 'running') {
          card.status = 'failed'
          card.errorMessage = '上次请求中断，请核对服务端记录后再生成'
        } else if (card.status === 'queued') {
          card.status = 'idle'
          delete card.errorMessage
        } else {
          continue
        }
        recovered.push(card)
      }
      return recovered.length > 0
    })
    for (const card of recovered) {
      this.store.syncBoardHistory(card.id, card.status, card.errorMessage)
    }
  }
}

export async function requestNaiV5(
  payload: Awaited<ReturnType<typeof preparePayload>>,
  token: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal,
) {
  signal.throwIfAborted()
  const init: RequestInit = {
    method: 'POST',
    redirect: 'error',
    signal,
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      Accept: 'application/zip',
    },
    body: JSON.stringify(payload),
  }
  const send = () => fetchImpl('https://image.novelai.net/ai/generate-image', init)
  let response = await send()
  if (response.status === 429) {
    const message = await serviceError(response, token, 'NovelAI')
    const delay = response.headers.get('retry-after')
    // Only an explicit concurrency refusal is safe to resubmit. A timeout may have been billed.
    if (
      !message.includes('Concurrent generation is locked') ||
      (delay !== null && !/^\d+$/.test(delay)) ||
      Number(delay) > 60
    )
      throw new Error(message)
    await wait(Math.max(15, Number(delay)) * 1000, undefined, { signal })
    signal.throwIfAborted()
    response = await send()
  }
  if (!response.ok) throw new Error(await serviceError(response, token, 'NovelAI'))
  return responsePng(await readBoundedResponse(response))
}

export class NaiV5Queue extends BoardImageQueue<NonNullable<ReturnType<typeof findNaiV5Card>>> {
  constructor(store: ProjectStore, options: QueueOptions = {}) {
    super(
      store,
      options,
      findNaiV5Card,
      (card, settings, project, path) => {
        if (needsPanelDescription(card.recipe)) throw new Error('请先描述本格画面，再生成图片')
        const token = cleanCredential(settings.naiToken)
        if (!token) {
          throw new Error('请先设置 NovelAI Token')
        }
        const sources = referenceSources(project, card.recipe, path)
        const layout = resolveBlocking(project, card.blocking)
        const provenance = card.recipe.img2img ? 'NovelAI V5 图生图' : 'NovelAI V5 生图'
        return {
          token,
          name: 'NovelAI V5 工作稿',
          provenance: card.blocking?.sceneGuide ? 'NovelAI V5 灰模图生图' : provenance,
          async generate(fetchImpl, signal) {
            const payload = await preparePayload(
              card.recipe,
              sources,
              layout,
              card.blocking?.sceneGuide,
            )
            return requestNaiV5(payload, token, fetchImpl, signal)
          },
        }
      },
      'nai-v5',
    )
  }
}
