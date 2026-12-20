import test from 'node:test'
import assert from 'node:assert/strict'

import {
  storyAnchor,
  resolveStoryAnchor,
  storyCoverage,
  storyLinkIssue,
  lineSnapshot,
  type StoryLink,
} from '@/shared/script/story-links'
import { createProject, makeLayer } from '@/shared/model'
import { applyAction } from '@/shared/actions'

test('原文增删后能找到唯一片段，重复文本需要原上下文，重叠区段只计一次', () => {
  const s = '她等一等。他伸手，她等一等。'
  const a = storyAnchor(s, 8, 12)
  assert.equal(resolveStoryAnchor(s, a), 8)
  assert.equal(resolveStoryAnchor('她等一等。', a), -1)
  const t = '他把零食推给她。'
  const first = storyAnchor(t, 0, 5)
  const second = storyAnchor(t, 2, 7)
  assert.equal(resolveStoryAnchor('停顿后，' + t, first), 4)
  assert.deepEqual(
    [storyCoverage(t, [first, second]).covered, storyCoverage(t, [first, second]).total],
    [7, 7],
  )
})
test('引句、改编及动作分开核对，台词、说话人或实际画格改变会留下待复核原因', () => {
  const p = createProject()
  const page = p.pages[0]
  page.story = '让他别等。“别等。”'
  const line = makeLayer('balloon', { text: '别等。', speaker: '瑞穗' })
  const panel = makeLayer('panel')
  page.layers.push(line, panel)
  const link: StoryLink = {
    id: crypto.randomUUID(),
    mode: 'literal',
    targetId: line.id,
    anchor: storyAnchor(page.story, 5, 10),
    snapshot: lineSnapshot(line),
    note: '',
  }
  assert.equal(storyLinkIssue(page, link), '')
  assert.match(storyLinkIssue(page, { ...link, anchor: storyAnchor(page.story, 0, 4) }), /不同/)
  const adapted = { ...link, mode: 'adapt' as const, anchor: storyAnchor(page.story, 0, 4) }
  const q = applyAction({
    input: p,
    action: { type: 'story.link.set', pageId: page.id, link: adapted },
  })
  assert.equal(q.pages[0].storyLinks?.length, 1)
  line.speaker = '满月'
  assert.match(storyLinkIssue(page, adapted), /说话人/)
  const frame = {
    ...adapted,
    mode: 'visual' as const,
    targetId: panel.id,
    snapshot: 'a'.repeat(64),
  }
  assert.equal(storyLinkIssue(page, frame, frame.snapshot), '')
  assert.match(storyLinkIssue(page, frame, 'b'.repeat(64)), /画格已变/)
  panel.draft = true
  assert.match(storyLinkIssue(page, frame), /未出稿/)
})
