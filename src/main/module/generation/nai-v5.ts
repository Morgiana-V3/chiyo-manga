/** 根据画布卡片和参考素材组装 NovelAI V5 请求，限制响应大小并按提交快照接收返图。 */
import { randomInt } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { unzipSync } from 'fflate'

import { inspectServiceError } from '@/main/lib/service-response'
import { failureService } from '@/main/lib/failure'
import { services } from '@/main/config/services'
import { mediaLimits, networkLimits, megabyte } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { balloonNegative } from '@/shared/lettering/empty-balloon'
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
} from '@/shared/board/element'
import { maxProjectAssets, type AiSettings, type Project } from '@/shared/model'
import { stagedSubjects } from '@/shared/asset/standing-guide'
import {
  blockingSubjects,
  type BlockingLayout,
  type BlockingLink,
} from '@/shared/blocking/scene-blocking'
import { cameraComposition } from '@/shared/camera/camera-composition'
import { obstaclePrompt } from '@/shared/blocking/scene-obstacles'
import { draftCaptions } from '@/shared/script/novel-draft'
import { mainFetch, readBoundedResponse } from '@/main/lib/http'
import { cleanCredential, aiSettingsService } from '@/main/module/settings'
import { prepareV5Image, stageGuideImage } from '@/main/module/asset'
import type { ProjectStore } from '@/main/module/project'

const referenceCaption = ({ role, preferSameOutfit }: NaiV5Reference) => {
  if (role === 'outfit') {
    return 'costume'
  }
  if (role === 'character' && preferSameOutfit) {
    return 'character_mainoutfit'
  }
  return role
}
const referenceSources = (
  project: Project,
  recipe: NaiV5Recipe,
  assetPath: (id: string) => string,
) => {
  const resolve = (ref: Pick<NaiV5Reference, 'assetId' | 'viewId'>) => {
    const asset = project.assets.find((a) => a.id === ref.assetId)
    const view = ref.viewId ? asset?.referenceViews?.find((v) => v.id === ref.viewId) : undefined
    if (!asset || (ref.viewId && !view)) {
      throw new UserIssue('精确参考素材或取景不存在')
    }
    return { path: assetPath(asset.id), view: view && { ...view } }
  }
  return {
    references: recipe.references.map(resolve),
    base: recipe.img2img && resolve(recipe.img2img),
  }
}

/**
 * 根据工程素材和配方构造可提交的 NovelAI V5 请求体。
 * @example await naiV5Service.buildNaiV5Payload(project, recipe, assetPath)
 */
const buildNaiV5Payload = async (
  project: Project,
  recipe: NaiV5Recipe,
  assetPath: (id: string) => string,
) => {
  const parsed = naiV5RecipeSchema.parse(recipe)
  return preparePayload({ recipe: parsed, sources: referenceSources(project, parsed, assetPath) })
}

/**
 * 将参考图、灰模布局和选区转换成 V5 请求字段。
 * @example await naiV5Service.preparePayload({ recipe, sources, blocking, sceneGuide })
 */
const preparePayload = async ({
  recipe,
  sources,
  blocking,
  sceneGuide,
}: {
  recipe: NaiV5Recipe
  sources: {
    references: { path: string | Buffer; view?: import('@/shared/model').PixelRect }[]
    base?: { path: string | Buffer; view?: import('@/shared/model').PixelRect }
  }
  blocking?: BlockingLayout
  sceneGuide?: BlockingLink['sceneGuide']
}) => {
  const { model, negative, subjects, references, width, height, steps, scale, seed } = recipe
  const images = await Promise.all(
    sources.references.map(async ({ path, view }) => {
      return (await prepareV5Image(path, view)).toString('base64')
    }),
  )
  if (sceneGuide && (sources.base || recipe.img2img)) {
    throw new UserIssue('已选择 V5 底图，请先取消灰模参考或移除原底图')
  }
  const base = sceneGuide
    ? await stageGuideImage(blocking, { width, height }, sceneGuide.treatment)
    : sources.base &&
      (await prepareV5Image(sources.base.path, sources.base.view, { width, height }))
  const settings = sceneGuide
    ? { strength: sceneGuide.strength, noise: sceneGuide.noise ?? 0 }
    : recipe.img2img
  const effectiveSeed = seed ?? randomInt(0x100000000)
  const shot = blocking?.lens ? cameraComposition({ ...blocking, lens: blocking.lens }) : undefined
  const scenery = shot?.instruction ?? (blocking && obstaclePrompt(blocking))
  // 连接的三维镜头负责景别与角度。原配方保留手动设置，断开连接后可恢复。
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

const responsePng = (bytes: Buffer) => {
  if (bytes.subarray(0, 8).equals(pngHeader)) {
    if (bytes.byteLength > mediaLimits.imageBytes) {
      throw new UserIssue('NovelAI 返回 PNG 超过 ' + mediaLimits.imageSizeMb + 'MB 限制')
    }
    return bytes
  }
  let isFound = false
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (
        isFound ||
        !entry.name.toLowerCase().endsWith('.png') ||
        entry.originalSize > mediaLimits.imageBytes
      ) {
        return false
      }
      isFound = true
      return true
    },
  })
  const png = Buffer.from(Object.values(files)[0] ?? [])
  if (png.byteLength > mediaLimits.imageBytes) {
    throw new UserIssue('NovelAI 解压 PNG 超过 ' + mediaLimits.imageSizeMb + 'MB 限制')
  }
  if (!png.subarray(0, 8).equals(pngHeader)) {
    throw new UserIssue('NovelAI 回执中未找到 PNG')
  }
  return png
}

type Job = {
  cardId: string
  session: number
  controller: AbortController
  request: BoardImageRequest
  originBoardId: string
  releaseSlot?: () => void
}

type BoardImageRequest = {
  name: string
  provenance: string
  generate(fetchImpl: typeof fetch, signal: AbortSignal): Promise<Buffer>
}
export type QueueOptions = {
  /** 在准备任务时读取模型设置，默认从工程数据目录读取。 */
  settings?: () => AiSettings
  /** 请求图片所用的网络实现，默认使用主进程网络。 */
  fetchImpl?: typeof fetch
}

type QueueAdapter<Card extends GenerationCard> = {
  kind: Card['kind']
  findCard: (project: Project, id: string) => Card | undefined
  createRequest: (input: {
    card: Card
    settings: AiSettings
    project: Project
    path: (id: string) => string
  }) => BoardImageRequest
}

export class BoardImageQueue<Card extends GenerationCard> {
  private pending: Job[] = []
  private running = new Set<Job>()

  private readonly store: ProjectStore
  private readonly options: QueueOptions
  private readonly adapter: QueueAdapter<Card>

  /**
   * 为指定卡片类型建立生图队列，监听卡片删除和工程替换。
   * @example new BoardImageQueue({ store, options, adapter })
   */
  constructor({
    store,
    options,
    adapter,
  }: {
    store: ProjectStore
    options: QueueOptions
    adapter: QueueAdapter<Card>
  }) {
    this.store = store
    this.options = options
    this.adapter = adapter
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

  /**
   * 根据当前配方快照将卡片加入队列并返回工程状态。
   * @example boardImageQueue.runCard(card.id)
   */
  runCard(cardId: string) {
    const project = this.store.project
    const card = this.adapter.findCard(project, cardId)
    if (!card) {
      throw new UserIssue('生图卡片不存在')
    }
    if (
      [...this.pending, ...this.running].some((job) => job.cardId === cardId && this.active(job))
    ) {
      throw new UserIssue('此卡片已有生成任务')
    }
    this.checkCapacity()
    const job: Job = {
      cardId,
      session: this.store.projectSession,
      controller: new AbortController(),
      originBoardId:
        project.boards?.find((board) => board.items.some((item) => item.id === cardId))?.id ??
        'default',
      request: this.adapter.createRequest({
        card: structuredClone(card),
        settings: this.options.settings?.() ?? aiSettingsService.load(this.store.directory),
        project,
        path: (id) => this.store.assetPath(id),
      }),
    }
    this.setStatus(cardId, 'queued')
    this.pending.push(job)
    queueMicrotask(() => this.pump())
    return this.store.state()
  }

  private checkCapacity() {
    if (this.store.project.assets.length >= maxProjectAssets - 5) {
      throw new UserIssue('素材槽位不足，请先清理未引用工作图')
    }
  }

  private active(job: Job) {
    return job.session === this.store.projectSession && !job.controller.signal.aborted
  }
  private hasStatus(job: Job, status: GenerationCard['status']) {
    if (!this.active(job)) {
      return false
    }
    if (this.adapter.findCard(this.store.project, job.cardId)?.status === status) {
      return true
    }
    // 排队期间移除的卡片可能仍被撤销快照引用。
    this.store.syncBoardHistory({ cardId: job.cardId, status: 'idle' })
    return false
  }

  private setStatus(id: string, status: GenerationCard['status'], error?: string) {
    this.store.updateCurrent({
      mutate: (project) => {
        const card = this.adapter.findCard(project, id)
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
      },
    })
    this.store.syncBoardHistory({ cardId: id, status, message: error })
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
      const signal = AbortSignal.any([
        job.controller.signal,
        AbortSignal.timeout(networkLimits.imageMs),
      ])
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
          const card = this.adapter.findCard(project, cardId)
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
        this.store.syncBoardHistory({
          cardId,
          status: 'idle',
          message: undefined,
          result: asset ?? undefined,
        })
      }
    } catch (error) {
      if (this.hasStatus(job, 'running')) {
        const failed = failureService.report('generation.run', error)
        const message =
          failed.code === 'INTERNAL_ERROR'
            ? '未取得有效的生成结果，请核对服务端记录后再决定是否重试。'
            : failed.message
        this.setStatus(cardId, 'failed', message.slice(0, 1000))
      }
    } finally {
      job.releaseSlot?.()
    }
  }

  /**
   * 停止指定卡片的任务，避免迟到的结果写入工程。
   * @example boardImageQueue.cancel(cardId)
   */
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

  /**
   * 将上次运行中断的卡片标明失败，并重置未开始的排队卡片。
   * @example boardImageQueue.recover()
   */
  recover() {
    for (const job of [...this.pending, ...this.running]) {
      if (this.active(job)) {
        this.store.syncBoardHistory({ cardId: job.cardId, status: 'idle' })
      }
      job.controller.abort()
      job.releaseSlot?.()
    }
    this.pending = []
    const recovered: GenerationCard[] = []
    this.store.updateCurrent({
      mutate: (project) => {
        for (const card of allBoardItems(project)) {
          if (card.kind !== this.adapter.kind || !('status' in card)) {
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
      },
    })
    for (const card of recovered) {
      this.store.syncBoardHistory({
        cardId: card.id,
        status: card.status,
        message: card.errorMessage,
      })
    }
  }
}

/**
 * 通过 POST /ai/generate-image 提交 V5 请求并解包返回图像。
 * @example await naiV5Service.requestNaiV5({ payload, token, fetchImpl, signal })
 */
const requestNaiV5 = async ({
  payload,
  token,
  fetchImpl,
  signal,
}: {
  payload: Awaited<ReturnType<typeof preparePayload>>
  token: string
  fetchImpl: typeof fetch
  signal: AbortSignal
}) => {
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
  const send = () => fetchImpl(services.novelAiOrigin + '/ai/generate-image', init)
  let response = await send()
  if (response.status === 429) {
    const diagnostic = await inspectServiceError(response, 'NovelAI', token)
    const delay = response.headers.get('retry-after')
    // 仅明确拒绝并发的响应可以安全重发。请求超时仍可能已计费。
    if (
      !diagnostic.isConcurrencyLocked ||
      (delay !== null && !/^\d+$/.test(delay)) ||
      Number(delay) > networkLimits.maxRetrySeconds
    ) {
      throw diagnostic.issue
    }
    await wait(Math.max(networkLimits.minRetrySeconds, Number(delay)) * 1000, undefined, { signal })
    signal.throwIfAborted()
    response = await send()
  }
  if (!response.ok) {
    throw (await inspectServiceError(response, 'NovelAI', token)).issue
  }
  return responsePng(
    await readBoundedResponse(
      response,
      mediaLimits.novelResponseBytes,
      'NovelAI 返回数据超过 ' + mediaLimits.novelResponseBytes / megabyte + 'MB 限制',
    ),
  )
}

export class NaiV5Queue extends BoardImageQueue<NonNullable<ReturnType<typeof findNaiV5Card>>> {
  /**
   * 建立 NovelAI V5 工作稿队列，在提交时校验描述和令牌。
   * @example new NaiV5Queue(store, options)
   */
  constructor(store: ProjectStore, options: QueueOptions = {}) {
    super({
      store,
      options,
      adapter: {
        kind: 'nai-v5',
        findCard: findNaiV5Card,
        createRequest: ({ card, settings, project, path }) => {
          if (needsPanelDescription(card.recipe)) {
            throw new UserIssue('请先描述本格画面，再生成图片')
          }
          const token = cleanCredential(settings.naiToken)
          if (!token) {
            throw new UserIssue('请先设置 NovelAI Token')
          }
          const sources = referenceSources(project, card.recipe, path)
          const layout = resolveBlocking(project, card.blocking)
          const provenance = card.recipe.img2img ? 'NovelAI V5 图生图' : 'NovelAI V5 生图'
          return {
            name: 'NovelAI V5 工作稿',
            provenance: card.blocking?.sceneGuide ? 'NovelAI V5 灰模图生图' : provenance,
            async generate(fetchImpl, signal) {
              const payload = await preparePayload({
                recipe: card.recipe,
                sources,
                blocking: layout,
                sceneGuide: card.blocking?.sceneGuide,
              })
              return requestNaiV5({ payload, token, fetchImpl, signal })
            },
          }
        },
      },
    })
  }
}

/**
 * 将画布配方转换为 NovelAI V5 请求并读取生成结果。
 * @example await naiV5Service.buildNaiV5Payload(project, recipe, assetPath)
 */
const naiV5Service = { buildNaiV5Payload, preparePayload, requestNaiV5 }

export { naiV5Service }
