import { randomInt } from 'node:crypto'
import { unzipSync } from 'fflate'
import {
  allBoardItems,
  findNaiV5Card,
  naiV5RecipeSchema,
  type NaiV5Recipe,
  type NaiV5Card,
  type NaiV5Reference,
} from '../shared/board'
import type { AiSettings, Project } from '../shared/model'
import { draftCaptions } from '../shared/novel-draft'
import { loadAiSettings } from './ai-settings'
import { paddedReference } from './reference-image'
import type { ProjectStore } from './project-store'

function referenceCaption({ role, preferSameOutfit }: NaiV5Reference) {
  if (role === 'outfit') return 'costume'
  if (role === 'character' && preferSameOutfit) return 'character_mainoutfit'
  return role
}
function referenceSources(
  project: Project,
  recipe: NaiV5Recipe,
  assetPath: (id: string) => string,
) {
  return recipe.references.map((ref) => {
    const asset = project.assets.find((a) => a.id === ref.assetId)
    const view = ref.viewId ? asset?.referenceViews?.find((v) => v.id === ref.viewId) : undefined
    if (!asset || (ref.viewId && !view)) throw new Error('精确参考素材或取景不存在')
    return { path: assetPath(asset.id), view: view && { ...view } }
  })
}
export async function buildNaiV5Payload(
  project: Project,
  recipe: NaiV5Recipe,
  assetPath: (id: string) => string,
) {
  const parsed = naiV5RecipeSchema.parse(recipe)
  return preparePayload(parsed, referenceSources(project, parsed, assetPath))
}
async function preparePayload(recipe: NaiV5Recipe, sources: ReturnType<typeof referenceSources>) {
  const { model, prompt, negative, subjects, references, width, height, steps, scale, seed } =
    recipe
  const images = await Promise.all(
    sources.map(async ({ path, view }) => {
      return (await paddedReference(path, view)).toString('base64')
    }),
  )
  const { input, ...captions } = draftCaptions({ prompt, negative, subjects })
  return {
    model,
    input,
    action: 'generate',
    parameters: {
      params_version: 4,
      width,
      height,
      steps,
      scale,
      seed: seed ?? randomInt(0x100000000),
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

async function readBoundedResponse(response: Response): Promise<Buffer> {
  const declaredLength = Number(response.headers.get('content-length'))
  if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
    throw new Error('NovelAI 返回数据超过 32MB 限制')
  }
  if (!response.body) {
    const bytes = Buffer.from(await response.arrayBuffer())
    if (bytes.byteLength > maxResponseBytes) throw new Error('NovelAI 返回数据超过 32MB 限制')
    return bytes
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      if (!value) continue
      total += value.byteLength
      if (total > maxResponseBytes) {
        await reader.cancel()
        throw new Error('NovelAI 返回数据超过 32MB 限制')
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
    if (bytes.byteLength > maxPngBytes) throw new Error('NovelAI 返回 PNG 超过 30MB 限制')
    return bytes
  }
  let found = false
  const files = unzipSync(bytes, {
    filter: (entry) => {
      if (found || !entry.name.toLowerCase().endsWith('.png') || entry.originalSize > maxPngBytes)
        return false
      found = true
      return true
    },
  })
  const png = Buffer.from(Object.values(files)[0] ?? [])
  if (png.byteLength > maxPngBytes) throw new Error('NovelAI 解压 PNG 超过 30MB 限制')
  if (!png.subarray(0, 8).equals(pngHeader)) throw new Error('NovelAI 回执中未找到 PNG')
  return png
}

interface Job {
  cardId: string
  session: number
  controller: AbortController
  token: string
  recipe: NaiV5Recipe
  sources: ReturnType<typeof referenceSources>
  releaseSlot?: () => void
}

interface Options {
  settings?: () => AiSettings
  fetchImpl?: typeof fetch
}

export class NaiV5Queue {
  private pending: Job[] = []
  private running = new Set<Job>()

  constructor(
    private readonly store: ProjectStore,
    private readonly options: Options = {},
  ) {
    const previous = store.onReplace
    store.onReplace = () => {
      previous()
      this.recover()
    }
  }

  runCard(cardId: string) {
    const project = this.store.project
    const card = findNaiV5Card(project, cardId)
    if (!card) throw new Error('NAI V5 卡片不存在')
    if ([...this.pending, ...this.running].some((job) => job.cardId === cardId && this.active(job)))
      throw new Error('此卡片已有生成任务')
    const token = (this.options.settings?.() ?? loadAiSettings(this.store.directory)).naiToken
    if (!token) throw new Error('请先设置 NovelAI Token')
    this.checkCapacity()
    const job: Job = {
      cardId,
      session: this.store.projectSession,
      controller: new AbortController(),
      token,
      recipe: structuredClone(card.recipe),
      sources: referenceSources(project, card.recipe, (id) => this.store.assetPath(id)),
    }
    this.setStatus(cardId, 'queued')
    this.pending.push(job)
    queueMicrotask(() => this.pump())
    return this.store.state()
  }

  private checkCapacity() {
    if (this.store.project.assets.length >= 995)
      throw new Error('素材槽位不足，请先清理未引用工作图')
  }

  private active(job: Job) {
    return job.session === this.store.projectSession && !job.controller.signal.aborted
  }
  private hasStatus(job: Job, status: NaiV5Card['status']) {
    if (!this.active(job)) return false
    if (findNaiV5Card(this.store.project, job.cardId)?.status === status) return true
    // A card removed while waiting can still exist in an undo snapshot.
    this.store.syncBoardHistory(job.cardId, 'idle')
    return false
  }

  private setStatus(id: string, status: NaiV5Card['status'], error?: string) {
    this.store.updateCurrent((project) => {
      const card = findNaiV5Card(project, id)
      if (!card) return false
      card.status = status
      if (error) card.errorMessage = error
      else delete card.errorMessage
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
      if (!this.hasStatus(job, 'queued')) return
      this.setStatus(cardId, 'running')
      const payload = await preparePayload(job.recipe, job.sources)
      if (!this.hasStatus(job, 'running')) return
      this.checkCapacity()
      job.releaseSlot = this.store.reserveBoardResult()
      const response = await (this.options.fetchImpl ?? fetch)(
        'https://image.novelai.net/ai/generate-image',
        {
          method: 'POST',
          redirect: 'error',
          headers: {
            Authorization: 'Bearer ' + job.token,
            'Content-Type': 'application/json',
            Accept: 'application/zip, image/png',
          },
          signal: AbortSignal.any([job.controller.signal, AbortSignal.timeout(240000)]),
          body: JSON.stringify(payload),
        },
      )
      if (!response.ok) throw new Error('NovelAI 生成失败 · HTTP ' + response.status)
      const bytes = await readBoundedResponse(response)
      if (!this.hasStatus(job, 'running')) return
      const asset = await this.store.importImage(responsePng(bytes), 'artwork', {
        libraryRole: 'work',
        name: 'NovelAI V5 工作稿',
        provenance: 'NovelAI V5 精确参考',
        commit: (project, result) => {
          const card = findNaiV5Card(project, cardId)
          if (!this.active(job) || card?.status !== 'running') return false
          job.releaseSlot?.()
          card.runAssetIds = [...card.runAssetIds, result.id].slice(-50)
          card.displayedAssetId = result.id
          card.status = 'idle'
          delete card.errorMessage
          return true
        },
      })
      if (this.active(job))
        this.store.syncBoardHistory(cardId, 'idle', undefined, asset ?? undefined)
    } catch (error) {
      if (this.hasStatus(job, 'running')) {
        const message = error instanceof Error ? error.message : 'NovelAI 请求失败'
        this.setStatus(cardId, 'failed', message.replaceAll(job.token, '[已隐藏]').slice(0, 1000))
      }
    } finally {
      job.releaseSlot?.()
    }
  }

  cancel(cardId?: string) {
    for (const job of [...this.pending, ...this.running]) {
      if (cardId && job.cardId !== cardId) continue
      if (this.active(job)) this.setStatus(job.cardId, 'idle')
      job.controller.abort()
      job.releaseSlot?.()
    }
    this.pending = this.pending.filter((job) => !job.controller.signal.aborted)
    return this.store.state()
  }

  recover() {
    for (const job of [...this.pending, ...this.running]) {
      if (this.active(job)) this.store.syncBoardHistory(job.cardId, 'idle')
      job.controller.abort()
      job.releaseSlot?.()
    }
    this.pending = []
    const recovered: NaiV5Card[] = []
    this.store.updateCurrent((project) => {
      for (const card of allBoardItems(project)) {
        if (card.kind !== 'nai-v5') continue
        if (card.status === 'running') {
          card.status = 'failed'
          card.errorMessage = '上次请求中断，请核对服务端记录后再生成'
        } else if (card.status === 'queued') {
          card.status = 'idle'
          delete card.errorMessage
        } else continue
        recovered.push(card)
      }
      return recovered.length > 0
    })
    for (const card of recovered)
      this.store.syncBoardHistory(card.id, card.status, card.errorMessage)
  }
}
