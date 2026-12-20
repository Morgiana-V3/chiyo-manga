import assert from 'node:assert/strict'
import { join } from 'node:path'
import { test } from 'node:test'
import sharp from 'sharp'

import { boardChat } from '@/renderer/src/store/board-chat'
import {
  canvasStrips,
  drawStrip,
  frameFile,
  listFrame,
  starterGroups,
  starterQuestion,
  type Frame,
} from '@/renderer/src/service/library'
import { techniqueArt } from '@/shared/library/technique-art'
import { libraryReferenceName } from '@/shared/library/technique-reference'

test('两种侧栏覆盖全部分镜示例，卡片均可引用，三种取景不超出原稿', async () => {
  const cards = starterGroups.flat()
  assert.deepEqual(cards.map(({ id }) => id).sort(), Object.keys(techniqueArt).sort())
  for (const card of cards) {
    const { technique, prompt, detail } = starterQuestion(card)
    assert.ok(libraryReferenceName(technique) && prompt && detail, card.id)
    assert.equal(frameFile(listFrame(card)), frameFile(card))
  }
  for (const strip of canvasStrips) {
    assert.equal(strip.length, 3)
  }
  for (const frame of [...cards, ...cards.map(listFrame), ...canvasStrips.flat()]) {
    const file = frameFile(frame)
    const { width, height } = await sharp(join('src/renderer/public/reference', file)).metadata()
    const [x, y, w, h] = frame.crop
    assert.ok(x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= width && y + h <= height, file)
  }
})

const distinct = (before: Frame[], after: Frame[]) => {
  const previous = new Set(before.map(({ id }) => id))
  assert.equal(after.length, 3)
  for (const frame of after) {
    assert.ok(!previous.has(frame.id), frame.id)
  }
}

test('换一组与新建对话避开当前示例，来回切换画布保留图组及草稿', () => {
  const chat = boardChat('project', undefined, ['second'])
  const first = chat.conversation.value
  first.draft.push({ type: 'text', text: '雨停了' })
  const strip = chat.strip.value
  const cards = first.starters
  distinct(strip, cards)
  chat.shuffleStarters()
  distinct([...strip, ...cards], first.starters)
  assert.equal(chat.strip.value, strip)
  const current = first.starters
  chat.shuffleStrip()
  distinct([...strip, ...current], chat.strip.value)
  assert.equal(first.starters, current)
  const next = chat.newThread()
  distinct([...chat.strip.value, ...current], next.starters)
  chat.conversations.value.unshift(next)
  chat.activeId.value = next.id
  chat.shuffleStarters()
  const second = boardChat('project', 'second', ['second'])
  distinct(chat.strip.value, second.strip.value)
  const restored = boardChat('project', undefined, ['second'])
  assert.equal(restored, chat)
  restored.activeId.value = first.id
  assert.equal(restored.conversation.value.starters, current)
  assert.deepEqual(first.draft, [{ type: 'text', text: '雨停了' }])
})

test('历史对话用过全部分镜时仍可切换画布插图', () => {
  const all = starterGroups.flat()
  for (const strip of canvasStrips) {
    distinct(strip, drawStrip(strip, all))
  }
})
