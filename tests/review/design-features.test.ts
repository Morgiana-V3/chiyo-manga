import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createProject, makeLayer, assetSchema, type DesignProof } from '@/shared/model'
import { featureTargets, featureIssue } from '@/shared/asset/design-features'
import { applyAction } from '@/shared/actions'

const fixture = () => {
  const p = createProject()
  const view = {
    id: crypto.randomUUID(),
    name: '夹扣',
    requirement: '左鬓一枚长发夹',
    left: 10,
    top: 10,
    width: 20,
    height: 10,
  }
  const a = assetSchema.parse({
    id: crypto.randomUUID(),
    familyId: crypto.randomUUID(),
    kind: 'character',
    name: '瑞穗',
    width: 100,
    height: 100,
    sha256: '1'.repeat(64),
    sourceName: '',
    createdAt: '',
    referenceViews: [view],
  })
  p.assets.push(a)
  const page = p.pages[0]
  const panel = makeLayer('panel', {
    x: 100,
    y: 100,
    width: 200,
    height: 200,
    rotation: 20,
    referenceIds: [a.id],
  })
  page.layers.push(panel, makeLayer('text', { parentId: panel.id, referenceIds: [a.id] }))
  const proof: DesignProof = {
    id: crypto.randomUUID(),
    referenceId: a.id,
    referenceHash: a.sha256,
    pageHash: '2'.repeat(64),
    pageFocus: [200 / page.width, 200 / page.height],
    referenceFocus: [0.2, 0.15],
    pageSpan: 65,
    referenceSpan: 32,
    verdict: 'hidden',
    note: '反打只看见右鬓',
    feature: { panelId: panel.id, view },
  }
  return { p, page, view, a, panel, proof }
}
test('同格引用合并，多格逐项检查，旧自由核对不填充特征；草稿和隐藏文件夹跳过', () => {
  const { p, page, a, panel, proof } = fixture()
  const folder = makeLayer('group', { visible: false })
  page.layers.push(
    makeLayer('panel', { referenceIds: [a.id] }),
    makeLayer('panel', { draft: true, referenceIds: [a.id] }),
    folder,
    makeLayer('image', { folderId: folder.id, referenceIds: [a.id] }),
  )
  const targets = featureTargets(page, p.assets)
  assert.equal(targets.length, 2)
  assert.equal(targets[0].panel?.id, panel.id)
  assert.equal(featureIssue(proof, targets, page), '')
  assert.match(featureIssue({ ...proof, feature: undefined }, targets, page), /指定画格/)
  assert.match(featureIssue({ ...proof, pageFocus: [0.9, 0.1] }, targets, page), /画格内/)
  assert.match(featureIssue({ ...proof, referenceFocus: [0.9, 0.9] }, targets, page), /取景内/)
})
test('一格一项只保留一份当前结论，取景或标准改变后保留旧证据并提示复核', () => {
  const { p, page, a, view, proof } = fixture()
  const q = applyAction({ input: p, action: { type: 'proof.set', pageId: page.id, proof } })
  assert.throws(
    () =>
      applyAction({
        input: q,
        action: {
          type: 'proof.set',
          pageId: page.id,
          proof: { ...proof, id: crypto.randomUUID() },
        },
      }),
    /已有/,
  )
  const updated = applyAction({
    input: q,
    action: {
      type: 'asset.view.set',
      id: a.id,
      view: { ...view, requirement: '长夹有浅色卡扣' },
    },
  })
  assert.match(
    featureIssue(proof, featureTargets(updated.pages[0], updated.assets), updated.pages[0]),
    /已变/,
  )
  assert.equal(updated.pages[0].proofs![0].feature!.view.requirement, view.requirement)
  const removed = applyAction({
    input: updated,
    action: { type: 'asset.view.remove', id: a.id, viewId: view.id },
  })
  assert.match(
    featureIssue(proof, featureTargets(removed.pages[0], removed.assets), removed.pages[0]),
    /已移除/,
  )
})

test('跨页补绑保留活动页与原引用，已有子层绑定不重复计数，锁定与非出稿格不能补绑', () => {
  const { p, a } = fixture()
  const next = createProject().pages[0]
  const panel = makeLayer('panel', {})
  next.layers = [panel]
  p.pages.push(next)
  const active = p.activePageId
  const bind = {
    type: 'panel.bind-design' as const,
    pageId: next.id,
    panelId: panel.id,
    referenceId: a.id,
  }
  const q = applyAction({ input: p, action: bind })
  assert.equal(q.activePageId, active)
  assert.deepEqual(q.pages[1].layers[0].referenceIds, [a.id])
  assert.deepEqual(applyAction({ input: q, action: bind }).pages[1].layers[0].referenceIds, [a.id])
  next.layers.push(makeLayer('text', { parentId: panel.id, referenceIds: [a.id] }))
  assert.deepEqual(applyAction({ input: p, action: bind }).pages[1].layers[0].referenceIds, [])
  next.layers = [panel]
  panel.locked = true
  assert.throws(() => applyAction({ input: p, action: bind }), /可编辑/)
  panel.locked = false
  panel.draft = true
  assert.throws(() => applyAction({ input: p, action: bind }), /出稿/)
})
