import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTick } from 'vue'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createProject, makeLayer, type CommandRequest, type HostState } from '../src/shared/model'
import { ProjectStore } from '../src/main/project-store'
import {
  execute,
  file as fileCommand,
  savingProject,
  state,
  page,
  previewLayer,
  candidateReview,
  manuscriptExportFormat,
} from '../src/renderer/src/editor'
import { copyLayer, canPasteLayers } from '../src/renderer/src/layer-clipboard'
import { scriptDrafts, updateScript } from '../src/renderer/src/lettering-session'
import {
  getViewport,
  activeTabId,
  openBoardsOverview,
  saveViewport,
  readerBookmark,
  readerOpen,
  pinnedReference,
  compositionLocation,
} from '../src/renderer/src/session'

test('同一工程重开时丢弃旧预览和未执行命令，不让迟到的接口结果还原已关闭的版本', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-session-'))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const project = createProject()
  const first = project.pages[0]
  const balloon = makeLayer('balloon', { text: '原稿' })
  first.layers.push(balloon)
  project.selectedId = balloon.id
  const file = join(root, 'session.chiyo')
  store.replace(project)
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
    state.value = undefined
    await nextTick()
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage)
    else Reflect.deleteProperty(globalThis, 'localStorage')
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
    rmSync(root, { recursive: true, force: true })
  })
  const initial = store.state()
  state.value = initial
  await nextTick()
  copyLayer(balloon.id)
  previewLayer(balloon.id, { opacity: 0.4 })
  updateScript(first, '小满：临时')
  readerOpen.value = true
  readerBookmark.value = {
    projectId: project.id,
    pageId: first.id,
    mode: 'single',
    fitWidth: true,
    showMap: false,
  }
  compositionLocation.value = { projectId: project.id, itemId: balloon.id }
  pinnedReference.value = { assetId: balloon.id }
  manuscriptExportFormat.value = 'pdf'
  candidateReview.value = { assetId: balloon.id }
  saveViewport('board:default', { zoom: 2, offsetX: 50, offsetY: 40 })
  state.value = store.state()
  await nextTick()
  assert.equal(canPasteLayers.value, true)
  assert.equal(scriptDrafts.size, 1)
  assert.equal(readerOpen.value, true)
  assert.equal(getViewport('board:default')?.zoom, 2)
  assert.equal(page.value?.layers[0].opacity, 0.4)
  const waiting = execute({ type: 'project.rename', name: '待返回的动作' })
  const queued = execute({ type: 'layer.remove', id: balloon.id })
  await nextTick()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].documentSession, store.projectSession)
  store.open(file)
  state.value = store.state()
  await nextTick()
  assert.equal(store.project.id, initial.project.id)
  assert.notEqual(store.projectSession, initial.documentSession)
  finish!({ ...initial, project: { ...initial.project, name: '错误覆盖' } })
  await Promise.all([waiting, queued])
  assert.equal(state.value.documentSession, store.projectSession)
  assert.equal(state.value.project.name, project.name)
  assert.equal(sent.length, 1)
  assert.equal(canPasteLayers.value, false)
  assert.equal(readerOpen.value, false)
  assert.equal(readerBookmark.value, undefined)
  assert.equal(compositionLocation.value, undefined)
  assert.equal(pinnedReference.value, null)
  assert.equal(getViewport('board:default'), undefined)
  assert.equal(manuscriptExportFormat.value, undefined)
  assert.equal(candidateReview.value, undefined)
  assert.equal(scriptDrafts.size, 0)
  assert.equal(page.value?.layers[0].opacity, 1)
  openBoardsOverview('manuscript')
  saveViewport('board:default', { zoom: 2, offsetX: 50, offsetY: 40 })
  readerOpen.value = true
  const other = new ProjectStore(join(root, 'other'), store.runtime)
  other.open(file)
  other.execute(
    { type: 'project.rename', name: '同步后' },
    other.project.revision,
    crypto.randomUUID(),
  )
  other.save(file)
  assert.equal(store.sync.pull(), true)
  state.value = store.state()
  await nextTick()
  assert.equal(state.value.project.name, '同步后')
  assert.equal(activeTabId.value, 'boards-overview')
  assert.equal(readerOpen.value, true)
  assert.equal(getViewport('board:default')?.zoom, 2)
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
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  const saving = fileCommand('save')
  const repeated = fileCommand('save')
  await nextTick()
  assert.equal(savingProject.value, true)
  assert.equal(calls, 1)
  finish()
  await Promise.all([saving, repeated])
  assert.equal(savingProject.value, false)
})
