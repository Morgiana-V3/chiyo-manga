import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  copyFileSync,
  openSync,
  constants,
  readSync,
  renameSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { resolve } from 'node:path'
import type { ArchiveSource } from './project-archive'
import type { Project } from '../shared/model'

export function sameFilePath(a: string | null, b: string) {
  if (!a) return false
  return process.platform === 'win32'
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b)
}

export function sha256(data: string | Uint8Array) {
  return createHash('sha256').update(data).digest('hex')
}

// Navigation and undo both advance the revision. Compare the document at the save point.
export function contentHash(project: Project) {
  const content = { ...project, revision: 0, updatedAt: '', activePageId: '', selectedId: null }
  // The schema can reorder object properties when a saved project is read back.
  return sha256(
    JSON.stringify(content, (_name, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value
      return Object.fromEntries(
        Object.keys(value)
          .sort()
          .map((key) => [key, value[key]]),
      )
    }),
  )
}

// Poll the path, not the inode. Both Chiyo and external tools replace a finished ZIP by rename.
export function fileStamp(path: string) {
  const stat = statSync(path, { bigint: true, throwIfNoEntry: false })
  if (!stat) return 'missing'
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/')
}

export function readSnapshot(path: string) {
  const stamp = fileStamp(path)
  const fd = openSync(path, 'r')
  const hash = createHash('sha256')
  try {
    const block = Buffer.allocUnsafe(1024 * 1024)
    for (let n = readSync(fd, block); n > 0; n = readSync(fd, block)) {
      hash.update(block.subarray(0, n))
    }
  } finally {
    closeSync(fd)
  }
  if (stamp !== fileStamp(path)) throw new Error('工程正在写入，请稍后同步')
  const digest = hash.digest('hex')
  return {
    path,
    stamp,
    sha256: digest,
    writeTo(destination: string) {
      if (stamp !== fileStamp(path)) throw new ProjectFileChanged()
      copyFileSync(path, destination, constants.COPYFILE_EXCL)
      verifyDisk(destination, digest)
      return digest
    },
  }
}

export class ProjectFileChanged extends Error {
  constructor() {
    super('原文件有更新或无法核对。窗口内容仍在，未覆盖原件。请在千代里对比保存或另存为。')
  }
}

// Do not allocate another book-sized buffer while packaging a large project.
export function verifyDisk(path: string, expected: string) {
  try {
    const snapshot = readSnapshot(path)
    if (snapshot.sha256 !== expected) throw new ProjectFileChanged()
    return snapshot.stamp
  } catch {
    throw new ProjectFileChanged()
  }
}

// Check *after* staging the whole file. A change during ZIP creation must also stop this save.
export function writeSnapshot(
  path: string,
  source: ArchiveSource,
  expected?: string,
  backup?: string,
) {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    const digest = source.writeTo(temp)
    if (expected) {
      const stamp = verifyDisk(path, expected)
      if (backup) {
        const previous = backup + '.' + randomUUID() + '.tmp'
        try {
          copyFileSync(path, previous)
          verifyDisk(previous, expected)
          renameSync(previous, backup)
        } finally {
          removeTemporary(previous)
        }
      }
      if (stamp !== fileStamp(path)) throw new ProjectFileChanged()
    }
    renameSync(temp, path)
    return digest
  } finally {
    removeTemporary(temp)
  }
}

function removeTemporary(path: string) {
  try {
    unlinkSync(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
}
