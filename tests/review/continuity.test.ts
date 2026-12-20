import test from 'node:test'
import assert from 'node:assert/strict'

import {
  alignShots,
  readingShots,
  type ContinuityReview,
  type Markers,
} from '@/shared/review/continuity'
import { applyAction } from '@/shared/actions'
import { createProject, makeLayer } from '@/shared/model'

test('两点接戏对齐保留比例、旋转方向，重合点不能生成变换', () => {
  const src: Markers = [
    [0.2, 0.5],
    [0.8, 0.5],
  ]
  const dst: Markers = [
    [0.6, 0.2],
    [0.6, 0.8],
  ]
  const from = { width: 200, height: 100 }
  const to = { width: 100, height: 400 }
  const m = alignShots({ source: src, target: dst, from, to })!
  const map = (x: number, y: number) =>
    [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]].map(Math.round)
  assert.deepEqual(map(40, 50), [60, 80])
  assert.deepEqual(map(160, 50), [60, 320])
  assert.deepEqual(map(100, 55), [50, 200])
  assert.equal(alignShots({ source: src, target: [dst[0], dst[0]], from, to }), undefined)
})
test('按页和读序取正式画格；跨页记录保留来源与核对位置，删除源格后仍能移除失效记录', () => {
  let p = createProject()
  const src = makeLayer('panel', { readingOrder: 2 })
  const first = makeLayer('panel', { readingOrder: 1 })
  const hidden = makeLayer('group', { opacity: 0 })
  p.pages[0].layers.push(
    src,
    first,
    hidden,
    makeLayer('panel', { folderId: hidden.id }),
    makeLayer('panel', { draft: true }),
  )
  const page = createProject().pages[0]
  const dest = makeLayer('panel')
  page.layers.push(dest)
  p.pages.push(page)
  assert.deepEqual(
    readingShots(p).map((s) => s.panel.id),
    [first.id, src.id, dest.id],
  )
  const points: Markers = [
    [0.2, 0.3],
    [0.7, 0.8],
  ]
  const review: ContinuityReview = {
    sourcePageId: p.pages[0].id,
    sourceId: src.id,
    sourcePoints: points,
    targetPoints: points,
    sourceHash: 'a'.repeat(64),
    targetHash: 'b'.repeat(64),
    view: 'sample-art',
    note: '杯沿位置',
  }
  const save = { type: 'continuity.set', id: dest.id, pageId: page.id, review } as const
  assert.throws(
    () =>
      applyAction({
        input: p,
        action: { ...save, review: { ...review, targetPoints: [points[0], points[0]] } },
      }),
    /两个像素/,
  )
  assert.throws(
    () =>
      applyAction({
        input: p,
        action: { ...save, review: { ...review, sourcePageId: page.id, sourceId: dest.id } },
      }),
    /其他画格/,
  )
  p = applyAction({ input: p, action: save })
  assert.equal(p.activePageId, p.pages[0].id)
  p = applyAction({ input: p, action: { type: 'layer.remove', id: src.id } })
  assert.deepEqual(p.pages[1].layers[0].continuityReview, review)
  assert.throws(() => applyAction({ input: p, action: save }), /其他画格/)
  p = applyAction({ input: p, action: { ...save, review: null } })
  assert.equal(p.pages[1].layers[0].continuityReview, undefined)
})
