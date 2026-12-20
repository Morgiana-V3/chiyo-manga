import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { ProjectStore } from '@/main/module/project'
import { applyAction } from '@/shared/actions'
import {
  actionSchema,
  createProject,
  makeLayer,
  type Action,
  type Page,
  type ScriptCorrection,
} from '@/shared/model'
import { scriptEntries } from '@/shared/script/script-lines'
import { storyAnchor, storyLinkIssue, updateStory } from '@/shared/script/story-links'
import { reconcileScript, scriptDifferences } from '@/shared/script/script-reconcile'
import { planScriptLines } from '@/renderer/src/service/script'
import { compareDialogue } from '@/renderer/src/tool/script-comparison'

const placed = (story = '小满：上车吗？\n阿悠：「等等！」\n旁白：夜幕落下。\n拟声：哐当') => {
  const project = createProject()
  const page = project.pages[0]
  const panel = makeLayer('panel', { x: 50, y: 70, width: 1100, height: 1500 })
  page.layers.push(panel)
  page.story = story
  const { entries, failed } = planScriptLines({
    page,
    requests: scriptEntries(page).map((row) => ({ row, panelId: panel.id })),
    direction: 'rtl',
  })
  assert.deepEqual([...failed], [])
  const next = applyAction({
    input: project,
    action: { type: 'story.place-batch', pageId: page.id, entries },
  })
  return { project: next, page: next.pages[0], panel }
}
const target = (page: Page, i: number) => {
  return page.layers.find((l) => l.id === page.storyLinks![i].targetId)!
}
const edit = ({
  page,
  index: i,
  mode = 'literal',
  j = i,
}: {
  page: Page
  index: number
  mode?: 'adapt' | 'literal'
  j?: number
}) => {
  return { id: page.storyLinks![i].id, mode, from: scriptEntries(page)[j].from }
}
test('剧本首尾补字及换角色都需核对，原句仍在原位时禁止重复上页', () => {
  const { project, page, panel } = placed()
  for (const link of page.storyLinks!) {
    delete link.scriptSpeaker
  }
  const story = '小满：快上车吗？\n千代：「等等！」\n旁白：夜幕落下。风停了。\n拟声：哐当'
  const next = applyAction({
    input: project,
    action: { type: 'page.update', pageId: page.id, patch: { story } },
  })
  const result = next.pages[0]
  const rows = scriptEntries(result)
  assert.ok(rows.every((l) => l.placed))
  assert.deepEqual(
    scriptDifferences(result).map((row) => row.issue),
    ['剧本原句已修改', '剧本说话人已修改', '剧本原句已修改'],
  )
  assert.equal(page.storyLinks![0].scriptSpeaker, undefined)
  assert.equal(result.storyLinks![0].scriptSpeaker, '小满')
  assert.equal(target(result, 0).text, '上车吗？')
  const retry = planScriptLines({
    page: result,
    requests: [{ row: rows[0], panelId: panel.id }],
    direction: 'rtl',
  })
  assert.equal(retry.entries.length, 1)
  assert.throws(
    () =>
      applyAction({
        input: next,
        action: { type: 'story.place', pageId: page.id, ...retry.entries[0] },
      }),
    /已上页/u,
  )
  const revised = reconcileScript(
    result,
    [],
    [
      edit({ page: result, index: 0 }),
      edit({ page: result, index: 1 }),
      edit({ page: result, index: 2, mode: 'adapt' }),
    ],
  )
  assert.equal(target(revised, 0).text, '快上车吗？')
  assert.equal(target(revised, 1).speaker, '千代')
  assert.equal(target(revised, 1).name, '千代 · 原文')
  assert.equal(target(revised, 2).text, '夜幕落下。')
  assert.equal(scriptDifferences(revised).length, 0)
})
test('重写整句后手动重配，改写许可只针对当前成页和剧本，解除关系不删除图层', () => {
  const { project, page } = placed()
  const original = target(page, 0)
  original.readingOrder = 4
  original.name = '右上对白'
  original.vertical = true
  page.storyLinks![0].note = '换气'
  const after = '小满：要出发了。\n阿悠：「下一班吧。」\n旁白：夜幕落下。\n拟声：哐当'
  const next = applyAction({
    input: project,
    action: {
      type: 'lettering.batch',
      edits: [{ type: 'story.edit', pageId: page.id, name: page.name, before: page.story!, after }],
    },
  })
  const paper = next.pages[0]
  assert.ok(scriptDifferences(paper).every((row) => !row.entry))
  const edits: ScriptCorrection[] = [
    edit({ page: paper, index: 0 }),
    edit({ page: paper, index: 1, mode: 'adapt' }),
    { id: paper.storyLinks![3].id, mode: 'unlink' },
  ]
  const proof = reconcileScript(paper, [], edits)
  assert.deepEqual(target(proof, 0), { ...original, text: '要出发了。' })
  assert.deepEqual(target(proof, 1), target(page, 1))
  assert.equal(proof.storyLinks![0].note, '换气')
  assert.equal(proof.storyLinks![1].mode, 'adapt')
  assert.equal(proof.storyLinks![1].anchor.text, '下一班吧。')
  assert.equal(proof.storyLinks!.length, 3)
  assert.equal(proof.layers.length, page.layers.length)
  const changed = applyAction({
    input: next,
    action: actionSchema.parse({ type: 'story.reconcile', pageId: paper.id, edits }),
  })
  assert.deepEqual(changed.pages[0], proof)
  assert.equal(changed.revision, next.revision + 1)
  assert.deepEqual(scriptDifferences(proof), [])
  assert.equal(scriptEntries(proof).filter((e) => !e.placed).length, 1)
  // 预演和提交后都应保留原页。
  assert.equal(target(paper, 0).text, '上车吗？')
  const edited = structuredClone(proof)
  target(edited, 1).text = '改主意了'
  assert.match(storyLinkIssue(edited, edited.storyLinks![1]), /需复核/u)
  updateStory(proof, after.replace('阿悠', '站长'))
  assert.match(storyLinkIssue(proof, proof.storyLinks![1]), /说话人/u)
})
test('重复句只允许精确定位，手动选段和画面对应沿用原有的范围', () => {
  const { page, panel } = placed('小满：嗯。\n阿悠：嗯。')
  updateStory(page, '小满：好。\n阿悠：嗯。')
  assert.ok(scriptDifferences(page).every((row) => !row.entry))
  const linked = reconcileScript(
    page,
    [],
    [edit({ page, index: 0 }), edit({ page, index: 1, mode: 'adapt' })],
  )
  assert.equal(scriptDifferences(linked).length, 0)
  assert.equal(target(linked, 1).text, '嗯。')
  const old = linked.storyLinks![0]
  delete old.scriptSpeaker
  old.anchor = storyAnchor(linked.story!, 3, 4)
  old.mode = 'adapt'
  const visual = {
    ...old,
    id: randomUUID(),
    mode: 'visual' as const,
    targetId: panel.id,
    snapshot: 'a'.repeat(64),
  }
  linked.storyLinks!.push(visual)
  updateStory(linked, linked.story! + '\n雨停了')
  assert.equal(old.scriptSpeaker, undefined)
  target(linked, 0).text = '这样也好。'
  const [row] = scriptDifferences(linked)
  assert.equal(row.excerpt?.text, '好')
  const approved = reconcileScript(
    linked,
    [],
    [{ id: old.id, mode: 'adapt', from: row.entry!.from }],
  )
  assert.equal(approved.storyLinks![0].anchor.text, '好')
  assert.deepEqual(approved.storyLinks![2], visual)
  assert.equal(scriptDifferences(approved).length, 0)
  assert.throws(() => reconcileScript(linked, [], [{ id: visual.id, mode: 'unlink' }]), /原句对应/u)
})
test('拒绝占用其他原句和重复操作，跨行冲突不会提前写入任何气泡', () => {
  const { project, page } = placed()
  updateStory(page, page.story!.replace('上车吗？', '快上车吗？'))
  const run = (edits: ScriptCorrection[]) =>
    applyAction({ input: project, action: { type: 'story.reconcile', pageId: page.id, edits } })
  const first = edit({ page, index: 0 })
  assert.throws(() => run([first, first]), /一次/u)
  assert.throws(() => run([edit({ page, index: 0, mode: 'literal', j: 1 })]), /已对应/u)
  assert.throws(() => run([first, edit({ page, index: 1, mode: 'literal', j: 0 })]), /已对应/u)
  assert.throws(() => run([first, { ...edit({ page, index: 1 }), from: 0 }]), /重新选择/u)
  target(page, 1).locked = true
  assert.throws(() => run([first, edit({ page, index: 1 })]), /解锁/u)
  assert.equal(target(page, 0).text, '上车吗？')
  target(page, 1).locked = false
  target(page, 1).visible = false
  assert.throws(() => run([edit({ page, index: 1, mode: 'adapt' })]), /移除或隐藏/u)
  const missing = target(page, 1)
  page.layers = page.layers.filter((l) => l.id !== missing.id)
  const unlinked = run([{ id: page.storyLinks![1].id, mode: 'unlink' }])
  assert.equal(scriptDifferences(unlinked.pages[0]).length, 1)
})
test('绑定角色、连体气泡和拟声字的限制不会被采用剧本绕过', () => {
  const { page } = placed()
  target(page, 0).speakerDesignId = randomUUID()
  updateStory(page, page.story!.replace('小满', '小桐').replace('哐当', '嗡'.repeat(97)))
  assert.throws(() => reconcileScript(page, [], [edit({ page, index: 0 })]), /人物设计/u)
  assert.throws(() => reconcileScript(page, [], [edit({ page, index: 3 })]), /拟声/u)
  target(page, 1).lobes = [{ x: 0, y: 1, width: 1, height: 1, text: '别走！' }]
  assert.throws(() => reconcileScript(page, [], [edit({ page, index: 1 })]), /连体/u)
  const result = reconcileScript(page, [], [edit({ page, index: 1, mode: 'adapt' })])
  assert.deepEqual(target(result, 1), target(page, 1))
})
test('整批核对可撤销、重做，工程重开后保留说话人和原文对应', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-reconcile-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const { project, page } = placed()
  updateStory(page, page.story!.replace('小满', '小桐').replace('等等！', '请等等！'))
  store.replace({ project })
  const run = (action: Action) =>
    store.execute({
      input: action,
      expectedRevision: store.project.revision,
      operationId: randomUUID(),
    })
  run({
    type: 'story.reconcile',
    pageId: page.id,
    edits: [edit({ page, index: 0 }), edit({ page, index: 1, mode: 'adapt' })],
  })
  assert.equal(scriptDifferences(store.project.pages[0]).length, 0)
  run({ type: 'history.undo' })
  assert.equal(scriptDifferences(store.project.pages[0]).length, 2)
  run({ type: 'history.redo' })
  const file = join(root, 'dialogue.chiyo')
  store.save(file)
  store.open(file)
  const saved = store.project.pages[0]
  assert.equal(target(saved, 0).speaker, '小桐')
  assert.equal(saved.storyLinks![1].mode, 'adapt')
  assert.equal(scriptDifferences(saved).length, 0)
})
test('对照标记保留组合字和表情，多个替换分开显示，长句限制比对空间', () => {
  const { printed, script } = compareDialogue('千代 · 🚂快到站了。', '小满 · 🚂快到站啦。')
  assert.deepEqual(
    printed.filter((r) => r.changed).map((r) => r.text),
    ['千代', '了'],
  )
  assert.deepEqual(
    script.filter((r) => r.changed).map((r) => r.text),
    ['小满', '啦'],
  )
  assert.deepEqual(compareDialogue('👨‍👧嗯', '👨‍👧‍👧嗯').script[0], { text: '👨‍👧‍👧', changed: true })
  const long = compareDialogue('abc' + 'a'.repeat(5000) + '。', 'abc' + 'b'.repeat(5000) + '。')
  assert.deepEqual(
    long.printed.map((r) => r.text.length),
    [3, 5000, 1],
  )
})
