import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createProject, type Asset } from '@/shared/model'
import { pageService } from '@/renderer/src/service/editor'
import { resolveStoryAnchor, storyLinkIssue } from '@/shared/script/story-links'
import { applyAction } from '@/shared/actions'
import { parseStory, scriptPages, splitScriptShot } from '@/shared/script/story-layout'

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
  const result = scriptPages({
    shots,
    paper: anchor,
    title: '玻璃',
    perPage: 3,
    layout: 'grid',
    isRtl: true,
  })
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
  const inserted = applyAction({ input: project, action })
  assert.equal(inserted.pages.length, 3)
  assert.deepEqual(inserted.pages[0], anchor)
  assert.equal(inserted.activePageId, result[0].id)
  assert.throws(
    () => applyAction({ input: project, action: { ...action, pages: [result[0], result[0]] } }),
    /重复/,
  )
  assert.equal(project.pages.length, 1)
})

test('整话批量建页保留每个镜头和重句的原文位置，翻页不打断绑定', () => {
  const project = createProject()
  const paper = project.pages[0]
  const shots = parseStory('开门。“ 好 ”“好”\n\n她回头。\n\n「好」')
  shots[2].pageBreakBefore = true
  for (const direction of ['rtl', 'ltr'] as const) {
    const pages = pageService.getLinkedScriptPages({
      sequence: shots,
      paper,
      perPage: 4,
      direction,
    })
    assert.equal(pages.length, 2)
    const panels = pages[0].layers.filter((layer) => layer.kind === 'panel')
    assert.equal(panels[0].x > panels[1].x, direction === 'rtl')
    const result = applyAction({
      input: project,
      action: {
        type: 'pages.insert',
        pages,
        anchor: { id: paper.id, side: 'after' },
      },
    })
    assert.equal(result.revision, project.revision + 1)
    for (const page of result.pages.slice(1)) {
      assert.deepEqual(
        new Set(page.storyLinks?.map((link) => link.targetId)),
        new Set(page.layers.map((layer) => layer.id)),
      )
      for (const link of page.storyLinks ?? []) {
        assert.equal(resolveStoryAnchor(page.story!, link.anchor), link.anchor.at)
        assert.equal(storyLinkIssue(page, link), '')
      }
    }
    assert.deepEqual(
      pages[0].storyLinks?.filter((link) => link.mode === 'literal').map((link) => link.anchor.at),
      [5, 9],
    )
  }
})
