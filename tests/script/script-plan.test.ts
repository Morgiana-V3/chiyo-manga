import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { letteringOutline } from '@/shared/lettering/dialogue'
import { makeLayer, createProject, actionSchema, type Layer } from '@/shared/model'
import { outsidePanel } from '@/shared/panel/panel-geometry'
import { extractScriptEntries, scriptEntries } from '@/shared/script/script-lines'
import { storyAnchor, storyLinkIssue } from '@/shared/script/story-links'
import { planScriptLines } from '@/renderer/src/service/script'
import { layoutText } from '@/shared/lettering/text-layout'

const scene = () => {
  const project = createProject()
  const page = project.pages[0]
  const panel = makeLayer('panel', {
    x: 130,
    y: 160,
    width: 940,
    height: 800,
    rotation: 9,
    shape: 'polygon',
    vertices: [
      [0.1, 0],
      [1, 0.15],
      [0.85, 1],
      [0, 1],
    ],
  })
  page.layers.push(panel)
  page.story =
    '小满：今天会下雨吗？\n阿悠：「不会。」\n旁白：远处传来雷声。\n拟声字：轰隆！\n小满：不会。'
  const requests = scriptEntries(page).map((row) => ({ row, panelId: panel.id }))
  return { project, page, panel, requests }
}
const box = (layer: Layer) => {
  const points = letteringOutline(layer)
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  }
}
test('保留混排原文的标点、引号内外上下文与真实 UTF-16 偏移', () => {
  const source =
    '\u3000千代：  「 等一等 」阿悠：“嗯？”\r\n旁白：写着「休息」的牌子。\nhttps://example.com\n拟声: 沙沙\n“第一行\n第二行”'
  const rows = extractScriptEntries(source)
  assert.deepEqual(
    rows.map((r) => [r.speaker, r.text]),
    [
      ['千代', '等一等'],
      ['阿悠', '嗯？'],
      ['旁白', '写着「休息」的牌子。'],
      ['拟声', '沙沙'],
      ['', '第一行\n第二行'],
    ],
  )
  for (const r of rows) {
    assert.equal(source.slice(r.from, r.from + r.text.length), r.text)
  }
})

test('句首带引号的称呼、标题和引用保留全句，同一行轮流说话仍分开', () => {
  const source =
    '标题：「夏天」的第一场雨\n旁白：“好”跟“很好”不一样\n甲：「好」乙：「走吧」\n乙：「真的？」'
  const rows = extractScriptEntries(source)
  assert.deepEqual(
    rows.map((row) => [row.speaker, row.text]),
    [
      ['标题', '「夏天」的第一场雨'],
      ['旁白', '“好”跟“很好”不一样'],
      ['甲', '好'],
      ['乙', '走吧'],
      ['乙', '真的？'],
    ],
  )
  for (const row of rows) {
    assert.equal(source.slice(row.from, row.from + row.text.length), row.text)
  }
})

test('同格多句在斜边和旋转格内避让已有台词及尾巴，支持横排竖排与拟声', () => {
  for (const direction of ['rtl', 'ltr'] as const) {
    for (const isVertical of [true, false]) {
      const { page, panel, requests } = scene()
      const caption = makeLayer('balloon', {
        parentId: panel.id,
        balloonStyle: 'caption',
        x: 350,
        y: 450,
        width: 205,
        height: 130,
        locked: true,
      })
      page.layers.push(caption)
      const { entries, failed } = planScriptLines({
        page,
        requests,
        direction,
        isVertical: isVertical,
      })
      assert.deepEqual([...failed], [])
      assert.equal(entries.length, 5)
      assert.equal(entries[0].layer.vertical, isVertical)
      assert.equal(entries[2].layer.balloonStyle, 'caption')
      assert.ok(entries[3].layer.soundCurve)
      const boxes = [box(caption)]
      for (const { layer } of entries) {
        assert.ok(letteringOutline(layer).every((p) => !outsidePanel(panel, p)))
        if (!layer.soundCurve) {
          assert.equal(layoutText({ layer }).overflow, false)
        }
        const a = box(layer)
        for (const b of boxes) {
          assert.ok(
            a.left >= b.right || a.right <= b.left || a.top >= b.bottom || a.bottom <= b.top,
          )
        }
        boxes.push(a)
      }
      assert.equal(page.layers.length, 2)
    }
  }
})
test('拖入原稿按落点定位，点选自动从阅读方向开始，超小画格不截字', () => {
  const { page, panel, requests } = scene()
  panel.rotation = 0
  panel.shape = 'rectangle'
  const entry = requests[0]
  const layer = planScriptLines({
    page,
    requests: [{ ...entry, point: { x: 550, y: 460 } }],
    direction: 'rtl',
  }).entries[0].layer
  assert.equal(layer.x + layer.width / 2, 550)
  assert.equal(layer.y + layer.height / 2, 460)
  assert.ok(
    planScriptLines({ page, requests: [entry], direction: 'rtl' }).entries[0].layer.x >
      planScriptLines({ page, requests: [entry], direction: 'ltr' }).entries[0].layer.x,
  )
  panel.width = panel.height = 48
  assert.match(
    planScriptLines({ page, requests: [entry], direction: 'rtl' }).failed.get(entry.row.from)!,
    /空间不足/u,
  )
  panel.locked = true
  assert.match(
    planScriptLines({ page, requests: [entry], direction: 'rtl' }).failed.get(entry.row.from)!,
    /锁定/u,
  )
})
test('提交一批台词只写一个版本，复用原句约束且不会覆盖画面链接', () => {
  const { project, page, panel, requests } = scene()
  const { entries } = planScriptLines({ page, requests, direction: 'rtl' })
  page.storyLinks = [
    {
      id: crypto.randomUUID(),
      targetId: panel.id,
      mode: 'visual',
      snapshot: '0'.repeat(64),
      anchor: storyAnchor(page.story!, entries[0].link.anchor.at, entries[0].link.anchor.at + 8),
      note: '',
    },
  ]
  assert.equal(scriptEntries(page).filter((l) => l.placed).length, 0)
  const batch = actionSchema.parse({ type: 'story.place-batch', pageId: page.id, entries })
  const next = applyAction({ input: project, action: batch })
  const result = next.pages[0]
  assert.equal(next.revision, project.revision + 1)
  assert.equal(result.storyLinks?.length, 6)
  assert.equal(scriptEntries(result).filter((l) => l.placed).length, 5)
  for (const e of entries) {
    assert.equal(storyLinkIssue(result, e.link), '')
  }
  const retry = planScriptLines({ page, requests, direction: 'rtl' })
  assert.throws(
    () =>
      applyAction({
        input: next,
        action: { type: 'story.place-batch', pageId: page.id, entries: retry.entries },
      }),
    /已上页/u,
  )
  assert.throws(
    () =>
      applyAction({
        input: project,
        action: {
          type: 'story.place-batch',
          pageId: page.id,
          entries: [entries[1], retry.entries[1]],
        },
      }),
    /重复/u,
  )
  entries[4].layer.text = '悄悄改动'
  assert.throws(
    () =>
      applyAction({
        input: project,
        action: { type: 'story.place-batch', pageId: page.id, entries },
      }),
    /台词/u,
  )
  assert.equal(page.layers.length, 1)
  assert.equal(page.storyLinks.length, 1)
  panel.locked = true
  assert.throws(() => applyAction({ input: project, action: batch }), /锁定/u)
})
