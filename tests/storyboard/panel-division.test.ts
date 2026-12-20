import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { actionSchema, createProject, makeLayer } from '@/shared/model'
import { visibleLocalBounds, layerPaperPoint } from '@/shared/panel/panel-geometry'
import { boardSchema } from '@/shared/board/element'
import { pageLettering } from '@/shared/lettering/dialogue'
import { panelGuides, snapPanelPoint, newFrame } from '@/renderer/src/service/storyboard'
import { storyboardService } from '@/shared/storyboard'

const fixture = () => {
  const project = createProject()
  const page = project.pages[0]
  const panel = makeLayer('panel', { x: 60, y: 60, width: 1060, height: 680, readingOrder: 1 })
  page.layers = [panel, makeLayer('panel', { x: 60, y: 800, readingOrder: 2 })]
  project.board = boardSchema.parse({
    items: [
      {
        id: crypto.randomUUID(),
        kind: 'page',
        pageId: page.id,
        x: 0,
        y: 0,
        width: 300,
        height: 450,
        z: 1,
        title: page.name,
      },
    ],
  })
  return { project, page, panel }
}
test('画格吸附对齐安全框、已有画格可见边及格距，缩放时按屏幕距离捕捉', () => {
  const { page } = fixture()
  const guides = panelGuides(page, 20)
  assert.deepEqual(snapPanelPoint([65, 759], guides, 1), [60, 760])
  assert.deepEqual(snapPanelPoint([65, 759], guides, 2), [65, 760])
  assert.deepEqual(snapPanelPoint([1131, 730], guides, 0.5), [1140, 740])
  assert.equal(newFrame({ page, start: [60, 60], width: 100, height: 200 }).fill, '#ffffff')
  page.layers.push(makeLayer('image'))
  assert.equal(newFrame({ page, start: [60, 60], width: 100, height: 200 }).fill, 'none')
})

test('旋转画格行列等分使用真实可见边与格距，遵循读向并在同一次修改中提交', () => {
  for (const axis of ['rows', 'columns'] as const) {
    for (const direction of ['rtl', 'ltr'] as const) {
      for (const count of [2, 3, 6]) {
        const { project, page, panel } = fixture()
        panel.rotation = 17
        const plan = storyboardService.planPanelDivision({
          page,
          panelId: panel.id,
          axis,
          count,
          gapPx: 12,
          direction,
        })
        assert.equal(page.layers.length, 2)
        const action = actionSchema.parse({ type: 'board.edit', actions: plan.actions })
        const next = applyAction({ input: project, action })
        assert.equal(next.revision, project.revision + 1)
        assert.deepEqual(next.pages[0].layers, plan.layers)
        const panels = next.pages[0].layers.filter((l) => l.kind === 'panel')
        assert.equal(panels[0].id, panel.id)
        assert.deepEqual(
          panels.map((l) => l.readingOrder),
          Array.from({ length: count + 1 }, (_, i) => i + 1),
        )
        const boxes = panels.slice(0, count).map(visibleLocalBounds)
        if (axis === 'columns' && direction === 'rtl') {
          boxes.reverse()
        }
        for (const [i, box] of boxes.entries()) {
          const dimension = axis === 'rows' ? box.height : box.width
          const start = axis === 'rows' ? box.minY : box.minX
          assert.ok(Math.abs(dimension - plan.size) < 1e-6)
          assert.ok(Math.abs(start - i * (plan.size + 12)) < 1e-6)
        }
      }
    }
  }
})

test('切格保留一份对白和文字，跨越切口时不裁掉，保留原始标识', () => {
  const { project, page, panel } = fixture()
  const bubble = makeLayer('balloon', {
    parentId: panel.id,
    x: 420,
    y: 160,
    width: 320,
    height: 180,
    balloonStyle: 'oval',
    text: '跨格对白',
  })
  const text = makeLayer('text', {
    parentId: panel.id,
    x: 100,
    y: 230,
    width: 120,
    height: 90,
    text: '旁白',
  })
  page.layers.push(bubble, text)
  const a = layerPaperPoint(panel, [530, 0])
  const b = layerPaperPoint(panel, [530, 680])
  for (const isReverse of [false, true]) {
    const action = storyboardService.createSplitAction({
      page,
      panel,
      from: isReverse ? a : b,
      to: isReverse ? b : a,
      gapPx: 20,
      direction: 'rtl',
    })
    const next = applyAction({ input: project, action: actionSchema.parse(action) }).pages[0]
    const letters = pageLettering(next).map((entry) => entry.layer)
    assert.equal(letters.length, 2)
    assert.equal(letters.find((l) => l.id === bubble.id)?.breakout, true)
    assert.equal(letters.find((l) => l.id === text.id)?.parentId, action.newPanelId)
    assert.equal(letters.find((l) => l.id === text.id)?.breakout, undefined)
  }
})
test('锁定或过窄时拒绝切格，连续切分不会留下中间结果', () => {
  const { project, page, panel } = fixture()
  assert.throws(
    () =>
      storyboardService.planPanelDivision({
        page: { ...page, layers: [{ ...panel, width: 260 }] },
        panelId: panel.id,
        axis: 'columns',
        count: 6,
        gapPx: 80,
        direction: 'rtl',
      }),
    /太小/u,
  )
  const { actions } = storyboardService.planPanelDivision({
    page,
    panelId: panel.id,
    axis: 'rows',
    count: 4,
    gapPx: 8,
    direction: 'rtl',
  })
  const bad = structuredClone(actions)
  bad[1].newPanelId = bad[0].newPanelId
  assert.throws(() => applyAction({ input: project, action: { type: 'board.edit', actions: bad } }))
  assert.equal(page.layers.length, 2)
  panel.locked = true
  assert.throws(
    () => applyAction({ input: project, action: { type: 'board.edit', actions } }),
    /锁定/u,
  )
})

test('预览从页面内获取目标画格，切到一半才失败也保留原始快照', () => {
  const { page, panel } = fixture()
  const input = {
    page,
    panelId: panel.id,
    axis: 'rows',
    count: 4,
    gapPx: 10,
    direction: 'rtl',
  } as const
  const original = structuredClone(page)
  const preview = storyboardService.planPanelDivision(input)
  assert.notEqual(preview.layers, page.layers)
  assert.deepEqual(page, original)
  assert.throws(
    () => storyboardService.planPanelDivision({ ...input, panelId: crypto.randomUUID() }),
    { code: 'PROJECT_CHANGED' },
  )
  assert.throws(() => storyboardService.planPanelDivision({ ...input, count: 1 }), {
    code: 'INVALID_INPUT',
  })
  assert.throws(() => storyboardService.planPanelDivision({ ...input, gapPx: NaN }), {
    code: 'INVALID_INPUT',
  })
  while (page.layers.length < 499) {
    page.layers.push(makeLayer('text'))
  }
  const full = structuredClone(page)
  assert.throws(() => storyboardService.planPanelDivision(input), /500/u)
  assert.deepEqual(page, full)
})
