import { contextBridge, ipcRenderer } from 'electron'
import type { ChiyoApi, HostState } from '../shared/model'

const api: ChiyoApi = {
  importStudioDraft: () => ipcRenderer.invoke('studio:import-draft'),
  studioKey: (value) => ipcRenderer.invoke('studio:key', value),
  studioEdit: (request, revision, mode) =>
    ipcRenderer.invoke('studio:edit', request, revision, mode),
  setEditing: (editing) => ipcRenderer.send('editing:set', editing),
  state: () => ipcRenderer.invoke('state:get'),
  execute: (request) => ipcRenderer.invoke('action:execute', request),
  file: (command) => ipcRenderer.invoke('project:file', command),
  foreground: (recipe, revision, save) =>
    ipcRenderer.invoke('assets:foreground', recipe, revision, save),
  importAssets: (kind, familyId, role) => ipcRenderer.invoke('assets:import', kind, familyId, role),
  exportMask: (layerId, regionId) => ipcRenderer.invoke('region:export', layerId, regionId),
  exportPng: (dataUrl) => ipcRenderer.invoke('page:export', dataUrl),
  captureComposition: (pageId, revision, panelId, view, sample) =>
    ipcRenderer.invoke('composition:capture', pageId, revision, panelId, view, sample),
  choosePressBook: (id, rev) => ipcRenderer.invoke('press:choose', id, rev),
  exportPressPdf: (id, rev, ticket, options) =>
    ipcRenderer.invoke('press:export', id, rev, ticket, options),
  exportReprint: (id, revision) => ipcRenderer.invoke('book:reprint', id, revision),
  exportBook: () => ipcRenderer.invoke('book:export'),
  exportGrayEdition: (projectId, revision, pageId, fromBook) =>
    ipcRenderer.invoke('book:export', { projectId, revision, pageId, fromBook }),
  proposal: (id, adopt) => ipcRenderer.invoke('proposal:adopt', id, adopt),
  setPreciseToken: (token) => ipcRenderer.invoke('provider:precise-token', token),
  preciseReady: () => ipcRenderer.invoke('provider:precise-ready'),
  providerStatus: () => ipcRenderer.invoke('provider:status'),
  generate: (input, revision, operationId) =>
    ipcRenderer.invoke('generation:run', input, revision, operationId),
  recoverGeneration: (id) => ipcRenderer.invoke('generation:recover', id),
  onState(listener) {
    const handler = (_event: Electron.IpcRendererEvent, state: HostState) => listener(state)
    ipcRenderer.on('state:changed', handler)
    return () => ipcRenderer.removeListener('state:changed', handler)
  },
}
contextBridge.exposeInMainWorld('chiyo', api)
