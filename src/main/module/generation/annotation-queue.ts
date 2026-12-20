/** 持久化批注任务快照，串行更新排队、执行、取消、返图和恢复状态。 */
import { createHash, randomUUID } from 'node:crypto'
import { readFile, mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { z } from 'zod'
import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate'

import { atomicFile } from '@/main/lib/atomic-file'
import { UserIssue } from '@/shared/outcome'
import { annotationOwners, ownerAnnotation as findAnnotation } from '@/shared/board/element'
import {
  pageAnnotationSchema,
  type AiSettings,
  type PageAnnotation,
} from '@/shared/review/annotations'
import type { Project } from '@/shared/model'
import { failureService } from '@/main/lib/failure'
import { aiSettingsService } from '@/main/module/settings'
import type { ProjectStore } from '@/main/module/project'

import {
  annotationContext,
  renderAnnotationMask,
  computeAnnotationTransform,
  type PreparedAnnotationEdit,
  type RenderPanelInk,
  annotationEditService,
} from './annotation-edit'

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
type AnnotationJobStatus = {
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
const transition = (a: PageAnnotation, status: PageAnnotation['status'], error?: string) => {
  a.status = status
  a.updatedAt = new Date().toISOString()
  if (error) {
    a.errorMessage = error.slice(0, 1000)
  } else {
    delete a.errorMessage
  }
}

export class AnnotationQueue {
  /** 按任务标识保存的批注运行记录，启动时为空。 */
  readonly jobs = new Map<string, AnnotationJobStatus>()
  private pending: Job[] = []
  private running = new Set<Job>()
  private readonly settings: () => AiSettings

  /**
   * 创建绑定工程的批注修稿队列，可注入任务运行环境。
   * @example new AnnotationQueue(store, options)
   */
  constructor(
    private readonly store: ProjectStore,
    private readonly options: QueueOptions,
  ) {
    this.settings = options.settings ?? (() => aiSettingsService.load(store.directory))
    store.onReplace = () => this.recover({ canResumeQueued: false })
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
  // 只恢复未发出的任务。中断的付费请求可能已被受理，需要作者自行决定是否重新提交。
  /**
   * 恢复中断的批注状态，按选项决定是否继续排队任务。
   * @example annotationQueue.recover({ canResumeQueued: false })
   */
  recover({ canResumeQueued = true }: { canResumeQueued?: boolean } = {}) {
    for (const job of this.running) {
      job.controller.abort()
    }
    this.pending = []
    this.jobs.clear()
    const rank = new Map(this.store.pendingAnnotationOrder.map((id, i) => [id, i]))
    const queued: Job[] = []
    this.store.updateCurrent({
      mutate: (project) => {
        let hasChanged = false
        for (const page of annotationOwners(project)) {
          for (const a of page.annotations ?? []) {
            if (a.status === 'running') {
              transition(a, 'failed', '上次请求中断，请核对服务端记录后重试')
              hasChanged = true
            } else if (
              a.status === 'queued' &&
              (!canResumeQueued || !a.latestJobId || !rank.has(a.latestJobId))
            ) {
              transition(a, 'draft')
              hasChanged = true
            } else if (a.status === 'queued' && a.latestJobId) {
              queued.push(this.job(page.id, a, a.latestJobId))
            }
          }
        }
        return hasChanged
      },
    })
    queued.sort((a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity))
    this.schedule(queued)
  }
  /**
   * 将指定页的批注加入修稿队列。
   * @example annotationQueue.enqueue(page.id, [annotation.id])
   */
  enqueue(pageId: string, annotationIds: string[]) {
    if (!this.settings().apiKey) {
      throw new UserIssue('请先设置 API Key')
    }
    const batch: Job[] = []
    const enqueuedIds: string[] = []
    this.store.updateCurrent({
      mutate: (project) => {
        for (const id of new Set(annotationIds)) {
          const a = findAnnotation(project, pageId, id)
          if (!a) {
            throw new UserIssue('批注不存在')
          }
          if (
            [...this.pending, ...this.running].some(
              (j) =>
                !j.controller.signal.aborted &&
                j.session === this.store.projectSession &&
                j.pageId === pageId &&
                j.annotationId === id,
            )
          ) {
            continue
          }
          a.latestJobId = randomUUID()
          transition(a, 'queued')
          enqueuedIds.push(a.latestJobId)
          batch.push(this.job(pageId, a, a.latestJobId))
        }
        return batch.length > 0
      },
      isHistoryEnabled: false,
      enqueuedIds,
    })
    for (const job of batch) {
      this.store.syncAnnotationHistory(pageId, job.annotationId)
    }
    this.schedule(batch)
    return this.store.state()
  }
  private schedule(batch: Job[]) {
    for (const job of batch) {
      // 每条批注只保留最新回执，避免重复尝试使记录无限增长。
      for (const [id, old] of this.jobs) {
        if (old.pageId === job.pageId && old.annotationId === job.annotationId) {
          this.jobs.delete(id)
        }
      }
      this.jobs.set(job.id, job)
    }
    this.pending.push(...batch)
    if (batch.length) {
      setImmediate(() => this.pump())
    }
  }
  private pump() {
    if (!this.pending.length) return
    let settings: AiSettings
    try {
      settings = this.settings()
    } catch (error) {
      const failure = failureService.report('annotation.settings', error)
      for (const job of this.pending.splice(0)) {
        this.state(job, 'failed', failure.message)
      }
      return
    }
    const occupied = new Set([...this.running].map((j) => j.panelId))
    for (const job of [...this.pending]) {
      if (this.running.size >= settings.concurrency) {
        break
      }
      const a = findAnnotation(this.store.project, job.pageId, job.annotationId)
      job.panelId = a?.cardSource ? job.pageId : (a?.panelId ?? null)
      if (occupied.has(job.panelId)) {
        continue
      }
      this.pending.splice(this.pending.indexOf(job), 1)
      occupied.add(job.panelId)
      this.running.add(job)
      void this.run(job, settings).finally(() => {
        if (job.status === 'running') {
          job.status = 'draft'
        }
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
    const hasChanged = this.store.updateCurrent({
      mutate: (project) => {
        const a = this.current(job, project)
        if (!a) return false
        transition(a, status, error)
        return true
      },
    })
    if (hasChanged) {
      this.store.syncAnnotationHistory(job.pageId, job.annotationId)
    }
    return hasChanged
  }
  private async prepare({
    pageId,
    id,
    settings,
    isDraftInkCheckEnabled = false,
  }: {
    pageId: string
    id: string
    settings: AiSettings
    isDraftInkCheckEnabled?: boolean
  }) {
    const project = this.store.project
    if (isDraftInkCheckEnabled && !findAnnotation(project, pageId, id)?.cardSource) {
      const { annotation, panel } = annotationContext(project, pageId, id)
      if (annotation.sourceMode === 'draft') {
        await this.options.renderPanelInk(pageId, panel.id)
      }
    }
    return annotationEditService.prepareAnnotationEdit({
      project,
      pageId,
      annotationId: id,
      assetPath: (assetId) => this.store.assetPath(assetId),
      renderPanelInk: this.options.renderPanelInk,
      settings,
    })
  }
  private async lockSource({
    source,
    pageId,
    id,
    current,
  }: {
    source: Buffer
    pageId: string
    id: string
    current: (project: Project) => PageAnnotation | undefined
  }) {
    const hash = createHash('sha256').update(source).digest('hex')
    const existing = this.store.project.assets.find((asset) => asset.sha256 === hash)
    const attach = (project: Project, assetId: string) => {
      const annotation = current(project)
      if (!annotation) return false
      annotation.sourceSnapshotAssetId = assetId
      return true
    }
    const snapshotId = existing
      ? this.store.updateCurrent({ mutate: (project) => attach(project, existing.id) }) &&
        existing.id
      : (
          await this.store.importImage(source, 'artwork', {
            name: '批注提交时原图',
            libraryRole: 'work',
            provenance: '批注工作快照',
            recordHistory: false,
            commit: (project, asset) => attach(project, asset.id),
          })
        )?.id
    if (snapshotId) {
      this.store.syncAnnotationHistory(pageId, id)
    }
    return snapshotId
  }
  private async run(job: Job, settings: AiSettings) {
    try {
      if (!this.state(job, 'running')) return
      if (!settings.apiKey) {
        throw new UserIssue('请先设置 API Key')
      }
      const prepared = await this.prepare({
        pageId: job.pageId,
        id: job.annotationId,
        settings,
        isDraftInkCheckEnabled: true,
      })
      if (!this.current(job, this.store.project)) return
      const snapshotId =
        prepared.annotation.cardSource?.assetId ??
        (await this.lockSource({
          source: prepared.sourcePanelPng,
          pageId: job.pageId,
          id: job.annotationId,
          current: (project) => this.current(job, project),
        }))
      if (!snapshotId || !this.current(job, this.store.project)) return
      const result = await annotationEditService.callOpenAIAnnotationEdit({
        settings,
        prepared,
        fetchImpl: this.options.fetchImpl,
        signal: job.controller.signal,
      })
      if (!this.current(job, this.store.project)) return
      const isSaved = await this.saveResult({
        prepared,
        result,
        pageId: job.pageId,
        snapshotId,
        current: (project) => this.current(job, project),
      })
      if (!job.controller.signal.aborted) {
        job.status = isSaved ? 'ready' : 'draft'
      }
    } catch (error) {
      if (!job.controller.signal.aborted) {
        this.state(job, 'failed', failureService.report('annotation.generate', error).message)
      }
    }
  }
  private async saveResult({
    prepared,
    result,
    pageId,
    snapshotId,
    current,
  }: {
    prepared: EditSource
    result: Buffer
    pageId: string
    snapshotId: string
    current: (project: Project) => PageAnnotation | undefined
  }) {
    const { annotation, sourcePanelPng, transform, compositeAlphaBuffer } = prepared
    let png =
      annotation.mode === 'local'
        ? await annotationEditService.compositeLocalEdit({
            sourcePanelPng,
            returnedPng: result,
            transform,
            compositeAlphaBuffer,
          })
        : await annotationEditService.restoreAnnotationEdit(result, transform)
    const card = annotation.cardSource
    if (card?.view) {
      png = await annotationEditService.restoreCardView(
        this.store.assetPath(card.assetId),
        png,
        card.view,
      )
    }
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
        if (a.panelId !== annotation.panelId) {
          throw new UserIssue('批注已重新绑定，请为当前画格重新取景')
        }
        if (card?.view) {
          asset.referenceViews = [structuredClone(card.view)]
        }
        a.candidateAssetIds = [...a.candidateAssetIds, asset.id].slice(-30)
        transition(a, 'ready')
        return true
      },
    })
    if (resultAsset) {
      this.store.syncAnnotationHistory(pageId, annotation.id, resultAsset.id)
    }
    return !!resultAsset
  }
  /**
   * 取消目标批注的排队或执行任务。
   * @example annotationQueue.cancel(annotationId, pageId)
   */
  cancel(annotationId?: string, pageId?: string) {
    for (const job of [...this.pending, ...this.running]) {
      if (
        (pageId && job.pageId !== pageId) ||
        (annotationId && job.annotationId !== annotationId) ||
        job.controller.signal.aborted
      ) {
        continue
      }
      this.state(job, 'draft')
      job.controller.abort()
    }
    this.pending = this.pending.filter((j) => !j.controller.signal.aborted)
    return this.store.state()
  }
  /**
   * 导出供外部修稿使用的批注资料包，取消选址时返回 null。
   * @example await annotationQueue.exportPack(pageId, id)
   */
  async exportPack(pageId: string, id: string) {
    const annotation = findAnnotation(this.store.project, pageId, id)
    if (!annotation) {
      throw new UserIssue('批注不存在')
    }
    const session = this.store.projectSession
    const dest = await this.options.chooseExportPath?.('GPT-批注-' + annotation.index + '.zip')
    if (!dest) return null
    if (session !== this.store.projectSession) {
      throw new UserIssue('工程已切换', 'PROJECT_CHANGED')
    }
    const p = await this.prepare({ pageId, id, settings: this.settings() })
    if (session !== this.store.projectSession) {
      throw new UserIssue('工程已切换', 'PROJECT_CHANGED')
    }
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
    for (const picture of p.pictures) {
      files[picture.name] = picture.data
    }
    // 离线返图交回前，凭据、模型或画布都可能变化。保留送出时的精确图像和几何信息。
    const snapshot = this.snapshotPath(task.projectId, pageId, id)
    await mkdir(join(this.store.directory, 'annotation-exports'), { recursive: true })
    await atomicFile.replaceAsync(dest, zipSync(files, { level: 0 }))
    await atomicFile.replaceAsync(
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
        return this.prepare({ pageId, id, settings: this.settings() })
      throw error
    }
    const files = unzipSync(bytes)
    const manifest = snapshotSchema.parse(JSON.parse(strFromU8(files['task.json'])))
    if (
      manifest.projectId !== projectId ||
      manifest.pageId !== pageId ||
      manifest.annotation.id !== id
    ) {
      throw new UserIssue('离线编辑包与批注不匹配')
    }
    const sourcePanelPng = Buffer.from(files['source-panel.png'])
    const { width, height } = await sharp(sourcePanelPng).metadata()
    const transform = computeAnnotationTransform({
      sourceWidth: width,
      sourceHeight: height,
      targetWidth: manifest.transform.width,
      targetHeight: manifest.transform.height,
    })
    const { compositeAlphaBuffer } = await renderAnnotationMask({
      annotation: manifest.annotation,
      width,
      height,
      vertices: manifest.vertices,
    })
    return { annotation: manifest.annotation, sourcePanelPng, transform, compositeAlphaBuffer }
  }
  /**
   * 导入外部修稿结果，取消选择时返回当前工程状态。
   * @example await annotationQueue.importResult(pageId, id)
   */
  async importResult(pageId: string, id: string) {
    const session = this.store.projectSession
    if (!findAnnotation(this.store.project, pageId, id)) {
      throw new UserIssue('批注不存在')
    }
    const path = await this.options.chooseResultPath?.()
    if (!path) return this.store.state()
    if (session !== this.store.projectSession) {
      throw new UserIssue('工程已切换', 'PROJECT_CHANGED')
    }
    const prepared = await this.importSource(pageId, id)
    const current = (project: Project) =>
      session === this.store.projectSession ? findAnnotation(project, pageId, id) : undefined
    const result = await readFile(path)
    const snapshotId =
      prepared.annotation.cardSource?.assetId ??
      (await this.lockSource({ source: prepared.sourcePanelPng, pageId, id, current }))
    if (snapshotId) {
      await this.saveResult({ prepared, result, pageId, snapshotId, current })
    }
    return this.store.state()
  }
}
