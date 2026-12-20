import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { createProject, makeLayer, projectSchema } from '@/shared/model'
import { layoutText } from '@/shared/lettering/text-layout'
import { annotationHitPanel } from '@/shared/review/annotations'
import { visiblePrintLayers } from '@/shared/layer/layers'
import { sharedGutters } from '@/shared/panel/shared-gutter'
import { panelGuides } from '@/renderer/src/service/storyboard'
import {
  attachLettering,
  letteringAction,
  letteringBox,
  letteringTargets,
  startLetteringLayer,
  type LetteringEdit,
} from '@/renderer/src/service/lettering'

import { inkPanel } from '../fixtures/paper-ink'

test('绘制气泡支持反向拖动、竖排点放与边缘约束，完整落在格内才跟随漫画格', () => {
  const paper = createProject().pages[0]
  const panel = makeLayer('panel', { x: 0, y: 0, width: 600, height: 540 })
  paper.layers.push(panel)
  const layer = startLetteringLayer('balloon', paper, [300, 180])
  assert.equal(layer.text, '')
  assert.equal(attachLettering(paper, layer).parentId, panel.id)
  const box = letteringBox({ paper, layer, start: [420, 480], end: [100, 200] })
  assert.deepEqual(box, { x: 100, y: 200, width: 320, height: 280 })
  assert.equal(attachLettering(paper, { ...layer, ...box }).parentId, undefined)
  const edge = letteringBox({ paper, layer: { ...layer, vertical: true }, start: [1199, 1799] })
  assert.ok(edge.height > edge.width && edge.x + edge.width <= paper.width)
  assert.ok(edge.y + edge.height * 1.3 <= paper.height)
  panel.locked = true
  assert.equal(attachLettering(paper, layer).parentId, undefined)
})

test('叠在正稿上的草稿、嵌套草稿与透明格不抢占排字、落笔、吸附和沟槽', () => {
  const page = createProject().pages[0]
  const back = makeLayer('panel', { x: 0, y: 0, width: 600, height: 540 })
  const side = makeLayer('panel', { x: 620, y: 0, width: 300, height: 540 })
  const draft = makeLayer('panel', { x: 17, y: 0, width: 590, height: 540, draft: true })
  const folder = makeLayer('group', { draft: true })
  const nested = makeLayer('group', { folderId: folder.id })
  const front = makeLayer('panel', { x: 31, y: 0, width: 565, height: 540, folderId: nested.id })
  const clear = makeLayer('group', { opacity: 0 })
  const hidden = makeLayer('panel', { x: 49, y: 0, width: 562, height: 540, folderId: clear.id })
  page.layers = [back, side, draft, folder, nested, front, clear, hidden]
  const layer = startLetteringLayer('balloon', page, [300, 180])
  const placed = attachLettering(page, layer)
  assert.equal(placed.parentId, back.id)
  assert.equal(inkPanel(page, [300, 180]).id, back.id)
  assert.equal(annotationHitPanel({ page, pageX: 300, pageY: 180 })?.panel.id, back.id)
  assert.equal(annotationHitPanel({ page, pageX: 300, pageY: 180, panelId: null }), null)
  assert.ok(!panelGuides(page, 10).x.some((x) => [17, 31, 49].includes(x)))
  assert.deepEqual(
    sharedGutters(page.layers).map((g) => [g.before, g.after]),
    [[back.id, side.id]],
  )
  page.layers.push(placed)
  assert.deepEqual(
    visiblePrintLayers(page).map((l) => l.id),
    [back.id, side.id, layer.id],
  )
  folder.draft = false
  assert.equal(annotationHitPanel({ page, pageX: 300, pageY: 180 })?.panel.id, front.id)
  assert.deepEqual(annotationHitPanel({ page, pageX: 300, pageY: 180, panelId: back.id })?.local, [
    0.5,
    1 / 3,
  ])
  folder.draft = true
  back.draft = true
  assert.equal(attachLettering(page, layer).parentId, undefined)
  assert.throws(() => inkPanel(page, [300, 180]), /落笔/u)
})

test('新建和排字一次提交，连体气泡按读序编辑，跳过隐藏和锁定层', () => {
  const project = createProject()
  const paper = project.pages[0]
  const layer = startLetteringLayer('balloon', paper, [160, 150])
  const lobe = { x: 0.55, y: 0.5, width: 0.85, height: 0.75, text: '接着说' }
  layer.lobes = [lobe, { ...lobe, text: '等等', beforeBody: true }]
  const draft: LetteringEdit = {
    pageId: paper.id,
    layer,
    creating: true,
    text: '中间',
    vertical: true,
    fontSize: 24,
    inline: false,
    balanceDialogue: true,
  }
  const action = letteringAction(paper, draft)
  assert.ok(action && action.type === 'layer.add')
  const result = applyAction({ input: project, action })
  const page = result.pages[0]
  assert.equal(paper.layers.length, 0)
  assert.equal(page.layers.length, 1)
  const added = page.layers[0]
  assert.equal(added.text, '中间')
  assert.equal(added.fontSize, 24)
  assert.equal(added.vertical, true)
  assert.equal(projectSchema.parse(result).pages[0].layers[0].balanceDialogue, true)
  const other = makeLayer('text', { text: '话外音' })
  page.layers.push(
    makeLayer('balloon', { locked: true }),
    makeLayer('text', { visible: false }),
    other,
  )
  assert.deepEqual(
    letteringTargets(page).map(({ layerId, lobe }) => [layerId, lobe]),
    [
      [layer.id, 1],
      [layer.id, undefined],
      [layer.id, 0],
      [other.id, undefined],
    ],
  )
  const change = { ...draft, layer: added, creating: false, lobe: 0 }
  assert.equal(letteringAction(page, { ...change, text: '接着说' }), undefined)
  const edit = letteringAction(page, { ...change, text: '最后' })
  assert.ok(edit && edit.type === 'layer.update')
  const updated = applyAction({ input: result, action: edit }).pages[0]
  assert.equal(updated.layers[0].text, '中间')
  assert.equal(updated.layers[0].lobes?.[0].text, '最后')
  assert.equal(updated.layers[0].lobes?.[1].text, '等等')
  assert.throws(() => letteringAction(updated, change), /已变更/u)
  assert.equal(letteringAction({ ...page, id: other.id }, change), undefined)
})

test('均衡换行不改旧稿、手动换行、标点组、纵中横或注音', () => {
  const layer = makeLayer('balloon', {
    balloonStyle: 'caption',
    fontSize: 10,
    textPadding: 0,
    text: '甲乙丙丁戊己庚\n辛。\n\n壬癸',
    width: 60,
    height: 150,
  })
  assert.deepEqual(layoutText({ layer }).extents, [60, 10, 20, 0, 20])
  const balanced = layoutText({ layer: { ...layer, balanceDialogue: true } })
  assert.deepEqual(balanced.extents, [40, 30, 20, 0, 20])
  const vertical = {
    ...layer,
    width: 150,
    height: 60,
    vertical: true,
    tateChuYoko: true,
    balanceDialogue: true,
    verticalRuby: true,
    text: '第12话｜春天《はる》来了。',
  }
  const layout = layoutText({ layer: vertical })
  assert.equal(layout.overflow, false)
  assert.ok(layout.columnTop > layout.top)
  assert.equal(
    layout.lines
      .flat()
      .map((unit) => unit.text)
      .join(''),
    vertical.text,
  )
  assert.ok(layout.lines.every((line) => line[0].text !== '。'))
  assert.ok(layout.lines.flat().some((unit) => unit.kind === 'ruby'))
  assert.ok(layout.lines.flat().some((unit) => unit.kind === 'combined'))
  for (const length of [1, 8, 17, 53, 120]) {
    const source = { ...vertical, text: '甲乙，丙丁。'.repeat(length) }
    const plain = layoutText({ layer: { ...source, balanceDialogue: false } })
    const even = layoutText({ layer: source })
    assert.equal(even.size, plain.size)
    assert.equal(even.lines.length, plain.lines.length)
    assert.equal(even.overflow, plain.overflow)
    assert.equal(
      even.lines
        .flat()
        .map((unit) => unit.text)
        .join(''),
      source.text,
    )
  }
})
