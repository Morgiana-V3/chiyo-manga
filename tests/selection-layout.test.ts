import assert from 'node:assert/strict'
import { reactive } from 'vue'
import { test } from 'node:test'

import { createProject, makeLayer, type HostState } from '@/shared/model'
import { boardItemSchema } from '@/shared/board'
import {
  selectionLayout,
  type LayoutAxis,
  type LayoutMode,
} from '@/renderer/src/service/selection-layout'
import { useBoardItems } from '@/renderer/src/hook/board-items'
import {
  editorFeedback,
  cloneEditorSnapshot,
  confirmation,
  editorSession,
  assetService,
} from '@/renderer/src/service/editor'

const boxes = [
  { id: 'left', x: -20, y: 30, width: 30, height: 20 },
  { id: 'middle', x: 5, y: -50, width: 20, height: 10 },
  { id: 'right', x: 90, y: 0, width: 40, height: 25 },
]

const positions = (axis: LayoutAxis, mode: LayoutMode) => {
  const patches = new Map(selectionLayout(boxes, axis, mode).map(({ id, patch }) => [id, patch]))
  return boxes.map((box) => patches.get(box.id)?.[axis] ?? box[axis])
}

test('six alignment commands use visible bounds, including negative coordinates and unequal sizes', () => {
  assert.deepEqual(positions('x', 'start'), [-20, -20, -20])
  assert.deepEqual(positions('x', 'center'), [40, 45, 35])
  assert.deepEqual(positions('x', 'end'), [100, 110, 90])
  assert.deepEqual(positions('y', 'start'), [-50, -50, -50])
  assert.deepEqual(positions('y', 'center'), [-10, -5, -12.5])
  assert.deepEqual(positions('y', 'end'), [30, 40, 25])
})

test('distribution preserves endpoints and equalizes edge gaps on either axis', () => {
  assert.deepEqual(positions('x', 'distribute'), [-20, 40, 90])
  assert.deepEqual(positions('y', 'distribute'), [30, -50, -17.5])
  assert.deepEqual(selectionLayout(boxes.slice(0, 2), 'x', 'distribute'), [])
  assert.deepEqual(selectionLayout([], 'y', 'end'), [])
  assert.deepEqual(selectionLayout([boxes[0]], 'x', 'start'), [])
})

test('locked elements anchor distribution and alignment never emits updates for them', () => {
  const locked = boxes.map((box) => ({ ...box, locked: box.id === 'middle' }))
  assert.deepEqual(selectionLayout(locked, 'x', 'distribute'), [])
  assert.deepEqual(selectionLayout(locked, 'x', 'start'), [{ id: 'right', patch: { x: -20 } }])
  assert.equal(boxes[2].x, 90)
})

const host = (): HostState => {
  return {
    project: createProject(),
    activities: [],
    proposals: [],
    busy: false,
    editing: false,
    canUndo: false,
    canRedo: false,
    filePath: null,
    dirty: false,
    runtime: { root: '', dataDirectory: '', mode: 'test', mcpConfig: '' },
  }
}

test('both generator kinds survive navigator projection even when cards have custom titles', () => {
  const next = host()
  const kinds = ['nai-v5', 'gpt-image'] as const
  next.project.board = {
    items: kinds.map((kind) =>
      boardItemSchema.parse({
        kind,
        id: crypto.randomUUID(),
        x: 0,
        y: 0,
        width: 200,
        height: 200,
        recipe: {},
        title: '草图',
      }),
    ),
  }
  editorSession.receive(next)
  try {
    assert.deepEqual(
      useBoardItems().elementList.value.map(({ kind, name }) => [kind, name]),
      kinds.map((kind) => [kind, '草图']),
    )
  } finally {
    editorSession.clear()
  }
})

test('opening the cleanup menu and requesting confirmation do not read the project tree', () => {
  const next = host()
  editorSession.receive(next)
  const project = next.project
  Object.defineProperty(project, 'generations', {
    get() {
      throw new Error('unexpected project scan')
    },
  })
  try {
    const item = assetService.getCleanupItem()
    assert.equal(Boolean(confirmation.value), false)
    item.run()
    assert.equal(confirmation.value?.title, '清理未引用工作图')
  } finally {
    editorFeedback.dismissConfirmation()
    editorSession.clear()
  }
})

test('drag snapshots retain nested reactive geometry without changing the live layer', () => {
  const layer = reactive(
    makeLayer('stroke', {
      points: [
        [0, 0],
        [10, 20],
      ],
    }),
  )
  const resolved = { ...layer, x: 36 }
  const copy = cloneEditorSnapshot(resolved)
  copy.points[1][0] = 24
  assert.equal(copy.x, 36)
  assert.equal(layer.points[1][0], 10)
})
