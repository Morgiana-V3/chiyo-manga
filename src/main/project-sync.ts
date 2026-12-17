import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { extname, isAbsolute, join } from 'node:path'
import { allBoardItems, annotationOwners, isGenerationCard } from '../shared/board'
import { publicationPages, type HostState, type Project } from '../shared/model'
import type { FileDecision, FileReview } from '../shared/file-review'
import { readProjectArchive, projectArchiveSource, type ArchiveSource } from './project-archive'
import { compareProjects, preserveSelection } from './project-merge'
import {
  contentHash,
  fileStamp,
  ProjectFileChanged,
  readSnapshot,
  sameFilePath,
  sha256,
  verifyDisk,
  writeSnapshot,
} from './project-file'
import type { ProjectStore } from './project-store'

type Issue = NonNullable<HostState['fileIssue']>
type Snapshot = ReturnType<typeof readSnapshot>
type Book = ReturnType<typeof readProjectArchive>
function readBook(file: Snapshot) {
  const book = readProjectArchive(file.path)
  if (fileStamp(file.path) !== file.stamp) throw new Error('工程正在写入，请稍后同步')
  return book
}
type PendingPublication = { sha256: string; base: Project }
export type FileBase = { path: string; sha256: string; stamp: string }
export type SyncSource = { path: string; sha256: string; base_sha256: string }

function hasJobs(project: Project) {
  const waiting = ({ status }: { status?: string }) => status === 'running' || status === 'queued'
  return (
    project.generations.some(waiting) ||
    allBoardItems(project).some((card) => isGenerationCard(card) && waiting(card)) ||
    annotationOwners(project).some((page) => page.annotations?.some(waiting))
  )
}

export class ProjectSync {
  sha256?: string
  savedContent?: string
  issue?: Issue
  stamp?: string
  base?: Project
  pending?: PendingPublication
  private recent = new Map<string, Project>()
  private pendingStamp?: string

  constructor(private store: ProjectStore) {}

  restore(base: Project | undefined, pending: PendingPublication | undefined) {
    if (!this.store.filePath) return
    if (!this.store.dirty) this.base = structuredClone(this.store.project)
    else if (base && this.savedContent && contentHash(base) === this.savedContent) this.base = base
    if (pending && pending.base?.id === this.store.project.id) {
      this.pending = pending
      this.issue = { kind: 'review', message: 'Agent 提交了新版本，保存时可对比双方的修改。' }
    }
  }

  reset(base?: FileBase, keepHistory = false) {
    if (!keepHistory) this.recent.clear()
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
      s.busy ||
      s.editing ||
      s.pendingDrafts > 0 ||
      s.proposals.some((p) => p.status === 'pending') ||
      hasJobs(s.project)
    )
  }

  // Only stat the file while idle. Wait for two matching samples to ignore in-progress writes.
  poll() {
    const path = this.store.filePath
    if (!path || this.store.busy || this.store.editing || this.pending) return
    try {
      const stamp = fileStamp(path)
      if (stamp === this.stamp && (this.issue?.kind !== 'review' || this.store.dirty)) return
      if (stamp !== this.pendingStamp) {
        this.pendingStamp = stamp
        return
      }
      if (!this.paused()) this.pull()
    } catch {
      // pull reports a persistent problem once. Continue observing replacements of this path.
      if (!this.issue) this.report('unavailable', '无法核对原文件，已暂停同步。窗口内容仍然保留。')
    }
  }

  private cache({ project, copyAssets }: Book, syncing: boolean) {
    const directory = this.store.directory
    const names = (p: Project) => [
      ...p.assets.map((a) => ({ path: 'assets/' + a.id + '.png', sha256: a.sha256 })),
      ...(p.fonts ?? []),
    ]
    const current = new Map(names(this.store.project).map((item) => [item.path, item.sha256]))
    const entries = names(project)
    if (
      syncing &&
      entries.some((item) => current.has(item.path) && current.get(item.path) !== item.sha256)
    ) {
      throw new Error('同一素材编号的内容有变化，请另存当前版本后手动打开')
    }
    copyAssets(
      (path, hash) => {
        const target = join(directory, path)
        if (!existsSync(target)) return true
        if (syncing && current.has(path)) return false
        return sha256(readFileSync(target)) !== hash
      },
      (path, data) => writeFileSync(join(directory, path), data),
    )
  }

  open(path: string) {
    const file = readSnapshot(path)
    const book = readBook(file)
    this.cache(book, false)
    if (fileStamp(path) !== file.stamp) throw new Error('打开期间原文件有变化，请重试')
    this.store.replace(book.project, { path, stamp: file.stamp, sha256: file.sha256 })
  }

  // Fail early on a known conflict, before reading thousands of assets and building a ZIP.
  beforeSave(path: string) {
    if (!sameFilePath(this.store.filePath, path)) return
    if (this.pending) throw new ProjectFileChanged()
    try {
      if (!this.sha256) throw new ProjectFileChanged()
      if (this.issue || fileStamp(path) !== this.stamp) verifyDisk(path, this.sha256)
    } catch {
      const error = new ProjectFileChanged()
      this.stamp = undefined
      if (this.issue?.kind !== 'unavailable') this.report('review', error.message)
      throw error
    }
  }

  private write(path: string, source: ArchiveSource, backup?: string) {
    const original = sameFilePath(this.store.filePath, path)
    try {
      if (original && !this.sha256) throw new ProjectFileChanged()
      return writeSnapshot(path, source, original ? this.sha256 : undefined, backup)
    } catch (error) {
      if (error instanceof ProjectFileChanged) {
        this.stamp = undefined
        this.report('review', error.message)
      }
      throw error
    }
  }

  save(path: string, source: ArchiveSource) {
    const same = sameFilePath(this.store.filePath, path)
    const hash = this.write(path, source)
    // An agent may still be working from a version saved a few edits ago.
    if (same && this.base && this.sha256 && this.sha256 !== hash) {
      this.recent.set(this.sha256, this.base)
      if (this.recent.size > 4) this.recent.delete(this.recent.keys().next().value!)
    }
    this.store.filePath = path
    this.store.dirty = false
    this.reset({ path, sha256: hash, stamp: fileStamp(path) }, same)
  }

  private adopt(file: Snapshot, book: Book, path: string, publish: boolean) {
    const { project } = book
    const live = this.store.project
    if (project.id !== live.id) throw new Error('磁盘文件属于另一部作品，未切换当前工程')
    if (hasJobs(project)) throw new Error('新版包含未结束的任务，已暂停自动同步')
    preserveSelection(project, live)
    // Reject old IPC commands even when both writers used the same revision.
    project.revision = Math.max(project.revision, live.revision + 1)
    this.cache(book, true)
    if (publish) {
      this.write(path, file, join(this.store.directory, 'previous-publication.chiyo.bak'))
    } else if (fileStamp(path) !== file.stamp) {
      throw new Error('同步期间原文件有变化，等待重新读取')
    }
    const stamp = publish ? fileStamp(path) : file.stamp
    this.store.replace(project, { path, sha256: file.sha256, stamp }, true)
  }

  // Repackaging, switching pages or arriving at the same edit doesn't need a dialog.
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
    this.reset({ path, sha256: file.sha256, stamp: file.stamp })
    s.dirty = false
    s.persist()
    return true
  }

  pull() {
    const s = this.store
    const path = s.filePath
    if (!path) throw new Error('还没有关联工程文件')
    if (this.pending) throw new Error('请先在保存弹窗中处理待对比的版本')
    if (this.paused()) throw new Error('请先结束编辑、草稿、任务或待审方案')
    let stamp: string | undefined
    try {
      stamp = fileStamp(path)
      const file = readSnapshot(path)
      if (file.sha256 === this.sha256) {
        this.stamp = file.stamp
        this.report()
        return false
      }
      const book = readBook(file)
      if (fileStamp(path) !== file.stamp) throw new Error('原文件仍在写入')
      if (book.project.id !== s.project.id)
        throw new Error('磁盘文件属于另一部作品，未切换当前工程')
      // Older recovery records did not record the base archive. Never adopt the present
      // disk hash as the base of an unrelated or locally modified recovery.
      if (this.reconcile(path, file, book.project)) return false
      if (s.dirty) {
        this.stamp = file.stamp
        this.report('review', '磁盘和窗口都有改动。点保存对比修改，可以合并或选择其中一版。')
        throw new ProjectFileChanged()
      }
      this.adopt(file, book, path, false)
      return true
    } catch (error) {
      if (!(error instanceof ProjectFileChanged)) {
        this.stamp = stamp
        this.report(
          'unavailable',
          '无法同步原文件，已保留窗口内容。' +
            (error instanceof Error ? error.message : '请检查文件。'),
        )
      }
      throw error
    }
  }

  publish(source: SyncSource) {
    const s = this.store
    const path = s.filePath
    const base =
      source.base_sha256 === this.sha256 ? this.base : this.recent.get(source.base_sha256)
    if (!path || !this.sha256 || !base) throw new Error('工程基准已变化，请重新核对当前文件')
    if (this.paused() || this.pending) throw new Error('当前有草稿、任务或待对比版本，不能发布')
    if (
      !isAbsolute(source.path) ||
      extname(source.path).toLowerCase() !== '.chiyo' ||
      sameFilePath(path, source.path)
    )
      throw new Error('请指定独立的 .chiyo 暂存文件绝对路径')
    const file = readSnapshot(source.path)
    if (file.sha256 !== source.sha256) throw new Error('待发布文件已变化')
    const book = readBook(file)
    if (s.dirty || source.base_sha256 !== this.sha256) {
      if (book.project.id !== s.project.id || hasJobs(book.project))
        throw new Error('暂存稿不属于当前作品或包含未完成任务')
      verifyDisk(path, this.sha256)
      writeSnapshot(this.incomingPath, file)
      this.pending = { sha256: file.sha256, base }
      this.issue = { kind: 'review', message: 'Agent 提交了新版本，点保存即可对比双方的修改。' }
      s.persist()
      return false
    }
    this.adopt(file, book, path, true)
    return true
  }

  private get incomingPath() {
    return join(this.store.directory, 'pending-publication.chiyo')
  }

  async saveWithReview(
    path: string,
    ask: (info: FileReview) => Promise<FileDecision>,
  ): Promise<boolean> {
    const s = this.store
    try {
      s.save(path)
      return true
    } catch (error) {
      if (!(error instanceof ProjectFileChanged) || !sameFilePath(s.filePath, path)) throw error
    }
    if (s.pendingDrafts || hasJobs(s.project) || s.proposals.some((p) => p.status === 'pending'))
      throw new Error('请先处理草稿、生成任务或待审方案，再对比保存')
    const pending = this.pending
    const source = pending ? this.incomingPath : path
    let file: Snapshot
    let book: Book
    try {
      file = readSnapshot(source)
      book = readBook(file)
    } catch {
      this.report('unavailable', '缺少完整的对比文件，请先另存本地稿。')
      throw new ProjectFileChanged()
    }
    if (pending && pending.sha256 !== file.sha256)
      throw new Error('待对比的暂存稿有变化，请核对文件')
    const local = s.project
    const incoming = book.project
    if (local.id !== incoming.id || hasJobs(incoming)) {
      this.report('unavailable', '原文件属于其他作品或包含未完成的任务。窗口内容仍然保留。')
      throw new ProjectFileChanged()
    }
    if (!pending && this.reconcile(path, file, incoming)) {
      if (s.dirty) s.save(path)
      return true
    }
    if (!pending && !s.dirty) {
      this.adopt(file, book, path, false)
      return true
    }
    const expected = pending ? this.sha256 : file.sha256
    if (!expected) throw new ProjectFileChanged()
    if (pending) verifyDisk(path, expected)
    const base = pending?.base ?? this.base
    const session = s.projectSession
    const revision = local.revision
    const preview = compareProjects(base, local, incoming)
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
    )
      throw new Error('对比期间窗口内容有变化，请重新保存并核对')
    verifyDisk(path, expected)
    let project: Project
    if (choice.action === 'merge') {
      const result = compareProjects(base, local, incoming, choice.picks)
      if (!result.project) throw new Error(result.blocked || '请为每处冲突选择要保留的修改')
      project = result.project
    } else {
      project = structuredClone(choice.action === 'local' ? local : incoming)
      preserveSelection(project, local)
      project.revision = Math.max(local.revision, incoming.revision) + 1
    }
    // Keep the two complete inputs outside the work folder before touching either one.
    mkdirSync(backupDirectory, { recursive: true })
    writeSnapshot(join(backupDirectory, '窗口版.chiyo'), projectArchiveSource(local, s.directory))
    writeSnapshot(join(backupDirectory, '传入版.chiyo'), file)
    if (choice.action !== 'local') this.cache(book, true)
    let hash = file.sha256
    if (choice.action !== 'incoming' || pending) {
      const sourceFile =
        choice.action === 'incoming' ? file : projectArchiveSource(project, s.directory)
      hash = writeSnapshot(path, sourceFile, expected)
    } else verifyDisk(path, expected)
    s.replace(project, { path, sha256: hash, stamp: fileStamp(path) }, true)
    return true
  }
}
