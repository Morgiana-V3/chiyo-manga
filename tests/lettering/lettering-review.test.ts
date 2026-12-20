import assert from 'node:assert/strict'
import test from 'node:test'

import { applyAction } from '@/shared/actions'
import { actionSchema, createProject, makeLayer, publicationPages } from '@/shared/model'
import { layoutText } from '@/shared/lettering/text-layout'
import {
  proofEdit,
  proofFit,
  proofLayer,
  proofRows,
  replacementEdit,
  reviewConflicts,
} from '@/renderer/src/service/lettering'
import { letteringSession, letteringDrafts, review } from '@/renderer/src/store/lettering-session'

const manuscript = () => {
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
  const after = applyAction({ input: project, action: edit })
  assert.deepEqual(after.pages[0].layers[0], preview)
  const long = proofLayer(balloon, { ...edit.after, parts: ['多'.repeat(2000), '再说', '第三句'] })
  assert.equal(proofFit(long, layoutText).overflow, true)
})

test('替换只处理可编辑正文，保留草稿中的说话人及读序，不会误改锁定或未选行', () => {
  const { project, rows } = manuscript()
  const edit = proofEdit(rows[0])
  edit.after.speaker = '说话人夜车'
  edit.after.order = 3
  const result = replacementEdit({ row: rows[0], term: '夜车', value: '列车', draft: edit })
  assert.ok(result && !result.invalid)
  assert.equal(result.count, 3)
  assert.equal(result.edit.after.speaker, '说话人夜车')
  assert.deepEqual(result.edit.after.parts, ['看！', '列车，列车。', '还有列车吗？'])
  assert.deepEqual(edit.after.parts, rows[0].parts)
  assert.equal(replacementEdit({ row: rows[2], term: '夜车', value: '列车' }), undefined)
  assert.equal(
    replacementEdit({ row: rows[0], term: '夜车', value: '字'.repeat(7000) })?.invalid,
    true,
  )
  assert.equal(replacementEdit({ row: rows[0], term: '夜车', value: '夜车' }), undefined)
  assert.equal(replacementEdit({ row: rows[0], term: '', value: '车' }), undefined)
  const next = applyAction({
    input: project,
    action: actionSchema.parse({ type: 'lettering.batch', edits: [result.edit] }),
  })
  assert.equal(next.pages[0].layers[0].readingOrder, 3)
  assert.equal(next.pages[2].layers[0].text, '夜车')
  assert.equal(next.pages[3].layers[0].text, '夜车进站。')
})

test('退回原值自动清除草稿，锁定、撤稿、顺序无效和再编辑时保留冲突内容', () => {
  const { project, first, balloon, rows } = manuscript()
  try {
    const edit = proofEdit(rows[0])
    const check = () => reviewConflicts(project.pages, letteringDrafts.values()).get(rows[0].key)
    letteringSession.updateReview(edit)
    assert.equal(letteringDrafts.size, 0)
    edit.after.order = 0
    letteringSession.updateReview(edit)
    assert.match(check()!, /读序/)
    edit.after.order = 2
    letteringSession.updateReview(edit)
    assert.equal(check(), undefined)
    balloon.text = '原稿后来改了一次'
    assert.match(check()!, /原稿已修改/)
    balloon.locked = true
    assert.match(check()!, /锁定/)
    first.adopted = false
    assert.match(check()!, /正稿/)
    assert.deepEqual(letteringDrafts.get(rows[0].key)?.after.parts, rows[0].parts)
    letteringSession.updateView({ current: rows[0].key })
    letteringSession.updateReview(proofEdit(rows[0]))
    assert.equal(letteringDrafts.size, 0)
    letteringSession.updateReview(edit)
  } finally {
    letteringSession.resetReview()
  }
  assert.equal(review.current, '')
  assert.equal(letteringDrafts.size, 0)
})

test('跨页校对可以预览大段留白，跳过锁定、手绘、连体和溢出，单条收紧不改剧本和其他页', () => {
  const { project, first, balloon } = manuscript()
  const page = project.pages[3]
  const make = (extra = {}) => {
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
  const fixed = applyAction({ input: project, action })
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

test('提交校对时继续改同一句，回执只确认已提交的文字', async (context) => {
  const { editorSession, documentService } = await import('@/renderer/src/service/editor')
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const { project, rows } = manuscript()
  const submitted = proofEdit(rows[0])
  submitted.after.parts[0] = '第一稿'
  const later = proofEdit(rows[0])
  later.after.parts[0] = '第二稿'
  const saved = applyAction({
    input: project,
    action: { type: 'lettering.batch', edits: [submitted] },
  })
  const received = { project: saved, documentSession: 30 } as import('@/shared/model').HostState
  let finish!: () => void
  let start!: () => void
  const ready = new Promise<void>((resolve) => {
    start = resolve
  })
  const pending = new Promise<void>((resolve) => {
    finish = resolve
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      chiyo: {
        execute: async () => {
          start()
          await pending
          return received
        },
      },
    },
  })
  context.after(() => {
    editorSession.clear()
    if (previous) {
      Object.defineProperty(globalThis, 'window', previous)
    } else {
      Reflect.deleteProperty(globalThis, 'window')
    }
  })
  editorSession.receive({ ...received, project })
  letteringSession.updateReview(submitted)
  const applying = documentService.applyLettering([submitted])
  await ready
  letteringSession.updateReview(later)
  finish()
  assert.equal(await applying, true)
  const draft = letteringDrafts.get(rows[0].key)
  assert.equal(draft?.after.parts[0], '第二稿')
  assert.equal(draft?.before.parts[0], '第一稿')
  assert.equal(reviewConflicts(saved.pages, letteringDrafts.values()).size, 0)
})

test('提交期间撤回文字、提交失败与旧工程回执不会覆盖当前草稿', (context) => {
  context.after(letteringSession.resetReview)
  const { rows } = manuscript()
  const original = proofEdit(rows[0])
  const sent = proofEdit(rows[0])
  sent.after.parts[0] = '准备提交'
  letteringSession.updateReview(sent)
  const applied = letteringSession.beginApply({ lettering: [sent], scripts: [] })!
  letteringSession.updateReview(original)
  letteringSession.finishApply(applied, 'applied')
  assert.deepEqual(letteringDrafts.get(rows[0].key)?.after, original.after)
  assert.equal(letteringDrafts.get(rows[0].key)?.before.parts[0], '准备提交')
  letteringSession.resetReview()
  letteringSession.updateReview(sent)
  const rejected = letteringSession.beginApply({ lettering: [sent], scripts: [] })!
  letteringSession.updateReview(original)
  letteringSession.finishApply(rejected, 'rejected')
  assert.equal(letteringDrafts.size, 0)
  const stale = letteringSession.beginApply({ lettering: [sent], scripts: [] })!
  letteringSession.resetReview()
  letteringSession.updateReview(sent)
  letteringSession.finishApply(stale, 'applied')
  assert.deepEqual(letteringDrafts.get(rows[0].key)?.after, sent.after)
})
