/** 按工程保管尚未应用的剧本和台词草稿，恢复时核对来源与目标版本。 */
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

import { atomicFile } from '@/main/lib/atomic-file'
import { failureService } from '@/main/lib/failure'
import { textDraftSchema, type TextDrafts } from '@/shared/model'

// 只有当前文档占用本机恢复槽。草稿独立于工程、撤销记录、MCP 快照和导出文件。
export class TextDraftRecovery {
  private readonly path: string
  private readonly legacyTemporary: string
  /**
   * 建立独立的文字草稿恢复存储。
   * @example new TextDraftRecovery(directory)
   */
  constructor(directory: string) {
    this.path = join(directory, 'recovery-text.json')
    this.legacyTemporary = this.path + '.tmp'
  }
  /**
   * 读取属于指定工程的文字草稿，没有匹配记录时返回 undefined。
   * @example textDraftRecovery.read(projectId)
   */
  read(projectId: string): TextDrafts | undefined {
    for (const file of [this.path, this.legacyTemporary]) {
      if (!existsSync(file)) {
        continue
      }
      try {
        const drafts = textDraftSchema.parse(JSON.parse(readFileSync(file, 'utf8')))
        if (drafts.projectId === projectId) return drafts
      } catch (error) {
        // 旧版本中断时可能只留下固定名称的临时副本。继续寻找该文件，保留损坏的记录以便核对。
        failureService.report('drafts.read', error)
      }
    }
  }
  /**
   * 校验并保存当前工程的文字编辑草稿。
   * @example textDraftRecovery.write(projectId, input)
   */
  write(projectId: string, input: unknown) {
    const drafts = textDraftSchema.parse(input)
    if (drafts.projectId !== projectId) return
    if (!drafts.scripts.length && !drafts.lettering.length) return this.clear()
    atomicFile.replace(this.path, JSON.stringify(drafts))
  }
  /**
   * 移除文字草稿恢复记录。
   * @example textDraftRecovery.clear()
   */
  clear() {
    for (const path of [this.path, this.legacyTemporary]) {
      if (existsSync(path)) {
        unlinkSync(path)
      }
    }
  }
}
