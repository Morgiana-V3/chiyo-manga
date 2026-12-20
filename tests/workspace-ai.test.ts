import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { applyAction } from '@/shared/actions'
import { assetSchema, createProject, makeLayer, validateProject } from '@/shared/model'
import {
  boardSchema,
  naiV5RecipeSchema,
  nextShotRecipe,
  needsPanelDescription,
  panelInkStyle,
} from '@/shared/board'
import { subjectCaptions, subjectCenter } from '@/shared/subject-captions'
import { layerEdge } from '@/renderer/src/service/layer-edge'
import { rectangle } from '@/renderer/src/service/art-region'
import {
  emptyShotPanels,
  linkedPanelShot,
  panelShotChoices,
  panelPositionGuide,
  panelShotSize,
  planPanelShots,
} from '@/renderer/src/service/panel-shots'
import { makeAdoptAction } from '@/shared/result-adoption'
import { intersects } from '@/renderer/src/service/board-geometry'
import { layerPaperPoint } from '@/shared/panel-geometry'

test('空白画格不能仅凭自动填入的黑白画风直接提交付费请求', () => {
  const draft = naiV5RecipeSchema.parse({ prompt: ' ', seriesPrompt: panelInkStyle })
  assert(needsPanelDescription(draft))
  assert(!needsPanelDescription({ ...draft, prompt: 'a quiet station' }))
  assert(
    !needsPanelDescription({
      ...draft,
      subjects: [{ prompt: 'girl sitting on a bench', negative: '' }],
    }),
  )
  assert(
    !needsPanelDescription({
      ...draft,
      img2img: { assetId: crypto.randomUUID(), strength: 0.6, noise: 0 },
    }),
  )
  assert(!needsPanelDescription({ ...draft, seriesPrompt: 'moon and clouds' }))
})

const setup = () => {
  const project = createProject('画格')
  const page = project.pages[0]
  const actor = assetSchema.parse({
    id: crypto.randomUUID(),
    familyId: crypto.randomUUID(),
    kind: 'character',
    name: '小满',
    sourceName: 'actor.png',
    width: 200,
    height: 100,
    sha256: '1'.repeat(64),
    createdAt: '',
    adopted: true,
  })
  project.assets.push(actor)
  const [a, b, c, d] = [0, 1, 2, 3].map((i) =>
    makeLayer('panel', {
      name: '格 ' + i,
      x: 60 + (i % 2) * 540,
      y: 100 + Math.floor(i / 2) * 520,
      width: 512,
      height: 450,
      prompt: 'scene ' + i,
    }),
  )
  a.referenceIds = [actor.id]
  const source = {
    id: crypto.randomUUID(),
    kind: 'page',
    pageId: page.id,
    width: 356,
    height: 534,
    x: 0,
    y: 0,
    z: 1,
  }
  project.board = boardSchema.parse({ items: [source] })
  page.layers = [a, b, c, d]
  return { project, page, source, a, b, c, d, actor }
}

test('跨画布定位 V5 配方，优先当前画布和已采用的镜头，批量补格不重复创建', () => {
  const { project, page, source, a, b, actor } = setup()
  const [one, two] = planPanelShots({
    project,
    boardId: undefined,
    itemId: source.id,
    panels: [a, b],
  })
  const board = crypto.randomUUID()
  const other = {
    ...one,
    id: crypto.randomUUID(),
    recipe: { ...one.recipe, prompt: 'alternative' },
  }
  project.boards = [
    {
      id: board,
      name: '镜头配方',
      items: [{ ...one, displayedAssetId: actor.id, runAssetIds: [actor.id] }, two, other],
    },
  ]
  assert(!emptyShotPanels(project, page).some((p) => p.id === a.id || p.id === b.id))
  assert.equal(panelShotChoices({ project, page, panelId: b.id })[0].boardId, board)
  page.layers.push(makeLayer('image', { assetId: actor.id, parentId: a.id }))
  const choices = panelShotChoices({ project, page, panelId: a.id })
  assert.deepEqual(
    choices.map((c) => c.card.id),
    [one.id, other.id],
  )
  const local = { ...one, id: crypto.randomUUID() }
  project.board!.items.push(local)
  assert.equal(panelShotChoices({ project, page, panelId: a.id })[0].card.id, local.id)
  const change = panelShotChoices({ project, page, panelId: a.id, activeBoardId: board })[0]
  const next = applyAction({
    input: project,
    action: {
      type: 'board.item.update',
      id: change.card.id,
      boardId: change.boardId,
      patch: { title: '跨画布更新' },
    },
  })
  assert.equal(next.boards?.[0].items[0].title, '跨画布更新')
  assert.equal(next.board!.items.at(-1)?.title, local.title)
  validateProject(next)
})

test('角色站位沿用须显式选择，正反提示坐标和画面标记共用同一处计算', () => {
  const prior = naiV5RecipeSchema.parse({
    seed: 123,
    seriesPrompt: 'ink',
    prompt: 'station',
    img2img: { assetId: crypto.randomUUID() },
    subjects: [{ prompt: 'girl', center: [0.24, 0.37] }, { prompt: 'boy' }],
  })
  const same = nextShotRecipe({ source: prior, isPositionPreserved: true })
  assert.equal(same.prompt, '')
  assert.equal(same.seed, undefined)
  assert.equal(same.img2img, undefined)
  assert.equal(same.seriesPrompt, 'ink')
  const caps = subjectCaptions(same.subjects)
  assert(caps.useCoords)
  assert.deepEqual(
    caps.positive.map((c) => c.centers[0]),
    [
      { x: 0.24, y: 0.37 },
      { x: 0.7, y: 0.5 },
    ],
  )
  same.subjects.forEach((person, i) => {
    const [x, y] = subjectCenter(person, i, same.subjects.length)
    assert.deepEqual(caps.negative[i].centers, [{ x, y }])
  })
  same.subjects[0].center![0] = 0.5
  assert.equal(prior.subjects[0].center![0], 0.24)
  const fresh = subjectCaptions(nextShotRecipe({ source: prior }).subjects)
  assert.equal(fresh.useCoords, false)
})

test('按可见格形选择单格尺寸，保留黑白提示和指定的参考，画布布局避开已有节点', () => {
  const { project, page, source, a, b, c, d, actor } = setup()
  a.shape = 'polygon'
  a.vertices = [
    [0, 0.25],
    [1, 0.25],
    [1, 0.75],
    [0, 0.75],
  ]
  const size = panelShotSize(a)
  assert(size.width > size.height * 2)
  const rtl = emptyShotPanels(project, page, project.board!.items)
  assert.deepEqual(
    rtl.map((l) => l.id),
    [b, a, d, c].map((l) => l.id),
  )
  const shots = planPanelShots({ project, boardId: undefined, itemId: source.id, panels: rtl })
  assert.equal(shots.length, 4)
  assert(shots[0].x > shots[1].x)
  assert.equal(shots[1].recipe.prompt, 'scene 0')
  assert.match(shots[1].recipe.seriesPrompt!, /monochrome/)
  assert.equal(shots[1].recipe.references[0].assetId, actor.id)
  assert.equal(shots[1].recipe.references[0].role, 'character')
  assert.equal(shots[1].recipe.subjects.length, 0)
  assert.equal(shots[0].recipe.references.length, 0)
  for (const [i, shot] of shots.entries()) {
    assert.equal(shot.status, 'idle')
    assert.deepEqual(shot.runAssetIds, [])
    assert.equal(shot.targetPanel?.panelId, rtl[i].id)
    assert(!intersects(shot, source))
    for (const prev of shots.slice(0, i)) {
      assert(!intersects(shot, prev))
    }
  }
  const next = applyAction({
    input: project,
    action: {
      type: 'board.edit',
      actions: shots.map((item) => ({ type: 'board.item.add', item })),
    },
  })
  validateProject(next)
  assert.equal(next.board!.items.length, 5)
  assert.equal(project.board!.items.length, 1)
  assert.equal(emptyShotPanels(next, next.pages[0], next.board!.items).length, 0)
  assert.equal(linkedPanelShot(next.board!.items, page.id, a.id)?.id, shots[1].id)
})

test('补齐空格跳过已画、锁定、隐藏、草稿和已绑定的画格，保留仅有对白的格子', () => {
  const { project, page, a, b, c, d, source, actor } = setup()
  b.locked = true
  c.draft = true
  const extra = makeLayer('panel', { x: 10, y: 1350, visible: false })
  const label = makeLayer('balloon', { parentId: a.id, x: 90, y: 160, text: '留白' })
  page.layers.push(extra, label, makeLayer('image', { parentId: d.id, assetId: actor.id }))
  assert.deepEqual(
    emptyShotPanels(project, page, project.board!.items).map((l) => l.id),
    [a.id],
  )
  assert.equal(
    planPanelShots({ project, boardId: undefined, itemId: source.id, panels: [b] }).length,
    0,
  )
  const [shot] = planPanelShots({ project, boardId: undefined, itemId: source.id, panels: [a] })
  assert.equal(emptyShotPanels(project, page, [shot]).length, 0)
  const complete = { ...shot, runAssetIds: [actor.id], displayedAssetId: actor.id }
  const next = applyAction({
    input: project,
    action: makeAdoptAction({ project, source: complete, page, panel: a }),
  })
  const art = next.pages[0].layers.find((l) => l.parentId === a.id && l.kind === 'image')!
  assert(art.grayscale)
  assert(
    next.pages[0].layers.indexOf(art) < next.pages[0].layers.findIndex((l) => l.id === label.id),
  )
})

test('出血条格和超长格比例不会越过 V5 尺寸范围，纵横对称', () => {
  for (const ratio of [0.012, 0.25, 0.42, 0.5, 0.72, 1, 1.4, 1.77, 2.4, 5, 60]) {
    const w = 100 * ratio + 8
    const size = panelShotSize(makeLayer('panel', { width: w, height: 100 }))
    const flip = panelShotSize(makeLayer('panel', { width: 100, height: w }))
    assert.equal(flip.width, size.height)
    assert.equal(flip.height, size.width)
    assert(size.width * size.height <= 1024 * 1024)
    assert.equal((size.width % 64) + (size.height % 64), 0)
    assert(size.width <= 2048 && size.height <= 2048)
  }
})

test('站位预览按取景裁掉两侧，并把旋转画格内的气泡换算到模型坐标', () => {
  const { page, a } = setup()
  Object.assign(a, { x: 100, y: 100, width: 300, height: 300, rotation: 22 })
  const center = layerPaperPoint(a, [150, 150])
  const note = makeLayer('balloon', {
    x: center[0] - 50,
    y: center[1] - 50,
    width: 100,
    height: 100,
    rotation: 22,
    parentId: a.id,
  })
  const hidden = makeLayer('text', { x: 180, y: 180, width: 80, height: 40, visible: false })
  page.layers.push(note, hidden)
  const guide = panelPositionGuide({ page, panel: a, width: 600, height: 300 })!
  assert.deepEqual(guide.outline, [
    [150, 0],
    [450, 0],
    [450, 300],
    [150, 300],
  ])
  assert.equal(guide.labels.length, 1)
  assert.deepEqual(
    guide.labels[0].map((p) => p.map(Math.round)),
    [
      [250, 100],
      [350, 100],
      [350, 200],
      [250, 200],
    ],
  )
  assert.equal(panelPositionGuide({ page, panel: a, width: 0, height: 0 }), undefined)
})

test('选中画稿时描出格内可见轮廓和修稿选区的孔洞，不改变图层', () => {
  const { page, a, actor } = setup()
  Object.assign(a, { x: 100, y: 100, width: 100, height: 100, shape: 'slant' })
  const art = makeLayer('image', {
    x: 50,
    y: 100,
    width: 200,
    height: 100,
    parentId: a.id,
    assetId: actor.id,
  })
  page.layers.push(art)
  assert.equal(layerEdge({ page, layer: a }), 'M24,0L100,0L76,100L0,100Z')
  const path = layerEdge({ page, layer: art, asset: actor })
  for (const point of ['74,0', '150,0', '126,100', '50,100']) {
    assert(path.includes(point))
  }
  art.imageMask = {
    points: rectangle([0.4, 0.2], [0.6, 0.8]),
    holes: [rectangle([0.45, 0.4], [0.55, 0.6])],
  }
  const before = structuredClone(page)
  const mask = layerEdge({ page, layer: art, asset: actor })
  assert.equal(mask.match(/M/g)?.length, 2)
  assert(mask.includes('80,20') && mask.includes('90,40'))
  assert.deepEqual(page, before)
})

test('选区描边只覆盖目录中可见内容，文字优先使用实际字形边界', () => {
  const { page } = setup()
  const folder = makeLayer('group', { x: 10, y: 20 })
  const txt = makeLayer('text', { x: 70, y: 80, width: 140, height: 68, folderId: folder.id })
  const hidden = makeLayer('text', { x: 450, y: 160, visible: false, folderId: folder.id })
  page.layers.push(folder, txt, hidden)
  assert.equal(layerEdge({ page, layer: folder }), 'M60,60h140v68h-140Z')
  assert.equal(
    layerEdge({ page, layer: txt, asset: undefined, ink: { x: 3, y: 5, width: 102, height: 41 } }),
    'M3,5h102v41h-102Z',
  )
  txt.visible = false
  assert.equal(layerEdge({ page, layer: folder }), '')
})
