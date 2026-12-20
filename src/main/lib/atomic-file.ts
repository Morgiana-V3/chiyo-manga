/** 在目标目录暂存完整文件，区分允许替换和仅允许新建的发布语义。 */
import { randomUUID } from 'node:crypto'
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  openSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { open, rename } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { failureService } from './failure'

type FileContents = string | Uint8Array
type WriteRequest = {
  path: string
  data: FileContents
  mode: 'replace' | 'create'
  backup?: string
}

const temporaryPath = (path: string) => join(dirname(path), '.chiyo-' + randomUUID() + '.tmp')

/**
 * 清理当前写入创建的临时文件，清理失败只记录诊断，保留首次失败信息。
 * @example atomicFile.discardTemporary(temporary)
 */
const discardTemporary = (path: string) => {
  try {
    unlinkSync(path)
  } catch (error) {
    // 发布成功时临时文件已被改名。不能让后续清理覆盖写入结果。
    if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      failureService.report('files.discardTemporary', error)
    }
  }
}

// 旧文件复制到临时位置后再替换备份，复制中断时上一份备份仍然可用。
const preserveCurrent = (path: string, backup: string) => {
  if (!existsSync(path)) return
  const temp = temporaryPath(backup)
  copyFileSync(path, temp, constants.COPYFILE_EXCL)
  try {
    renameSync(temp, backup)
  } catch (error) {
    discardTemporary(temp)
    throw error
  }
}

const publish = ({ path, data, mode, backup }: WriteRequest) => {
  const temporary = temporaryPath(path)
  const descriptor = openSync(temporary, 'wx', 0o600)
  let isPublished = false

  try {
    try {
      writeFileSync(descriptor, data)
      fsyncSync(descriptor)
    } finally {
      closeSync(descriptor)
    }

    if (mode === 'create') {
      // 硬链接一次完成目标占位与发布，检查存在再改名可能覆盖别的进程刚写的文件。
      linkSync(temporary, path)
    } else {
      if (backup) {
        preserveCurrent(path, backup)
      }
      renameSync(temporary, path)
    }
    isPublished = true
  } finally {
    if (mode === 'create' || !isPublished) {
      discardTemporary(temporary)
    }
  }
}

/**
 * 完整写入并同步后再替换目标，指定备份时先保留上一版本，失败时保留原文件。
 * @example atomicFile.replace(settingsPath, JSON.stringify(settings))
 */
const replace = (path: string, data: FileContents, options?: { backup: string }) =>
  publish({ path, data, mode: 'replace', backup: options?.backup })

/**
 * 以异步写入保存较大的文件，内容同步到磁盘后再替换目标。
 * @example await atomicFile.replaceAsync(destination, archive)
 */
const replaceAsync = async (path: string, data: FileContents) => {
  const temporary = temporaryPath(path)
  const handle = await open(temporary, 'wx', 0o600)
  try {
    try {
      await handle.writeFile(data)
      await handle.sync()
    } finally {
      await handle.close()
    }
    await rename(temporary, path)
  } catch (error) {
    discardTemporary(temporary)
    throw error
  }
}

/**
 * 独占创建新文件，目标已存在时保留其内容并抛出文件系统错误。
 * @example atomicFile.create(exportPath, png)
 */
const create = (path: string, data: FileContents) => publish({ path, data, mode: 'create' })

/**
 * 以同目录临时文件发布内容，分别支持替换已有文件和独占新建。
 * @example atomicFile.replace(settingsPath, JSON.stringify(settings))
 */
const atomicFile = { create, replace, replaceAsync, discardTemporary }

export { atomicFile }
