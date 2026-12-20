import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

import { createProject, assetSchema, type Asset, type Project } from '@/shared/model'
import { applyAction } from '@/shared/actions'
import { draftFrame, editContext, isReference, panelSignature } from '@/shared/script/draft-studio'

const asset = (kind: Asset['kind'], name: string) => {
  const id = randomUUID()
  return assetSchema.parse({
    id,
    familyId: id,
    kind,
    name,
    width: 512,
    height: 512,
    sha256: 'a'.repeat(64),
    sourceName: 'test',
    createdAt: '',
    provenance: '本地导入',
  })
}
const setup = () => {
  const p = createProject()
  const base = asset('artwork', '草稿')
  const person = asset('character', '角色')
  const style = asset('style', '印刷风格')
  p.assets = [base, person, style]
  const confirm = {
    type: 'draft.confirm' as const,
    pageId: randomUUID(),
    assetId: base.id,
    styleId: style.id,
    confirmedAt: new Date().toISOString(),
    name: '作者定稿',
    width: 1024,
    toneLpi: 60,
  }
  const approved = applyAction({ input: p, action: confirm })
  assert.equal(approved.board?.homePageId, p.activePageId)
  const id = randomUUID()
  const frame = draftFrame(
    [
      [32, 32],
      [288, 32],
      [224, 224],
      [32, 224],
    ],
    randomUUID(),
  )
  const cut = { type: 'draft.cut' as const, pageId: p.pages[0].id, panelId: id, frame }
  const result = applyAction({ input: approved, action: cut })
  const pg = result.pages[0]
  const panel = pg.layers.find((l) => l.id === id)!
  const edit = {
    pageId: pg.id,
    panelId: id,
    draftId: base.id,
    signature: panelSignature(pg, panel),
    instruction: '替换左侧人物，保留动作和阴影',
    referenceIds: [person.id, style.id],
  }
  return { p, base, person, style, approved, cut, result, pg, panel, edit, confirm }
}
test('作者锚定后按源像素划格，保留页外构图。旧生成结果独立于正式参考库', () => {
  const { p, base, person, approved, cut, result, pg, panel, edit, confirm } = setup()
  assert.throws(() => applyAction({ input: p, action: cut }), /确认/)
  assert.equal(approved.pages.length, 1)
  assert.equal(pg.layers[0].locked, true)
  assert.equal(pg.layers[0].assetId, base.id)
  assert.equal(panel.width, 512)
  assert.deepEqual(result.pages[0].layers[2].sourceCrop, [32 / 512, 32 / 512, 288 / 512, 224 / 512])
  const extra = applyAction({ input: result, action: confirm })
  assert.equal(extra.pages.length, 2)
  assert.deepEqual(extra.pages[0], pg)
  const legacy = { ...result, generations: [{ resultAssetId: person.id }] } as Project
  assert.equal(isReference(legacy, person), false)
  assert.equal(isReference(legacy, { ...person, libraryRole: 'reference' }), true)
  assert.equal(isReference(result, base), false)
  assert.throws(() => editContext(legacy, edit), /参考素材库/)
  assert.throws(() => editContext(result, { ...edit, referenceIds: [person.id] }), /画风/)
  const modified = structuredClone(result)
  modified.pages[0].layers[1].width++
  assert.throws(() => editContext(modified, edit), /已改变/)
})
