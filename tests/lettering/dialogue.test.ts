import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createProject, makeLayer } from '@/shared/model'
import { applyAction } from '@/shared/actions'
import { pageLettering, auditDialogue } from '@/shared/lettering/dialogue'
import { parseStory, scriptPages } from '@/shared/script/story-layout'

test('成页对白按格和气泡顺序，排除隐藏字与旁白，连体及断行可与引文核对', () => {
  const p = createProject().pages[0]
  const panel = makeLayer('panel', { readingOrder: 1 })
  const a = makeLayer('balloon', {
    text: '你不是吃过\n晚饭？',
    parentId: panel.id,
    readingOrder: 1,
  })
  const b = makeLayer('balloon', {
    text: '那是几点的事了。',
    lobes: [{ x: 1, y: 1, width: 1, height: 1, text: '先让开，烫。' }],
    parentId: panel.id,
    readingOrder: 2,
  })
  const no = makeLayer('group', { visible: false })
  const cap = makeLayer('balloon', {
    text: '关上门。',
    balloonStyle: 'caption',
    parentId: panel.id,
  })
  p.layers = [panel, b, no, makeLayer('balloon', { text: '藏起来', folderId: no.id }), a, cap]
  const story = '“你不是吃过晚饭？”“那是几点的事了。先让开，烫。”'
  const inspect = (s = story) => auditDialogue(s, pageLettering(p)).map((r) => r.status)
  assert.deepEqual(inspect(), ['顺序相符', '顺序相符'])
  assert.deepEqual(inspect(story + '“你不是吃过晚饭？”'), ['顺序相符', '顺序相符', '未逐字对应'])
  a.readingOrder = 3
  assert.deepEqual(inspect(), ['顺序有变', '顺序有变'])
  b.lobes![0].text = '先让开。'
  assert.deepEqual(inspect(), ['顺序相符', '未逐字对应'])
  assert.equal(pageLettering(p).length, 3)
})
test('修改另一页的连体台词保留几何与选页；陈旧文本及锁定图层拒绝写入', () => {
  const project = createProject()
  const shots = parseStory('“你好。”')
  shots[0].lines[0].speaker = '瑞穗'
  const [p] = scriptPages({
    shots,
    paper: project.pages[0],
    title: '夜间',
    perPage: 1,
    layout: 'grid',
    isRtl: true,
  })
  project.pages.push(p)
  const l = p.layers.find((l) => l.kind === 'balloon')!
  assert.equal(l.speaker, '瑞穗')
  l.lobes = [{ x: 1, y: 0, width: 0.8, height: 0.8, text: '进来。' }]
  const a = {
    type: 'lettering.edit' as const,
    pageId: p.id,
    id: l.id,
    before: { parts: ['你好。', '进来。'], speaker: '瑞穗', order: 1 },
    after: { parts: ['你好。', '进来吧。'], speaker: '满月', order: 2 },
  }
  const next = applyAction({ input: project, action: a })
  assert.equal(next.activePageId, project.activePageId)
  assert.deepEqual(next.pages[1].layers[1].lobes, [{ ...l.lobes[0], text: '进来吧。' }])
  assert.equal(next.pages[1].layers[1].speaker, '满月')
  assert.throws(() => applyAction({ input: next, action: a }), /已修改/)
  l.locked = true
  assert.throws(() => applyAction({ input: project, action: a }), /解锁/)
})
