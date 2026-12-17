import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { ChiyoApi, HostState } from '../shared/model'

const api: ChiyoApi = {
  boardRunGptImage: (id) => ipcRenderer.invoke('board:run-gpt-image', id),
  repairPreview: (request) => ipcRenderer.invoke('ink:repair-preview', request),
  repairApply: (id) => ipcRenderer.invoke('ink:repair-apply', id),
  repairCancel: (id) => ipcRenderer.invoke('ink:repair-cancel', id),
  boardCancelGptImage: (id) => ipcRenderer.invoke('board:cancel-gpt-image', id),
  boardRunNaiV5: (id) => ipcRenderer.invoke('board:run-nai-v5', id),
  boardCancelNaiV5: (id) => ipcRenderer.invoke('board:cancel-nai-v5', id),
  fillBoardImage: (itemId, boardId, file) =>
    ipcRenderer.invoke('board:fill-image', itemId, boardId, file && webUtils.getPathForFile(file)),
  importBoardImage: (x, y, boardId) => ipcRenderer.invoke('board:import-image', x, y, boardId),
  importBoardTechnique: (projectId, techniqueId, x, y, boardId) =>
    ipcRenderer.invoke('board:import-technique', projectId, techniqueId, x, y, boardId),
  importBoardFiles: (files, x, y, boardId) =>
    ipcRenderer.invoke(
      'board:import-files',
      files.map((file) => webUtils.getPathForFile(file)).filter(Boolean),
      x,
      y,
      boardId,
    ),
  pruneUnusedAssets: () => ipcRenderer.invoke('assets:prune-unused'),
  aiSettingsSecrets: () => ipcRenderer.invoke('ai-settings:secrets'),
  aiSettingsModels: (input) => ipcRenderer.invoke('ai-settings:models', input),
  aiSettingsTest: (input) => ipcRenderer.invoke('ai-settings:test', input),
  aiSettingsGet: () => ipcRenderer.invoke('ai-settings:get'),
  aiSettingsSave: (patch) => ipcRenderer.invoke('ai-settings:save', patch),
  async workspaceAgentSend(request, onReply) {
    const receive = (_event: Electron.IpcRendererEvent, id: string, delta: string | null) => {
      if (id === request.requestId) onReply?.(delta)
    }
    ipcRenderer.on('workspace-agent:reply', receive)
    try {
      return await ipcRenderer.invoke('workspace-agent:send', request)
    } finally {
      ipcRenderer.removeListener('workspace-agent:reply', receive)
    }
  },
  workspaceAgentCancel: (id) => ipcRenderer.invoke('workspace-agent:cancel', id),
  workspaceSkillsList: () => ipcRenderer.invoke('workspace-skills:list'),
  workspaceSkillsSave: (input) => ipcRenderer.invoke('workspace-skills:save', input),
  workspaceSkillsDelete: (id) => ipcRenderer.invoke('workspace-skills:delete', id),
  workspaceSkillsImport: () => ipcRenderer.invoke('workspace-skills:import'),
  importFont: (pageId, layerId, revision) =>
    ipcRenderer.invoke('fonts:import', pageId, layerId, revision),
  importDraftPage: () => ipcRenderer.invoke('page:import-draft'),
  annotationEnqueue: (pageId, ids) => ipcRenderer.invoke('annotation:enqueue', pageId, ids),
  annotationCancel: (id, pageId) => ipcRenderer.invoke('annotation:cancel', id, pageId),
  annotationExportPack: (pageId, id) => ipcRenderer.invoke('annotation:export-pack', pageId, id),
  annotationImportResult: (pageId, id) =>
    ipcRenderer.invoke('annotation:import-result', pageId, id),
  exportPanelPng: (dataUrl, defaultName) =>
    ipcRenderer.invoke('panel:export-png', dataUrl, defaultName),
  setEditing: (editing) => ipcRenderer.send('editing:set', editing),
  setDraftsPending: (id, session, count) => ipcRenderer.send('drafts:pending', id, session, count),
  cacheDrafts: (session, drafts) => ipcRenderer.invoke('drafts:cache', session, drafts),
  state: () => ipcRenderer.invoke('state:get'),
  execute: (request) => ipcRenderer.invoke('action:execute', request),
  file: (command) => ipcRenderer.invoke('project:file', command),
  decideFile: (ticket, choice) => ipcRenderer.send('project:review-choice', ticket, choice),
  measureFigure: (assetId) => ipcRenderer.invoke('assets:measure-figure', assetId),
  extractForeground: (recipe, revision, pageId, layerId, partial) =>
    ipcRenderer.invoke('assets:foreground', recipe, revision, true, { pageId, layerId, partial }),
  foreground: (recipe, revision, save) =>
    ipcRenderer.invoke('assets:foreground', recipe, revision, save),
  importAssets: (kind, familyId, role, originBoardId) =>
    ipcRenderer.invoke('assets:import', kind, familyId, role, originBoardId),
  exportMask: (layerId, regionId) => ipcRenderer.invoke('region:export', layerId, regionId),
  exportPng: (dataUrl) => ipcRenderer.invoke('page:export', dataUrl),
  captureComposition: (pageId, revision, panelId, view, sample) =>
    ipcRenderer.invoke('composition:capture', pageId, revision, panelId, view, sample),
  choosePressBook: (id, rev) => ipcRenderer.invoke('press:choose', id, rev),
  exportPressPdf: (id, rev, ticket, options) =>
    ipcRenderer.invoke('press:export', id, rev, ticket, options),
  exportReprint: (id, revision) => ipcRenderer.invoke('book:reprint', id, revision),
  previewPsd: () => ipcRenderer.invoke('psd:preview'),
  importPsd: (ticket, mode) => ipcRenderer.invoke('psd:import', ticket, mode),
  exportBook: () => ipcRenderer.invoke('book:export'),
  exportManuscript: (id, revision, settings) =>
    ipcRenderer.invoke('book:export-direct', id, revision, settings),
  exportGrayEdition: (projectId, revision, pageId, fromBook) =>
    ipcRenderer.invoke('book:export', { projectId, revision, pageId, fromBook }),
  proposal: (id, adopt) => ipcRenderer.invoke('proposal:adopt', id, adopt),
  onState(listener) {
    const handler = (_event: Electron.IpcRendererEvent, state: HostState) => listener(state)
    ipcRenderer.on('state:changed', handler)
    return () => ipcRenderer.removeListener('state:changed', handler)
  },
}
contextBridge.exposeInMainWorld('chiyo', api)
