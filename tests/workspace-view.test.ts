/** 验证外部 Agent 在切换视图失败时不会局部更新选区、候选图和侧栏。 */
import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTick } from 'vue'

import { type HostState, createProject } from '@/shared/model'
import {
  editorSession,
  editorSelection,
  editorReview,
  activeRegionId,
  candidateReview,
} from '@/renderer/src/service/editor'
import { compositionService, composition } from '@/renderer/src/store/composition-context'
import { workspaceViewService, type WorkspaceControls } from '@/renderer/src/service/workspace-view'

test('视图校验在更新选区和候选图之前完成，通过后再一次应用', async (context) => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem: () => undefined },
  })
  context.after(() => {
    compositionService.openComposition()
    editorSession.clear()
    if (storage) {
      Object.defineProperty(globalThis, 'localStorage', storage)
    } else {
      Reflect.deleteProperty(globalThis, 'localStorage')
    }
  })
  const project = createProject()
  editorSession.receive({ project, documentSession: 1 } as HostState)
  await nextTick()
  const controls: WorkspaceControls = {
    canvasSelection: () => ({ selectedIds: [], selectedId: undefined, editingItemId: undefined }),
    switchPanel: (panel) => {
      controls.panel = panel
    },
    setZoom: (value) => {
      controls.zoom = value
    },
    fit: () => {
      controls.zoom = 0.75
    },
  }
  editorSelection.selectRegion('region')
  editorReview.setCandidate({ assetId: 'asset' })
  const invalid = workspaceViewService.setView(controls, {
    reviewAssetId: null,
    regionId: null,
    tool: 'layout',
    leftTab: 'layers',
    zoom: 1.25,
  })
  assert.equal(invalid.success, false)
  assert.equal(activeRegionId.value, 'region')
  assert.equal(candidateReview.value?.assetId, 'asset')
  assert.equal(controls.zoom, undefined)
  assert.equal(controls.panel, undefined)
  assert.equal(
    workspaceViewService.setView(undefined, { regionId: null, fit: true }).success,
    false,
  )
  assert.equal(activeRegionId.value, 'region')
  compositionService.openComposition('default', 'item', project.pages[0].id)
  const result = workspaceViewService.setView(controls, {
    tool: 'knife',
    regionId: null,
    reviewAssetId: null,
    leftTab: 'layers',
    fit: true,
    showGuides: true,
  })
  assert.deepEqual(result, {
    success: true,
    data: {
      tool: 'knife',
      leftTab: 'layers',
      rightTab: 'properties',
      zoom: 0.75,
      showGuides: true,
    },
  })
  assert.equal(composition.tool, 'knife')
  assert.equal(activeRegionId.value, undefined)
  assert.equal(candidateReview.value, undefined)
  assert.equal(workspaceViewService.readFocus(controls)?.projectId, project.id)
})
