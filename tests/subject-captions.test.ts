import { test } from 'node:test'
import assert from 'node:assert/strict'
import { generationInputSchema } from '../src/shared/model'
import { subjectCaptions } from '../src/shared/subject-captions'

test('同镜角色正负描述各自对应同一格位，兼容无角色的旧工程', () => {
  const old = generationInputSchema.parse({ prompt: 'arcade' })
  assert.deepEqual(subjectCaptions(old.subjects), { useCoords: false, positive: [], negative: [] })
  const pair = generationInputSchema.parse({
    prompt: '1girl, 1boy',
    subjects: [
      { prompt: 'bob cut', negative: 'messy hair', position: [2, 3] },
      { prompt: 'messy hair', negative: 'hairclip', position: [4, 3] },
    ],
  })
  const captions = subjectCaptions(pair.subjects)
  assert.equal(captions.useCoords, true)
  assert.deepEqual(
    captions.positive.map((char) => char.centers),
    [[{ x: 0.3, y: 0.5 }], [{ x: 0.7, y: 0.5 }]],
  )
  assert.deepEqual(
    captions.negative.map((char) => char.char_caption),
    ['messy hair', 'hairclip'],
  )
  assert.deepEqual(
    captions.negative.map((char) => char.centers),
    captions.positive.map((char) => char.centers),
  )
  assert.throws(() =>
    generationInputSchema.parse({
      prompt: 'arcade',
      subjects: [{ prompt: 'girl', position: [0, 2] }],
    }),
  )
})

test('本镜动作进入对应角色的正面描述', () => {
  const source = generationInputSchema.parse({
    prompt: 'arcade',
    subjects: [
      {
        prompt: 'girl with one barrette',
        action: 'points up',
        negative: 'two barrettes',
        position: [2, 3],
      },
      { prompt: 'boy with two tufts', negative: 'barrette', position: [4, 3] },
    ],
  }).subjects!
  const captions = subjectCaptions(source)
  assert.deepEqual(
    captions.positive.map((c) => c.char_caption),
    ['girl with one barrette, points up', 'boy with two tufts'],
  )
  assert.deepEqual(
    captions.negative.map((c) => c.char_caption),
    ['two barrettes', 'barrette'],
  )
})
