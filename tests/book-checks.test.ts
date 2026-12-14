import assert from 'node:assert/strict'
import test from 'node:test'
import { createProject, makeLayer, publicationPages } from '../src/shared/model'
import { blankBookPage, manuscriptRange } from '../src/shared/book-spreads'
import { checkManuscript } from '../src/shared/book-checks'
import { defaultPrintSettings, pressGeometry } from '../src/shared/print-edition'
import { glyphFootprint } from '../src/shared/preflight'
import { lineSnapshot, storyAnchor } from '../src/shared/story-links'
import { layoutText } from '../src/shared/text-layout'

test('出稿页码按实际书页换算，范围两端落在跨页中均保留完整原稿', () => {
  const project = createProject()
  const p = project.pages[0]
  project.pages.push(
    { ...blankBookPage(p, 2, false), adopted: false },
    blankBookPage(p, 2, true),
    blankBookPage(p, 4, false),
    blankBookPage(p, 5, true),
  )
  const list = publicationPages(project)
  assert.equal(list.length, 4)
  for (const [first, last, a, b, label, expanded] of [
    [1, 6, 1, 4, 'P1–P6', false],
    [3, 3, 2, 2, 'P2–P3', true],
    [4, 4, 3, 3, 'P4', false],
    [3, 5, 2, 4, 'P2–P6', true],
    [5, 6, 4, 4, 'P5–P6', false],
  ] as const) {
    const range = manuscriptRange(list, first, last)!
    assert.deepEqual(
      [range.first, range.last, range.label, range.expanded],
      [a, b, label, expanded],
    )
    assert.deepEqual(range.sheets, list.slice(a - 1, b))
  }
  for (const [first, last] of [
    [0, 1],
    [1, 7],
    [2.5, 3],
    [4, 2],
    [NaN, 6],
  ])
    assert.equal(manuscriptRange(list, first, last), undefined)
  project.pages = Array.from({ length: 100 }, (_, i) => blankBookPage(p, 2 * i + 1, true))
  assert.equal(manuscriptRange(publicationPages(project), 200, 200)?.first, 100)
})

test('统一净裁仅在跨页加倍选项开启时扩宽，出血与裁切标记保持真实尺寸', () => {
  const base = createProject().pages[0]
  const wide = { ...blankBookPage(base, 1, true), ink: null }
  const options = {
    ...defaultPrintSettings,
    paper: 'uniform' as const,
    marks: true,
    bleed: 3,
    doubleSpread: true,
  }
  const layout = pressGeometry(wide, options)
  assert.deepEqual([layout.trimW, layout.trimH, layout.bleedW, layout.mediaW], [140, 100, 146, 160])
  assert.equal(pressGeometry({ ...base, ink: null }, options).trimW, 70)
  assert.equal(pressGeometry(wide, { ...options, doubleSpread: false }).trimW, 70)
  assert.equal(
    pressGeometry(wide, { ...options, paper: 'native' }).trimW,
    (wide.width / wide.dpi) * 25.4 - 6,
  )
})

test('预检区分格框遮字、纸边、净裁、空白段及隐藏图层，按所选书页返回实际页码', () => {
  const project = createProject()
  const first = project.pages[0]
  const spread = blankBookPage(first, 2, true)
  const page = blankBookPage(first, 4, false)
  project.pages.push(spread, page, { ...blankBookPage(first, 5, false), adopted: false })
  const panel = makeLayer('panel', { x: 100, y: 100, width: 400, height: 300 })
  const clipped = makeLayer('text', {
    text: '裁字',
    x: 470,
    y: 160,
    width: 260,
    height: 160,
    parentId: panel.id,
  })
  const outside = makeLayer('text', { text: '纸边', x: -24, y: 1040 })
  const trim = makeLayer('text', { text: '出血', x: 1, y: 850 })
  const empty = makeLayer('text', { text: '', x: 650, y: 500 })
  const hidden = makeLayer('text', { text: '隐藏', x: -16, y: 1040, visible: false })
  const correct = makeLayer('text', { text: '字', width: 1500, x: 240, y: 820 })
  page.layers = [panel, clipped, outside, trim, empty, hidden, correct]
  const selected = new Set([page.id])
  const geometry = pressGeometry({ ...page, ink: null }, { ...defaultPrintSettings, bleed: 3 })
  const alerts = checkManuscript(project, layoutText, selected, new Map([[page.id, geometry]]))
  assert.ok(alerts.every((entry) => entry.folio === 'P4' && entry.pageId === page.id))
  const warnings = alerts.filter(({ group }) => group === '文字')
  assert.deepEqual(
    warnings.map(({ layerId }) => layerId),
    [clipped.id, outside.id, trim.id, empty.id],
  )
  assert.match(warnings[0].label, /格框/u)
  assert.match(warnings[1].label, /纸边/u)
  assert.match(warnings[2].label, /净裁/u)
  assert.match(warnings[3].label, /填写/u)
  clipped.breakout = true
  assert.ok(
    !checkManuscript(project).some(
      (i) => i.group === '文字' && [trim.id, clipped.id].includes(i.layerId ?? ''),
    ),
  )
  assert.ok(checkManuscript(project).some((i) => i.group === '出稿' && i.folio === 'P2–P3'))
})

test('竖排文字裁切预检使用编辑器的居中基线而非固定顶边', () => {
  const layer = makeLayer('balloon', {
    x: 100,
    y: 200,
    width: 180,
    height: 360,
    vertical: true,
    balanceDialogue: true,
    balloonStyle: 'borderless',
    text: '晚安',
  })
  const top = layoutText(layer).columnTop
  assert.ok(top > 80)
  const [first] = glyphFootprint(layer, layoutText)
  const start = Math.min(...first[0].map(([, y]) => y))
  assert.ok(Math.abs(start - layer.y - top) < 1e-7)
})

test('分批上页遗漏的剧本只提示一次，手工排字按正稿中的实际出现次数抵扣', () => {
  const project = createProject()
  const page = project.pages[0]
  const spread = blankBookPage(page, 2, true)
  project.pages.push(spread)
  spread.story = '悠：等一下。\n千代：回来吧。\n千代：回来吧。'
  const first = makeLayer('balloon', { text: '等一下。', speaker: '悠' })
  const other = makeLayer('text', { text: '回来\n吧。', visible: false })
  spread.layers = [first, other]
  const alerts = (included?: Set<string>) =>
    checkManuscript(project, layoutText, included).filter((i) => i.group === '剧本')
  assert.deepEqual(alerts(), [])
  spread.storyLinks = [
    {
      id: crypto.randomUUID(),
      anchor: storyAnchor(spread.story, 2, 6),
      targetId: first.id,
      mode: 'literal',
      scriptSpeaker: '悠',
      snapshot: lineSnapshot(first),
      note: '',
    },
  ]
  assert.deepEqual(alerts(new Set([page.id])), [])
  assert.equal(alerts().length, 1)
  assert.equal(alerts()[0].folio, 'P2–P3')
  assert.match(alerts()[0].label, /2 句.*回来吧/u)
  other.visible = true
  assert.match(alerts()[0].label, /1 句/u)
  spread.layers.push(makeLayer('text', { text: '回来吧。' }))
  assert.deepEqual(alerts(), [])
  spread.story = '悠：快走！\n千代：等我。'
  assert.equal(alerts().length, 1)
  assert.match(alerts()[0].label, /原文已改/u)
})
