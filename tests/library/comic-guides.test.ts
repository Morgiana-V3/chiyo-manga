import assert from 'node:assert/strict'
import { test } from 'node:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import sharp from 'sharp'

import {
  comicGuides,
  guideGroups,
  guideFile,
  findGuides,
  guideById,
  guideReference,
} from '@/shared/library/comic-guides'
import { libraryReferenceName } from '@/shared/library/technique-reference'
import { techniqueById } from '@/shared/library/storyboard-techniques'
import {
  emptyBalloonTypes,
  emptyBalloonInstruction,
  balloonNegative,
  type EmptyBalloon,
} from '@/shared/lettering/empty-balloon'
import { inkBalloonIds, inkBalloons } from '@/shared/lettering/ink-balloons'
import { dialoguePath, dialoguePolygons } from '@/shared/lettering/dialogue'
import { outlineNodes, defaultTail } from '@/shared/lettering/balloon-geometry'
import { layoutText } from '@/shared/lettering/text-layout'
import { makeLayer, createProject, layerSchema } from '@/shared/model'
import { naiV5RecipeSchema, nextShotRecipe, shotPrompt } from '@/shared/board/element'
import { segmentRequest } from '@/renderer/src/service/agent'
import { balloonExamples } from '@/renderer/src/service/library'
import { techniqueArt } from '@/shared/library/technique-art'
import { shotLines } from '@/renderer/src/service/camera'
import { naiV5Service } from '@/main/module/generation'
import { startMcp } from '@/main/module/mcp'
import { ProjectStore } from '@/main/module/project'

const reference = join(process.cwd(), 'src/renderer/public/reference')
test('漫画制作指南能用多个词检索，与可套用的分镜技法分开，共用引用名称', () => {
  assert.equal(guideById.size, comicGuides.length)
  assert.deepEqual(new Set(comicGuides.map((g) => g.group)), new Set(guideGroups))
  for (const g of comicGuides) {
    assert.match(g.id, /^guide-[a-z-]+$/u)
    assert.equal(libraryReferenceName(g.id), g.name)
    assert(!techniqueById.has(g.id))
    assert.equal(findGuides(g.id, g.group)[0], g)
    assert.equal(g.steps.length, 2)
    assert.notEqual(g.before, g.after)
    assert(
      !JSON.stringify(guideReference(g)).match(/阿穗|瑞穗|小扬|佳佳|阿浩|死者请起立|阿穗放学后/),
    )
    for (const text of Object.values(g).flat()) {
      assert(text.trim().length > 0, g.id)
    }
  }
  assert(findGuides('比例   脚点').some((g) => g.id === 'guide-scale'))
  assert(findGuides('v5 气泡', '气泡对白').length >= 2)
  assert.deepEqual(findGuides('V5', '叙事连读'), [])
  assert.equal(libraryReferenceName('../../anything'), undefined)
})
test('每条制作指南配同尺寸、内容不同的修改前和修改后，解码检查黑白正文', async () => {
  const files = new Set<string>()
  for (const guide of comicGuides) {
    const pair = []
    for (const stage of ['before', 'after'] as const) {
      const file = guideFile(guide, stage)
      const { data, info } = await sharp(join(reference, file), { failOn: 'warning' })
        .removeAlpha()
        .toColourspace('srgb')
        .raw()
        .toBuffer({ resolveWithObject: true })
      assert.equal(info.width / info.height, 20 / 13)
      assert(info.width >= 900)
      assert.equal(info.channels, 3)
      for (let i = 0; i < data.length; i += 3) {
        if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) {
          assert.fail(file + ' 带色')
        }
      }
      pair.push(data)
      files.add(file)
    }
    assert(!pair[0].equals(pair[1]))
  }
  assert.equal(files.size, comicGuides.length * 2)
  assert.deepEqual(
    new Set((await readdir(join(reference, 'guides'))).map((f) => 'guides/' + f)),
    files,
  )
})
test('每种留白气泡都有用法，配图只取自分镜成稿或指南修改后', () => {
  const published = new Set([
    ...Object.values(techniqueArt).map(({ file }) => file),
    ...comicGuides.map((guide) => guideFile(guide, 'after')),
  ])
  assert.deepEqual(Object.keys(balloonExamples).sort(), Object.keys(emptyBalloonTypes).sort())
  for (const [kind, { file, caption, tip }] of Object.entries(balloonExamples)) {
    assert.ok(published.has(file), kind)
    assert.ok(caption.trim() && tip.trim(), kind)
  }
})
test('原稿轮廓支持尾巴、八点形变与恢复。切换回基础不会遗留尖角', () => {
  const paths = new Set<string>()
  for (const id of inkBalloonIds) {
    const { base, contour } = inkBalloons[id]
    assert(contour.every((p) => p.every((v) => Number.isFinite(v) && v >= 0 && v <= 1)))
    const b = makeLayer('balloon', {
      balloonInk: id,
      balloonStyle: base,
      tails: base === 'caption' ? [] : [defaultTail()],
      text: '停一下',
      vertical: true,
      autoFit: true,
    })
    const path = dialoguePath({ layer: b })
    assert.match(path, /^M /)
    assert.doesNotMatch(path, /NaN|Infinity/)
    assert(!layoutText({ layer: b }).overflow)
    paths.add(path)
    const outline = outlineNodes(b)
    outline[0] = [0.85, 0.5]
    assert.notEqual(dialoguePath({ layer: { ...b, outline } }), path)
    assert.equal(dialoguePath({ layer: layerSchema.parse(JSON.parse(JSON.stringify(b))) }), path)
    if (base !== 'caption') {
      assert(
        dialoguePolygons({ layer: b })
          .flat(2)
          .some((p) => p[1] > 1.1),
        id,
      )
    }
    assert.notEqual(dialoguePath({ layer: { ...b, balloonInk: null } }), path)
  }
  assert.equal(paths.size, inkBalloonIds.length)
})
test('V5 空气泡不改写原始提示，侧向、黑底与旁白约束跟随选择，下一格不继承', async () => {
  const negative = 'text, speech bubble, landscape, rainy day'
  for (const kind of Object.keys(emptyBalloonTypes) as EmptyBalloon['kind'][]) {
    const recipe = naiV5RecipeSchema.parse({
      prompt: 'scene',
      negative,
      emptyBalloon: { kind, side: 'left' },
    })
    const prompt = shotPrompt(recipe)
    assert(prompt.includes('on the left'))
    assert(prompt.includes(emptyBalloonTypes[kind][1]))
    const sent = await naiV5Service.preparePayload({ recipe, sources: { references: [] } })
    assert.equal(sent.input, prompt)
    assert(sent.parameters.negative_prompt.includes('rainy day'))
    assert.equal(sent.parameters.negative_prompt.includes('speech bubble'), kind === 'aside')
    assert.equal(recipe.negative, negative)
    assert.equal(
      nextShotRecipe({ source: recipe, isPositionPreserved: true }).emptyBalloon,
      undefined,
    )
  }
  assert.equal(emptyBalloonInstruction(), '')
  assert.equal(balloonNegative(negative), negative)
  assert(emptyBalloonInstruction({ kind: 'black', side: 'right' }).includes('black interior'))
})
test('逐格连读按成稿顺序读取连体泡，不提前带入台本、草稿、隐藏文字或其他画格', () => {
  const page = createProject().pages[0]
  const panel = makeLayer('panel')
  const hidden = makeLayer('group', { visible: false })
  const b = makeLayer('balloon', {
    text: '在这儿',
    speaker: '乙',
    parentId: panel.id,
    readingOrder: 2,
  })
  const a = makeLayer('balloon', {
    text: '看见\n了吗',
    speaker: '甲',
    parentId: panel.id,
    readingOrder: 1,
    lobes: [{ text: '等一下', beforeBody: true, x: 0, y: -0.8, width: 0.7, height: 0.9 }],
  })
  page.story = '还没有发生的事情'
  page.layers = [
    panel,
    hidden,
    b,
    a,
    makeLayer('balloon', { text: '未分格' }),
    makeLayer('balloon', { text: '草稿', parentId: panel.id, draft: true }),
    makeLayer('balloon', { text: '遮住', folderId: hidden.id, parentId: panel.id }),
  ]
  assert.deepEqual(shotLines(page, panel), [
    { id: a.id, name: '甲', text: '等一下　看见了吗' },
    { id: b.id, name: '乙', text: '在这儿' },
  ])
})
test('MCP 只读查询指南，只有一个匹配项时按需返回前后两图，全程不读写画稿', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'guide-mcp-'))
  const store = new ProjectStore(dir, {
    root: dir,
    dataDirectory: dir,
    mode: 'test',
    mcpConfig: '',
  })
  const before = structuredClone(store.project)
  const forbidden = () => {
    throw Error('不应访问画稿或工作区')
  }
  const stop = await startMcp({
    store,
    screenshot: forbidden,
    show: forbidden,
    renderPage: forbidden,
    setView: forbidden,
    closeWindow: forbidden,
    dragCanvas: forbidden,
    referenceDirectory: reference,
  })
  t.after(async () => {
    stop()
    await rm(dir, { recursive: true, force: true })
  })
  const { port, token } = JSON.parse(await readFile(join(dir, 'bridge.json'), 'utf8'))
  const rpc = async (args?: unknown, name = 'chiyo_comic_guides') => {
    const response = await fetch('http://127.0.0.1:' + port + '/rpc', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: JSON.stringify({
        id: 1,
        jsonrpc: '2.0',
        method: args ? 'tools/call' : 'tools/list',
        params: { name, arguments: args },
      }),
    })
    return (await response.json()).result
  }
  const tool = (await rpc()).tools.find((t: { name: string }) => t.name === 'chiyo_comic_guides')
  assert(tool.annotations.readOnlyHint)
  const many = await rpc({ images: true, limit: 1 })
  assert.equal(many.content.length, 1)
  assert.equal(JSON.parse(many.content[0].text).total, comicGuides.length)
  const one = await rpc({ images: true, query: 'guide-contact' })
  assert.deepEqual(
    one.content.map((p: { type: string }) => p.type),
    ['text', 'text', 'image', 'text', 'image'],
  )
  assert.match(one.content[1].text, /修改前/)
  assert.match(one.content[3].text, /修改后/)
  assert.notEqual(one.content[2].data, one.content[4].data)
  assert.equal(JSON.parse(one.content[0].text).items[0].id, 'guide-contact')
  assert.equal(
    JSON.parse((await rpc({ query: '../../secret', images: true })).content[0].text).total,
    0,
  )
  assert((await rpc({ limit: 2000 })).isError)
  const skills = 'chiyo_comic_skills'
  assert(
    (await rpc()).tools.find((item: { name: string }) => item.name === skills).annotations
      .readOnlyHint,
  )
  const readSkills = async (args: unknown) => JSON.parse((await rpc(args, skills)).content[0].text)
  const catalog = await readSkills({ category: '分镜连续性', topic: '连读与补格', limit: 1 })
  assert.equal(catalog.categories.length, 6)
  assert.ok(catalog.total > 1)
  assert.equal(catalog.items.length, 1)
  assert.equal(catalog.items[0].markdown, undefined)
  const next = await readSkills({
    category: '分镜连续性',
    topic: '连读与补格',
    offset: 1,
    limit: 1,
  })
  assert.notEqual(next.items[0].id, catalog.items[0].id)
  const article = (await readSkills({ query: 'note-one-moment' })).items[0]
  assert.match(article.markdown, /^# 动作和结果[\s\S]*## 试读/)
  assert.ok(article.related.includes('guide-contact'))
  const old = (await readSkills({ query: 'guide-contact' })).items[0]
  assert.match(old.markdown, /修改前[\s\S]*修改后/)
  assert((await rpc({ category: '调优方案' }, skills)).isError)
  assert.deepEqual(store.project, before)
})

test('查找交接、视线、气泡和证词，拖入指南与页引用后保留明确的审阅对象', () => {
  for (const [q, key] of [
    ['道具 交接', 'exchange'],
    ['视线 坠落', 'gaze'],
    ['反应 特写', 'reaction'],
    ['主观镜头 翻页', 'reaction'],
    ['栏杆 比例 遮挡', 'depth'],
    ['拇指 受力', 'release'],
    ['气泡 尾巴', 'join'],
    ['字体 字重', 'tone'],
    ['证词 亲眼', 'witness'],
    ['标点 留白', 'fit'],
    ['纸面 手机', 'surface'],
  ]) {
    assert(
      findGuides(q).some((g) => g.id === 'guide-' + key),
      q,
    )
  }
  const guide = { type: 'technique', id: 'guide-handoff', name: '物件转移' } as const
  const page = { type: 'ref', id: 'p-1', kind: 'page', name: '第一页' } as const
  const message = segmentRequest([guide, page])
  assert(message.includes('@第一页 [p-1]'))
  assert(message.includes('审阅我引用的内容'))
  assert(!segmentRequest([guide, page, { type: 'text', text: '有几处交接' }]).includes('优先指出'))
  assert(segmentRequest([guide]).includes('当前作品'))
  assert.equal(segmentRequest([page]), '@第一页 [p-1]')
})
