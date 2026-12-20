import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'

import {
  filterPortalBoards,
  portalBoards,
  draggedPortalTarget,
  portalMenuBox,
} from '@/renderer/src/service/portal-options'
import { boardItemSchema } from '@/shared/board'
import { syncBoardGroups } from '@/shared/board-groups'
import {
  fitPortalBounds,
  portalCardSize,
  portalFrame,
  portalMedia,
  resolvePortal,
} from '@/shared/board-portals'
import { assetSchema, createProject } from '@/shared/model'
import { snapResize } from '@/renderer/src/service/board-geometry'

const item = (data: Record<string, unknown>) => {
  return boardItemSchema.parse({ id: randomUUID(), x: 0, y: 0, width: 200, height: 300, ...data })
}

const fixture = () => {
  const p = createProject()
  const other = randomUUID()
  const first = p.pages[0]
  const second = {
    ...first,
    id: randomUUID(),
    name: '远景',
    spread: true,
    variantGroupId: randomUUID(),
    adopted: true,
  }
  const alternate = { ...second, id: randomUUID(), name: '近景', adopted: false }
  p.pages.push(second, alternate)
  p.board = {
    name: '开头',
    homePageId: first.id,
    items: [item({ kind: 'page', pageId: first.id })],
  }
  p.boards = [
    {
      id: other,
      name: '场景',
      group: '分镜',
      homePageId: second.id,
      items: [
        item({ kind: 'page', pageId: second.id }),
        item({ kind: 'page', pageId: alternate.id }),
        item({ kind: 'text', text: 'P10 相邻两格的镜头计划' }),
        item({ kind: 'image', title: '道具', assetId: randomUUID() }),
        item({ kind: 'portal', target: {}, title: '禁止嵌套联动' }),
      ],
    },
    { id: randomUUID(), name: '自由画布', items: [] },
  ]
  return { p, other }
}

test('旧版联动收拢到真实纸张边缘，切换正稿不改写原节点', () => {
  const { p, other } = fixture()
  Object.assign(p.pages[0], { width: 1200, height: 1800 })
  Object.assign(p.pages[1], { width: 2400, height: 1800 })
  const portrait = resolvePortal(p, {})
  const spread = resolvePortal(p, { boardId: other })
  const old = Object.freeze({ x: -45, y: 18, width: 260, height: 370 })
  assert.deepEqual(fitPortalBounds(old, portalMedia(portrait)), {
    x: -45,
    y: 18,
    width: 234,
    height: 370,
  })
  assert.deepEqual(portalCardSize(portrait, 204), { width: 204, height: 325 })
  assert.deepEqual(portalCardSize(spread, 204), { width: 204, height: 185.5 })
  assert.equal(fitPortalBounds(old, undefined), old)
  assert.deepEqual(portalCardSize(undefined), { width: 260, height: 140 })
})

test('联动按选定的参考裁切比例排版，原图和纯文字各用自己的尺寸', () => {
  const { p, other } = fixture()
  const [, , note, image] = p.boards![0].items
  assert.ok(image.kind === 'image')
  const view = { id: randomUUID(), name: '立绘', left: 100, top: 50, width: 400, height: 600 }
  p.assets.push(
    assetSchema.parse({
      id: image.assetId,
      name: '人物',
      familyId: randomUUID(),
      kind: 'character',
      width: 1000,
      height: 1000,
      referenceViews: [view],
      sha256: 'e'.repeat(64),
      sourceName: 'pose.png',
      createdAt: new Date(0).toISOString(),
    }),
  )
  const from = (itemId: string) => resolvePortal(p, { boardId: other, itemId })
  assert.deepEqual(portalCardSize(from(note.id)), { width: 260, height: 140 })
  assert.deepEqual(portalCardSize(from(image.id)), { width: 260, height: 288 })
  image.viewId = view.id
  assert.deepEqual(portalMedia(from(image.id)), view)
  assert.deepEqual(portalCardSize(from(image.id), 204), { width: 204, height: 325 })
})

test('联动缩放按内图锁定比例，吸附线和分组使用含标题的实际外框', () => {
  const outer = { x: 10, y: 20, width: 204, height: 325 }
  const nearby = { x: 216, y: 800, width: 90, height: 100 }
  const snap = snapResize({
    box: outer,
    others: [nearby],
    width: 204,
    height: 325,
    zoom: 1,
    aspectRatio: 2 / 3,
    frame: portalFrame,
  })
  assert.equal(snap.width, 206)
  assert.equal(snap.height, 328)
  assert.deepEqual(
    snap.guides.map(({ axis, at }) => [axis, at]),
    [['x', 216]],
  )
  for (const size of [-1000, 20000]) {
    const { width, height } = snapResize({
      box: outer,
      others: [],
      width: size,
      height: size,
      zoom: 1,
      aspectRatio: 2 / 3,
      frame: portalFrame,
    })
    assert.ok(Math.min(width, height) >= 80 && Math.max(width, height) <= 8000)
    assert.ok(Math.abs((width - portalFrame.width) / (height - portalFrame.height) - 2 / 3) < 1e-9)
  }
  const { p, other } = fixture()
  const previous = structuredClone(p)
  Object.assign(p.pages[1], { width: 1200, height: 1800 })
  const portal = item({ kind: 'portal', width: 260, height: 370, target: { boardId: other } })
  p.board!.items.push(portal)
  const group = {
    id: randomUUID(),
    title: '本页',
    x: 30,
    y: 130,
    width: 94,
    height: 90,
    memberIds: [],
  }
  p.board!.groups = [group]
  syncBoardGroups({ project: p, previous })
  assert.deepEqual(group.memberIds, [portal.id])
  assert.equal(group.x + group.width, 234 + 16)
})

test('联动选择按页码与节点名称组合筛选，跨页两端都能定位到同一张画布', () => {
  const { p, other } = fixture()
  const rows = portalBoards(p)
  assert.deepEqual(
    rows.map((b) => b.id),
    [p.boards![1].id, other],
  )
  const row = rows[1]
  assert.equal(row.name, 'P2–P3 · 场景')
  assert.equal(row.options[0].name, '整张画布')
  assert.equal(row.options[0].detail, '跟随正稿')
  for (const query of ['P2 备选', '第3页 近景', 'p02 近景', '3 备选', '分镜 近景']) {
    const filtered = filterPortalBoards(rows, query)
    assert.equal(filtered.length, 1)
    assert.equal(filtered[0].id, other)
    assert.deepEqual(
      filtered[0].options.map((o) => o.name),
      ['近景'],
    )
  }
  assert.deepEqual(filterPortalBoards(rows, 'P1'), [])
  assert.deepEqual(filterPortalBoards(rows, 'P10'), [])
  assert.deepEqual(filterPortalBoards(rows, '禁止嵌套联动'), [])
  assert.equal(filterPortalBoards(rows, 'P2 图片')[0].options[0].reusable, true)
  assert.equal(filterPortalBoards(rows, '相邻')[0].options[0].reusable, false)
  assert.equal(filterPortalBoards(rows, 'P02')[0].options.length, 5)
  assert.equal(filterPortalBoards(rows, '自由画布')[0].options.length, 1)
  assert.equal(portalBoards(p, other).find((o) => !o.id)?.key, 'default')
})

test('拖入标签可指定主画布，不允许自联动、跨工程或已删除的画布', () => {
  const { p, other } = fixture()
  const source = p.id + '/' + other
  assert.deepEqual(draggedPortalTarget(source, p), { boardId: other })
  assert.deepEqual(draggedPortalTarget(p.id + '/default', p, other), {})
  assert.equal(draggedPortalTarget(p.id + '/default', p), undefined)
  assert.equal(draggedPortalTarget(source, p, other), undefined)
  assert.equal(draggedPortalTarget(randomUUID() + '/' + other, p), undefined)
  assert.equal(draggedPortalTarget(p.id + '/' + randomUUID(), p), undefined)
  assert.equal(draggedPortalTarget('', p), undefined)
})

test('联动浮窗在落点附近展开，避开邻侧工具与边界，狭窄画布也能完整展开', () => {
  for (const width of [300, 336, 458, 480, 610, 960, 1670]) {
    for (const height of [275, 344, 540, 1080]) {
      const view = { width, height }
      for (const x of [-180, 0, 60, width / 2, width - 1, width + 300]) {
        for (const y of [-10, 0, 60, height / 2, height - 2, height + 20]) {
          const box = portalMenuBox({ x, y, width: 160, height: 68 }, view)
          assert.ok(box.x >= 8 && box.x + box.width <= width - 8)
          assert.ok(box.y >= 8 && box.y + box.height <= height - 8)
          assert.ok(box.width <= 544 && box.height <= 308)
          if (width >= 480) {
            assert.ok(box.x >= 64)
          }
          if (height >= 540) {
            assert.ok(box.y >= 64 && box.y + box.height <= height - 60)
          }
        }
      }
    }
  }
  const normal = { width: 1280, height: 800 }
  const anchor = { x: 270, y: 100, width: 154, height: 64 }
  assert.equal(portalMenuBox(anchor, normal).y, 172)
  assert.equal(portalMenuBox({ ...anchor, y: 670 }, normal).y, 414)
})
