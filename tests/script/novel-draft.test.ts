import { test } from 'node:test'
import assert from 'node:assert/strict'

import { draftCaptions, importNovelPrompt } from '@/shared/script/novel-draft'
import { generationInputSchema } from '@/shared/model'

test('NovelPrompt 完整分节文本保持加权画师、跨格出场、互动及各自负面，真实请求与预览共用编译', () => {
  const fields = importNovelPrompt(`[Prompt]
2::artist:sample::, manga page

[Character 1 @ B3]
girl, source#holding hands

[Character 1 Undesired Content]
glasses

[Character 3 @ 0.24,0.85]
girl, target#holding hands

[Undesired Content]
jpeg artifacts`)
  const recipe = generationInputSchema.parse({
    ...fields,
    seed: 0,
    purpose: 'page-draft',
    provider: 'nai-precise',
    artistPrompt: 'monochrome',
  })
  const actual = draftCaptions(recipe)
  assert.equal(actual.input, 'monochrome, 2::artist:sample::, manga page')
  assert.equal(actual.v4_prompt.caption.base_caption, actual.input)
  assert.deepEqual(actual.v4_prompt.caption.char_captions, [
    { char_caption: 'girl, source#holding hands', centers: [{ x: 0.3, y: 0.5 }] },
    { char_caption: 'girl, target#holding hands', centers: [{ x: 0.24, y: 0.85 }] },
  ])
  assert.equal(actual.negative_prompt, 'jpeg artifacts')
  assert.equal(actual.v4_negative_prompt.caption.char_captions[0].char_caption, 'glasses')
  assert.equal(recipe.seed, 0)
  assert.deepEqual(generationInputSchema.parse(JSON.parse(JSON.stringify(recipe))), recipe)
})
test('纯角色页面可以导入；错误位置、超过六次出场和不完整的提示词不能悄悄通过', () => {
  const only = importNovelPrompt('[Character 1 @ A1]\nshort hair')
  assert.doesNotThrow(() =>
    generationInputSchema.parse({ ...only, provider: 'nai-precise', purpose: 'page-draft' }),
  )
  assert.throws(() => generationInputSchema.parse({ prompt: '' }))
  for (const text of [
    'plain text',
    '[Prompt]\nabc\n[Prompt]\noverwrite',
    '[Character 1 @ A6]\ninvalid',
    '[Character 1 Undesired Content]\nwrong',
    Array.from({ length: 7 }, (_, i) => '[Character ' + (i + 1) + ']\nx').join('\n'),
  ]) {
    assert.throws(() => importNovelPrompt(text))
  }
})

test('从分节稿追加互动时仍让说话人的 Text 块位于末尾', () => {
  const fields = importNovelPrompt('[Prompt]\nmanga\n[Character 1 @ A1]\ngirl, Text: Wait!')
  fields.subjects[0].action = 'source#reaching'
  assert.equal(
    draftCaptions(fields).v4_prompt.caption.char_captions[0].char_caption,
    'girl, source#reaching, Text: Wait!',
  )
})
