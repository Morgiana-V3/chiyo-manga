import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ProjectStore } from '@/main/module/project'
import { createProject, makeLayer, projectSchema, type Layer } from '@/shared/model'
import { layoutText, markOffset, textUnits } from '@/shared/lettering/text-layout'
import {
  dialogueContour,
  dialoguePath,
  dialoguePolygons,
  dialogueStyles,
} from '@/shared/lettering/dialogue'
import { balloonPath, defaultTail, outlineNodes } from '@/shared/lettering/balloon-geometry'
import { preflight } from '@/shared/book/preflight'
import { layerPaperPoint } from '@/shared/panel/panel-geometry'

test('竖排替换、旋转和点号挤压保留原文及换行', () => {
  const source = '《【〈“‘甲’”〉】》～—…，。、'
  const units = textUnits({
    text: source,
    isVertical: true,
    isCombined: false,
    isRuby: false,
    isCompact: true,
  })
  assert.equal(units.map((unit) => unit.display).join(''), '︽︻︿﹃﹁甲﹂﹄﹀︼︾～︱︙︐︒︑')
  assert.equal(units.map((unit) => unit.text).join(''), source)
  assert.equal(units.find((unit) => unit.text === '～')?.rotate, true)
  const layer = makeLayer('text', { vertical: true, fontSize: 16, textPadding: 0, text: '甲，。' })
  assert.deepEqual(layoutText({ layer }).extents, [48])
  assert.deepEqual(layoutText({ layer: { ...layer, compactPunctuation: true } }).extents, [40])
})

test('紧排竖排点号按实际墨迹定位，字形原点偏移不穿进上下字格', () => {
  const layer = makeLayer('balloon', {
    balloonStyle: 'oval',
    width: 139,
    height: 284,
    fontSize: 39,
    vertical: true,
    verticalLanguage: 'zh',
    balanceDialogue: true,
    compactPunctuation: true,
    text: '还没修好。',
  })
  const layout = layoutText({ layer })
  assert.equal(layout.size, 35)
  assert.equal(layout.lines[0].map((u) => u.text).join(''), layer.text)
  const cell = layout.advance * layout.lines[0].at(-1)!.cells
  assert.equal(cell, 26.25)
  for (const [left, right, ascent, descent] of [
    [14, -5, 5, 4],
    [-5, 14, 30, -21],
    [5, 4, 10, 2],
  ]) {
    const bounds = {
      actualBoundingBoxLeft: left,
      actualBoundingBoxRight: right,
      actualBoundingBoxAscent: ascent,
      actualBoundingBoxDescent: descent,
    }
    const mark: { x: number; y: number } = markOffset({
      metrics: bounds,
      size: layout.size,
      extent: cell,
      isUpperRight: false,
    })!
    assert.equal(mark.x + (right - left) / 2, 0)
    assert.equal(mark.y + (descent - ascent) / 2, 0)
    for (const { x, y } of [
      mark,
      markOffset({ metrics: bounds, size: layout.size, extent: cell, isUpperRight: true })!,
    ]) {
      assert.ok(y - ascent > -cell / 2 && y + descent < cell / 2)
      assert.ok(x - left > -layout.size / 2 && x + right < layout.size / 2)
    }
  }
  assert.equal(
    markOffset({
      metrics: {
        actualBoundingBoxLeft: 0,
        actualBoundingBoxRight: 0,
        actualBoundingBoxAscent: 0,
        actualBoundingBoxDescent: 0,
      },
      size: 35,
      extent: cell,
      isUpperRight: false,
    }),
    undefined,
  )
  assert.equal(layoutText({ layer: { ...layer, text: '还没修好' } }).size, 39)
})

test('横排软换行遵守避头尾；显式换行与无法容纳的标点组保留', () => {
  for (const [opening, closing] of [
    ['《', '》'],
    ['【', '】'],
    ['「', '」'],
    ['『', '』'],
    ['（', '）'],
  ]) {
    const source = '甲乙' + opening + '丙' + closing + '丁。戊，己！？庚、'
    const layer = makeLayer('text', {
      text: source,
      width: 30,
      height: 250,
      fontSize: 10,
      textPadding: 0,
    })
    const lines = layoutText({ layer }).lines.map((line) => line.map((unit) => unit.text).join(''))
    assert.equal(lines.join(''), source)
    assert.ok(
      lines.every(
        (line) =>
          !line.endsWith(opening) && ![closing, '！', '？', '，', '。', '、'].includes(line[0]),
      ),
    )
    const narrow = layoutText({ layer: { ...layer, width: 10, text: '甲\n《乙》' } })
    assert.equal(narrow.overflow, true)
    assert.deepEqual(
      narrow.lines.map((line) => line.map((unit) => unit.text).join('')),
      ['甲', '《乙》'],
    )
  }
})

test('十款气泡共享轮廓、尾尖、轮廓节点和尺寸坐标', () => {
  const layer = makeLayer('balloon', { width: 160, height: 100, tails: [defaultTail()] })
  const distinct = new Set<string>()
  for (const style of Object.keys(dialogueStyles) as NonNullable<Layer['balloonStyle']>[]) {
    const balloon = { ...layer, balloonStyle: style }
    const path = dialoguePath({ layer: balloon })
    if (['burst', 'radio', 'tremble'].includes(style)) {
      const outline = outlineNodes(balloon)
      outline[0] = [1.2, 0.5]
      assert.notEqual(dialoguePath({ layer: { ...balloon, outline } }), path)
      assert.notEqual(dialoguePath({ layer: balloon, hasTails: false }), path)
      assert.notEqual(dialoguePath({ layer: { ...balloon, width: 240, height: 160 } }), path)
      const merged = dialoguePolygons({
        layer: {
          ...balloon,
          lobes: [{ x: 0.4, y: 0.3, width: 0.8, height: 0.8, text: '乙' }],
        },
      })
      assert.equal(merged.length, 1)
      distinct.add(path)
    } else if (style === 'borderless') {
      assert.equal(path, dialoguePath({ layer: balloon, hasTails: false }))
    } else {
      assert.equal(path, balloonPath({ layer: balloon }))
    }
  }
  assert.equal(distinct.size, 3)
})

test('工程归档与撤销保留合泡前的专业轮廓及自定义效果', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'chiyo-lettering-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const runtime = { root: directory, dataDirectory: directory, mode: 'test', mcpConfig: '' }
  const store = new ProjectStore(join(directory, 'editor'), runtime)
  const page = store.project.pages[0]
  const source = makeLayer('balloon', {
    balloonStyle: 'radio',
    text: '甲',
    vertical: true,
    compactPunctuation: true,
  })
  const target = makeLayer('balloon', { balloonStyle: 'burst', text: '乙' })
  const effect = makeLayer('effect', {
    pattern: 'sand',
    gradient: true,
    gradientAngle: 47,
    gradientStart: 0.8,
    gradientEnd: 0.2,
  })
  page.layers = [source, target, effect]
  const run = (action: unknown) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: crypto.randomUUID(),
    })
  run({ type: 'balloon.merge', pageId: page.id, id: source.id, otherId: target.id })
  assert.deepEqual(
    store.project.pages[0].layers.find((layer) => layer.id === target.id)?.lobes?.[0].contour,
    dialogueContour(source),
  )
  run({ type: 'history.undo' })
  assert.deepEqual(store.project.pages[0].layers, page.layers)
  store.project.board = {
    items: [
      {
        kind: 'page',
        id: crypto.randomUUID(),
        pageId: page.id,
        x: 0,
        y: 0,
        z: 0,
        width: 360,
        height: 480,
      },
    ],
  }
  run({
    type: 'board.edit',
    actions: [
      { type: 'layer.update', pageId: page.id, id: source.id, patch: { balloonStyle: 'tremble' } },
      { type: 'balloon.merge', pageId: page.id, id: source.id, otherId: target.id },
    ],
  })
  assert.deepEqual(
    store.project.pages[0].layers.find((layer) => layer.id === target.id)?.lobes?.[0].contour,
    dialogueContour({ ...source, balloonStyle: 'tremble' }),
  )
  run({ type: 'history.undo' })
  assert.deepEqual(store.project.pages[0].layers, page.layers)
  const archive = join(directory, 'book.chiyo')
  store.save(archive)
  const reopened = new ProjectStore(join(directory, 'reader'), runtime)
  reopened.open(archive)
  assert.deepEqual(reopened.project.pages[0].layers, page.layers)
  const old = createProject()
  old.pages[0].layers.push(makeLayer('balloon'), makeLayer('effect'))
  assert.deepEqual(projectSchema.parse(old), old)
})

test('格框相切按旋转后的轮廓提示；出血边、跨格、隐藏和无框泡例外', () => {
  const project = createProject()
  const page = project.pages[0]
  const panel = makeLayer('panel', { x: 200, y: 200, width: 320, height: 300, rotation: 32 })
  const [cx, cy] = layerPaperPoint(panel, [51, 150])
  const balloon = makeLayer('balloon', {
    x: cx - 50,
    y: cy - 40,
    width: 100,
    height: 80,
    rotation: 32,
    parentId: panel.id,
    balloonStyle: 'oval',
  })
  page.layers = [panel, balloon]
  const warnings = () => preflight(project).filter((issue) => issue.kind === 'balloon-tangent')
  assert.deepEqual(
    warnings().map((issue) => [issue.pageId, issue.layerId]),
    [[page.id, balloon.id]],
  )
  balloon.breakout = true
  assert.deepEqual(warnings(), [])
  balloon.breakout = false
  balloon.visible = false
  assert.deepEqual(warnings(), [])
  balloon.visible = true
  balloon.balloonStyle = 'borderless'
  assert.deepEqual(warnings(), [])
  balloon.balloonStyle = 'oval'
  Object.assign(panel, { x: 0, y: 0, rotation: 0 })
  Object.assign(balloon, { x: 1, y: 80, rotation: 0 })
  assert.deepEqual(warnings(), [])
  balloon.y = panel.height - balloon.height - 1
  assert.equal(warnings().length, 1)
})

test('重叠预检按印刷轮廓面积判定，忽略仅包围盒相交、连体和被裁掉的遮挡', () => {
  const project = createProject()
  const page = project.pages[0]
  const first = makeLayer('balloon', {
    x: 200,
    y: 200,
    width: 100,
    height: 100,
    balloonStyle: 'oval',
  })
  const next = makeLayer('balloon', { ...first, id: crypto.randomUUID(), x: 279, y: 279 })
  page.layers = [first, next]
  const overlaps = () => preflight(project).filter((issue) => issue.kind === 'balloon-overlap')
  assert.deepEqual(overlaps(), [])
  Object.assign(next, { x: 220, y: 220 })
  assert.equal(overlaps()[0]?.layerId, next.id)
  next.lobes = [{ x: 0.4, y: 0.4, width: 0.8, height: 0.8, text: '' }]
  assert.deepEqual(overlaps(), [])
  next.lobes = []
  next.balloonStyle = 'borderless'
  assert.deepEqual(overlaps(), [])
  next.balloonStyle = 'radio'
  const panel = makeLayer('panel', { x: 320, y: 320 })
  page.layers.unshift(panel)
  next.parentId = panel.id
  assert.deepEqual(overlaps(), [])
})
