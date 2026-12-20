/** 从工程归档中读取工程数据与素材，核对文件内容和引用关系。 */
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { UserIssue } from '@/shared/outcome'
import { projectSchema, validateProject, type Project } from '@/shared/model'

import { withProjectZip, writeProjectZip } from './project-zip'

export type ArchiveSource = {
  /**
   * 将已校验的工程写到指定路径。
   * @example source.writeTo(path)
   */
  writeTo(destination: string): string
}

const assets = (project: Project) => {
  return [
    ...project.assets.map(({ id, name, sha256 }) => ({
      path: 'assets/' + id + '.png',
      name,
      sha256,
    })),
    ...(project.fonts ?? []),
  ]
}

const digest = (data: Uint8Array) => {
  return createHash('sha256').update(data).digest('hex')
}

// 每次向新的临时文件写入一个素材，同时计算实际写入字节的摘要，避免额外缓存整册。
/**
 * 准备可写入的工程归档，写入时核对本机素材和工程记录。
 * @example projectArchiveSource(project, directory)
 */
export const projectArchiveSource = (project: Project, directory: string): ArchiveSource => {
  function* entries(): Generator<[string, Uint8Array]> {
    yield ['project.json', Buffer.from(JSON.stringify(project))]
    for (const item of assets(project)) {
      const bytes = readFileSync(join(directory, item.path))
      if (digest(bytes) !== item.sha256) {
        throw new UserIssue('本机素材与工程记录不符，已取消保存。')
      }
      yield [item.path, bytes]
    }
  }
  return { writeTo: (path) => writeProjectZip(path, entries()) }
}

/**
 * 读取并校验工程归档，恢复工程数据和内嵌资源。
 * @example readProjectArchive(path)
 */
export const readProjectArchive = (path: string) => {
  return withProjectZip(path, (read) => {
    const manifest = read('project.json')
    if (!manifest) {
      throw new UserIssue('不是有效的 Chiyo 工程')
    }
    const project = projectSchema.parse(JSON.parse(manifest.toString('utf8')))
    validateProject(project)
    const entries = assets(project)
    const load = (fetch: typeof read, item: (typeof entries)[number]) => {
      const data = fetch(item.path)
      if (!data || digest(data) !== item.sha256) {
        throw new UserIssue('素材或字体损坏或缺失：' + item.name)
      }
      return data
    }
    // 替换本机素材前必须校验完整输入，防止部分损坏的工程破坏可用副本。
    for (const item of entries) {
      load(read, item)
    }

    return {
      project,
      // 合并确认期间释放文件句柄。对话框关闭后再读素材时，需要重新核对实际字节。
      copyAssets(
        needs: (path: string, hash: string) => boolean,
        write: (path: string, bytes: Buffer) => void,
      ) {
        const needed = entries.filter((item) => needs(item.path, item.sha256))
        if (needed.length) {
          withProjectZip(path, (fetch) => {
            for (const item of needed) {
              write(item.path, load(fetch, item))
            }
          })
        }
      },
      // 独立工程导出脚本仍使用此入口，桌面应用通过 copyAssets 逐项复制。
      get files(): Record<string, Uint8Array> {
        return withProjectZip(path, (fetch) => {
          const files: Record<string, Uint8Array> = { 'project.json': manifest }
          for (const item of entries) {
            files[item.path] = load(fetch, item)
          }
          return files
        })
      },
    }
  })
}
