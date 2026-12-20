/** 维护最近打开的工程路径与显示信息，读取时区分可访问、缺失和不可用的文件。 */
import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'

import { fileLimits } from '@/main/config/limits'
import { UserIssue } from '@/shared/outcome'
import type { RecentProject } from '@/shared/model'
import { atomicFile } from '@/main/lib/atomic-file'
import { sameFilePath } from '@/main/module/project/archive/project-file'

const projectPath = (path: string) => {
  return isAbsolute(path) && extname(path).toLowerCase() === '.chiyo' && !path.includes('\0')
}
const entry = z.object({
  id: z.string().uuid(),
  path: z.string().refine(projectPath),
  name: z.string(),
  usedAt: z.number().int().nonnegative().max(8.64e15),
})
type Entry = z.infer<typeof entry>

const available = async (path: string) => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

// 最近工程记录独立保存在本机，避免其他作品路径进入工程归档或 MCP 工程状态。
export class RecentProjects {
  private readonly file: string
  private items: Entry[] = []
  /**
   * 建立本机最近工程记录，结合当前工程识别已打开的项目。
   * @example new RecentProjects(directory, current)
   */
  constructor(directory: string, current?: { path: string; name: string }) {
    this.file = join(directory, 'recent-projects.json')
    if (!existsSync(this.file)) {
      // 旧配置只迁入已有的一项记录。作者主动清空列表后，即使工作副本恢复也要保持为空。
      if (current) {
        this.record(current.path, current.name)
      }
      return
    }
    try {
      const saved: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      if (Array.isArray(saved)) {
        for (const value of saved) {
          const result = entry.safeParse(value)
          if (
            !result.success ||
            this.items.some(
              (i) => sameFilePath(i.path, result.data.path) || i.id === result.data.id,
            )
          ) {
            continue
          }
          this.items.push(result.data)
          if (this.items.length === fileLimits.recentProjects) {
            break
          }
        }
      }
    } catch {
      // 历史记录损坏时仍应允许恢复工作副本或打开工程。
    }
  }
  private replace(items: Entry[]) {
    atomicFile.replace(this.file, JSON.stringify(items))
    this.items = items
  }
  /**
   * 记录成功打开或保存的工程，同一路径只保留最近一次。
   * @example recentProjects.record(path, name)
   */
  record(path: string, name: string) {
    if (!projectPath(path)) return
    const previous = this.items.find((i) => sameFilePath(i.path, path))
    const item = {
      id: previous?.id ?? randomUUID(),
      path: resolve(path),
      name: name.trim() || basename(path),
      usedAt: Date.now(),
    }
    try {
      this.replace(
        [item, ...this.items.filter((i) => i !== previous)].slice(0, fileLimits.recentProjects),
      )
    } catch {
      // 打开和保存的结果不受可选历史记录写入失败的影响。
      return false
    }
    return true
  }
  /**
   * 列出最近工程以及当前打开和可访问状态。
   * @example await recentProjects.list(current)
   */
  async list(current: string | null): Promise<RecentProject[]> {
    return Promise.all(
      this.items.map(async (item) => ({
        ...item,
        current: sameFilePath(current, item.path),
        available: await available(item.path),
      })),
    )
  }
  /**
   * 根据记录标识取得可打开路径，已打开或失效的记录会给出提示。
   * @example await recentProjects.pathFor(id, current)
   */
  async pathFor(id: string, current: string | null) {
    const item = this.items.find((i) => i.id === id)
    if (!item) {
      throw new UserIssue('最近工程记录已变化，请刷新后重试', 'PROJECT_CHANGED')
    }
    if (sameFilePath(current, item.path)) {
      throw new UserIssue('该工程已经打开')
    }
    if (!(await available(item.path))) {
      throw new UserIssue('工程已移动或无法访问，请用“打开工程”重新选择文件')
    }
    return item.path
  }
  /**
   * 移除一条最近工程记录，保留磁盘上的工程文件。
   * @example recentProjects.remove(entry.id)
   */
  remove(id: string) {
    this.replace(this.items.filter((item) => item.id !== id))
  }
  /**
   * 清空最近工程记录，保留所有工程文件。
   * @example recentProjects.clear()
   */
  clear() {
    this.replace([])
  }
}
