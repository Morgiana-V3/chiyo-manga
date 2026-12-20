/** 读取磁盘快照、核对工程版本并原子替换目标，检测到外部修改时停止覆盖。 */
import { createHash, randomUUID } from 'node:crypto'
import {
  closeSync,
  copyFileSync,
  openSync,
  constants,
  readSync,
  renameSync,
  statSync,
} from 'node:fs'
import { resolve } from 'node:path'

import { atomicFile } from '@/main/lib/atomic-file'
import { UserIssue } from '@/shared/outcome'
import type { Project } from '@/shared/model'

import type { ArchiveSource } from './project-archive'

/**
 * 按当前系统的路径规则判断两条路径是否一致。
 * @example sameFilePath(a, b)
 */
export const sameFilePath = (a: string | null, b: string) => {
  if (!a) return false
  return process.platform === 'win32'
    ? resolve(a).toLowerCase() === resolve(b).toLowerCase()
    : resolve(a) === resolve(b)
}

/**
 * 为文件内容计算 SHA-256 摘要，用于核对内容是否发生改变。
 * @example sha256(data)
 */
export const sha256 = (data: string | Uint8Array) => {
  return createHash('sha256').update(data).digest('hex')
}

// 切换页面和撤销都会推进版本号。判断是否已保存时应比较保存点的文档内容。
/**
 * 计算工程内容摘要，供磁盘同步判断版本变化。
 * @example contentHash(project)
 */
export const contentHash = (project: Project) => {
  const content = { ...project, revision: 0, updatedAt: '', activePageId: '', selectedId: null }
  // 重新读取工程时，结构校验可能重排对象属性。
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

// 千代和外部工具都可能通过重命名替换完整归档，需要持续观察原路径。
/**
 * 读取磁盘文件标记，文件不存在时返回 missing。
 * @example const stamp = projectFile.getStamp(path)
 */
const fileStamp = (path: string) => {
  const stat = statSync(path, { bigint: true, throwIfNoEntry: false })
  if (!stat) return 'missing'
  return [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/')
}

/**
 * 读取工程文件及其版本信息，供后续保存时比对。
 * @example projectFile.readSnapshot(path)
 */
const readSnapshot = (path: string) => {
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
  if (stamp !== fileStamp(path)) {
    throw new UserIssue('工程正在写入，请稍后同步', 'WORKSPACE_BUSY')
  }
  const digest = hash.digest('hex')
  return {
    path,
    stamp,
    sha256: digest,
    writeTo(destination: string) {
      if (stamp !== fileStamp(path)) {
        throw new ProjectFileChanged()
      }
      copyFileSync(path, destination, constants.COPYFILE_EXCL)
      verifyDisk(destination, digest)
      return digest
    },
  }
}

export class ProjectFileChanged extends UserIssue {
  /**
   * 表示磁盘版本已变化，需要重新读取或由用户决定如何合并。
   * @example new ProjectFileChanged()
   */
  constructor() {
    super(
      '原文件有更新或无法核对。窗口内容仍在，未覆盖原件。请在千代里对比保存或另存为。',
      'FILE_CONFLICT',
    )
  }
}

// 打包大型工程时避免再分配一份与整本书等大的缓冲区。
/**
 * 核对磁盘版本，不符合预期时抛出 ProjectFileChanged。
 * @example projectFile.verifyDisk(path, expected)
 */
const verifyDisk = (path: string, expected: string) => {
  try {
    const snapshot = readSnapshot(path)
    if (snapshot.sha256 !== expected) {
      throw new ProjectFileChanged()
    }
    return snapshot.stamp
  } catch {
    throw new ProjectFileChanged()
  }
}

// 完整归档写入临时文件后再核对磁盘，打包期间发生的外部修改也必须阻止覆盖。
/**
 * 核对版本后写入工程快照，按选项备份并返回新摘要。
 * @example projectFile.writeSnapshot({ path, source, expected, backup })
 */
const writeSnapshot = ({
  path,
  source,
  expected,
  backup,
}: {
  path: string
  source: ArchiveSource
  expected?: string
  backup?: string
}) => {
  const temp = path + '.' + randomUUID() + '.tmp'
  try {
    const digest = source.writeTo(temp)
    if (expected) {
      const stamp = verifyDisk(path, expected)
      if (backup) {
        const previous = backup + '.' + randomUUID() + '.tmp'
        copyFileSync(path, previous, constants.COPYFILE_EXCL)
        try {
          verifyDisk(previous, expected)
          renameSync(previous, backup)
        } finally {
          atomicFile.discardTemporary(previous)
        }
      }
      if (stamp !== fileStamp(path)) {
        throw new ProjectFileChanged()
      }
    }
    renameSync(temp, path)
    return digest
  } finally {
    atomicFile.discardTemporary(temp)
  }
}

/**
 * 读取带版本的工程快照，在写入前检查磁盘变化。
 * @example projectFile.readSnapshot(path)
 */
const projectFile = { getStamp: fileStamp, readSnapshot, verifyDisk, writeSnapshot }

export { projectFile }
