/** 跟踪已保存版本与外部磁盘变化，在同步前核对未保存的修改和进行中的任务。 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { extname, isAbsolute, join } from 'node:path'

import { failureService } from '@/main/lib/failure'
import { atomicFile } from '@/main/lib/atomic-file'
import { UserIssue } from '@/shared/outcome'
import { allBoardItems, annotationOwners, isGenerationCard } from '@/shared/board/element'
import { publicationPages, type HostState, type Project } from '@/shared/model'
import type { FileDecision, FileReview } from '@/shared/desktop/file-review'
import {
  readProjectArchive,
  projectArchiveSource,
  type ArchiveSource,
} from '@/main/module/project/archive/project-archive'
import {
  contentHash,
  ProjectFileChanged,
  sameFilePath,
  sha256,
  projectFile,
} from '@/main/module/project/archive/project-file'

import { compareProjects, preserveSelection } from './project-merge'

/** 文件同步只借用当前工程及提交入口，不持有撤销栈、素材写入或生成队列。 */
type SyncHost = {
  readonly directory: string
  readonly project: Project
  readonly projectSession: number
  readonly isBusy: boolean
  readonly isEditing: boolean
  readonly pendingDrafts: number
  readonly proposals: ReadonlyArray<HostState['proposals'][number]>
  isDirty: boolean
  filePath: string | null
  notify: () => void
  persist: () => void
  save: (path: string) => void
  replace: (next: { project: Project; base?: FileBase; isSynced?: boolean }) => void
}

type Issue = NonNullable<HostState['fileIssue']>
type Snapshot = ReturnType<typeof projectFile.readSnapshot>
type Book = ReturnType<typeof readProjectArchive>
const readBook = (file: Snapshot) => {
  const book = readProjectArchive(file.path)
  if (projectFile.getStamp(file.path) !== file.stamp) {
    throw new UserIssue('工程正在写入，请稍后同步', 'WORKSPACE_BUSY')
  }
  return book
}
type PendingPublication = { sha256: string; base: Project }
export type FileBase = {
  /** 同步基线对应的工程存档路径。 */
  path: string
  /** 建立同步基线时文件内容的 SHA-256 摘要。 */
  sha256: string
  /** 基线文件的系统版本标记，先用于判断磁盘是否变化。 */
  stamp: string
}
type SyncSource = { path: string; sha256: string; base_sha256: string }

const hasJobs = (project: Project) => {
  const waiting = ({ status }: { status?: string }) => status === 'running' || status === 'queued'
  return (
    project.generations.some(waiting) ||
    allBoardItems(project).some((card) => isGenerationCard(card) && waiting(card)) ||
    annotationOwners(project).some((page) => page.annotations?.some(waiting))
  )
}

export class ProjectSync {
  /** 上次读取或写入的文件摘要，未关联存档时为空。 */
  sha256?: string
  /** 上次保存的工程内容摘要，用于判断画稿是否变化。 */
  savedContent?: string
  /** 当前的文件冲突或不可访问提示，无问题时为空。 */
  issue?: Issue
  /** 最近核对的磁盘文件标记，未核对时为空。 */
  stamp?: string
  /** 本地和外部版本共同的基线快照，用于三方合并。 */
  base?: Project
  /** 尚未发布到目标位置的本地版本，无待发布内容时为空。 */
  pending?: PendingPublication
  private recent = new Map<string, Project>()
  private pendingStamp?: string

  /**
   * 为工程存储建立磁盘版本跟踪和冲突处理。
   * @example new ProjectSync(store)
   */
  constructor(private readonly store: SyncHost) {}

  /**
   * 恢复上次会话保存的同步基线和待发布版本。
   * @example projectSync.restore(base, pending)
   */
  restore(base: Project | undefined, pending: PendingPublication | undefined) {
    if (!this.store.filePath) return
    if (!this.store.isDirty) {
      this.base = structuredClone(this.store.project)
    } else if (base && this.savedContent && contentHash(base) === this.savedContent) {
      this.base = base
    }
    if (pending && pending.base?.id === this.store.project.id) {
      this.pending = pending
      this.issue = { kind: 'review', message: 'Agent 提交了新版本，保存时可对比双方的修改。' }
    }
  }

  /**
   * 设置新同步基线，并按选项保留历史信息。
   * @example projectSync.reset({ base, isHistoryPreserved })
   */
  reset({
    base,
    isHistoryPreserved = false,
  }: { base?: FileBase; isHistoryPreserved?: boolean } = {}) {
    if (!isHistoryPreserved) {
      this.recent.clear()
    }
    this.sha256 = base?.sha256
    this.stamp = base?.stamp
    this.pendingStamp = undefined
    this.savedContent = contentHash(this.store.project)
    this.base = base ? structuredClone(this.store.project) : undefined
    this.pending = undefined
    this.issue = undefined
  }

  private report(kind?: Issue['kind'], message = '') {
    if (this.issue?.kind === kind && (!kind || this.issue?.message === message)) return
    this.issue = kind ? { kind, message } : undefined
    this.store.notify()
  }

  private paused() {
    const s = this.store
    return (
      s.isBusy ||
      s.isEditing ||
      s.pendingDrafts > 0 ||
      s.proposals.some((p) => p.status === 'pending') ||
      hasJobs(s.project)
    )
  }

  // 空闲时只读取文件属性，连续两次结果一致后再读取内容，避开尚未写完的文件。
  /**
   * 检查磁盘上的工程是否有更新并处理同步状态。
   * @example projectSync.poll()
   */
  poll() {
    const path = this.store.filePath
    if (!path || this.store.isBusy || this.store.isEditing || this.pending) return
    try {
      const stamp = projectFile.getStamp(path)
      if (stamp === this.stamp && (this.issue?.kind !== 'review' || this.store.isDirty)) return
      if (stamp !== this.pendingStamp) {
        this.pendingStamp = stamp
        return
      }
      if (!this.paused()) {
        this.pull()
      }
    } catch {
      // 持续故障由拉取动作报告一次，仍需继续观察这个路径是否被新文件替换。
      if (!this.issue) {
        this.report('unavailable', '无法核对原文件，已暂停同步。窗口内容仍然保留。')
      }
    }
  }

  private cache({
    snapshot: { project, copyAssets },
    isSyncing,
  }: {
    snapshot: Book
    isSyncing: boolean
  }) {
    const directory = this.store.directory
    const names = (p: Project) => [
      ...p.assets.map((a) => ({ path: 'assets/' + a.id + '.png', sha256: a.sha256 })),
      ...(p.fonts ?? []),
    ]
    const current = new Map(names(this.store.project).map((item) => [item.path, item.sha256]))
    const entries = names(project)
    if (
      isSyncing &&
      entries.some((item) => current.has(item.path) && current.get(item.path) !== item.sha256)
    ) {
      throw new UserIssue('同一素材编号的内容有变化，请另存当前版本后手动打开')
    }
    copyAssets(
      (path, hash) => {
        const target = join(directory, path)
        if (!existsSync(target)) return true
        if (isSyncing && current.has(path)) return false
        return sha256(readFileSync(target)) !== hash
      },
      (path, data) => atomicFile.replace(join(directory, path), data),
    )
  }

  /**
   * 读取磁盘工程并建立后续同步所需的基线。
   * @example projectSync.open(path)
   */
  open(path: string) {
    const file = projectFile.readSnapshot(path)
    const book = readBook(file)
    this.cache({ snapshot: book, isSyncing: false })
    if (projectFile.getStamp(path) !== file.stamp) {
      throw new UserIssue('打开期间原文件有变化，请重试')
    }
    this.store.replace({
      project: book.project,
      base: { path, stamp: file.stamp, sha256: file.sha256 },
    })
  }

  // 先拦下已知冲突，避免白白读取大量素材并生成归档。
  /**
   * 在保存前检查目标文件是否已被外部更改。
   * @example projectSync.beforeSave(path)
   */
  beforeSave(path: string) {
    if (!sameFilePath(this.store.filePath, path)) return
    if (this.pending) {
      throw new ProjectFileChanged()
    }
    try {
      if (!this.sha256) {
        throw new ProjectFileChanged()
      }
      if (this.issue || projectFile.getStamp(path) !== this.stamp) {
        projectFile.verifyDisk(path, this.sha256)
      }
    } catch {
      const error = new ProjectFileChanged()
      this.stamp = undefined
      if (this.issue?.kind !== 'unavailable') {
        this.report('review', error.message)
      }
      throw error
    }
  }

  private write(path: string, source: ArchiveSource, backup?: string) {
    const isOriginal = sameFilePath(this.store.filePath, path)
    try {
      if (isOriginal && !this.sha256) {
        throw new ProjectFileChanged()
      }
      return projectFile.writeSnapshot({
        path,
        source,
        expected: isOriginal ? this.sha256 : undefined,
        backup,
      })
    } catch (error) {
      if (error instanceof ProjectFileChanged) {
        this.stamp = undefined
        this.report('review', error.message)
      }
      throw error
    }
  }

  /**
   * 在核对过的版本上写入工程并更新同步信息。
   * @example projectSync.save(path, source)
   */
  save(path: string, source: ArchiveSource) {
    const isSame = sameFilePath(this.store.filePath, path)
    const hash = this.write(path, source)
    // 外部助手可能仍基于几次编辑前保存的版本工作。
    if (isSame && this.base && this.sha256 && this.sha256 !== hash) {
      this.recent.set(this.sha256, this.base)
      if (this.recent.size > 4) {
        this.recent.delete(this.recent.keys().next().value!)
      }
    }
    this.store.filePath = path
    this.store.isDirty = false
    this.reset({
      base: { path, sha256: hash, stamp: projectFile.getStamp(path) },
      isHistoryPreserved: isSame,
    })
  }

  private adopt({
    file,
    book,
    path,
    isPublishEnabled,
  }: {
    file: Snapshot
    book: Book
    path: string
    isPublishEnabled: boolean
  }) {
    const { project } = book
    const live = this.store.project
    if (project.id !== live.id) {
      throw new UserIssue('磁盘文件属于另一部作品，未切换当前工程')
    }
    if (hasJobs(project)) {
      throw new UserIssue('新版包含未结束的任务，已暂停自动同步')
    }
    preserveSelection(project, live)
    // 两个编辑方可能碰巧使用相同版本号，仍需拒绝旧会话的请求。
    project.revision = Math.max(project.revision, live.revision + 1)
    this.cache({ snapshot: book, isSyncing: true })
    if (isPublishEnabled) {
      this.write(path, file, join(this.store.directory, 'previous-publication.chiyo.bak'))
    } else if (projectFile.getStamp(path) !== file.stamp) {
      throw new UserIssue('同步期间原文件有变化，等待重新读取')
    }
    const stamp = isPublishEnabled ? projectFile.getStamp(path) : file.stamp
    this.store.replace({ project, base: { path, sha256: file.sha256, stamp }, isSynced: true })
  }

  // 重新打包、切换画页或双方修改为相同内容时，无需打断作者。
  private reconcile(path: string, file: Snapshot, incoming: Project) {
    const s = this.store
    const diskContent = contentHash(incoming)
    if (diskContent === this.savedContent) {
      this.sha256 = file.sha256
      this.stamp = file.stamp
      this.issue = undefined
      s.persist()
      return true
    }
    if (diskContent !== contentHash(s.project)) return false
    this.reset({ base: { path, sha256: file.sha256, stamp: file.stamp } })
    s.isDirty = false
    s.persist()
    return true
  }

  /**
   * 载入磁盘上的外部变更，并报告是否完成更新。
   * @example projectSync.pull()
   */
  pull() {
    const s = this.store
    const path = s.filePath
    if (!path) {
      throw new UserIssue('还没有关联工程文件')
    }
    if (this.pending) {
      throw new UserIssue('请先在保存弹窗中处理待对比的版本')
    }
    if (this.paused()) {
      throw new UserIssue('请先结束编辑、草稿、任务或待审方案')
    }
    let stamp: string | undefined
    try {
      stamp = projectFile.getStamp(path)
      const file = projectFile.readSnapshot(path)
      if (file.sha256 === this.sha256) {
        this.stamp = file.stamp
        this.report()
        return false
      }
      const book = readBook(file)
      if (projectFile.getStamp(path) !== file.stamp) {
        throw new UserIssue('原文件仍在写入')
      }
      if (book.project.id !== s.project.id) {
        throw new UserIssue('磁盘文件属于另一部作品，未切换当前工程')
      }
      // 旧恢复记录可能没有基准归档。不能把当前磁盘摘要当作无关或已修改的恢复稿基准。
      if (this.reconcile(path, file, book.project)) return false
      if (s.isDirty) {
        this.stamp = file.stamp
        this.report('review', '磁盘和窗口都有改动。点保存对比修改，可以合并或选择其中一版。')
        throw new ProjectFileChanged()
      }
      this.adopt({ file, book, path, isPublishEnabled: false })
      return true
    } catch (error) {
      if (!(error instanceof ProjectFileChanged)) {
        this.stamp = stamp
        this.report(
          'unavailable',
          '无法同步原文件，已保留窗口内容。' + failureService.report('project.sync', error).message,
        )
      }
      throw error
    }
  }

  /**
   * 尝试发布暂存的工程版本，未发布时返回 false。
   * @example projectSync.publish(source)
   */
  publish(source: SyncSource) {
    const s = this.store
    const path = s.filePath
    const base =
      source.base_sha256 === this.sha256 ? this.base : this.recent.get(source.base_sha256)
    if (!path || !this.sha256 || !base) {
      throw new UserIssue('工程基准已变化，请重新核对当前文件', 'PROJECT_CHANGED')
    }
    if (this.paused() || this.pending) {
      throw new UserIssue('当前有草稿、任务或待对比版本，不能发布')
    }
    if (
      !isAbsolute(source.path) ||
      extname(source.path).toLowerCase() !== '.chiyo' ||
      sameFilePath(path, source.path)
    ) {
      throw new UserIssue('请指定独立的 .chiyo 暂存文件绝对路径')
    }
    const file = projectFile.readSnapshot(source.path)
    if (file.sha256 !== source.sha256) {
      throw new UserIssue('待发布文件已变化', 'PROJECT_CHANGED')
    }
    const book = readBook(file)
    if (s.isDirty || source.base_sha256 !== this.sha256) {
      if (book.project.id !== s.project.id || hasJobs(book.project)) {
        throw new UserIssue('暂存稿不属于当前作品或包含未完成任务')
      }
      projectFile.verifyDisk(path, this.sha256)
      projectFile.writeSnapshot({ path: this.incomingPath, source: file })
      this.pending = { sha256: file.sha256, base }
      this.issue = { kind: 'review', message: 'Agent 提交了新版本，点保存即可对比双方的修改。' }
      s.persist()
      return false
    }
    this.adopt({ file, book, path, isPublishEnabled: true })
    return true
  }

  private get incomingPath() {
    return join(this.store.directory, 'pending-publication.chiyo')
  }

  /**
   * 保存时让上层确认冲突处理方案，再根据选择继续。
   * @example await projectSync.saveWithReview(path, ask)
   */
  async saveWithReview(
    path: string,
    ask: (info: FileReview) => Promise<FileDecision>,
  ): Promise<boolean> {
    const s = this.store
    try {
      s.save(path)
      return true
    } catch (error) {
      if (!(error instanceof ProjectFileChanged) || !sameFilePath(s.filePath, path)) {
        throw error
      }
    }
    if (s.pendingDrafts || hasJobs(s.project) || s.proposals.some((p) => p.status === 'pending')) {
      throw new UserIssue('请先处理草稿、生成任务或待审方案，再对比保存')
    }
    const pending = this.pending
    const source = pending ? this.incomingPath : path
    let file: Snapshot
    let book: Book
    try {
      file = projectFile.readSnapshot(source)
      book = readBook(file)
    } catch {
      this.report('unavailable', '缺少完整的对比文件，请先另存本地稿。')
      throw new ProjectFileChanged()
    }
    if (pending && pending.sha256 !== file.sha256) {
      throw new UserIssue('待对比的暂存稿有变化，请核对文件')
    }
    const local = s.project
    const incoming = book.project
    if (local.id !== incoming.id || hasJobs(incoming)) {
      this.report('unavailable', '原文件属于其他作品或包含未完成的任务。窗口内容仍然保留。')
      throw new ProjectFileChanged()
    }
    if (!pending && this.reconcile(path, file, incoming)) {
      if (s.isDirty) {
        s.save(path)
      }
      return true
    }
    if (!pending && !s.isDirty) {
      this.adopt({ file, book, path, isPublishEnabled: false })
      return true
    }
    const expected = pending ? this.sha256 : file.sha256
    if (!expected) {
      throw new ProjectFileChanged()
    }
    if (pending) {
      projectFile.verifyDisk(path, expected)
    }
    const base = pending?.base ?? this.base
    const session = s.projectSession
    const revision = local.revision
    const preview = compareProjects({ base, local, incoming })
    const backupDirectory = join(s.directory, 'merge-backups')
    const choice = await ask({
      ticket: randomUUID(),
      name: local.name,
      source: pending ? 'agent' : 'disk',
      localPages: publicationPages(local).at(-1)?.end ?? 0,
      incomingPages: publicationPages(incoming).at(-1)?.end ?? 0,
      changes: preview.changes,
      blocked: preview.blocked,
      backupDirectory,
    })
    if (choice.action === 'cancel') return false
    if (
      s.projectSession !== session ||
      s.project.revision !== revision ||
      s.project !== local ||
      s.pendingDrafts ||
      this.pending !== pending
    ) {
      throw new UserIssue('对比期间窗口内容有变化，请重新保存并核对')
    }
    projectFile.verifyDisk(path, expected)
    let project: Project
    if (choice.action === 'merge') {
      const result = compareProjects({ base, local, incoming, picks: choice.picks })
      if (!result.project) {
        throw new UserIssue(result.blocked || '请为每处冲突选择要保留的修改')
      }
      project = result.project
    } else {
      project = structuredClone(choice.action === 'local' ? local : incoming)
      preserveSelection(project, local)
      project.revision = Math.max(local.revision, incoming.revision) + 1
    }
    // 在更改任一版本前，先把两份完整输入保存在工作目录之外。
    mkdirSync(backupDirectory, { recursive: true })
    projectFile.writeSnapshot({
      path: join(backupDirectory, '窗口版.chiyo'),
      source: projectArchiveSource(local, s.directory),
    })
    projectFile.writeSnapshot({ path: join(backupDirectory, '传入版.chiyo'), source: file })
    if (choice.action !== 'local') {
      this.cache({ snapshot: book, isSyncing: true })
    }
    let hash = file.sha256
    if (choice.action !== 'incoming' || pending) {
      const sourceFile =
        choice.action === 'incoming' ? file : projectArchiveSource(project, s.directory)
      hash = projectFile.writeSnapshot({ path, source: sourceFile, expected })
    } else {
      projectFile.verifyDisk(path, expected)
    }
    s.replace({
      project,
      base: { path, sha256: hash, stamp: projectFile.getStamp(path) },
      isSynced: true,
    })
    return true
  }
}
