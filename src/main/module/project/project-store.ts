/** 持有当前工程、素材和撤销历史，统一接收编辑动作并发布带会话标识的快照。 */
import { mkdirSync, unlinkSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, basename, extname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import sharp from 'sharp'

import { mediaLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import { atomicFile } from '@/main/lib/atomic-file'
import { describeAction } from '@/shared/action-description'
import { syncBoardGroups } from '@/shared/board/board-groups'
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
  type AssetImportSummary,
  type Proposal,
} from '@/shared/model'
import { dialogueContour, profiledBalloon } from '@/shared/lettering/dialogue'
import { speakerStyleChanges } from '@/shared/lettering/manga-fonts'
import { isLayerLocked } from '@/shared/layer/layers'
import { applyAction, applyBoardEditStep, type BoardEditStep } from '@/shared/actions'
import { refreshPanelReviews } from '@/shared/review/panel-review'
import { refreshPageReviews } from '@/shared/review/review-context'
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
} from '@/shared/board/element'
import { failureService } from '@/main/lib/failure'
import { projectArchiveSource } from '@/main/module/project/archive/project-archive'
import { readFont } from '@/main/module/project/resource/fonts'
import { contentHash } from '@/main/module/project/archive/project-file'
import { ProjectSync, type FileBase } from '@/main/module/project/recovery/project-sync'
import { retainedAssets } from '@/main/module/project/resource/work-assets'

type BalloonMerge = Extract<Action, { type: 'balloon.merge' }>

const sourceContour = (project: Project, merge: BalloonMerge) => {
  const layer = project.pages
    .find((page) => page.id === merge.pageId)
    ?.layers.find((layer) => layer.id === merge.id)
  return layer && profiledBalloon(layer) ? dialogueContour(layer) : undefined
}

// 合并气泡时轮廓必须跟随对应的文字和位置一起提交，画布批量编辑也遵守这一规则。
const applyStoredAction = ({
  project,
  action,
  updatedAt = project.updatedAt,
  reviewer = 'ai',
}: {
  project: Project
  action: Action
  updatedAt?: string
  reviewer?: 'human' | 'ai'
}) => {
  if (
    action.type === 'board.edit' &&
    action.actions.some((step) => step.type === 'balloon.merge')
  ) {
    const draft = structuredClone(project)
    const actions: BoardEditStep[] = []
    for (const step of action.actions) {
      actions.push(step)
      const contour = step.type === 'balloon.merge' ? sourceContour(draft, step) : undefined
      const page = applyBoardEditStep({ draft, step, boardId: action.boardId, reviewer })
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
    return applyAction({ input: project, action: { ...action, actions }, updatedAt, reviewer })
  }

  const next = applyAction({ input: project, action, updatedAt, reviewer })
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

type ImageImportOptions = {
  name?: string
  familyId?: string
  provenance?: string
  originBoardId?: string
  libraryRole?: Asset['libraryRole']
  matte?: Asset['matte']
  panelSample?: Asset['panelSample']
  annotationResult?: Asset['annotationResult']
}
type ImageCommitOptions = ImageImportOptions & {
  recordHistory?: boolean
  commit: (project: Project, asset: Asset) => boolean
}

// 回滚中的单个删除失败不能掩盖原始错误，也不能让其他文件失去清理机会。
const removeUncommittedFiles = (files: string[]) => {
  for (const file of files) {
    try {
      unlinkSync(file)
    } catch (cause) {
      failureService.report('assets.rollback', cause)
    }
  }
}

const requiresAuthor = (action: Action) => {
  return (
    action.type === 'draft.confirm' ||
    (action.type === 'page.add' && !!action.page.approvedDraft) ||
    (action.type === 'pages.insert' && action.pages.some((p) => p.approvedDraft))
  )
}
type ToolReceipt = { requestHash: string; cardId: string }
type RecoveryState = Pick<
  ProjectStore,
  | 'project'
  | 'filePath'
  | 'isDirty'
  | 'activities'
  | 'proposals'
  | 'operations'
  | 'pendingAnnotationOrder'
>
type RecoverySync = Pick<
  ProjectSync,
  'sha256' | 'savedContent' | 'issue' | 'stamp' | 'base' | 'pending'
>

export class ProjectStore {
  /** 当前会话正在编辑的工程，初始为新建作品。 */
  project = createProject()
  /** 按工程操作记录的活动列表，初始为空。 */
  activities: Activity[] = []
  /** 等待作者决定或已处理的修改方案，初始为空。 */
  proposals: Proposal[] = []
  /** 可供撤销的历史快照，初始为空。 */
  past: Project[] = []
  /** 可供重做的后续快照，初始为空。 */
  future: Project[] = []
  /** 是否正在执行需要独占工程的操作，默认空闲。 */
  isBusy = false
  /** 作者是否正在输入或拖动，默认否。 */
  isEditing = false
  /** 工程存档路径，新建未保存时为 null。 */
  filePath: string | null = null
  /** 自上次保存后是否有未写入的工程更改，默认否。 */
  isDirty = false
  /** 尚未写入工程的校对草稿数，初始为零。 */
  pendingDrafts = 0
  /** 需要作者处理的磁盘差异，未发生冲突时为空。 */
  fileReview?: HostState['fileReview']
  /** 当前工程独享的磁盘版本管理对象。 */
  readonly sync = new ProjectSync(this)
  /** 按操作标识保存的执行记录，供识别重复提交，初始为空。 */
  operations = new Map<string, { fingerprint: string; revision: number; tool?: ToolReceipt }>()
  /**
   * 通知前台读取新状态，窗口绑定前为空操作。
   * @example store.notify()
   */
  notify: () => void = () => {}
  /**
   * 画布卡片被移除时通知任务队列，默认无操作。
   * @example store.onBoardCardRemoved = (id) => queue.cancel(id)
   */
  onBoardCardRemoved: (id: string) => void = () => {}
  /**
   * 替换工程后通知已注册的队列恢复状态，默认无操作。
   * @example store.onReplace = () => queue.recover()
   */
  onReplace: () => void = () => {}
  /**
   * 成功打开或保存后记录路径和作品名称，未绑定时跳过。
   * @example store.onFileUsed = (path, name) => recent.record(path, name)
   */
  onFileUsed?: (path: string, name: string) => void
  /**
   * 查询批注任务是否仍在运行，未连接队列时返回 false。
   * @example store.isAnnotationJobActive(job.id)
   */
  isAnnotationJobActive: (jobId?: string) => boolean = () => false
  /** 尚需处理的批注任务顺序，初始为空。 */
  pendingAnnotationOrder: string[] = []
  private snapshotSequence = 0
  /** 当前进程内的工程会话编号，从零开始，每次替换工程后更新。 */
  projectSession = 0
  private syncedFromSession?: number
  private navigationRevisions?: { from: number; to: number }
  private reservedBoardResults = new Set<symbol>()
  private proposalPreview?: { project: Project; activity: Activity }
  /**
   * 创建工程存储，管理当前会话、历史记录、恢复数据和资源目录。
   * @example new ProjectStore(directory, runtime)
   */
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
      this.isDirty = saved.dirty ?? true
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
    if (!this.isDirty && !this.sync.savedContent) {
      this.sync.savedContent = contentHash(this.project)
    }
  }
  // 切换画页或选中图层也会推进通信版本，但画稿内容可能没有变化。
  /** 忽略单纯翻页与选择变化后的画稿内容版本。 */
  get contentRevision(): number {
    const revision = this.project.revision
    return this.navigationRevisions?.to === revision ? this.navigationRevisions.from : revision
  }
  /**
   * 读取可发送给界面的工程状态。
   * @example projectStore.state()
   */
  state(): HostState {
    const preview = this.proposalPreview
    return {
      snapshotSequence: ++this.snapshotSequence,
      documentSession: this.projectSession,
      syncedFromSession: this.syncedFromSession,
      project: preview?.project ?? this.project,
      activities: preview ? [...this.activities.slice(-199), preview.activity] : this.activities,
      proposals: this.proposals,
      busy: this.isBusy,
      editing: this.isEditing,
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
      filePath: this.filePath,
      dirty: this.isDirty,
      fileSha256: this.sync.sha256,
      fileIssue: this.sync.issue,
      fileReview: this.fileReview,
      pendingDrafts: this.pendingDrafts,
      runtime: this.runtime,
    }
  }
  /**
   * 保存当前工作区的恢复信息，供下次启动继续编辑。
   * @example projectStore.persist()
   */
  persist(): void {
    this.writeRecovery(this, this.sync)
    this.notifyView()
  }

  private writeRecovery(state: RecoveryState, sync: RecoverySync) {
    const path = join(this.directory, 'recovery.json')
    const record = JSON.stringify({
      project: state.project,
      filePath: state.filePath,
      dirty: state.isDirty,
      fileSha256: sync.sha256,
      savedContentSha256: sync.savedContent,
      fileStamp: sync.issue ? undefined : sync.stamp,
      baseProject: state.isDirty ? sync.base : undefined,
      pendingPublication: sync.pending,
      activities: state.activities,
      proposals: state.proposals,
      operations: [...state.operations],
      pendingAnnotationOrder: state.pendingAnnotationOrder,
    })
    atomicFile.replace(path, record, { backup: path + '.bak' })
  }
  // 数据已落盘后，窗口销毁等通知失败不能触发工程回滚或删除关联素材。
  private notifyView() {
    try {
      this.notify()
    } catch (error) {
      failureService.report('project.notify', error)
    }
  }
  /**
   * 记录操作来源、说明和状态，返回新建的活动记录。
   * @example projectStore.log(source, message, status)
   */
  log(source: string, message: string, status: Activity['status'] = 'done'): Activity {
    const activity = this.createActivity(source, message, status)
    this.activities = [...this.activities.slice(-199), activity]
    return activity
  }
  private createActivity(source: string, message: string, status: Activity['status']): Activity {
    return {
      id: randomUUID(),
      time: new Date().toISOString(),
      source,
      message,
      status,
      revision: this.project.revision,
    }
  }
  /**
   * 在预期版本上执行工程操作，按操作标识识别重复请求。
   * @example projectStore.execute(command)
   */
  execute({
    input,
    expectedRevision,
    operationId,
    source = '手动编辑',
    tool,
  }: {
    input: unknown
    expectedRevision: number
    operationId: string
    source?: string
    tool?: ToolReceipt
  }): HostState {
    if (this.isBusy) {
      throw new UserIssue('Agent 正在执行方案，请等待完成', 'WORKSPACE_BUSY')
    }
    const action = actionSchema.parse(input)
    const isViewOnly = action.type === 'selection.set' || action.type === 'page.select'
    if (source !== '手动编辑' && requiresAuthor(action)) {
      throw new UserIssue('整页底稿须由作者在工作台确认')
    }
    const fingerprint = JSON.stringify(action)
    const previous = this.operations.get(operationId)
    if (previous) {
      if (previous.fingerprint !== fingerprint) {
        throw new UserIssue('操作编号已用于不同内容')
      }
      return this.state()
    }
    if (expectedRevision !== this.project.revision) {
      throw new UserIssue('页面已变化，请读取最新页面后重试', 'PROJECT_CHANGED')
    }
    const before = structuredClone(this.project)
    const contentRevision = this.contentRevision
    const prior = {
      navigationRevisions: this.navigationRevisions,
      past: [...this.past],
      future: [...this.future],
      isDirty: this.isDirty,
      activities: [...this.activities],
      operations: new Map(this.operations),
    }
    if (action.type === 'history.undo' || action.type === 'history.redo') {
      const isUndo = action.type === 'history.undo'
      const from = isUndo ? this.past : this.future
      const to = isUndo ? this.future : this.past
      // 写盘成功前不改动历史中的原件，避免任务状态修正影响失败后的重试。
      const restored = structuredClone(from.at(-1))
      if (!restored) {
        throw new UserIssue('没有可以恢复的记录')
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
        if (asset.annotationResult?.sourceSnapshotAssetId) {
          candidates.add(asset.annotationResult.sourceSnapshotAssetId)
        }
      }
      for (const item of allBoardItems(before)) {
        if (isGenerationCard(item)) {
          for (const id of item.runAssetIds) {
            candidates.add(id)
          }
        }
      }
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
      this.project = applyStoredAction({
        project: before,
        action,
        updatedAt: new Date().toISOString(),
        reviewer: source === '手动编辑' ? 'human' : 'ai',
      })
      if (!isViewOnly) {
        this.past = [...this.past.slice(-39), before]
        this.future = []
      }
    }
    if (action.type === 'history.undo' || action.type === 'history.redo') {
      this.isDirty = contentHash(this.project) !== this.sync.savedContent
    } else if (!isViewOnly) {
      this.isDirty = true
    }
    this.operations.set(operationId, {
      fingerprint,
      revision: this.project.revision,
      ...(tool && { tool }),
    })
    if (this.operations.size > 512) {
      this.operations.delete(this.operations.keys().next().value!)
    }
    this.log(source, describeAction(action))
    this.navigationRevisions = isViewOnly
      ? { from: contentRevision, to: this.project.revision }
      : undefined
    try {
      this.persist()
    } catch (error) {
      this.project = before
      this.navigationRevisions = prior.navigationRevisions
      this.past = prior.past
      this.future = prior.future
      this.isDirty = prior.isDirty
      this.activities = prior.activities
      this.operations = prior.operations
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
        try {
          this.onBoardCardRemoved(item.id)
        } catch (error) {
          failureService.report('project.cancelCard', error)
        }
        this.syncBoardHistory({ cardId: item.id, status: 'idle' })
      }
    }
  }
  /**
   * 根据素材标识取得本机缓存中的 PNG 路径。
   * @example projectStore.assetPath(id)
   */
  assetPath(id: string): string {
    if (!this.project.assets.some((asset) => asset.id === id)) {
      throw new UserIssue('素材不存在')
    }
    return join(this.directory, 'assets', `${id}.png`)
  }
  private historySnapshots() {
    return [...this.past, ...this.future]
  }
  private checkAssetCapacity(count: number) {
    if (count + this.reservedBoardResults.size > maxProjectAssets) {
      throw new UserIssue('素材槽位不足，请先清理未引用工作图')
    }
  }
  /**
   * 为进行中的生图任务预留素材名额，返回释放函数。
   * @example const release = projectStore.reserveBoardResult()
   */
  reserveBoardResult() {
    // 恢复到先前布局后也需要保留此次结果。
    for (const snapshot of [this.project, ...this.historySnapshots()]) {
      this.checkAssetCapacity(snapshot.assets.length + 1)
    }
    const slot = Symbol()
    this.reservedBoardResults.add(slot)
    return () => this.reservedBoardResults.delete(slot)
  }
  /**
   * 将生图状态与结果同步到撤销和重做记录。
   * @example projectStore.syncBoardHistory({ cardId, status, message, result })
   */
  syncBoardHistory({
    cardId,
    status,
    message,
    result,
  }: {
    cardId: string
    status: NaiV5Card['status']
    message?: string
    result?: Asset
  }) {
    for (const snapshot of this.historySnapshots()) {
      // 即使撤销了卡片的创建，也需要保留已经付费生成的图像。
      if (result && !snapshot.assets.some((a) => a.id === result.id)) {
        snapshot.assets.push(result)
      }
      const card = findNaiV5Card(snapshot, cardId) ?? findGptImageCard(snapshot, cardId)
      if (!card) {
        continue
      }
      card.status = status
      if (message) {
        card.errorMessage = message
      } else {
        delete card.errorMessage
      }
      if (result) {
        card.runAssetIds = [...card.runAssetIds, result.id].slice(-50)
        card.displayedAssetId = result.id
      }
    }
  }
  /**
   * 清理未被引用的工作图，返回移除结果及工程状态。
   * @example projectStore.pruneUnusedWorkAssets({ isUndoable: true })
   */
  pruneUnusedWorkAssets({ isUndoable = false }: { isUndoable?: boolean } = {}): {
    removed: number
    state: HostState
  } {
    if (this.isBusy) {
      throw new UserIssue('当前操作尚未结束', 'WORKSPACE_BUSY')
    }
    const snapshots = this.historySnapshots()
    // 把底图加入保留集合，沿用素材依赖遍历保住其引用来源。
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
      this.updateCurrent({
        mutate: (project) => {
          project.assets = project.assets.filter((a) => keep.has(a.id))
          return true
        },
        isHistoryEnabled: isUndoable,
      })
      if (!isUndoable) {
        for (const snapshot of snapshots) {
          snapshot.assets = snapshot.assets.filter((asset) => keep.has(asset.id))
        }
      }
    }
    return { removed, state: this.state() }
  }
  // 早于付费任务的撤销快照也需要跟进任务状态。只同步任务字段，保留快照里的布局、提示词和采用关系。
  /**
   * 同步批注历史中的候选图引用，保留撤销时所需的关联。
   * @example projectStore.syncAnnotationHistory(pageId, id, candidateId)
   */
  syncAnnotationHistory(pageId: string, id: string, candidateId?: string) {
    const live = ownerAnnotation(this.project, pageId, id)
    if (!live) return
    for (const snapshot of this.historySnapshots()) {
      const a = ownerAnnotation(snapshot, pageId, id)
      if (!a) {
        continue
      }
      if (candidateId && !a.candidateAssetIds.includes(candidateId)) {
        a.candidateAssetIds = [...a.candidateAssetIds, candidateId].slice(-30)
      }
      a.sourceSnapshotAssetId = live.sourceSnapshotAssetId
      const source = this.project.assets.find((asset) => asset.id === live.sourceSnapshotAssetId)
      if (source && !snapshot.assets.some((asset) => asset.id === source.id)) {
        snapshot.assets.push(source)
      }
      a.latestJobId = live.latestJobId
      if (a.status !== 'adopted') {
        a.status = live.status
        a.updatedAt = live.updatedAt
        a.errorMessage = live.errorMessage
      }
    }
  }
  // 队列同步更新最新工程并持久化，不占用界面锁，也不新增撤销步骤或清空重做栈。
  /**
   * 在受控修改中更新当前工程，按选项记录历史和排队标识。
   * @example projectStore.updateCurrent({ mutate, isHistoryEnabled, enqueuedIds })
   */
  updateCurrent({
    mutate,
    isHistoryEnabled = false,
    enqueuedIds = [],
  }: {
    mutate: (project: Project) => boolean
    isHistoryEnabled?: boolean
    enqueuedIds?: string[]
  }): boolean {
    const before = this.project
    const isDirty = this.isDirty
    const project = structuredClone(before)
    if (!mutate(project)) return false
    syncBoardGroups({ project, previous: before })
    if (project.assets.length > before.assets.length) {
      this.checkAssetCapacity(project.assets.length)
    }
    validateProject(project)
    if (isHistoryEnabled) {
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
    if (isHistoryEnabled) {
      this.past = [...past.slice(-39), before]
      this.future = []
    }
    this.project = project
    this.isDirty = true
    try {
      this.persist()
    } catch (error) {
      this.project = before
      this.isDirty = isDirty
      this.past = past
      this.future = future
      this.pendingAnnotationOrder = previousOrder
      throw error
    }
    return true
  }
  /**
   * 在提交条件仍成立时导入图片，条件失效时返回 null。
   * @example const saved = await projectStore.importImage(png, 'artwork', { commit })
   */
  importImage(
    path: string | Buffer,
    kind: Asset['kind'],
    options: ImageCommitOptions,
  ): Promise<Asset | null>
  /**
   * 将文件或缓冲区导入工程并返回新素材。
   * @example const asset = await projectStore.importImage(path, 'artwork')
   */
  importImage(
    path: string | Buffer,
    kind: Asset['kind'],
    options?: ImageImportOptions,
  ): Promise<Asset>
  /**
   * 导入并保存图像，条件提交被取消时返回 null。
   * @example await projectStore.importImage(path, 'artwork', options)
   */
  async importImage(
    path: string | Buffer,
    kind: Asset['kind'],
    options: ImageImportOptions | ImageCommitOptions = {},
  ): Promise<Asset | null> {
    const session = this.projectSession
    const decoded = await this.decodeImage(path)
    if (session !== this.projectSession) {
      throw new UserIssue('工程已切换，请重新导入。', 'PROJECT_CHANGED')
    }
    const { png } = decoded
    const asset = this.imageAsset(decoded, kind, options)
    const file = join(this.directory, 'assets', asset.id + '.png')
    const beforeLog = this.activities
    let isWritten = false
    try {
      const isCommitted = this.updateCurrent({
        mutate: (project) => {
          project.assets.push(asset)
          if ('commit' in options && !options.commit(project, asset)) return false
          atomicFile.create(file, png)
          isWritten = true
          if (!('commit' in options)) {
            this.log('素材库', '导入 ' + asset.name + ' · v' + asset.version).revision =
              project.revision + 1
          }
          return true
        },
        isHistoryEnabled: 'commit' in options ? options.recordHistory : true,
      })
      return isCommitted ? asset : null
    } catch (error) {
      this.activities = beforeLog
      if (isWritten) {
        removeUncommittedFiles([file])
      }
      throw error
    }
  }

  /**
   * 逐张导入素材库并汇总成功和失败项，每张成功的图片都能单独撤销。
   * @example await projectStore.importLibraryImages({ paths, kind: 'artwork' })
   */
  async importLibraryImages({
    paths,
    kind,
    options,
  }: {
    paths: string[]
    kind: Asset['kind']
    options?: ImageImportOptions
  }): Promise<AssetImportSummary> {
    const summary: AssetImportSummary = { imported: 0, failed: 0 }
    const session = this.projectSession
    for (const [index, path] of paths.entries()) {
      if (session !== this.projectSession) {
        throw new UserIssue('工程已切换，已停止导入。', 'PROJECT_CHANGED')
      }
      try {
        await this.importImage(path, kind, options)
        summary.imported++
      } catch (error) {
        const failure = failureService.report('assets.import', error)
        if (
          [
            'PROJECT_CHANGED',
            'WORKSPACE_BUSY',
            'DISK_FULL',
            'UNSUPPORTED_STORAGE',
            'INTERNAL_ERROR',
          ].includes(failure.code)
        ) {
          throw new UserIssue(
            '已成功导入 ' + summary.imported + ' 张，导入已停止。' + failure.message,
            failure.code,
          )
        }
        summary.failed++
        summary.firstFailure ??= { position: index + 1, message: failure.message }
        this.log('素材库', '第 ' + (index + 1) + ' 张导入失败 · ' + failure.code, 'failed')
      }
    }
    return summary
  }
  /**
   * 将分层页面和对应图像一起导入当前工程。
   * @example projectStore.importLayeredPage(page, images, sourceName)
   */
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
    const isSourceBlank = isBlankPage(currentPage)
    if (isSourceBlank) {
      page.id = currentPage.id
    }
    const files: string[] = []
    try {
      this.updateCurrent({
        mutate: (project) => {
          for (const { asset, layerId } of imagesWithAssets) {
            page.layers.find((layer) => layer.id === layerId)!.assetId = asset.id
            project.assets.push(asset)
          }
          const next = applyAction({
            input: project,
            action: {
              type: 'pages.insert',
              pages: [page],
              pageBoards: true,
              anchor: { id: currentPage.id, side: isSourceBlank ? 'use-blank' : 'after' },
            },
          })
          Object.assign(project, next)
          for (const { asset, png } of imagesWithAssets) {
            const file = join(this.directory, 'assets', asset.id + '.png')
            atomicFile.create(file, png)
            files.push(file)
          }
          return true
        },
        isHistoryEnabled: true,
      })
    } catch (error) {
      removeUncommittedFiles(files)
      throw error
    }
    this.log('素材库', '导入 PSD · ' + sourceName)
    return this.state()
  }
  private async decodeImage(path: string | Buffer) {
    if ((typeof path === 'string' ? statSync(path).size : path.length) > mediaLimits.imageBytes) {
      throw new UserIssue('单张图片不能超过 ' + mediaLimits.imageSizeMb + ' MB')
    }
    const sourceName = typeof path === 'string' ? basename(path) : '构图草稿.png'
    const input = typeof path === 'string' ? readFileSync(path) : path
    try {
      const metadata = await sharp(input, { limitInputPixels: mediaLimits.imagePixels }).metadata()
      if (!['png', 'jpeg', 'webp'].includes(metadata.format ?? '')) {
        throw new UserIssue('支持 PNG、JPEG 和 WebP 图片')
      }
      const png = metadata.format === 'png' ? input : await sharp(input).rotate().png().toBuffer()
      const info = await sharp(png).metadata()
      return { png, sourceName, width: info.width, height: info.height }
    } catch (cause) {
      if (cause instanceof UserIssue) {
        throw cause
      }
      throw new UserIssue('图片损坏或像素尺寸过大，请检查原图。', 'INVALID_INPUT')
    }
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
      throw new UserIssue('素材系列不存在')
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
  /**
   * 将图片填入指定画布卡片，提交前确认仍在原会话。
   * @example await projectStore.fillBoardImageFile({ itemId, path, boardId, session })
   */
  async fillBoardImageFile({
    itemId,
    path,
    boardId,
    session = this.projectSession,
  }: {
    itemId: string
    path: string
    boardId?: string
    session?: number
  }) {
    await this.importImage(path, 'artwork', {
      name: basename(path, extname(path)).slice(0, 200),
      libraryRole: 'work',
      originBoardId: boardId ?? 'default',
      recordHistory: true,
      commit: (project, asset) => {
        if (session !== this.projectSession || this.isBusy) {
          throw new UserIssue('工程或编辑状态已变化，请重新上传', 'PROJECT_CHANGED')
        }
        const item = findCanvasBoard(project, boardId)?.items.find((entry) => entry.id === itemId)
        if (item?.kind !== 'image' || item.assetId) {
          throw new UserIssue('目标已不是空图片容器')
        }
        Object.assign(item, boardImageFillPatch(item, asset))
        return true
      },
    })
    return this.state()
  }
  /**
   * 按画布落点整组导入图片卡片，保持一次拖放可整体撤销。
   * @example await projectStore.importBoardImages({ paths, x, y, session, boardId })
   */
  async importBoardImages({
    paths,
    x,
    y,
    session = this.projectSession,
    boardId,
  }: {
    paths: (string | { path: string; name: string; provenance: string })[]
    x: number
    y: number
    session?: number
    boardId?: string
  }) {
    boardCoordinate.parse(x)
    boardCoordinate.parse(y)
    const check = () => {
      if (session !== this.projectSession || this.isBusy) {
        throw new UserIssue('工程或编辑状态已变化，请重新导入', 'PROJECT_CHANGED')
      }
      const board = findCanvasBoard(this.project, boardId)
      if (boardId && !board) {
        throw new UserIssue('画布不存在')
      }
      if (
        (board?.items.length ?? 0) + paths.length > 300 ||
        this.project.assets.length + paths.length > maxProjectAssets
      ) {
        throw new UserIssue('工作板卡片或工程素材槽位不足')
      }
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
        atomicFile.create(file, decoded.png)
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
      this.updateCurrent({
        mutate: (project) => {
          if (!boardId) {
            project.board ??= { items: [] }
          }
          const board = findCanvasBoard(project, boardId)
          if (!board) {
            throw new UserIssue('画布不存在')
          }
          const top = Math.max(0, ...board.items.map((item) => item.z))
          for (const [index, item] of items.entries()) {
            item.z = Math.min(100000, top + index + 1)
            board.items.push(item)
          }
          project.assets.push(...assets)
          return true
        },
        isHistoryEnabled: true,
      })
    } catch (error) {
      removeUncommittedFiles(files)
      throw error
    }
    return this.state()
  }
  /**
   * 将本地图片导入指定页作为草稿，核对操作开始时的会话。
   * @example await projectStore.importDraftPage(path)
   */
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
        if (this.isBusy || this.projectSession !== session || project.activePageId !== pageId) {
          throw new UserIssue('工程或目标页已变化，请重新选择底稿', 'PROJECT_CHANGED')
        }
        const ratio = asset.width / asset.height
        const width = Math.round(
          Math.min(6000, 6000 * ratio, Math.max(256, 256 * ratio, asset.width)),
        )
        Object.assign(
          project,
          applyAction({
            input: project,
            action: {
              type: 'draft.confirm',
              pageId: randomUUID(),
              assetId: asset.id,
              width,
              name: asset.name,
              confirmedAt: new Date().toISOString(),
            },
          }),
        )
        return true
      },
    })
    return this.state()
  }
  /**
   * 校验工程版本并将本地字体应用到指定页的图层。
   * @example projectStore.importFont({ path, pageId, layerId, revision })
   */
  importFont({
    path,
    pageId,
    layerId,
    revision,
  }: {
    path: string
    pageId: string
    layerId: string
    revision: number
  }) {
    if (this.isBusy || revision !== this.project.revision) {
      throw new UserIssue('工程已变化，请重新导入', 'PROJECT_CHANGED')
    }
    const { font, bytes } = readFont(path)
    const destination = join(this.directory, font.path)
    let isWrote = false
    try {
      this.updateCurrent({
        mutate: (project) => {
          const page = project.pages.find((p) => p.id === pageId)
          const layer = page?.layers.find((l) => l.id === layerId)
          if (
            !page ||
            !layer ||
            (layer.kind !== 'text' && layer.kind !== 'balloon') ||
            isLayerLocked(page.layers, layer)
          ) {
            throw new UserIssue('请选择未锁定的文字或对白')
          }
          const existing = project.fonts?.find((f) => f.sha256 === font.sha256)
          if (!existing) {
            ;(project.fonts ??= []).push(font)
            atomicFile.create(destination, bytes)
            isWrote = true
          }
          layer.fontFamily = (existing ?? font).id
          return true
        },
        isHistoryEnabled: true,
      })
    } catch (e) {
      if (isWrote) {
        removeUncommittedFiles([destination])
      }
      throw e
    }
    return this.state()
  }
  /**
   * 将当前工程保存到指定路径，并检查外部修改。
   * @example projectStore.save(path)
   */
  save(path: string): void {
    this.sync.beforeSave(path)
    this.sync.save(path, projectArchiveSource(this.project, this.directory))
    this.log('工程', '工程已保存，包含引用的原始图片')
    this.persist()
    this.onFileUsed?.(path, this.project.name)
  }
  /**
   * 打开指定工程并初始化对应的磁盘同步状态。
   * @example projectStore.open(path)
   */
  open(path: string): void {
    this.sync.open(path)
    this.onFileUsed?.(path, this.project.name)
  }
  /**
   * 用新工程替换当前会话，更新同步基线并通知订阅者。
   * @example projectStore.replace({ project, base, isSynced })
   */
  replace({
    project,
    base,
    isSynced = false,
  }: {
    project: Project
    base?: FileBase
    isSynced?: boolean
  }): void {
    const activity = isSynced
      ? this.createActivity('同步', '已同步「' + project.name + '」的磁盘版本', 'done')
      : this.createActivity('工程', '打开 ' + project.name, 'done')
    activity.revision = project.revision
    const next: RecoveryState = {
      project,
      filePath: base?.path ?? null,
      isDirty: false,
      activities: [...this.activities.slice(-199), activity],
      proposals: [],
      operations: new Map(),
      pendingAnnotationOrder: [],
    }
    // 先确保新会话可恢复。否则 I/O 失败会清掉原会话和历史，还会取消原工程的队列。
    this.writeRecovery(next, {
      sha256: base?.sha256,
      stamp: base?.stamp,
      savedContent: contentHash(project),
    })

    this.syncedFromSession = isSynced ? this.projectSession : undefined
    this.projectSession++
    this.navigationRevisions = undefined
    this.reservedBoardResults.clear()
    this.past = []
    this.future = []
    this.pendingDrafts = 0
    Object.assign(this, next)
    this.sync.reset({ base })

    try {
      this.onReplace()
    } catch (error) {
      failureService.report('project.recoverQueues', error)
      this.log('工程', '工程已打开，未能恢复全部任务，请核对运行记录后再继续。', 'failed')
    }
    this.notifyView()
  }
  /**
   * 基于指定工程版本创建一份待审核的操作方案。
   * @example projectStore.propose({ title, reason, actions, revision })
   */
  propose({
    title,
    reason,
    actions,
    revision,
  }: {
    title: string
    reason: string
    actions: Action[]
    revision: number
  }): Proposal {
    if (this.isBusy) {
      throw new UserIssue('正在执行，请稍候再提出方案', 'WORKSPACE_BUSY')
    }
    if (revision !== this.project.revision) {
      throw new UserIssue('方案基于旧版本，请重新读取上下文', 'PROJECT_CHANGED')
    }
    if (actions.some(requiresAuthor)) {
      throw new UserIssue('整页底稿须由作者在工作台确认')
    }
    let candidate = this.project
    for (const action of actions) {
      candidate = applyStoredAction({ project: candidate, action })
    }
    const proposal: Proposal = {
      id: randomUUID(),
      title,
      reason,
      actions,
      revision,
      status: 'pending',
    }
    const { proposals, activities } = this
    this.proposals = [...proposals.slice(-29), proposal]
    this.log('外部 Agent', title, 'proposal')
    try {
      this.persist()
    } catch (error) {
      this.proposals = proposals
      this.activities = activities
      throw error
    }
    return proposal
  }
  /**
   * 采纳或拒绝指定方案，采纳时可设置步骤间隔毫秒数。
   * @example await projectStore.adopt({ id, isAdoptionRequested: true })
   */
  async adopt({
    id,
    isAdoptionRequested,
    delayMs = 600,
  }: {
    id: string
    isAdoptionRequested: boolean
    delayMs?: number
  }): Promise<HostState> {
    if (this.isBusy) {
      throw new UserIssue('已有方案正在执行', 'WORKSPACE_BUSY')
    }
    const proposal = this.proposals.find((entry) => entry.id === id)
    if (!proposal || proposal.status !== 'pending') {
      throw new UserIssue('方案已处理或不存在')
    }
    if (!isAdoptionRequested) {
      proposal.status = 'rejected'
      try {
        this.persist()
      } catch (error) {
        proposal.status = 'pending'
        throw error
      }
      return this.state()
    }
    if (proposal.revision !== this.project.revision) {
      throw new UserIssue('页面已变化，旧方案不能直接采纳，请重新提出方案', 'PROJECT_CHANGED')
    }
    const before = this.project
    const activity = this.createActivity('外部 Agent', '正在执行：' + proposal.title, 'running')
    this.isBusy = true
    try {
      // 演示每一步只更新窗口，不发布中间版本。否则保存失败时前台会把真正的工程当成旧回执。
      let candidate = before
      for (const action of proposal.actions) {
        candidate = applyStoredAction({
          project: candidate,
          action,
          updatedAt: new Date().toISOString(),
        })
        activity.message = describeAction(action)
        this.proposalPreview = { project: { ...candidate, revision: before.revision }, activity }
        this.notifyView()
        await new Promise((resolve) => setTimeout(resolve, delayMs))
        // 演示时仍可能有后台任务交回素材，禁止用旧方案覆盖新结果。
        if (this.project !== before) {
          throw new UserIssue('执行期间工程已更新，请基于新版本重新提出方案', 'PROJECT_CHANGED')
        }
      }

      this.proposalPreview = undefined
      this.commitProposal({ candidate, proposal, activity })
    } catch (error) {
      activity.status = 'failed'
      activity.message = '未执行：' + proposal.title
      this.activities = [...this.activities.slice(-199), activity]
      throw error
    } finally {
      this.proposalPreview = undefined
      this.isBusy = false
      this.notifyView()
    }
    return this.state()
  }

  private commitProposal({
    candidate,
    proposal,
    activity,
  }: {
    candidate: Project
    proposal: Proposal
    activity: Activity
  }) {
    const { project, past, future, isDirty, activities, navigationRevisions } = this
    this.project = candidate
    this.past = [...past.slice(-39), project]
    this.future = []
    this.navigationRevisions = undefined
    this.isDirty = true
    proposal.status = 'adopted'
    activity.status = 'done'
    activity.message = '已完成：' + proposal.title
    activity.revision = candidate.revision
    this.activities = [...activities.slice(-199), activity]

    try {
      this.persist()
    } catch (error) {
      this.project = project
      this.past = past
      this.future = future
      this.navigationRevisions = navigationRevisions
      this.isDirty = isDirty
      this.activities = activities
      proposal.status = 'pending'
      activity.revision = project.revision
      throw error
    }
    this.cancelRemovedCards(project)
  }
}
