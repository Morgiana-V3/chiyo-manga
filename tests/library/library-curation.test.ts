import assert from 'node:assert/strict'
import { test } from 'node:test'

import { comicGuides, guideById } from '@/shared/library/comic-guides'
import { createProject } from '@/shared/model'
import { storyboardTechniques, techniqueById } from '@/shared/library/storyboard-techniques'
import { techniqueArt } from '@/shared/library/technique-art'
import { techniqueStudies } from '@/shared/library/technique-studies'
import { buildTechniqueLayers } from '@/shared/storyboard'
import { libraryReferenceName } from '@/shared/library/technique-reference'
import {
  browseGuides,
  browseTechniques,
  commonGuides,
  commonTechniques,
  featuredTechniques,
  guideStages,
  guideStudies,
  libraryGroup,
} from '@/shared/library/library-curation'

test('三个检查环节完整划分制作指南，关联案例能用原引用打开', () => {
  assert.deepEqual(Object.values(guideStages).flat().sort(), comicGuides.map((g) => g.id).sort())
  assert.deepEqual(
    Object.values(guideStages).map((g) => g.length),
    [10, 10, 11],
  )
  assert.equal(browseGuides('', commonGuides).length, 10)
  assert.deepEqual(browseGuides('', ''), comicGuides)
  for (const [guide, ids] of Object.entries(guideStudies)) {
    assert.ok(guideById.has(guide), guide)
    for (const id of ids) {
      const t = techniqueById.get(id)
      assert.ok(t, id)
      assert.equal(libraryReferenceName(id), t.name)
      assert.ok(techniqueArt[id].file, id)
    }
  }
  for (const { id } of techniqueStudies) {
    assert.ok(Object.values(guideStudies).flat().includes(id), id)
  }
})

test('精选保留原编号，搜索自动扩至整个分类，明确选择的主题不变', () => {
  assert.equal(featuredTechniques.length, new Set(featuredTechniques).size)
  assert.deepEqual(
    browseTechniques('', commonTechniques).map((t) => t.id),
    featuredTechniques,
  )
  assert.deepEqual(browseTechniques('', ''), storyboardTechniques)
  const found = (query: string, selected?: string) =>
    browseTechniques(query, libraryGroup(selected, query, commonTechniques)).map((t) => t.id)
  assert.deepEqual(found('  '), featuredTechniques)
  assert.deepEqual(found('蛇形'), ['serpentine'])
  assert.deepEqual(found('蛇形', '对白与声音'), [])
  assert.equal(
    found('动作', '动作与视线').every((id) => techniqueById.get(id)?.group === '动作与视线'),
    true,
  )
  assert.ok(!found('').includes('serpentine'))
  assert.deepEqual(
    browseGuides('装订', libraryGroup(undefined, '装订', commonGuides)).map((g) => g.id),
    ['guide-edge'],
  )
  assert.equal(libraryGroup('', '', commonTechniques), '')
  for (const t of techniqueStudies) {
    assert.ok(found('').includes(t.id))
    assert.equal(techniqueArt[t.id].compare?.variants.length, 2)
  }
})

test('四格首排或中排分格在左右读时都按正确顺序排，切换 A／B 版保留原镜头编号', () => {
  const page = createProject().pages[0]
  for (const direction of ['ltr', 'rtl'] as const) {
    for (const t of techniqueStudies) {
      const layers = buildTechniqueLayers({ page, technique: t, direction, beats: t.beats })
      assert.equal(layers.length, t.beats.length)
      if (t.layout === 'split-top' || t.layout === 'split-middle') {
        const i = t.layout === 'split-top' ? 0 : 1
        assert.equal(layers[i].y, layers[i + 1].y)
        assert.equal(layers[i].x < layers[i + 1].x, direction === 'ltr')
        assert.equal(new Set(layers.map((l) => l.y)).size, 3)
      }
      for (const { trial } of techniqueArt[t.id].compare!.variants) {
        if (!trial) {
          continue
        }
        const beats = trial.steps?.map((n) => t.beats[n - 1]) ?? t.beats
        const proposal = { ...t, layout: trial.layout, sourceSteps: trial.steps, beats }
        const sequence = buildTechniqueLayers({ page, technique: proposal, direction, beats })
        assert.deepEqual(
          sequence.map((l) => l.storyboardTechniques?.[0].step),
          trial.steps ?? [1, 2, 3, 4],
        )
        assert.deepEqual(
          sequence.map((l) => l.storyboardTechniques?.[0].title),
          beats.map((b) => b.title),
        )
      }
    }
  }
  assert.deepEqual(techniqueArt['script-choice'].compare!.variants[0].trial?.steps, [1, 3, 2, 4])
  assert.deepEqual(techniqueArt['script-misread'].compare!.variants[0].trial?.steps, [1, 3, 4])
})
