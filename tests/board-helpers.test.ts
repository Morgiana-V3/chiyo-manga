import assert from 'node:assert/strict'
import test from 'node:test'
import {
  computeFloatingBarStyle,
  edgePanVelocity,
  gridStyleForViewport,
  snapMove,
  snapResize,
} from '../src/renderer/src/board-snapping'
import {
  contextIds,
  serializeSegments,
  fuzzySearch,
  hasDraftContent,
} from '../src/renderer/src/board/agent-segments'
import { pasteOffset, fitAspect, intersects } from '../src/renderer/src/board/geometry'
import type { WorkspaceAgentSegment, WorkspaceAgentReference } from '../src/shared/workspace-agent'
import { parseBoardMarkdown, parseMarkdownInline } from '../src/renderer/src/board-markdown'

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
  assert.deepEqual(snapMove(moving, others, 37, 176, 1), {
    dx: 40,
    dy: 180,
    guides: [
      { axis: 'x', at: 165, from: 180, to: 340 },
      { axis: 'y', at: 180, from: 15, to: 315 },
    ],
  })
  assert.deepEqual(snapMove(moving, others, 36, 176, 2), { dx: 36, dy: 176, guides: [] })
  assert.deepEqual(snapMove([], others, 1, 2, 0.5), { dx: 1, dy: 2, guides: [] })
})

test('调整图片大小时只吸附右边和下边，内容等比且卡片尺寸合法', () => {
  const box = { x: 10, y: 20, width: 160, height: 80 }
  const target = { x: 214, y: 122, width: 90, height: 160 }
  const result = snapResize(box, [target], 200, 100, 1, 2)
  assert.deepEqual(result, {
    width: 204,
    height: 102,
    guides: [
      { axis: 'x', at: 214, from: 20, to: 282 },
      { axis: 'y', at: 122, from: 10, to: 304 },
    ],
  })
  assert.equal(result.width / result.height, 2)
  const tooSmall = snapResize(box, [], -100, -100, 1, 2)
  assert.deepEqual(tooSmall, { width: 160, height: 80, guides: [] })
  const tooLarge = snapResize(box, [], 80030, 90000, 1, 0.5)
  assert.deepEqual(tooLarge, { width: 4000, height: 8000, guides: [] })
  const bottomOnly = snapResize(box, [{ ...target, x: 400 }], 200, 100, 1, 2)
  assert.equal(bottomOnly.width, 204)
  assert.deepEqual(
    bottomOnly.guides.map((guide) => guide.axis),
    ['y'],
  )
  assert.deepEqual(snapResize(box, [], 12, 9000, 1), { width: 80, height: 8000, guides: [] })
})

test('边缘平移在实际可视区内渐进加速，忽略侧栏覆盖区', () => {
  const view = { left: 80, width: 540, height: 350 }
  assert.deepEqual(edgePanVelocity({ x: 80, y: 0 }, view), { x: 14, y: 14 })
  assert.deepEqual(edgePanVelocity({ x: 620, y: 350 }, view), { x: -14, y: -14 })
  assert.deepEqual(edgePanVelocity({ x: 100, y: 330 }, view), { x: 3.5, y: -3.5 })
  assert.deepEqual(edgePanVelocity({ x: 120, y: 310 }, view), { x: 0, y: 0 })
  assert.deepEqual(edgePanVelocity({ x: 79, y: 15 }, view), { x: 0, y: 0 })
  assert.deepEqual(edgePanVelocity({ x: 621, y: 349 }, view), { x: 0, y: 0 })
})

test('屏幕工具栏上方优先，翻转、夹紧，并隐藏完全移出的锚点', () => {
  const view = { left: 60, right: 430, top: 8, bottom: 300 }
  const size = { width: 120, height: 36 }
  assert.deepEqual(computeFloatingBarStyle({ x: 180, y: 100, width: 64, height: 80 }, size, view), {
    left: '152px',
    top: '56px',
    maxWidth: '370px',
    maxHeight: '292px',
  })
  const below = computeFloatingBarStyle({ x: 400, y: 16, width: 100, height: 72 }, size, view)
  assert.equal(below.left, '310px')
  assert.equal(below.top, '96px')
  const clamped = computeFloatingBarStyle({ x: 10, y: -4, width: 100, height: 400 }, size, view)
  assert.equal(clamped.left, '60px')
  assert.equal(clamped.top, '8px')
  assert.equal(
    computeFloatingBarStyle({ x: 450, y: 8, width: 100, height: 80 }, size, view).visibility,
    'hidden',
  )
  const caption = computeFloatingBarStyle({ x: 180, y: 100, width: 64, height: 80 }, size, view, 28)
  assert.equal(caption.top, '28px')
  const flipped = computeFloatingBarStyle({ x: 180, y: 65, width: 64, height: 80 }, size, view, 28)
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

test('引用按原位序列化，消息保留元素 ID，对话标题使用名称', () => {
  const image: WorkspaceAgentReference = { type: 'ref', id: 'img', kind: 'image', name: '分镜 A' }
  const draft: WorkspaceAgentSegment[] = [
    { type: 'text', text: '请参考\n' },
    image,
    { type: 'text', text: ' 和 ' },
    image,
  ]
  assert.equal(serializeSegments(draft), '请参考\n@分镜 A [img] 和 @分镜 A [img]')
  assert.equal(serializeSegments(draft, false), '请参考\n@分镜 A 和 @分镜 A')
  assert.equal(hasDraftContent([image]), true)
  assert.equal(hasDraftContent([{ type: 'text', text: ' \n　' }]), false)
  assert.equal(hasDraftContent([]), false)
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
  const free = pasteOffset([box], [box], 0, 0)
  assert.equal(intersects(box, { ...box, x: free.offsetX, y: free.offsetY }), false)
  const corner = { ...box, x: 50000, y: 50000 }
  const nearby = pasteOffset([corner], [corner], 1000, 1000)
  assert.equal(
    intersects(corner, { ...corner, x: corner.x + nearby.offsetX, y: corner.y + nearby.offsetY }),
    false,
  )
  assert.deepEqual(pasteOffset([box, { ...box, x: 40 }], [], 60000, -60000), {
    offsetX: 49960,
    offsetY: -50000,
  })
  const art = fitAspect(box, 1)
  assert.deepEqual(art, { ...box, width: 80 })
  assert.equal(intersects(art, { ...box, x: 80 }), false)
})
