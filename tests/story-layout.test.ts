import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createProject, type Asset } from '../src/shared/model'
import { applyAction } from '../src/shared/actions'
import { parseStory, scriptPages, splitScriptShot } from '../src/shared/story-layout'
test('中文原文保留，重句能按顺序拆镜，分页、右读顺序及角色引用可直接进入工程', () => {
  const shots = parseStory('她看向玻璃。“这个。”“这个。”\r\n\r\n「你确定？」\r\n\r\n他投了币。')
  assert.equal(shots.length, 3)
  assert.equal(shots[0].direction, '她看向玻璃。')
  const extra = splitScriptShot(shots[0], 1)
  assert.equal(shots[0].source, '她看向玻璃。“这个。”')
  assert.equal(extra.source, '“这个。”')
  shots.splice(1, 0, extra)
  const project = createProject()
  const anchor = project.pages[0]
  const asset: Asset = {
    id: crypto.randomUUID(),
    familyId: crypto.randomUUID(),
    kind: 'character',
    name: '瑞穗',
    width: 256,
    height: 256,
    version: 1,
    adopted: true,
    sourceName: '',
    notes: '',
    provenance: '',
    createdAt: '',
    sha256: 'a'.repeat(64),
  }
  project.assets.push(asset)
  shots[0].lines[0].designId = asset.id
  shots[0].lines[0].speaker = '瑞穗'
  const result = scriptPages(shots, anchor, '玻璃', 3, 'grid', true)
  assert.equal(result.length, 2)
  const frames = result[0].layers.filter((l) => l.kind === 'panel')
  assert.ok(frames[1].x > frames[2].x)
  assert.equal(frames[0].referenceIds[0], asset.id)
  const bubble = result[0].layers.find((l) => l.kind === 'balloon')!
  assert.equal(bubble.text, '这个。')
  assert.equal(bubble.parentId, frames[0].id)
  assert.equal(bubble.name, '瑞穗 · 对白')
  const action = {
    type: 'pages.insert' as const,
    anchor: { id: anchor.id, side: 'after' as const },
    pages: result,
  }
  const inserted = applyAction(project, action)
  assert.equal(inserted.pages.length, 3)
  assert.deepEqual(inserted.pages[0], anchor)
  assert.equal(inserted.activePageId, result[0].id)
  assert.throws(() => applyAction(project, { ...action, pages: [result[0], result[0]] }), /重复/)
  assert.equal(project.pages.length, 1)
})
