import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'

import { createProject, makeLayer } from '@/shared/model'
import { readProjectArchive, ProjectStore } from '@/main/module/project'
import { allBoardItems } from '@/shared/board/element'
import { applyAction } from '@/shared/actions'

test('跨页补画前后插页、旧调用追加、重排后仍选中原图层，失效锚点原子拒绝', () => {
  let p = createProject()
  const first = p.pages[0]
  const second = { ...first, id: crypto.randomUUID(), name: '后页' }
  p = applyAction({ input: p, action: { type: 'page.add', page: second } })
  const newPage = { ...first, id: crypto.randomUUID(), name: '序页' }
  p = applyAction({
    input: p,
    action: { type: 'page.add', page: newPage, anchor: { id: first.id, side: 'before' } },
  })
  assert.deepEqual(
    p.pages.map((a) => a.id),
    [newPage.id, first.id, second.id],
  )
  const layer = makeLayer('text', { text: '来了来了。' })
  p = applyAction({ input: p, action: { type: 'layer.add', layer } })
  const moved = applyAction({
    input: p,
    action: {
      type: 'page.move',
      id: newPage.id,
      anchor: { id: second.id, side: 'after' },
    },
  })
  assert.deepEqual(
    moved.pages.map((a) => a.id),
    [first.id, second.id, newPage.id],
  )
  assert.equal(moved.activePageId, newPage.id)
  assert.equal(moved.selectedId, layer.id)
  assert.deepEqual(moved.pages[2], p.pages[0])
  for (const id of [newPage.id, crypto.randomUUID()]) {
    assert.throws(() =>
      applyAction({
        input: p,
        action: { type: 'page.move', id: newPage.id, anchor: { id, side: 'before' } },
      }),
    )
  }
  assert.throws(() =>
    applyAction({
      input: p,
      action: {
        type: 'page.add',
        page: second,
        anchor: { id: crypto.randomUUID(), side: 'after' },
      },
    }),
  )
  assert.deepEqual(
    p.pages.map((a) => a.id),
    [newPage.id, first.id, second.id],
  )
})

test('schema:1 孤儿页可上板；跨画布删除会采用同组备选，撤销恢复页面和卡片', async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'chiyo-manuscript-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const project = createProject()
  const page = project.pages[0]
  page.annotations = [
    {
      id: crypto.randomUUID(),
      index: 1,
      panelId: null,
      mode: 'local',
      region: { shape: 'circle', center: [0.5, 0.5] },
      prompt: '',
      references: [],
      sourceMode: 'canvas',
      status: 'draft',
      candidateAssetIds: [],
      createdAt: '',
      updatedAt: '',
    },
  ]
  const file = join(directory, 'legacy.chiyo')
  await writeFile(file, zipSync({ 'project.json': strToU8(JSON.stringify(project)) }))
  const archive = readProjectArchive(file)
  assert.equal(archive.project.pages[0].annotations![0].sourceSnapshotAssetId, undefined)
  assert.equal(archive.project.board, undefined)
  const store = new ProjectStore(directory, {
    root: directory,
    dataDirectory: directory,
    mode: 'test',
    mcpConfig: '',
  })
  store.replace({ project: archive.project })
  const act = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  assert.throws(() => act({ type: 'page.remove', pageId: page.id }), /至少/)
  const alternate = crypto.randomUUID()
  act({ type: 'page.duplicate-variant', sourcePageId: page.id, newPageId: alternate })
  const named = crypto.randomUUID()
  act({ type: 'board.add', id: named, name: '第二画布' })
  for (const boardId of [undefined, named]) {
    act({
      type: 'board.item.add',
      boardId,
      item: {
        id: crypto.randomUUID(),
        kind: 'page',
        pageId: page.id,
        x: 0,
        y: 0,
        width: 360,
        height: 540,
        z: 0,
      },
    })
  }
  act({ type: 'page.select', id: page.id })
  act({ type: 'page.remove', pageId: page.id })
  assert.equal(store.project.activePageId, alternate)
  assert.equal(store.project.pages.length, 1)
  assert.equal(store.project.pages[0].adopted, true)
  assert.equal(allBoardItems(store.project).length, 0)
  act({ type: 'history.undo' })
  assert.equal(allBoardItems(store.project).length, 2)
  assert.equal(store.project.activePageId, page.id)
  act({ type: 'page.withdraw', pageId: page.id })
  assert.equal(store.project.pages.find((p) => p.id === page.id)?.adopted, false)
  assert.equal(allBoardItems(store.project).length, 2)
})
