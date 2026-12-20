/** 在隔离窗口和主进程之间转换参数、解包业务结果并管理订阅。 */
import type { ChiyoApi, HostState } from '@/shared/model'
import { outcome, type Outcome } from '@/shared/outcome'

type DesktopTransport = {
  /** 只允许通过桌面端注册的请求和通知通道通信。 */
  ipcRenderer: Pick<Electron.IpcRenderer, 'invoke' | 'send'> &
    Pick<NodeJS.EventEmitter, 'on' | 'removeListener'>
  /** 由 Electron 解析用户拖入的实际文件。 */
  webUtils: Pick<Electron.WebUtils, 'getPathForFile'>
}

/**
 * 创建窗口可访问的受限接口，兼容已有调用，仅向前台转交公开的失败说明。
 * @example const api = createDesktopApi({ ipcRenderer, webUtils })
 */
const createDesktopApi = ({ ipcRenderer, webUtils }: DesktopTransport): ChiyoApi => {
  const invoke = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
    let result: Outcome<T>
    try {
      result = await ipcRenderer.invoke(channel, ...args)
    } catch {
      throw outcome.failure('SERVICE_UNAVAILABLE', '与千代的连接中断，请核对操作状态。')
    }
    if (result?.success !== true) {
      // 跨上下文传递普通数据，避免自定义异常的业务码被桥接层丢弃。
      throw outcome.fromIssue(result, '未能识别操作结果，请核对当前工程。')
    }
    return result.data
  }

  return {
    boardRunGptImage: (id) => invoke('board:run-gpt-image', id),
    repairPreview: (request) => invoke('ink:repair-preview', request),
    repairApply: (id) => invoke('ink:repair-apply', id),
    repairCancel: (id) => invoke('ink:repair-cancel', id),
    boardCancelGptImage: (id) => invoke('board:cancel-gpt-image', id),
    boardRunNaiV5: (id) => invoke('board:run-nai-v5', id),
    boardCancelNaiV5: (id) => invoke('board:cancel-nai-v5', id),
    fillBoardImage: (itemId, boardId, file) =>
      invoke('board:fill-image', itemId, boardId, file && webUtils.getPathForFile(file)),
    importBoardImage: (x, y, boardId) => invoke('board:import-image', x, y, boardId),
    importBoardTechnique: (...args) => {
      const [input] = args
      if (typeof input === 'string') return invoke('board:import-technique', ...args)
      return invoke(
        'board:import-technique',
        input.projectId,
        input.techniqueId,
        input.x,
        input.y,
        input.boardId,
      )
    },
    importBoardFiles: (...args) => {
      const [input] = args
      const { files, x, y, boardId } = Array.isArray(input)
        ? { files: input, x: args[1], y: args[2], boardId: args[3] }
        : input
      const paths = files.map((file) => webUtils.getPathForFile(file)).filter(Boolean)
      return invoke('board:import-files', paths, x, y, boardId)
    },
    pruneUnusedAssets: () => invoke('assets:prune-unused'),
    aiSettingsSecrets: () => invoke('ai-settings:secrets'),
    aiSettingsModels: (input) => invoke('ai-settings:models', input),
    aiSettingsTest: (input) => invoke('ai-settings:test', input),
    aiSettingsGet: () => invoke('ai-settings:get'),
    aiSettingsSave: (patch) => invoke('ai-settings:save', patch),
    async workspaceAgentSend(request, onReply) {
      const receive = (_event: Electron.IpcRendererEvent, id: string, delta: string | null) => {
        if (id === request.requestId) {
          onReply?.(delta)
        }
      }
      ipcRenderer.on('workspace-agent:reply', receive)
      try {
        return await invoke('workspace-agent:send', request)
      } finally {
        ipcRenderer.removeListener('workspace-agent:reply', receive)
      }
    },
    workspaceAgentCancel: (id) => invoke('workspace-agent:cancel', id),
    workspaceSkillsList: () => invoke('workspace-skills:list'),
    workspaceSkillsSave: (input) => invoke('workspace-skills:save', input),
    workspaceSkillsDelete: (id) => invoke('workspace-skills:delete', id),
    workspaceSkillsImport: () => invoke('workspace-skills:import'),
    importFont: (pageId, layerId, revision) => invoke('fonts:import', pageId, layerId, revision),
    importDraftPage: () => invoke('page:import-draft'),
    annotationEnqueue: (pageId, ids) => invoke('annotation:enqueue', pageId, ids),
    annotationCancel: (id, pageId) => invoke('annotation:cancel', id, pageId),
    annotationExportPack: (pageId, id) => invoke('annotation:export-pack', pageId, id),
    annotationImportResult: (pageId, id) => invoke('annotation:import-result', pageId, id),
    exportPanelPng: (dataUrl, defaultName) => invoke('panel:export-png', dataUrl, defaultName),
    setEditing: (input) =>
      ipcRenderer.send('editing:set', typeof input === 'boolean' ? input : input.isEditing),
    setDraftsPending: (id, session, count) =>
      ipcRenderer.send('drafts:pending', id, session, count),
    cacheDrafts: (session, drafts) => invoke('drafts:cache', session, drafts),
    mcpHealth: () => invoke('mcp:health'),
    state: () => invoke('state:get'),
    execute: (request) => invoke('action:execute', request),
    file: (command, recentId) => invoke('project:file', command, recentId),
    recentProjects: (action) => invoke('project:recent', action),
    decideFile: (ticket, choice) => ipcRenderer.send('project:review-choice', ticket, choice),
    measureFigure: (assetId) => invoke('assets:measure-figure', assetId),
    extractForeground: (...args) => {
      const [input] = args
      const { recipe, revision, pageId, layerId, isPartial } =
        'recipe' in input
          ? input
          : {
              recipe: input,
              revision: args[1],
              pageId: args[2],
              layerId: args[3],
              isPartial: args[4],
            }
      return invoke('assets:foreground', recipe, revision, true, {
        pageId,
        layerId,
        partial: isPartial,
      })
    },
    foreground: (...args) => {
      const [input] = args
      if (!('recipe' in input)) return invoke('assets:foreground', ...args)
      return invoke('assets:foreground', input.recipe, input.revision, input.isSaving)
    },
    importAssets: (...args) => {
      const [input] = args
      if (typeof input === 'string') return invoke('assets:import', ...args)
      return invoke('assets:import', input.kind, input.familyId, input.role, input.originBoardId)
    },
    exportMask: (layerId, regionId) => invoke('region:export', layerId, regionId),
    exportPng: (dataUrl) => invoke('page:export', dataUrl),
    captureComposition: (...args) => {
      const [input] = args
      if (typeof input === 'string') return invoke('composition:capture', ...args)
      return invoke(
        'composition:capture',
        input.pageId,
        input.revision,
        input.panelId,
        input.view,
        input.sample,
      )
    },
    choosePressBook: (id, rev) => invoke('press:choose', id, rev),
    exportPressPdf: (...args) => {
      const [input] = args
      if (typeof input === 'string') return invoke('press:export', ...args)
      return invoke('press:export', input.projectId, input.revision, input.ticket, input.options)
    },
    exportReprint: (id, revision) => invoke('book:reprint', id, revision),
    previewPsd: () => invoke('psd:preview'),
    importPsd: (ticket, mode) => invoke('psd:import', ticket, mode),
    exportBook: () => invoke('book:export'),
    exportManuscript: (id, revision, settings) =>
      invoke('book:export-direct', id, revision, settings),
    exportGrayEdition: (...args) => {
      const [input] = args
      const { projectId, revision, pageId, isFromBook } =
        typeof input === 'string'
          ? { projectId: input, revision: args[1], pageId: args[2], isFromBook: args[3] }
          : input
      return invoke('book:export', { projectId, revision, pageId, fromBook: isFromBook })
    },
    proposal: (...args) => {
      const [input] = args
      if (typeof input === 'string') return invoke('proposal:adopt', ...args)
      return invoke('proposal:adopt', input.id, input.isAdoptionRequested)
    },
    onState(listener) {
      const handler = (_event: Electron.IpcRendererEvent, state: HostState) => listener(state)
      ipcRenderer.on('state:changed', handler)
      return () => ipcRenderer.removeListener('state:changed', handler)
    },
  }
}

export { createDesktopApi }
