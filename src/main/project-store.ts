import {
  mkdirSync,
  unlinkSync,
  readFileSync,
  writeFileSync,
  renameSync,
  existsSync,
  copyFileSync,
  statSync,
} from 'node:fs'
import { join, basename, extname } from 'node:path'
import { syncBoardGroups } from '../shared/board-groups'
import { createHash, randomUUID } from 'node:crypto'
import { projectArchiveSource } from './project-archive'
import sharp from 'sharp'
import {
  actionSchema,
  assetSchema,
  createProject,
  isBlankPage,
  maxProjectAssets,
  projectSchema,
  validateProject,
  type Project,
  type Page,
  type HostState,
  type Action,
  type Asset,
  type Activity,
  type Proposal,
} from '../shared/model'
import { dialogueContour, profiledBalloon } from '../shared/lettering'
import { speakerStyleChanges } from '../shared/manga-fonts'
import { isLayerLocked } from '../shared/layers'
import { readFont } from './fonts'
import { contentHash } from './project-file'
import { ProjectSync, type FileBase } from './project-sync'
import { applyAction, applyBoardEditStep, type BoardEditStep } from '../shared/actions'
import { refreshPanelReviews } from '../shared/panel-review'
import { refreshPageReviews } from '../shared/review-context'
import { retainedAssets } from './work-assets'
import {
  annotationOwners,
  ownerAnnotation,
  allBoardItems,
  boardCoordinate,
  boardImageFillPatch,
  findCanvasBoard,
  isGenerationCard,
  findGptImageCard,
  findNaiV5Card,
  type BoardElement,
  type NaiV5Card,
} from '../shared/board'

type BalloonMerge = Extract<Action, { type: 'balloon.merge' }>

function sourceContour(project: Project, merge: BalloonMerge) {
  const layer = project.pages
    .find((page) => page.id === merge.pageId)
    ?.layers.find((layer) => layer.id === merge.id)
  return layer && profiledBalloon(layer) ? dialogueContour(layer) : undefined
}

// The merge operation supplies the lobe placement and text. Carry the profiled outline
// with that lobe in the same transaction, including merges inside a sequence of board edits.
function applyStoredAction(
  project: Project,
  action: Action,
  updatedAt = project.updatedAt,
  reviewer: 'human' | 'ai' = 'ai',
) {
  if (
    action.type === 'board.edit' &&
    action.actions.some((step) => step.type === 'balloon.merge')
  ) {
    const draft = structuredClone(project)
    const actions: BoardEditStep[] = []
    for (const step of action.actions) {
      actions.push(step)
      const contour = step.type === 'balloon.merge' ? sourceContour(draft, step) : undefined
      const page = applyBoardEditStep(draft, step, action.boardId, reviewer)
      if (step.type === 'balloon.merge' && contour) {
        const lobes = page.layers.find((layer) => layer.id === step.otherId)?.lobes
        if (lobes?.length) {
          lobes[0].contour = contour
          actions.push({
            type: 'layer.update',
            pageId: page.id,
            id: step.otherId,
            patch: { lobes: structuredClone(lobes) },
          })
        }
      }
    }
    return applyAction(project, { ...action, actions }, updatedAt, reviewer)
  }

  const next = applyAction(project, action, updatedAt, reviewer)
  if (action.type === 'balloon.merge') {
    const contour = sourceContour(project, action)
    const lobe = next.pages
      .find((page) => page.id === action.pageId)
      ?.layers.find((layer) => layer.id === action.otherId)?.lobes?.[0]
    if (lobe && contour) {
      lobe.contour = contour
    }
  }
  return next
}

interface ImageImportOptions {
  name?: string
  familyId?: string
  provenance?: string
  originBoardId?: string
  libraryRole?: Asset['libraryRole']
  matte?: Asset['matte']
  panelSample?: Asset['panelSample']
  annotationResult?: Asset['annotationResult']
}
interface ImageCommitOptions extends ImageImportOptions {
  recordHistory?: boolean
  commit: (project: Project, asset: Asset) => boolean
}

function requiresAuthor(action: Action) {
  return (
    action.type === 'draft.confirm' ||
    (action.type === 'page.add' && !!action.page.approvedDraft) ||
    (action.type === 'pages.insert' && action.pages.some((p) => p.approvedDraft))
  )
}
type ToolReceipt = { requestHash: string; cardId: string }
export class ProjectStore {
  project = createProject()
  activities: Activity[] = []
  proposals: Proposal[] = []
  past: Project[] = []
  future: Project[] = []
  busy = false
  editing = false
  filePath: string | null = null
  dirty = false
  pendingDrafts = 0
  fileReview?: HostState['fileReview']
  readonly sync = new ProjectSync(this)
  operations = new Map<string, { fingerprint: string; revision: number; tool?: ToolReceipt }>()
  notify: () => void = () => {}
  onBoardCardRemoved: (id: string) => void = () => {}
  onReplace: () => void = () => {}
  isAnnotationJobActive: (jobId?: string) => boolean = () => false
  pendingAnnotationOrder: string[] = []
  projectSession = 0
  private syncedFromSession?: number
  private navigationRevisions?: { from: number; to: number }
  private reservedBoardResults = new Set<symbol>()
  private proposalBaseline?: Project
  constructor(
    readonly directory: string,
    readonly runtime: HostState['runtime'],
  ) {
    mkdirSync(join(directory, 'assets'), { recursive: true })
    mkdirSync(join(directory, 'fonts'), { recursive: true })
    const recovery = join(directory, 'recovery.json')
    if (existsSync(recovery)) {
      const saved = JSON.parse(readFileSync(recovery, 'utf8'))
      this.project = projectSchema.parse(saved.project)
      validateProject(this.project)
      this.pendingAnnotationOrder = saved.pendingAnnotationOrder ?? []
      this.filePath = saved.filePath ?? null
      this.dirty = saved.dirty ?? true
      this.sync.sha256 = saved.fileSha256
      this.sync.savedContent = saved.savedContentSha256
      this.sync.stamp = saved.fileStamp
      this.sync.restore(saved.baseProject, saved.pendingPublication)
      this.activities = saved.activities ?? []
      this.proposals = saved.proposals ?? []
      this.operations = new Map(saved.operations ?? [])
      for (const record of this.project.generations) {
        if (record.status === 'running') {
          record.status = 'unknown'
          record.message = '上次执行中断，请查询原操作，勿重复生成'
        }
      }
    }
    if (!this.dirty && !this.sync.savedContent) this.sync.savedContent = contentHash(this.project)
  }
  // Page and layer selections advance the IPC revision while the artwork stays the same.
  get contentRevision(): number {
    const revision = this.project.revision
    return this.navigationRevisions?.to === revision ? this.navigationRevisions.from : revision
  }
  state(): HostState {
    return {
      documentSession: this.projectSession,
      syncedFromSession: this.syncedFromSession,
      project: this.project,
      activities: this.activities,
      proposals: this.proposals,
      busy: this.busy,
      editing: this.editing,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      filePath: this.filePath,
      dirty: this.dirty,
      fileSha256: this.sync.sha256,
      fileIssue: this.sync.issue,
      fileReview: this.fileReview,
      pendingDrafts: this.pendingDrafts,
      runtime: this.runtime,
    }
  }
  persist(): void {
    const path = join(this.directory, 'recovery.json')
    const temporary = `${path}.tmp`
    writeFileSync(
      temporary,
      JSON.stringify({
        project: this.project,
        filePath: this.filePath,
        dirty: this.dirty,
        fileSha256: this.sync.sha256,
        savedContentSha256: this.sync.savedContent,
        fileStamp: this.sync.issue ? undefined : this.sync.stamp,
        baseProject: this.dirty ? this.sync.base : undefined,
        pendingPublication: this.sync.pending,
        activities: this.activities,
        proposals: this.proposals,
        operations: [...this.operations],
        pendingAnnotationOrder: this.pendingAnnotationOrder,
      }),
    )
    if (existsSync(path)) {
      copyFileSync(path, `${path}.bak`)
    }
    renameSync(temporary, path)
    this.notify()
  }
  log(source: string, message: string, status: Activity['status'] = 'done'): Activity {
    const activity: Activity = {
      id: randomUUID(),
      time: new Date().toISOString(),
      source,
      message,
      status,
      revision: this.project.revision,
    }
    this.activities = [...this.activities.slice(-199), activity]
    return activity
  }
  execute(
    input: unknown,
    expectedRevision: number,
    operationId: string,
    source = '手动编辑',
    tool?: ToolReceipt,
  ): HostState {
    if (this.busy) {
      throw new Error('Agent 正在执行方案，请等待完成')
    }
    const action = actionSchema.parse(input)
    const viewOnly = action.type === 'selection.set' || action.type === 'page.select'
    if (source !== '手动编辑' && requiresAuthor(action))
      throw new Error('整页底稿须由作者在工作台确认')
    const fingerprint = JSON.stringify(action)
    const previous = this.operations.get(operationId)
    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new Error('操作编号已用于不同内容')
      }
      return this.state()
    }
    if (expectedRevision !== this.project.revision) {
      throw new Error('页面已变化，请读取最新页面后重试')
    }
    const before = structuredClone(this.project)
    const contentRevision = this.contentRevision
    const prior = {
      navigationRevisions: this.navigationRevisions,
      past: [...this.past],
      future: [...this.future],
      dirty: this.dirty,
      activities: [...this.activities],
      operations: new Map(this.operations),
    }
    if (action.type === 'history.undo' || action.type === 'history.redo') {
      const undo = action.type === 'history.undo'
      const from = undo ? this.past : this.future
      const to = undo ? this.future : this.past
      const restored = from.at(-1)
      if (!restored) {
        throw new Error('没有可以恢复的记录')
      }
      for (const page of annotationOwners(restored)) {
        for (const a of page.annotations ?? []) {
          if (
            (a.status === 'running' || a.status === 'queued') &&
            !this.isAnnotationJobActive(a.latestJobId)
          ) {
            a.status = a.candidateAssetIds.length ? 'ready' : 'draft'
          }
        }
      }
      const candidates = new Set(
        annotationOwners(before).flatMap(
          (p) => p.annotations?.flatMap((a) => a.candidateAssetIds) ?? [],
        ),
      )
      for (const asset of before.assets) {
        if (asset.annotationResult?.sourceSnapshotAssetId)
          candidates.add(asset.annotationResult.sourceSnapshotAssetId)
      }
      for (const item of allBoardItems(before))
        if (isGenerationCard(item)) for (const id of item.runAssetIds) candidates.add(id)
      const next = {
        ...restored,
        generations: before.generations,
        assets: [
          ...restored.assets,
          ...before.assets.filter(
            (asset) =>
              !restored.assets.some((entry) => entry.id === asset.id) &&
              (candidates.has(asset.id) ||
                asset.annotationResult ||
                before.generations.some(
                  (record) =>
                    record.resultAssetId === asset.id ||
                    record.input.sourceAssetId === asset.id ||
                    record.input.compositionAssetId === asset.id ||
                    record.input.subjects?.some((subject) => subject.designId === asset.id) ||
                    record.input.referenceIds.includes(asset.id),
                )),
          ),
        ],
        revision: before.revision + 1,
        updatedAt: new Date().toISOString(),
      }
      this.checkAssetCapacity(next.assets.length)
      from.pop()
      to.push(before)
      this.project = next
    } else {
      this.project = applyStoredAction(
        before,
        action,
        new Date().toISOString(),
        source === '手动编辑' ? 'human' : 'ai',
      )
      if (!viewOnly) {
        this.past = [...this.past.slice(-39), before]
        this.future = []
      }
    }
    if (action.type === 'history.undo' || action.type === 'history.redo') {
      this.dirty = contentHash(this.project) !== this.sync.savedContent
    } else if (!viewOnly) this.dirty = true
    this.operations.set(operationId, {
      fingerprint,
      revision: this.project.revision,
      ...(tool && { tool }),
    })
    if (this.operations.size > 512) {
      this.operations.delete(this.operations.keys().next().value!)
    }
    this.log(source, describeAction(action))
    this.navigationRevisions = viewOnly
      ? { from: contentRevision, to: this.project.revision }
      : undefined
    try {
      this.persist()
    } catch (error) {
      this.project = before
      Object.assign(this, prior)
      throw error
    }
    this.cancelRemovedCards(before)
    if (action.type === 'dialogue.sync-speaker-style') {
      const source = before.pages
        .find((p) => p.id === action.pageId)!
        .layers.find((l) => l.id === action.id)!
      return { ...this.state(), updatedBalloons: speakerStyleChanges(before, source).length }
    }
    return this.state()
  }
  private cancelRemovedCards(before: Project) {
    const remaining = new Set(allBoardItems(this.project).map((item) => item.id))
    for (const item of allBoardItems(before)) {
      if (
        isGenerationCard(item) &&
        !remaining.has(item.id) &&
        (item.status === 'running' || item.status === 'queued')
      ) {
        this.onBoardCardRemoved(item.id)
        this.syncBoardHistory(item.id, 'idle')
      }
    }
  }
  assetPath(id: string): string {
    if (!this.project.assets.some((asset) => asset.id === id)) {
      throw new Error('素材不存在')
    }
    return join(this.directory, 'assets', `${id}.png`)
  }
  private historySnapshots() {
    const snapshots = [...this.past, ...this.future]
    if (this.proposalBaseline) snapshots.push(this.proposalBaseline)
    return snapshots
  }
  private checkAssetCapacity(count: number) {
    if (count + this.reservedBoardResults.size > maxProjectAssets)
      throw new Error('素材槽位不足，请先清理未引用工作图')
  }
  reserveBoardResult() {
    // The result will also be retained when restoring any earlier layout.
    for (const snapshot of [this.project, ...this.historySnapshots()])
      this.checkAssetCapacity(snapshot.assets.length + 1)
    const slot = Symbol()
    this.reservedBoardResults.add(slot)
    return () => this.reservedBoardResults.delete(slot)
  }
  syncBoardHistory(cardId: string, status: NaiV5Card['status'], message?: string, result?: Asset) {
    for (const snapshot of this.historySnapshots()) {
      // A paid result remains available even when undoing creation of its card.
      if (result && !snapshot.assets.some((a) => a.id === result.id)) snapshot.assets.push(result)
      const card = findNaiV5Card(snapshot, cardId) ?? findGptImageCard(snapshot, cardId)
      if (!card) continue
      card.status = status
      if (message) card.errorMessage = message
      else delete card.errorMessage
      if (result) {
        card.runAssetIds = [...card.runAssetIds, result.id].slice(-50)
        card.displayedAssetId = result.id
      }
    }
  }
  pruneUnusedWorkAssets(undoable = false): { removed: number; state: HostState } {
    if (this.busy) throw new Error('当前操作尚未结束')
    const snapshots = this.historySnapshots()
    // Include base images as retention roots so the existing traversal also keeps their sources.
    const bases: BoardElement[] = []
    for (const snapshot of [this.project, ...snapshots]) {
      for (const item of allBoardItems(snapshot)) {
        if (item.kind === 'gpt-image') {
          for (const assetId of [
            ...item.recipe.references.map((ref) => ref.assetId),
            ...item.runAssetIds,
            item.displayedAssetId,
          ]) {
            if (assetId) {
              bases.push({ ...item, kind: 'image', assetId })
            }
          }
        }
        if (item.kind === 'nai-v5' && item.recipe.img2img) {
          bases.push({ ...item, kind: 'image', assetId: item.recipe.img2img.assetId })
        }
      }
    }
    const roots = {
      ...this.project,
      board: { items: bases },
      boards: [],
      assets: [],
      pages: [],
      generations: [],
    }
    const keep = retainedAssets(this.project, [...snapshots, roots])
    const removed = this.project.assets.filter((a) => !keep.has(a.id)).length
    if (removed) {
      this.updateCurrent((project) => {
        project.assets = project.assets.filter((a) => keep.has(a.id))
        return true
      }, undoable)
      if (!undoable) {
        for (const snapshot of snapshots) {
          snapshot.assets = snapshot.assets.filter((asset) => keep.has(asset.id))
        }
      }
    }
    return { removed, state: this.state() }
  }
  // An undo snapshot predating a paid job still needs subsequent job transitions.
  // Mirror only job fields, preserving the snapshot's layout, prompts and adoption.
  syncAnnotationHistory(pageId: string, id: string, candidateId?: string) {
    const live = ownerAnnotation(this.project, pageId, id)
    if (!live) return
    const snapshots = [...this.past, ...this.future]
    if (this.proposalBaseline) {
      snapshots.push(this.proposalBaseline)
      const candidate = candidateId && this.project.assets.find((asset) => asset.id === candidateId)
      if (candidate && !this.proposalBaseline.assets.some((a) => a.id === candidate.id))
        this.proposalBaseline.assets.push(candidate)
    }
    for (const snapshot of snapshots) {
      const a = ownerAnnotation(snapshot, pageId, id)
      if (!a) continue
      if (candidateId && !a.candidateAssetIds.includes(candidateId)) {
        a.candidateAssetIds = [...a.candidateAssetIds, candidateId].slice(-30)
      }
      a.sourceSnapshotAssetId = live.sourceSnapshotAssetId
      const source = this.project.assets.find((asset) => asset.id === live.sourceSnapshotAssetId)
      if (source && !snapshot.assets.some((asset) => asset.id === source.id))
        snapshot.assets.push(source)
      a.latestJobId = live.latestJobId
      if (a.status !== 'adopted') {
        a.status = live.status
        a.updatedAt = live.updatedAt
        a.errorMessage = live.errorMessage
      }
    }
  }
  // Queue transitions use the latest project synchronously and never take the UI lock.
  // They are durable but do not create undo steps or invalidate the redo stack.
  updateCurrent(
    mutate: (project: Project) => boolean,
    recordHistory = false,
    enqueuedIds: string[] = [],
  ): boolean {
    const before = this.project
    const dirty = this.dirty
    const project = structuredClone(before)
    if (!mutate(project)) return false
    syncBoardGroups(project, before)
    if (project.assets.length > before.assets.length) this.checkAssetCapacity(project.assets.length)
    validateProject(project)
    if (recordHistory) {
      refreshPanelReviews(before, project)
      refreshPageReviews(before, project)
    }
    project.revision = before.revision + 1
    project.updatedAt = new Date().toISOString()
    const previousOrder = this.pendingAnnotationOrder
    const queued = new Set(
      annotationOwners(project).flatMap(
        (p) => p.annotations?.filter((a) => a.status === 'queued').map((a) => a.latestJobId) ?? [],
      ),
    )
    this.pendingAnnotationOrder = [...previousOrder, ...enqueuedIds].filter((id) => queued.has(id))
    const past = this.past
    const future = this.future
    if (recordHistory) {
      this.past = [...past.slice(-39), before]
      this.future = []
    }
    this.project = project
    this.dirty = true
    try {
      this.persist()
    } catch (error) {
      this.project = before
      this.dirty = dirty
      this.past = past
      this.future = future
      this.pendingAnnotationOrder = previousOrder
      throw error
    }
    return true
  }
  importImage(
    path: string | Buffer,
    kind: Asset['kind'],
    options: ImageCommitOptions,
  ): Promise<Asset | null>
  importImage(
    path: string | Buffer,
    kind: Asset['kind'],
    options?: ImageImportOptions,
  ): Promise<Asset>
  async importImage(
    path: string | Buffer,
    kind: Asset['kind'],
    options: ImageImportOptions | ImageCommitOptions = {},
  ): Promise<Asset | null> {
    const decoded = await this.decodeImage(path)
    const { png } = decoded
    const asset = this.imageAsset(decoded, kind, options)
    const file = join(this.directory, 'assets', asset.id + '.png')
    if ('commit' in options) {
      let wrote = false
      try {
        this.updateCurrent((project) => {
          project.assets.push(asset)
          if (!options.commit(project, asset)) return false
          writeFileSync(file, png, { flag: 'wx' })
          wrote = true
          return true
        }, options.recordHistory)
      } catch (error) {
        if (wrote) unlinkSync(file)
        throw error
      }
      return wrote ? asset : null
    }
    const before = structuredClone(this.project)
    this.checkAssetCapacity(before.assets.length + 1)
    const next = projectSchema.parse({ ...this.project, assets: [...this.project.assets, asset] })
    writeFileSync(file, png, { flag: 'wx' })
    this.project = next
    this.project.revision += 1
    this.past = [...this.past.slice(-39), before]
    this.future = []
    this.dirty = true
    this.log('素材库', `导入 ${asset.name} · v${asset.version}`)
    this.persist()
    return asset
  }
  importLayeredPage(
    page: Page,
    images: { png: Buffer; width: number; height: number; layerId: string; name: string }[],
    sourceName: string,
  ): HostState {
    const imagesWithAssets = images.map(({ png, width, height, name, layerId }) => ({
      png,
      layerId,
      asset: this.imageAsset({ png, width, height, sourceName }, 'artwork', {
        name,
        libraryRole: 'work',
        provenance: 'PSD 图层导入',
      }),
    }))
    const currentPage = this.project.pages.find((entry) => entry.id === this.project.activePageId)!
    const sourceIsBlank = isBlankPage(currentPage)
    if (sourceIsBlank) {
      page.id = currentPage.id
    }
    const files: string[] = []
    try {
      this.updateCurrent((project) => {
        for (const { asset, layerId } of imagesWithAssets) {
          page.layers.find((layer) => layer.id === layerId)!.assetId = asset.id
          project.assets.push(asset)
        }
        const next = applyAction(project, {
          type: 'pages.insert',
          pages: [page],
          pageBoards: true,
          anchor: { id: currentPage.id, side: sourceIsBlank ? 'use-blank' : 'after' },
        })
        Object.assign(project, next)
        for (const { asset, png } of imagesWithAssets) {
          const file = join(this.directory, 'assets', asset.id + '.png')
          writeFileSync(file, png, { flag: 'wx' })
          files.push(file)
        }
        return true
      }, true)
    } catch (error) {
      for (const file of files) {
        unlinkSync(file)
      }
      throw error
    }
    this.log('素材库', '导入 PSD · ' + sourceName)
    return this.state()
  }
  private async decodeImage(path: string | Buffer) {
    if ((typeof path === 'string' ? statSync(path).size : path.length) > 30 * 1024 * 1024) {
      throw new Error('单张图片不能超过 30 MB')
    }
    const sourceName = typeof path === 'string' ? basename(path) : '构图草稿.png'
    const input = typeof path === 'string' ? readFileSync(path) : path
    const metadata = await sharp(input, { limitInputPixels: 80000000 }).metadata()
    if (!['png', 'jpeg', 'webp'].includes(metadata.format ?? '')) {
      throw new Error('支持 PNG、JPEG 和 WebP 图片')
    }
    const png = metadata.format === 'png' ? input : await sharp(input).rotate().png().toBuffer()
    const info = await sharp(png).metadata()
    return { png, sourceName, width: info.width, height: info.height }
  }
  private imageAsset(
    {
      png,
      sourceName,
      width,
      height,
    }: { png: Buffer; sourceName: string; width: number; height: number },
    kind: Asset['kind'],
    options: ImageImportOptions,
  ) {
    const id = randomUUID()
    const family = options.familyId
      ? this.project.assets.find(
          (asset) => asset.id === options.familyId || asset.familyId === options.familyId,
        )
      : undefined
    if (options.familyId && !family) {
      throw new Error('素材系列不存在')
    }
    const siblings = this.project.assets.filter(
      (asset) => family && asset.familyId === family.familyId,
    )
    return assetSchema.parse({
      id,
      name: options.name || basename(sourceName, extname(sourceName)),
      kind,
      familyId: family?.familyId ?? id,
      adopted: false,
      version: Math.max(0, ...siblings.map((entry) => entry.version)) + 1,
      width,
      height,
      sha256: createHash('sha256').update(png).digest('hex'),
      sourceName,
      createdAt: new Date().toISOString(),
      libraryRole: options.libraryRole,
      originBoardId: options.originBoardId,
      matte: options.matte,
      panelSample: options.panelSample,
      annotationResult: options.annotationResult,
      provenance: options.provenance ?? '本地导入',
    })
  }
  async fillBoardImageFile(
    itemId: string,
    path: string,
    boardId?: string,
    session = this.projectSession,
  ) {
    await this.importImage(path, 'artwork', {
      name: basename(path, extname(path)).slice(0, 200),
      libraryRole: 'work',
      originBoardId: boardId ?? 'default',
      recordHistory: true,
      commit: (project, asset) => {
        if (session !== this.projectSession || this.busy) {
          throw new Error('工程或编辑状态已变化，请重新上传')
        }
        const item = findCanvasBoard(project, boardId)?.items.find((entry) => entry.id === itemId)
        if (item?.kind !== 'image' || item.assetId) {
          throw new Error('目标已不是空图片容器')
        }
        Object.assign(item, boardImageFillPatch(item, asset))
        return true
      },
    })
    return this.state()
  }
  async importBoardImages(
    paths: (string | { path: string; name: string; provenance: string })[],
    x: number,
    y: number,
    session = this.projectSession,
    boardId?: string,
  ) {
    boardCoordinate.parse(x)
    boardCoordinate.parse(y)
    const check = () => {
      if (session !== this.projectSession || this.busy)
        throw new Error('工程或编辑状态已变化，请重新导入')
      const board = findCanvasBoard(this.project, boardId)
      if (boardId && !board) throw new Error('画布不存在')
      if (
        (board?.items.length ?? 0) + paths.length > 300 ||
        this.project.assets.length + paths.length > maxProjectAssets
      )
        throw new Error('工作板卡片或工程素材槽位不足')
    }
    check()
    if (!paths.length) return this.state()
    const assets: Asset[] = []
    const items: BoardElement[] = []
    const files: string[] = []
    const columnsRight = Math.floor((50000 - x) / 264)
    try {
      for (const source of paths) {
        const path = typeof source === 'string' ? source : source.path
        const decoded = await this.decodeImage(path)
        const asset = this.imageAsset(decoded, 'artwork', {
          libraryRole: 'work',
          originBoardId: boardId ?? 'default',
          name:
            typeof source === 'string' ? basename(path, extname(path)).slice(0, 200) : source.name,
          provenance: typeof source === 'string' ? undefined : source.provenance,
        })
        check()
        const file = join(this.directory, 'assets', asset.id + '.png')
        writeFileSync(file, decoded.png, { flag: 'wx' })
        files.push(file)
        assets.push(asset)
        const column = items.length <= columnsRight ? items.length : columnsRight - items.length
        items.push({
          id: randomUUID(),
          kind: 'image',
          assetId: asset.id,
          title: asset.name,
          x: x + column * 264,
          y,
          z: 0,
          width: 240,
          height: Math.max(80, Math.min(8000, (240 * asset.height) / asset.width)),
        })
      }
      this.updateCurrent((project) => {
        if (!boardId) {
          project.board ??= { items: [] }
        }
        const board = findCanvasBoard(project, boardId)
        if (!board) throw new Error('画布不存在')
        const top = Math.max(0, ...board.items.map((item) => item.z))
        for (const [index, item] of items.entries()) {
          item.z = Math.min(100000, top + index + 1)
          board.items.push(item)
        }
        project.assets.push(...assets)
        return true
      }, true)
    } catch (error) {
      for (const file of files) unlinkSync(file)
      throw error
    }
    return this.state()
  }
  async importDraftPage(
    path: string,
    pageId = this.project.activePageId,
    session = this.projectSession,
  ) {
    await this.importImage(path, 'artwork', {
      libraryRole: 'work',
      name: basename(path, extname(path)).slice(0, 200),
      provenance: '作者导入整页底稿',
      recordHistory: true,
      commit: (project, asset) => {
        if (this.busy || this.projectSession !== session || project.activePageId !== pageId)
          throw new Error('工程或目标页已变化，请重新选择底稿')
        const ratio = asset.width / asset.height
        const width = Math.round(
          Math.min(6000, 6000 * ratio, Math.max(256, 256 * ratio, asset.width)),
        )
        Object.assign(
          project,
          applyAction(project, {
            type: 'draft.confirm',
            pageId: randomUUID(),
            assetId: asset.id,
            width,
            name: asset.name,
            confirmedAt: new Date().toISOString(),
          }),
        )
        return true
      },
    })
    return this.state()
  }
  importFont(path: string, pageId: string, layerId: string, revision: number) {
    if (this.busy || revision !== this.project.revision) throw new Error('工程已变化，请重新导入')
    const { font, bytes } = readFont(path)
    const destination = join(this.directory, font.path)
    let wrote = false
    try {
      this.updateCurrent((project) => {
        const page = project.pages.find((p) => p.id === pageId)
        const layer = page?.layers.find((l) => l.id === layerId)
        if (
          !page ||
          !layer ||
          (layer.kind !== 'text' && layer.kind !== 'balloon') ||
          isLayerLocked(page.layers, layer)
        )
          throw new Error('请选择未锁定的文字或对白')
        const existing = project.fonts?.find((f) => f.sha256 === font.sha256)
        if (!existing) {
          ;(project.fonts ??= []).push(font)
          writeFileSync(destination, bytes, { flag: 'wx' })
          wrote = true
        }
        layer.fontFamily = (existing ?? font).id
        return true
      }, true)
    } catch (e) {
      if (wrote) unlinkSync(destination)
      throw e
    }
    return this.state()
  }
  save(path: string): void {
    this.sync.beforeSave(path)
    this.sync.save(path, projectArchiveSource(this.project, this.directory))
    this.log('工程', '工程已保存，包含引用的原始图片')
    this.persist()
  }
  open(path: string): void {
    this.sync.open(path)
  }
  replace(project: Project, base?: FileBase, synced = false): void {
    this.syncedFromSession = synced ? this.projectSession : undefined
    this.projectSession++
    this.navigationRevisions = undefined
    this.reservedBoardResults.clear()
    this.pendingAnnotationOrder = []
    this.project = project
    this.past = []
    this.future = []
    this.proposals = []
    this.operations.clear()
    this.filePath = base?.path ?? null
    this.dirty = false
    this.pendingDrafts = 0
    this.sync.reset(base)
    if (synced) this.log('同步', `已同步「${project.name}」的磁盘版本`)
    else this.log('工程', `打开 ${project.name}`)
    this.onReplace()
    this.persist()
  }
  propose(title: string, reason: string, actions: Action[], revision: number): Proposal {
    if (this.busy) {
      throw new Error('正在执行，请稍候再提出方案')
    }
    if (revision !== this.project.revision) {
      throw new Error('方案基于旧版本，请重新读取上下文')
    }
    if (actions.some(requiresAuthor)) throw new Error('整页底稿须由作者在工作台确认')
    let candidate = this.project
    for (const action of actions) {
      candidate = applyStoredAction(candidate, action)
    }
    const proposal: Proposal = {
      id: randomUUID(),
      title,
      reason,
      actions,
      revision,
      status: 'pending',
    }
    this.proposals = [...this.proposals.slice(-29), proposal]
    this.log('外部 Agent', title, 'proposal')
    this.persist()
    return proposal
  }
  async adopt(id: string, adopt: boolean, delayMs = 600): Promise<HostState> {
    if (this.busy) {
      throw new Error('已有方案正在执行')
    }
    const proposal = this.proposals.find((entry) => entry.id === id)
    if (!proposal || proposal.status !== 'pending') {
      throw new Error('方案已处理或不存在')
    }
    if (!adopt) {
      proposal.status = 'rejected'
      this.persist()
      return this.state()
    }
    if (proposal.revision !== this.project.revision) {
      throw new Error('页面已变化，旧方案不能直接采纳，请重新提出方案')
    }
    const before = structuredClone(this.project)
    let candidate = before
    for (const action of proposal.actions) {
      candidate = applyStoredAction(candidate, action)
    }
    this.busy = true
    this.proposalBaseline = before
    const activity = this.log('外部 Agent', `正在执行：${proposal.title}`, 'running')
    this.notify()
    try {
      for (const action of proposal.actions) {
        const previous = this.project
        this.project = applyStoredAction(previous, action, new Date().toISOString())
        this.cancelRemovedCards(previous)
        activity.message = describeAction(action)
        this.notify()
        await new Promise((resolve) => setTimeout(resolve, delayMs))
      }
      this.past = [...this.past.slice(-39), before]
      this.future = []
      this.dirty = true
      proposal.status = 'adopted'
      activity.status = 'done'
      activity.message = `已完成：${proposal.title}`
      activity.revision = this.project.revision
      this.persist()
    } catch (error) {
      this.project = before
      activity.status = 'failed'
      throw error
    } finally {
      this.proposalBaseline = undefined
      this.busy = false
      this.notify()
    }
    return this.state()
  }
}

function describeAction(action: Action): string {
  const names: Record<Action['type'], string> = {
    'dialogue.sync-speaker-style': '同步整话角色样式',
    'board.add': '新建画布',
    'board.scene.add': '导入 3D 场景',
    'board.scene.remove': '移除 3D 场景',
    'board.organize-pages': '按页整理画布',
    'page.assign': '选用画布页面',
    'board.remove': '删除画布',
    'board.rename':
      action.type === 'board.rename' && action.group !== undefined ? '更新画布分组' : '重命名画布',
    'board.place-spread': '并排放置书稿对页',
    'board.edit': '编辑画布元素',
    'board.group': '编辑画布分组',
    'board.item.add': '添加工作板卡片',
    'board.item.update': '修改工作板卡片',
    'board.item.remove': '移除工作板卡片',
    'annotation.add': '添加批注',
    'annotation.update': '修改批注',
    'annotation.remove': '移除批注',
    'annotation.adopt': '采用批注候选',
    'layer.insert-card': '从画布插入图片图层',
    'layer.add': '添加对象',
    'region.to-panel': '将选区取景放入漫画格',
    'region.set': '保存画稿选区与参考设定',
    'region.remove': '删除画稿选区',
    'layer.extract': '提取选区为独立图层',
    'image.patch': '只贴回选区内候选画稿',
    'image.replace': '采用画稿版本',
    'panel.apply-template': '套用分镜模板',
    'panel.adjust-layout': '调整分镜版式',
    'panel.adjust-gutter': '调整公共沟槽',
    'balloon.merge': '组成连体泡',
    'board.annotation.add': '添加卡片批注',
    'board.annotation.adopt': '采用卡片批注修订',
    'panel.split': '切分漫画格与关联画稿',
    'panel.order': '调整画格读序',
    'layer.paste': '粘贴图层及关联内容',
    'layer.update': '修改对象',
    'layer.transform': '自由变换',
    'layer.translate': '移动构图内容',
    'layer.remove': '删除对象',
    'layer.order': '调整图层顺序',
    'layer.move': '移动图层或文件夹',
    'layer.ungroup': '解除文件夹分组',
    'selection.set': '选择对象',
    'page.add': '添加页面',
    'page.duplicate-variant': '复制页面方案',
    'page.adopt-variant': '采用页面方案',
    'page.remove': '删除页面',
    'page.withdraw': '转为备选',
    'page.remove-variant': '删除备选方案',
    'pages.insert': '插入漫画页',
    'page.move': '调整页序',
    'page.select': '切换页面',
    'page.update': '调整页面',
    'continuity.set': '保存跨格接戏核对',
    'panel.bind-design': '补绑画格设计稿',
    'draft.confirm': '作者确认整页底稿',
    'draft.cut': '从底稿划分画格',
    'draft.adopt': '采用单格修订',
    'story.link.set': '保存原文对应',
    'story.reconcile': '核对剧本与成页台词',
    'story.link.remove': '移除原文对应',
    'proof.set': '记录成页设计核对',
    'proof.remove': '移除成页核对记录',
    'lettering.edit': '校改成页台词',
    'lettering.batch': '应用剧本与台词修改',
    'story.place': '放入剧本原句',
    'story.place-batch': '批量放入剧本台词',
    'project.binding': '修改试读装订',
    'project.rename': '重命名作品',
    'asset.update': '更新素材',
    'asset.view.set': '保存参考图取景',
    'asset.view.remove': '移除参考图取景',
    'history.undo': '撤销',
    'history.redo': '重做',
  }
  if (action.type === 'layer.add') {
    return `添加${action.layer.name}`
  }
  return names[action.type]
}
