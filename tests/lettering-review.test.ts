import assert from 'node:assert/strict'
import test from 'node:test'
import { applyAction } from '../src/shared/actions'
import { actionSchema, createProject, makeLayer, publicationPages } from '../src/shared/model'
import { layoutText } from '../src/shared/text-layout'
import {
  proofEdit,
  proofFit,
  proofLayer,
  proofRows,
  replacementEdit,
  reviewConflicts,
} from '../src/renderer/src/lettering-review'
import {
  letteringDrafts,
  resetReview,
  review,
  updateReview,
} from '../src/renderer/src/lettering-session'

function manuscript() {
  const project = createProject()
  const first = project.pages[0]
  const balloon = makeLayer('balloon', {
    speaker: '小晴',
    text: '夜车，夜车。',
    readingOrder: 1,
    balloonStyle: 'oval',
    width: 240,
    height: 260,
    fontSize: 26,
    lobes: [
      { x: 0.6, y: 0.4, width: 0.8, height: 0.6, text: '还有夜车吗？' },
      { x: 0, y: 0, width: 0.5, height: 0.5, text: '看！', beforeBody: true },
    ],
  })
  first.layers = [balloon, makeLayer('text', { text: '', readingOrder: 1 })]
  project.pages.push({ ...first, id: crypto.randomUUID(), layers: [], adopted: false })
  project.pages.push({
    ...first,
    id: crypto.randomUUID(),
    width: 2400,
    spread: true,
    layers: [makeLayer('text', { text: '夜车', locked: true })],
  })
  project.pages.push({
    ...first,
    id: crypto.randomUUID(),
    layers: [makeLayer('text', { text: '夜车进站。' })],
  })
  const rows = publicationPages(project).flatMap((page) => proofRows(page, layoutText))
  return { project, first, balloon, rows }
}

test('校对页码遵循正式跨页，识别重复读序和空行，预览与分瓣顺序一致', () => {
  const { project, balloon, rows } = manuscript()
  assert.deepEqual(
    rows.map((row) => row.folio),
    ['P1', 'P1', 'P2–P3', 'P4'],
  )
  assert.ok(rows[0].issues.includes('格内读序重复'))
  assert.ok(rows[1].issues.includes('空白文字'))
  assert.deepEqual(rows[0].parts, ['看！', '夜车，夜车。', '还有夜车吗？'])
  const edit = proofEdit(rows[0])
  edit.after.parts = ['先说', '再说', '第三句']
  edit.after.speaker = '阿蓝'
  edit.after.order = 2
  const preview = proofLayer(balloon, edit.after)
  assert.equal(balloon.lobes?.[1].text, '看！')
  assert.equal(preview.lobes?.[1].text, '先说')
  assert.equal(preview.text, '再说')
  assert.equal(preview.lobes?.[0].text, '第三句')
  const after = applyAction(project, edit)
  assert.deepEqual(after.pages[0].layers[0], preview)
  const long = proofLayer(balloon, { ...edit.after, parts: ['多'.repeat(2000), '再说', '第三句'] })
  assert.equal(proofFit(long, layoutText).overflow, true)
})

test('替换只处理可编辑正文，保留草稿中的说话人及读序，不会误改锁定或未选行', () => {
  const { project, rows } = manuscript()
  const edit = proofEdit(rows[0])
  edit.after.speaker = '说话人夜车'
  edit.after.order = 3
  const result = replacementEdit(rows[0], '夜车', '列车', edit)
  assert.ok(result && !result.invalid)
  assert.equal(result.count, 3)
  assert.equal(result.edit.after.speaker, '说话人夜车')
  assert.deepEqual(result.edit.after.parts, ['看！', '列车，列车。', '还有列车吗？'])
  assert.deepEqual(edit.after.parts, rows[0].parts)
  assert.equal(replacementEdit(rows[2], '夜车', '列车'), undefined)
  assert.equal(replacementEdit(rows[0], '夜车', '字'.repeat(7000))?.invalid, true)
  assert.equal(replacementEdit(rows[0], '夜车', '夜车'), undefined)
  assert.equal(replacementEdit(rows[0], '', '车'), undefined)
  const next = applyAction(
    project,
    actionSchema.parse({ type: 'lettering.batch', edits: [result.edit] }),
  )
  assert.equal(next.pages[0].layers[0].readingOrder, 3)
  assert.equal(next.pages[2].layers[0].text, '夜车')
  assert.equal(next.pages[3].layers[0].text, '夜车进站。')
})

test('退回原值自动清除草稿，锁定、撤稿、顺序无效和再编辑时保留冲突内容', () => {
  const { project, first, balloon, rows } = manuscript()
  try {
    const edit = proofEdit(rows[0])
    const check = () => reviewConflicts(project.pages, letteringDrafts.values()).get(rows[0].key)
    updateReview(edit)
    assert.equal(letteringDrafts.size, 0)
    edit.after.order = 0
    updateReview(edit)
    assert.match(check()!, /读序/)
    edit.after.order = 2
    updateReview(edit)
    assert.equal(check(), undefined)
    balloon.text = '原稿后来改了一次'
    assert.match(check()!, /原稿已修改/)
    balloon.locked = true
    assert.match(check()!, /锁定/)
    first.adopted = false
    assert.match(check()!, /正稿/)
    assert.deepEqual(letteringDrafts.get(rows[0].key)?.after.parts, rows[0].parts)
    review.current = rows[0].key
    updateReview(proofEdit(rows[0]))
    assert.equal(letteringDrafts.size, 0)
    updateReview(edit)
  } finally {
    resetReview()
  }
  assert.equal(review.current, '')
  assert.equal(letteringDrafts.size, 0)
})

test('跨页校对可以预览大段留白，跳过锁定、手绘、连体和溢出，单条收紧不改剧本和其他页', () => {
  const { project, first, balloon } = manuscript()
  const page = project.pages[3]
  function make(extra = {}) {
    return makeLayer('balloon', {
      text: '两句\n话',
      speaker: '甲',
      fontSize: 36,
      balloonStyle: 'oval',
      width: 260,
      height: 537,
      ...extra,
    })
  }
  const note = make({ tails: [{ tip: [0.8, 1.2], bend: [0.65, 0.94], width: 0.2 }] })
  const blank = make({ text: '' })
  page.layers = [
    note,
    blank,
    make({ locked: true }),
    make({ width: 70, height: 60, text: '一'.repeat(100) }),
    make({ balloonStyle: 'borderless' }),
  ]
  const snapshot = structuredClone(project)
  const rows = publicationPages(project).flatMap((p) => proofRows(p, layoutText))
  assert.equal(rows.find((r) => r.layer.id === balloon.id)?.spacing, undefined)
  const suggestions = rows.filter((r) => r.spacing)
  assert.equal(suggestions.length, 1)
  assert.equal(suggestions[0].layer.id, note.id)
  assert.deepEqual(project, snapshot)
  const action = actionSchema.parse({
    type: 'layer.update',
    pageId: page.id,
    id: note.id,
    patch: suggestions[0].spacing,
  })
  const fixed = applyAction(project, action)
  const changed = fixed.pages[3].layers[0]
  assert(changed.height < note.height && changed.width <= note.width)
  assert.equal(changed.text, note.text)
  assert.equal(changed.fontSize, note.fontSize)
  assert.equal(changed.speaker, note.speaker)
  assert.equal(changed.readingOrder, note.readingOrder)
  assert.equal(fixed.pages[3].story, page.story)
  assert.deepEqual(fixed.pages[0].layers, first.layers)
  assert.equal(
    publicationPages(fixed)
      .flatMap((p) => proofRows(p, layoutText))
      .filter((r) => r.spacing).length,
    0,
  )
})
