import { annotationOwners, ownerAnnotation as findAnnotation } from '../shared/board'
import { createHash, randomUUID } from 'node:crypto'
import { readFile, writeFile, rename, rm, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { pageAnnotationSchema } from '../shared/annotations'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'
import type { Project } from '../shared/model'
import type { AiSettings, PageAnnotation } from '../shared/annotations'
import { loadAiSettings } from './ai-settings'
import {
  annotationContext,
  callOpenAIAnnotationEdit,
  compositeLocalEdit,
  prepareAnnotationEdit,
  restoreAnnotationEdit,
  restoreCardView,
  renderAnnotationMask,
  computeAnnotationTransform,
  type PreparedAnnotationEdit,
  type RenderPanelInk,
} from './annotation-edit'
import type { ProjectStore } from './project-store'

type EditSource = Pick<
  PreparedAnnotationEdit,
  'annotation' | 'sourcePanelPng' | 'transform' | 'compositeAlphaBuffer'
>

const snapshotSchema = z.object({
  projectId: z.string().uuid(),
  pageId: z.string().uuid(),
  annotation: pageAnnotationSchema,
  vertices: z
    .array(z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]))
    .min(3)
    .max(32),
  transform: z.object({
    width: z.number().int().positive().max(3840),
    height: z.number().int().positive().max(3840),
  }),
})
async function writeAtomic(path: string, bytes: Uint8Array) {
  const tmp = path + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(tmp, bytes, { flag: 'wx' })
    await rename(tmp, path)
  } finally {
    await rm(tmp, { force: true })
  }
}

export interface AnnotationJobStatus {
  id: string
  pageId: string
  annotationId: string
  panelId: string | null
  status: PageAnnotation['status']
}
type Job = AnnotationJobStatus & { session: number; controller: AbortController }
type QueueOptions = {
  renderPanelInk: RenderPanelInk
  settings?: () => AiSettings
  fetchImpl?: typeof fetch
  chooseExportPath?: (name: string) => Promise<string | null>
  chooseResultPath?: () => Promise<string | null>
}
function transition(a: PageAnnotation, status: PageAnnotation['status'], error?: string) {
  a.status = status
  a.updatedAt = new Date().toISOString()
  if (error) a.errorMessage = error.slice(0, 1000)
  else delete a.errorMessage
}

export class AnnotationQueue {
  readonly jobs = new Map<string, AnnotationJobStatus>()
  private pending: Job[] = []
  private running = new Set<Job>()
  private readonly settings: () => AiSettings

  constructor(
    private readonly store: ProjectStore,
    private readonly options: QueueOptions,
  ) {
    this.settings = options.settings ?? (() => loadAiSettings(store.directory))
    store.onReplace = () => this.recover(false)
    store.isAnnotationJobActive = (id) => {
      const job = id && this.jobs.get(id)
      return !!job && (job.status === 'queued' || job.status === 'running')
    }
  }
  private job(pageId: string, a: PageAnnotation, id: string): Job {
    return {
      id,
      pageId,
      annotationId: a.id,
      panelId: a.panelId,
      status: 'queued',
      session: this.store.projectSession,
      controller: new AbortController(),
    }
  }
  // Resume unsent work. An interrupted paid request has an unknown outcome and
  // requires the author to decide whether to submit it again.
  recover(resumeQueued = true) {
    for (const job of this.running) job.controller.abort()
    this.pending = []
    this.jobs.clear()
    const rank = new Map(this.store.pendingAnnotationOrder.map((id, i) => [id, i]))
    const queued: Job[] = []
    this.store.updateCurrent((project) => {
      let changed = false
      for (const page of annotationOwners(project))
        for (const a of page.annotations ?? []) {
          if (a.status === 'running') {
            transition(a, 'failed', '上次请求中断，请核对服务端记录后重试')
            changed = true
          } else if (
            a.status === 'queued' &&
            (!resumeQueued || !a.latestJobId || !rank.has(a.latestJobId))
          ) {
            transition(a, 'draft')
            changed = true
          } else if (a.status === 'queued' && a.latestJobId) {
            queued.push(this.job(page.id, a, a.latestJobId))
          }
        }
      return changed
    })
    queued.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
    this.schedule(queued)
  }
  enqueue(pageId: string, annotationIds: string[]) {
    if (!this.settings().apiKey) throw new Error('请先设置 API Key')
    const batch: Job[] = []
    const enqueuedIds: string[] = []
    this.store.updateCurrent(
      (project) => {
        for (const id of new Set(annotationIds)) {
          const a = findAnnotation(project, pageId, id)
          if (!a) throw new Error('批注不存在')
          if (
            [...this.pending, ...this.running].some(
              (j) =>
                !j.controller.signal.aborted &&
                j.session === this.store.projectSession &&
                j.pageId === pageId &&
                j.annotationId === id,
            )
          )
            continue
          a.latestJobId = randomUUID()
          transition(a, 'queued')
          enqueuedIds.push(a.latestJobId)
          batch.push(this.job(pageId, a, a.latestJobId))
        }
        return batch.length > 0
      },
      false,
      enqueuedIds,
    )
    for (const job of batch) this.store.syncAnnotationHistory(pageId, job.annotationId)
    this.schedule(batch)
    return this.store.state()
  }
  private schedule(batch: Job[]) {
    for (const job of batch) {
      // Retain the latest receipt for an annotation, without accumulating every retry.
      for (const [id, old] of this.jobs) {
        if (old.pageId === job.pageId && old.annotationId === job.annotationId) this.jobs.delete(id)
      }
      this.jobs.set(job.id, job)
    }
    this.pending.push(...batch)
    if (batch.length) setImmediate(() => this.pump())
  }
  private pump() {
    if (!this.pending.length) return
    let settings: AiSettings
    try {
      settings = this.settings()
    } catch (error) {
      for (const job of this.pending.splice(0)) this.state(job, 'failed', String(error))
      return
    }
    const occupied = new Set([...this.running].map((j) => j.panelId))
    for (const job of [...this.pending]) {
      if (this.running.size >= settings.concurrency) break
      const a = findAnnotation(this.store.project, job.pageId, job.annotationId)
      job.panelId = a?.cardSource ? job.pageId : (a?.panelId ?? null)
      if (occupied.has(job.panelId)) continue
      this.pending.splice(this.pending.indexOf(job), 1)
      occupied.add(job.panelId)
      this.running.add(job)
      void this.run(job, settings).finally(() => {
        if (job.status === 'running') job.status = 'draft'
        this.running.delete(job)
        this.pump()
      })
    }
  }
  private current(job: Job, project: Project) {
    if (job.session !== this.store.projectSession || job.controller.signal.aborted) return
    const a = findAnnotation(project, job.pageId, job.annotationId)
    return a?.latestJobId === job.id ? a : undefined
  }
  private state(job: Job, status: PageAnnotation['status'], error?: string) {
    job.status = status
    const changed = this.store.updateCurrent((project) => {
      const a = this.current(job, project)
      if (!a) return false
      transition(a, status, error)
      return true
    })
    if (changed) this.store.syncAnnotationHistory(job.pageId, job.annotationId)
    return changed
  }
  private async prepare(pageId: string, id: string, settings: AiSettings, checkDraftInk = false) {
    const project = this.store.project
    if (checkDraftInk && !findAnnotation(project, pageId, id)?.cardSource) {
      const { annotation, panel } = annotationContext(project, pageId, id)
      if (annotation.sourceMode === 'draft') await this.options.renderPanelInk(pageId, panel.id)
    }
    return prepareAnnotationEdit(
      project,
      pageId,
      id,
      (assetId) => this.store.assetPath(assetId),
      this.options.renderPanelInk,
      settings,
    )
  }
  private async lockSource(
    source: Buffer,
    pageId: string,
    id: string,
    current: (project: Project) => PageAnnotation | undefined,
  ) {
    const hash = createHash('sha256').update(source).digest('hex')
    const existing = this.store.project.assets.find((asset) => asset.sha256 === hash)
    const attach = (project: Project, assetId: string) => {
      const annotation = current(project)
      if (!annotation) return false
      annotation.sourceSnapshotAssetId = assetId
      return true
    }
    const snapshotId = existing
      ? this.store.updateCurrent((project) => attach(project, existing.id)) && existing.id
      : (
          await this.store.importImage(source, 'artwork', {
            name: '批注提交时原图',
            libraryRole: 'work',
            provenance: '批注工作快照',
            recordHistory: false,
            commit: (project, asset) => attach(project, asset.id),
          })
        )?.id
    if (snapshotId) this.store.syncAnnotationHistory(pageId, id)
    return snapshotId
  }
  private async run(job: Job, settings: AiSettings) {
    try {
      if (!this.state(job, 'running')) return
      if (!settings.apiKey) throw new Error('请先设置 API Key')
      const prepared = await this.prepare(job.pageId, job.annotationId, settings, true)
      if (!this.current(job, this.store.project)) return
      const snapshotId =
        prepared.annotation.cardSource?.assetId ??
        (await this.lockSource(prepared.sourcePanelPng, job.pageId, job.annotationId, (project) =>
          this.current(job, project),
        ))
      if (!snapshotId || !this.current(job, this.store.project)) return
      const result = await callOpenAIAnnotationEdit(
        settings,
        prepared,
        this.options.fetchImpl,
        job.controller.signal,
      )
      if (!this.current(job, this.store.project)) return
      const saved = await this.saveResult(prepared, result, job.pageId, snapshotId, (project) =>
        this.current(job, project),
      )
      if (!job.controller.signal.aborted) job.status = saved ? 'ready' : 'draft'
    } catch (error) {
      if (!job.controller.signal.aborted)
        this.state(job, 'failed', error instanceof Error ? error.message : String(error))
    }
  }
  private async saveResult(
    prepared: EditSource,
    result: Buffer,
    pageId: string,
    snapshotId: string,
    current: (project: Project) => PageAnnotation | undefined,
  ) {
    const { annotation, sourcePanelPng, transform, compositeAlphaBuffer } = prepared
    let png =
      annotation.mode === 'local'
        ? await compositeLocalEdit(sourcePanelPng, result, transform, compositeAlphaBuffer)
        : await restoreAnnotationEdit(result, transform)
    const card = annotation.cardSource
    if (card?.view) png = await restoreCardView(this.store.assetPath(card.assetId), png, card.view)
    const resultAsset = await this.store.importImage(png, 'artwork', {
      recordHistory: false,
      familyId: card?.assetId,
      name: 'GPT 批注候选 #' + annotation.index,
      libraryRole: 'work',
      provenance: 'GPT 批注修订',
      annotationResult: { pageId, annotationId: annotation.id, sourceSnapshotAssetId: snapshotId },
      commit: (project, asset) => {
        const a = current(project)
        if (!a) return false
        if (a.panelId !== annotation.panelId)
          throw new Error('批注已重新绑定，请为当前画格重新取景')
        if (card?.view) asset.referenceViews = [structuredClone(card.view)]
        a.candidateAssetIds = [...a.candidateAssetIds, asset.id].slice(-30)
        transition(a, 'ready')
        return true
      },
    })
    if (resultAsset) this.store.syncAnnotationHistory(pageId, annotation.id, resultAsset.id)
    return !!resultAsset
  }
  cancel(annotationId?: string, pageId?: string) {
    for (const job of [...this.pending, ...this.running]) {
      if (
        (pageId && job.pageId !== pageId) ||
        (annotationId && job.annotationId !== annotationId) ||
        job.controller.signal.aborted
      )
        continue
      this.state(job, 'draft')
      job.controller.abort()
    }
    this.pending = this.pending.filter((j) => !j.controller.signal.aborted)
    return this.store.state()
  }
  async exportPack(pageId: string, id: string) {
    const annotation = findAnnotation(this.store.project, pageId, id)
    if (!annotation) throw new Error('批注不存在')
    const session = this.store.projectSession
    const dest = await this.options.chooseExportPath?.('GPT-批注-' + annotation.index + '.zip')
    if (!dest) return null
    if (session !== this.store.projectSession) throw new Error('工程已切换')
    const p = await this.prepare(pageId, id, this.settings())
    if (session !== this.store.projectSession) throw new Error('工程已切换')
    const task = {
      version: 1,
      projectId: this.store.project.id,
      pageId,
      annotation: p.annotation,
      vertices: p.vertices,
      transform: p.transform,
      images: p.pictures.map((i) => i.name),
    }
    const files: Record<string, Uint8Array> = {
      'task.json': strToU8(JSON.stringify(task, null, 2)),
      'prompt.txt': strToU8(p.prompt),
      'mask.png': p.openaiMaskPng,
      'source-panel.png': p.sourcePanelPng,
    }
    for (const picture of p.pictures) files[picture.name] = picture.data
    // Keep the exact exported source and geometry even if key, model or canvas
    // changes before the author imports the offline result.
    const snapshot = this.snapshotPath(task.projectId, pageId, id)
    await mkdir(join(this.store.directory, 'annotation-exports'), { recursive: true })
    await writeAtomic(dest, zipSync(files, { level: 0 }))
    await writeAtomic(
      snapshot,
      zipSync(
        { 'task.json': files['task.json'], 'source-panel.png': p.sourcePanelPng },
        { level: 0 },
      ),
    )
    return dest
  }
  private snapshotPath(projectId: string, pageId: string, id: string) {
    return join(
      this.store.directory,
      'annotation-exports',
      [projectId, pageId, id].map((v) => z.string().uuid().parse(v)).join('_') + '.zip',
    )
  }
  private async importSource(pageId: string, id: string): Promise<EditSource> {
    const { id: projectId } = this.store.project
    let bytes: Buffer
    try {
      bytes = await readFile(this.snapshotPath(projectId, pageId, id))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        return this.prepare(pageId, id, this.settings())
      throw error
    }
    const files = unzipSync(bytes)
    const manifest = snapshotSchema.parse(JSON.parse(strFromU8(files['task.json'])))
    if (
      manifest.projectId !== projectId ||
      manifest.pageId !== pageId ||
      manifest.annotation.id !== id
    )
      throw new Error('离线编辑包与批注不匹配')
    const sourcePanelPng = Buffer.from(files['source-panel.png'])
    const { width, height } = await sharp(sourcePanelPng).metadata()
    const transform = computeAnnotationTransform(
      width,
      height,
      manifest.transform.width,
      manifest.transform.height,
    )
    const { compositeAlphaBuffer } = await renderAnnotationMask(
      manifest.annotation,
      width,
      height,
      manifest.vertices,
    )
    return { annotation: manifest.annotation, sourcePanelPng, transform, compositeAlphaBuffer }
  }
  async importResult(pageId: string, id: string) {
    const session = this.store.projectSession
    if (!findAnnotation(this.store.project, pageId, id)) throw new Error('批注不存在')
    const path = await this.options.chooseResultPath?.()
    if (!path) return this.store.state()
    if (session !== this.store.projectSession) throw new Error('工程已切换')
    const prepared = await this.importSource(pageId, id)
    const current = (project: Project) =>
      session === this.store.projectSession ? findAnnotation(project, pageId, id) : undefined
    const result = await readFile(path)
    const snapshotId =
      prepared.annotation.cardSource?.assetId ??
      (await this.lockSource(prepared.sourcePanelPng, pageId, id, current))
    if (snapshotId) await this.saveResult(prepared, result, pageId, snapshotId, current)
    return this.store.state()
  }
}
