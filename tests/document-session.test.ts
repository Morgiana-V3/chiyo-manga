import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTick } from 'vue'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import {
  workspaceService,
  activeTabId,
  readerBookmark,
  isReaderOpen,
  pinnedReference,
  compositionLocation,
} from '@/renderer/src/store/workspace'
import { createProject, makeLayer, type CommandRequest, type HostState } from '@/shared/model'
import { ProjectStore } from '@/main/module/project'
import {
  editorReview,
  isSavingProject,
  editorSession,
  state,
  page,
  candidateReview,
  manuscriptExportFormat,
  commandService,
  documentService,
  editorSelection,
} from '@/renderer/src/service/editor'
import { canPasteLayers, clipboardService } from '@/renderer/src/store/layer-clipboard'
import { scriptDrafts, letteringSession } from '@/renderer/src/store/lettering-session'

test('同一工程重开时丢弃旧预览和未执行命令，不让迟到的接口结果还原已关闭的版本', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-session-'))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const project = createProject()
  const first = project.pages[0]
  const balloon = makeLayer('balloon', { text: '原稿' })
  first.layers.push(balloon)
  project.selectedId = balloon.id
  const file = join(root, 'session.chiyo')
  store.replace({ project })
  store.save(file)
  const sent: CommandRequest[] = []
  let finish: ((state: HostState) => void) | undefined
  const api = {
    execute: (request: CommandRequest) => {
      sent.push(request)
      return new Promise<HostState>((resolve) => {
        finish = resolve
      })
    },
  }
  const local = new Map<string, string>()
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: local.get.bind(local), setItem: local.set.bind(local) },
  })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { chiyo: api } })
  t.after(async () => {
    editorSession.clear()
    await nextTick()
    if (previousStorage) {
      Object.defineProperty(globalThis, 'localStorage', previousStorage)
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage')
    }
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow)
    } else {
      Reflect.deleteProperty(globalThis, 'window')
    }
    rmSync(root, { recursive: true, force: true })
  })
  const initial = store.state()
  editorSession.receive(initial)
  await nextTick()
  clipboardService.copyLayer(balloon.id)
  editorSelection.previewLayer(balloon.id, { opacity: 0.4 })
  letteringSession.updateScript(first, '小满：临时')
  workspaceService.openReader()
  workspaceService.saveBookmark({
    projectId: project.id,
    pageId: first.id,
    mode: 'single',
    fitWidth: true,
    showMap: false,
  })
  workspaceService.requestLocation({ projectId: project.id, itemId: balloon.id })
  workspaceService.pinReference(balloon.id)
  editorReview.openExport('pdf')
  editorReview.setCandidate({ assetId: balloon.id })
  workspaceService.saveViewport('board:default', { zoom: 2, offsetX: 50, offsetY: 40 })
  editorSession.receive(store.state())
  await nextTick()
  assert.equal(canPasteLayers.value, true)
  assert.equal(scriptDrafts.size, 1)
  assert.equal(isReaderOpen.value, true)
  const viewport = workspaceService.getViewport('board:default')
  assert.equal(viewport?.zoom, 2)
  viewport.zoom = 0.5
  assert.equal(workspaceService.getViewport('board:default')?.zoom, 2)
  workspaceService.saveBookmark({
    projectId: 'other',
    pageId: 'other',
    mode: 'panels',
    fitWidth: false,
    showMap: true,
  })
  workspaceService.requestLocation({ projectId: 'other', itemId: 'other' })
  assert.equal(readerBookmark.value?.pageId, first.id)
  assert.equal(compositionLocation.value?.itemId, balloon.id)
  assert.equal(page.value?.layers[0].opacity, 0.4)
  const waiting = commandService.execute({ type: 'project.rename', name: '待返回的动作' })
  const queued = commandService.execute({ type: 'layer.remove', id: balloon.id })
  await nextTick()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].documentSession, store.projectSession)
  store.open(file)
  editorSession.receive(store.state())
  await nextTick()
  assert.equal(store.project.id, initial.project.id)
  assert.notEqual(store.projectSession, initial.documentSession)
  finish!({ ...initial, project: { ...initial.project, name: '错误覆盖' } })
  await Promise.all([waiting, queued])
  assert.equal(state.value!.documentSession, store.projectSession)
  assert.equal(state.value!.project.name, project.name)
  assert.equal(sent.length, 1)
  assert.equal(canPasteLayers.value, false)
  assert.equal(isReaderOpen.value, false)
  assert.equal(readerBookmark.value, undefined)
  assert.equal(compositionLocation.value, undefined)
  assert.equal(pinnedReference.value, null)
  assert.equal(workspaceService.getViewport('board:default'), undefined)
  assert.equal(manuscriptExportFormat.value, undefined)
  assert.equal(candidateReview.value, undefined)
  assert.equal(scriptDrafts.size, 0)
  assert.equal(page.value?.layers[0].opacity, 1)
  workspaceService.openBoardsOverview('manuscript')
  workspaceService.saveViewport('board:default', { zoom: 2, offsetX: 50, offsetY: 40 })
  workspaceService.openReader()
  const other = new ProjectStore(join(root, 'other'), store.runtime)
  other.open(file)
  other.execute({
    input: { type: 'project.rename', name: '同步后' },
    expectedRevision: other.project.revision,
    operationId: crypto.randomUUID(),
  })
  other.save(file)
  assert.equal(store.sync.pull(), true)
  editorSession.receive(store.state())
  await nextTick()
  assert.equal(state.value!.project.name, '同步后')
  assert.equal(activeTabId.value, 'boards-overview')
  assert.equal(isReaderOpen.value, true)
  assert.equal(workspaceService.getViewport('board:default')?.zoom, 2)
})

test('整册保存未结束时，连续按 Ctrl+S 只发起一次保存', async (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  let calls = 0
  let finish!: () => void
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      chiyo: {
        file: async () => {
          calls++
          await pending
          throw new Error('模拟写入失败')
        },
      },
    },
  })
  t.after(() => {
    if (previous) {
      Object.defineProperty(globalThis, 'window', previous)
    } else {
      Reflect.deleteProperty(globalThis, 'window')
    }
  })
  const saving = documentService.dispatchFileCommand('save')
  const repeated = documentService.dispatchFileCommand('save')
  await nextTick()
  assert.equal(isSavingProject.value, true)
  assert.equal(calls, 1)
  finish()
  await Promise.all([saving, repeated])
  assert.equal(isSavingProject.value, false)
})
