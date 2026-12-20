/** 向工作台提供本机模型配置、AI 对话和技能管理。密钥只允许设置窗口的主框架读取。 */

import { dialog } from 'electron'
import { basename } from 'node:path'
import { open } from 'node:fs/promises'
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import {
  parseImportedSkillDocument,
  workspaceSkillFileLimit,
} from '@/shared/agent/workspace-skills'
import { testAiConnection, aiSettingsService } from '@/main/module/settings'
import type { DesktopContext } from '@/main/module/project'

import { WorkspaceAgent } from './workspace-agent'
import { skillService } from './workspace-skills'

const uuid = z.string().uuid()

/**
 * 注册画布助理对话、技能和配置相关的桌面命令。
 * @example registerWorkspaceDialog(desktop)
 */
const registerWorkspaceDialog = ({
  registerRequest,
  window,
  store,
  referenceDirectory,
  renderPage,
}: DesktopContext) => {
  const { directory } = store
  registerRequest('ai-settings:secrets', (event) => {
    if (event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame) {
      throw new UserIssue('仅本机设置窗口可读取密钥')
    }
    return aiSettingsService.getLocalSecrets(directory)
  })
  registerRequest('ai-settings:models', (_event, input) => testAiConnection(directory, input))
  registerRequest('ai-settings:test', (_event, input) => testAiConnection(directory, input))
  registerRequest('ai-settings:get', () =>
    aiSettingsService.getPublicSettings(aiSettingsService.load(directory)),
  )
  registerRequest('ai-settings:save', (_event, patch) =>
    aiSettingsService.getPublicSettings(aiSettingsService.save(directory, patch)),
  )
  const workspaceAgent = new WorkspaceAgent(store, {
    referenceDirectory,
    renderPage: (pageId) => renderPage({ pageId }),
  })
  registerRequest('workspace-agent:send', ({ sender }, request) =>
    workspaceAgent.send(request, (delta) => {
      if (!sender.isDestroyed()) {
        sender.send('workspace-agent:reply', request.requestId, delta)
      }
    }),
  )
  registerRequest('workspace-agent:cancel', (_event, id) => workspaceAgent.cancel(uuid.parse(id)))
  registerRequest('workspace-skills:list', () => skillService.getSkills(directory))
  registerRequest('workspace-skills:save', (_event, input) =>
    skillService.saveSkill(directory, input),
  )
  registerRequest('workspace-skills:delete', (_event, id) =>
    skillService.deleteSkill(directory, id),
  )
  registerRequest('workspace-skills:import', async () => {
    const result = await dialog.showOpenDialog(window, {
      title: '导入技能',
      properties: ['openFile'],
      filters: [{ name: '技能文档', extensions: ['md', 'txt'] }],
    })
    const filename = result.filePaths[0]
    if (result.canceled || !filename) {
      return { skills: skillService.getSkills(directory) }
    }
    if (!/\.(md|txt)$/i.test(filename)) {
      throw new UserIssue('请选择 Markdown 或 TXT 格式的技能文件', 'INVALID_INPUT')
    }
    const file = await open(filename, 'r')
    try {
      const stats = await file.stat()
      if (!stats.isFile() || stats.size > workspaceSkillFileLimit) {
        throw new UserIssue('技能文件大小不能超过 256 KB')
      }
      const bytes = Buffer.alloc(workspaceSkillFileLimit + 1)
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead) {
          break
        }
        offset += bytesRead
      }
      if (offset > workspaceSkillFileLimit) {
        throw new UserIssue('技能文件大小不能超过 256 KB')
      }
      const input = parseImportedSkillDocument(
        basename(filename),
        bytes.toString('utf8', 0, offset),
      )
      const skill = skillService.saveSkill(directory, input)
      return { skills: skillService.getSkills(directory), importedId: skill.id }
    } finally {
      await file.close()
    }
  })
  window.webContents.on('did-start-loading', () => workspaceAgent.cancelAll())
  window.once('closed', () => workspaceAgent.cancelAll())
}
export { registerWorkspaceDialog }
