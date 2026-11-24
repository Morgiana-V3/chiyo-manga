import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID, createHash } from 'node:crypto'
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import sharp from 'sharp'
import { createProject, assetSchema, type Asset, type Project } from '../src/shared/model'
import { applyAction } from '../src/shared/actions'
import { draftFrame, editContext, isReference, panelSignature } from '../src/shared/draft-studio'
import { cropEdited, editSize, openAIEdit, preparePanel } from '../src/main/panel-edit'
function asset(kind: Asset['kind'], name: string) {
  const id = randomUUID()
  return assetSchema.parse({
    id,
    familyId: id,
    kind,
    name,
    width: 512,
    height: 512,
    sha256: 'a'.repeat(64),
    sourceName: 'test',
    createdAt: '',
    provenance: '本地导入',
  })
}
function setup() {
  const p = createProject()
  const base = asset('artwork', '草稿')
  const person = asset('character', '角色')
  const style = asset('style', '印刷风格')
  p.assets = [base, person, style]
  const confirm = {
    type: 'draft.confirm' as const,
    pageId: randomUUID(),
    assetId: base.id,
    styleId: style.id,
    confirmedAt: new Date().toISOString(),
    name: '作者定稿',
    width: 1024,
    toneLpi: 60,
  }
  const approved = applyAction(p, confirm)
  const id = randomUUID()
  const frame = draftFrame(
    [
      [32, 32],
      [288, 32],
      [224, 224],
      [32, 224],
    ],
    randomUUID(),
  )
  const cut = { type: 'draft.cut' as const, pageId: p.pages[0].id, panelId: id, frame }
  const result = applyAction(approved, cut)
  const pg = result.pages[0]
  const panel = pg.layers.find((l) => l.id === id)!
  const edit = {
    pageId: pg.id,
    panelId: id,
    draftId: base.id,
    signature: panelSignature(pg, panel),
    instruction: '替换左侧人物，保留动作和阴影',
    referenceIds: [person.id, style.id],
  }
  return { p, base, person, style, approved, cut, result, pg, panel, edit, confirm }
}
test('作者锚定后按源像素划格，保留页外构图。旧生成结果独立于正式参考库', () => {
  const { p, base, person, approved, cut, result, pg, panel, edit, confirm } = setup()
  assert.throws(() => applyAction(p, cut), /确认/)
  assert.equal(approved.pages.length, 1)
  assert.equal(pg.layers[0].locked, true)
  assert.equal(pg.layers[0].assetId, base.id)
  assert.equal(panel.width, 512)
  assert.deepEqual(result.pages[0].layers[2].sourceCrop, [32 / 512, 32 / 512, 288 / 512, 224 / 512])
  const extra = applyAction(result, confirm)
  assert.equal(extra.pages.length, 2)
  assert.deepEqual(extra.pages[0], pg)
  const legacy = { ...result, generations: [{ resultAssetId: person.id }] } as Project
  assert.equal(isReference(legacy, person), false)
  assert.equal(isReference(legacy, { ...person, libraryRole: 'reference' }), true)
  assert.equal(isReference(result, base), false)
  assert.throws(() => editContext(legacy, edit), /参考素材库/)
  assert.throws(() => editContext(result, { ...edit, referenceIds: [person.id] }), /画风/)
  const modified = structuredClone(result)
  modified.pages[0].layers[1].width++
  assert.throws(() => editContext(modified, edit), /已改变/)
})
test('GPT 编辑只发送遮罩后的单格、所选设计与网点标尺，返图按原生尺寸验证，手动采用只更新本格', async () => {
  const { base, person, style, result, pg, panel, edit } = setup()
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-panel-edit-'))
  try {
    const raster = await sharp({
      create: { width: 512, height: 512, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer()
    for (const a of [base, person, style]) await writeFile(join(dir, a.id), raster)
    const pack = await preparePanel(result, edit, (id) => join(dir, id))
    assert.deepEqual(
      pack.pictures.map((p) => p.name),
      ['01-panel.png', '02-character.png', '03-style.png', 'tone-guide.png'],
    )
    const { data, info } = await sharp(pack.pictures[0].data)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.ok(info.width < 512 && info.height < 512)
    assert.equal(
      data[(Math.floor(info.height / 2) * info.width + Math.floor(info.width / 2)) * info.channels],
      0,
    )
    assert.equal(data.at(-1), 255)
    assert.equal(
      pack.manifest.images[0].sha256,
      createHash('sha256').update(pack.pictures[0].data).digest('hex'),
    )
    const ret = await sharp({
      create: {
        width: pack.output.width,
        height: pack.output.height,
        channels: 3,
        background: '#999',
      },
    })
      .png()
      .toBuffer()
    const returned = await openAIEdit('synthetic-test-key', pack, async (url, options) => {
      assert.equal(url, 'https://api.openai.com/v1/images/edits')
      const f = options!.body as FormData
      assert.equal(f.getAll('image[]').length, 4)
      assert.equal(f.get('model'), 'gpt-image-2')
      assert.match(String(f.get('prompt')), /60 LPI/)
      return new Response(JSON.stringify({ data: [{ b64_json: ret.toString('base64') }] }))
    })
    const image = await cropEdited(returned, pack.output)
    const meta = await sharp(image).metadata()
    assert.equal(meta.width, pack.output.innerWidth)
    await assert.rejects(cropEdited(raster, pack.output), /返图是/)
    const out = {
      ...asset('artwork', '候选'),
      panelEdit: edit,
      width: meta.width!,
      height: meta.height!,
      libraryRole: 'work' as const,
    }
    result.assets.push(out)
    assert.equal(pg.layers[2].assetId, base.id)
    const adopted = applyAction(result, { type: 'draft.adopt', assetId: out.id })
    assert.equal(adopted.pages[0].layers[2].assetId, out.id)
    assert.equal(adopted.pages[0].layers[2].sourceCrop, undefined)
    assert.deepEqual(adopted.pages[0].layers.slice(0, 2), [pg.layers[0], panel])
    assert.throws(() => editSize(6000, 4000, 600, 400), /超出/)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
