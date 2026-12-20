import assert from 'node:assert/strict'
import test from 'node:test'

import {
  computeFloatingBarStyle,
  edgePanSeconds,
  edgePanVelocity,
  fitBoardViewport,
  gridStyleForViewport,
  snapMove,
  snapResize,
  pasteOffset,
  fitAspect,
  intersects,
} from '@/renderer/src/service/board-geometry'
import {
  chipIds,
  contextIds,
  serializeSegments,
  fuzzySearch,
  hasDraftContent,
} from '@/renderer/src/service/agent-segments'
import type { WorkspaceAgentSegment, WorkspaceAgentReference } from '@/shared/workspace-agent'
import { parseBoardMarkdown, parseMarkdownInline } from '@/renderer/src/tool/board-markdown'

test('画布点阵跟随视口，缩小时逐渐淡出', () => {
  const pan = { x: 29, y: -51 }
  assert.deepEqual(gridStyleForViewport(pan, 1), {
    backgroundSize: '24px 24px',
    backgroundPosition: '5px -3px',
    '--board-grid-dot': 'var(--board-grid-color)',
  })
  assert.equal(gridStyleForViewport(pan, 0.3)['--board-grid-dot'], 'transparent')
  assert.equal(gridStyleForViewport(pan, 0.2)['--board-grid-dot'], 'transparent')
  assert.match(gridStyleForViewport(pan, 0.46)['--board-grid-dot'], /50(?:\.\d+)?%/)
  assert.equal(gridStyleForViewport(pan, 0.62, 40).backgroundSize, '24.8px 24.8px')
  assert.equal(gridStyleForViewport(pan, 0.62)['--board-grid-dot'], 'var(--board-grid-color)')
})

test('移动使用整体包围盒对齐，且吸附阈值随缩放变化', () => {
  const moving = [
    { x: 0, y: 0, width: 100, height: 100 },
    { x: 150, y: 0, width: 100, height: 100 },
  ]
  const others = [{ x: 15, y: 180, width: 300, height: 160 }]
  assert.deepEqual(snapMove({ moving, others, dx: 37, dy: 176, zoom: 1 }), {
    dx: 40,
    dy: 180,
    guides: [
      { axis: 'x', at: 165, from: 180, to: 340 },
      { axis: 'y', at: 180, from: 15, to: 315 },
    ],
  })
  assert.deepEqual(snapMove({ moving, others, dx: 36, dy: 176, zoom: 2 }), {
    dx: 36,
    dy: 176,
    guides: [],
  })
  assert.deepEqual(snapMove({ moving: [], others, dx: 1, dy: 2, zoom: 0.5 }), {
    dx: 1,
    dy: 2,
    guides: [],
  })
})

test('调整图片大小时只吸附右边和下边，内容等比且卡片尺寸合法', () => {
  const box = { x: 10, y: 20, width: 160, height: 80 }
  const target = { x: 214, y: 122, width: 90, height: 160 }
  const result = snapResize({
    box,
    others: [target],
    width: 200,
    height: 100,
    zoom: 1,
    aspectRatio: 2,
  })
  assert.deepEqual(result, {
    width: 204,
    height: 102,
    guides: [
      { axis: 'x', at: 214, from: 20, to: 282 },
      { axis: 'y', at: 122, from: 10, to: 304 },
    ],
  })
  assert.equal(result.width / result.height, 2)
  const tooSmall = snapResize({
    box,
    others: [],
    width: -100,
    height: -100,
    zoom: 1,
    aspectRatio: 2,
  })
  assert.deepEqual(tooSmall, { width: 160, height: 80, guides: [] })
  const tooLarge = snapResize({
    box,
    others: [],
    width: 80030,
    height: 90000,
    zoom: 1,
    aspectRatio: 0.5,
  })
  assert.deepEqual(tooLarge, { width: 4000, height: 8000, guides: [] })
  const bottomOnly = snapResize({
    box,
    others: [{ ...target, x: 400 }],
    width: 200,
    height: 100,
    zoom: 1,
    aspectRatio: 2,
  })
  assert.equal(bottomOnly.width, 204)
  assert.deepEqual(
    bottomOnly.guides.map((guide) => guide.axis),
    ['y'],
  )
  assert.deepEqual(snapResize({ box, others: [], width: 12, height: 9000, zoom: 1 }), {
    width: 80,
    height: 8000,
    guides: [],
  })
})

test('边缘平移以可视区为准，在四周 48px 内加速，越过边界后保持最大速度', () => {
  const view = { left: 80, width: 540, height: 350 }
  assert.deepEqual(edgePanVelocity({ x: 80, y: 0 }, view), { x: 640, y: 640 })
  assert.deepEqual(edgePanVelocity({ x: 620, y: 350 }, view), { x: -640, y: -640 })
  assert.deepEqual(edgePanVelocity({ x: 104, y: 326 }, view), { x: 250, y: -250 })
  assert.deepEqual(edgePanVelocity({ x: 128, y: 302 }, view), { x: 0, y: 0 })
  assert.deepEqual(edgePanVelocity({ x: 79, y: 150 }, view), { x: 640, y: 0 })
  assert.deepEqual(edgePanVelocity({ x: 700, y: 410 }, view), { x: -640, y: -640 })
  assert.deepEqual(edgePanVelocity({ x: 10, y: 10 }, { ...view, width: 0 }), { x: 0, y: 0 })
})

test('边缘平移按实际帧间隔计算，首帧和长时间暂停后不跳动', () => {
  assert.equal(edgePanSeconds(100), 0)
  assert.equal(edgePanSeconds(116, 100), 0.016)
  assert.equal(edgePanSeconds(108, 100) * 2, edgePanSeconds(116, 100))
  assert.equal(edgePanSeconds(900, 100), 0.05)
  assert.equal(edgePanSeconds(99, 100), 0)
})

test('适合窗口时避开左下角的小地图和工具条，未遮挡的内容仍居中', () => {
  const view = { left: 64, width: 1000, height: 700 }
  const controls = [
    { right: 204, top: 536 },
    { right: 278, top: 654 },
  ]
  const topLeft = { x: -100, y: -100, width: 100, height: 100 }
  const lowerRight = { ...topLeft, x: 700, y: 400 }
  const clear = [topLeft, lowerRight]
  assert.deepEqual(fitBoardViewport(clear, view, controls), fitBoardViewport(clear, view, []))
  const lowerLeft = { ...topLeft, y: 400 }
  const scene = [...clear, lowerLeft]
  const fitted = fitBoardViewport(scene, view, controls)!
  assert.ok(fitted.pan.y + (lowerLeft.y + lowerLeft.height) * fitted.zoom <= 524)
  assert.ok(fitted.pan.y + topLeft.y * fitted.zoom >= 35)
  assert.equal(fitBoardViewport(scene, view, [])?.zoom, 1)
  assert.equal(fitBoardViewport([], view, controls), undefined)
})

test('侧栏入口移到标签栏后，适合窗口可用满左上角，标题和小地图仍留间距', () => {
  const view = { left: 64, width: 940, height: 760 }
  const controls = [{ right: 204, top: 643 }]
  const boxes = [{ x: -540, y: -80, width: 890, height: 670 }]
  const fit = fitBoardViewport(boxes, view, controls)!
  assert.ok(fit.pan.y + (-80 - 28) * fit.zoom > 0)
  assert.ok(Math.abs(fit.pan.y - 80 * fit.zoom - 35) < 1e-6)
  assert.ok(fit.pan.y + 590 * fit.zoom <= 631 + 1e-6)
  const center = [{ ...boxes[0], width: 300 }]
  assert.deepEqual(fitBoardViewport(center, view, controls), fitBoardViewport(center, view, []))
  const safe = [{ ...boxes[0], height: 240 }]
  assert.deepEqual(fitBoardViewport(safe, view, controls), fitBoardViewport(safe, view, []))
})

test('屏幕工具栏上方优先，翻转、夹紧，并隐藏完全移出的锚点', () => {
  const view = { left: 60, right: 430, top: 8, bottom: 300 }
  const size = { width: 120, height: 36 }
  assert.deepEqual(
    computeFloatingBarStyle({
      anchor: { x: 180, y: 100, width: 64, height: 80 },
      barSize: size,
      bounds: view,
    }),
    {
      left: '152px',
      top: '56px',
      maxWidth: '370px',
      maxHeight: '292px',
    },
  )
  const below = computeFloatingBarStyle({
    anchor: { x: 400, y: 16, width: 100, height: 72 },
    barSize: size,
    bounds: view,
  })
  assert.equal(below.left, '310px')
  assert.equal(below.top, '96px')
  const clamped = computeFloatingBarStyle({
    anchor: { x: 10, y: -4, width: 100, height: 400 },
    barSize: size,
    bounds: view,
  })
  assert.equal(clamped.left, '60px')
  assert.equal(clamped.top, '8px')
  assert.equal(
    computeFloatingBarStyle({
      anchor: { x: 450, y: 8, width: 100, height: 80 },
      barSize: size,
      bounds: view,
    }).visibility,
    'hidden',
  )
  const caption = computeFloatingBarStyle({
    anchor: { x: 180, y: 100, width: 64, height: 80 },
    barSize: size,
    bounds: view,
    captionHeight: 28,
  })
  assert.equal(caption.top, '28px')
  const flipped = computeFloatingBarStyle({
    anchor: { x: 180, y: 65, width: 64, height: 80 },
    barSize: size,
    bounds: view,
    captionHeight: 28,
  })
  assert.equal(flipped.top, '153px')
})

test('Markdown 解析标题、段落、列表、引用、分割线和围栏代码', () => {
  const source = [
    '# 标题',
    '#### 四级标题',
    '',
    '第一行',
    '第二行',
    '',
    '- 第一项',
    '+ 第二项',
    '3. 有序项',
    '4. 下一项',
    '',
    '> 引用',
    '> **加粗**',
    '',
    '---',
    '',
    '```ts',
    'const tag = "<script>"',
    '```',
  ].join('\r\n')
  const blocks = parseBoardMarkdown(source)
  assert.deepEqual(blocks, [
    { type: 'heading', level: 1, content: [{ type: 'text', text: '标题' }] },
    { type: 'heading', level: 4, content: [{ type: 'text', text: '四级标题' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '第一行\n第二行' }] },
    {
      type: 'list',
      ordered: false,
      start: 1,
      items: [[{ type: 'text', text: '第一项' }], [{ type: 'text', text: '第二项' }]],
    },
    {
      type: 'list',
      ordered: true,
      start: 3,
      items: [[{ type: 'text', text: '有序项' }], [{ type: 'text', text: '下一项' }]],
    },
    {
      type: 'quote',
      blocks: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '引用\n' },
            { type: 'strong', children: [{ type: 'text', text: '加粗' }] },
          ],
        },
      ],
    },
    { type: 'rule' },
    { type: 'code', language: 'ts', text: 'const tag = "<script>"' },
  ])
})

test('Markdown 安全保留原始 HTML、链接和未闭合标记，识别行内格式', () => {
  const fallback = '<img src=x onerror=alert(1)> [链接](javascript:alert(1)) 与 **未闭合'
  assert.deepEqual(parseBoardMarkdown(fallback), [
    { type: 'paragraph', content: [{ type: 'text', text: fallback }] },
  ])
  assert.deepEqual(parseMarkdownInline('**粗体** *斜体* ~~删除线~~ `<tag>*`'), [
    { type: 'strong', children: [{ type: 'text', text: '粗体' }] },
    { type: 'text', text: ' ' },
    { type: 'em', children: [{ type: 'text', text: '斜体' }] },
    { type: 'text', text: ' ' },
    { type: 'del', children: [{ type: 'text', text: '删除线' }] },
    { type: 'text', text: ' ' },
    { type: 'code', text: '<tag>*' },
  ])
  assert.deepEqual(parseBoardMarkdown(''), [])
})

test('分镜表格处理对齐、转义竖线和短行，任务清单只在列表内显示勾选状态', () => {
  const source =
    '镜头安排\n| 镜头 | 动作 |\n| :--- | :---: |\n| **近景** | 推门\\|停顿 |\n| 远景 |\n\n- [x] 分镜\n- [ ] 排字'
  const blocks = parseBoardMarkdown(source)
  const table = blocks[1]
  assert.equal(table.type, 'table')
  assert.deepEqual(table.align, ['left', 'center'])
  assert.equal(table.rows[0][0][0].type, 'strong')
  assert.deepEqual(table.rows[0][1], [{ type: 'text', text: '推门|停顿' }])
  assert.deepEqual(table.rows[1][1], [])
  const tasks = blocks[2]
  assert.equal(tasks.type, 'list')
  assert.deepEqual(
    tasks.items.map((item) => item[0]),
    [
      { type: 'checkbox', checked: true },
      { type: 'checkbox', checked: false },
    ],
  )
  assert.equal(parseBoardMarkdown('~~~\n' + source + '\n~~~')[0].type, 'code')
})

test('引用按原位序列化，消息保留元素 ID，对话标题使用名称', () => {
  const image: WorkspaceAgentReference = { type: 'ref', id: 'img', kind: 'image', name: '分镜 A' }
  const draft: WorkspaceAgentSegment[] = [
    { type: 'text', text: '请参考\n' },
    image,
    { type: 'text', text: ' 和 ' },
    image,
  ]
  assert.equal(serializeSegments({ segments: draft }), '请参考\n@分镜 A [img] 和 @分镜 A [img]')
  assert.equal(serializeSegments({ segments: draft, hasIds: false }), '请参考\n@分镜 A 和 @分镜 A')
  assert.equal(hasDraftContent([image]), true)
  assert.equal(hasDraftContent([{ type: 'text', text: ' \n　' }]), false)
  assert.equal(hasDraftContent([]), false)
})
test('富文本中的技能、资料与画布引用各按原位序列化，独立传给助手', () => {
  const skill = { type: 'skill', id: 'script', name: '分镜脚本' } as const
  const technique = { type: 'technique', id: 'four-beat', name: '四格' } as const
  const draft: WorkspaceAgentSegment[] = [
    { type: 'text', text: '请用' },
    skill,
    { type: 'text', text: '分析' },
    technique,
    { type: 'text', text: '，参考' },
    { type: 'ref', id: 'page-1', kind: 'page', name: '第 1 页' },
  ]
  assert.equal(
    serializeSegments({ segments: draft }),
    '请用/分镜脚本分析@四格，参考@第 1 页 [page-1]',
  )
  assert.deepEqual(chipIds([...draft, skill], 'skill'), ['script'])
  assert.deepEqual(chipIds(draft, 'technique'), ['four-beat'])
  assert.deepEqual(contextIds(draft), ['page-1'])
  assert.equal(hasDraftContent([skill]), false)
  assert.equal(hasDraftContent([technique]), true)
})

test('上下文优先保留显式引用，去重后补齐选中元素并截断', () => {
  const ids = Array.from({ length: 16 }, (_, i) => String(i))
  const refs: WorkspaceAgentReference[] = ids.map((id) => ({
    id,
    type: 'ref',
    kind: 'text',
    name: '文字',
  }))
  assert.deepEqual(contextIds([refs[14], refs[14], refs[3]], ids), [
    '14',
    '3',
    '0',
    '1',
    '2',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '10',
  ])
  assert.deepEqual(contextIds(refs, ids), ids.slice(0, 12))
})
test('引用与技能支持跨字段、忽略大小写的子序列搜索', () => {
  assert.equal(fuzzySearch('fj  人设', 'FrameJob', '人物设定'), true)
  assert.equal(fuzzySearch('jF', 'FrameJob'), false)
  assert.equal(fuzzySearch('', '无标题'), true)
})
test('粘贴避开已占据的落点，保持组内距离与坐标边界', () => {
  const box = { x: 0, y: 0, width: 120, height: 80 }
  const free = pasteOffset({ entries: [box], existing: [box], dx: 0, dy: 0 })
  assert.equal(intersects(box, { ...box, x: free.offsetX, y: free.offsetY }), false)
  const corner = { ...box, x: 50000, y: 50000 }
  const nearby = pasteOffset({ entries: [corner], existing: [corner], dx: 1000, dy: 1000 })
  assert.equal(
    intersects(corner, { ...corner, x: corner.x + nearby.offsetX, y: corner.y + nearby.offsetY }),
    false,
  )
  assert.deepEqual(
    pasteOffset({ entries: [box, { ...box, x: 40 }], existing: [], dx: 60000, dy: -60000 }),
    {
      offsetX: 49960,
      offsetY: -50000,
    },
  )
  const art = fitAspect(box, 1)
  assert.deepEqual(art, { ...box, width: 80 })
  assert.equal(intersects(art, { ...box, x: 80 }), false)
})
