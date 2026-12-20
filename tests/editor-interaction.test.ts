import assert from 'node:assert/strict'
import test from 'node:test'

import { containReference, zoomAtPoint } from '@/renderer/src/tool/reference-view'
import { updateStoryPreview } from '@/renderer/src/service/story-preview'
import { layoutFeedback, layoutStep } from '@/renderer/src/service/layout-drag'
import { fitPageViewport, fitBoardViewport } from '@/renderer/src/service/board-geometry'
import { useEditHistory } from '@/renderer/src/lib/edit-history'

test('自动适配在小地图、缩放条和右下角 AI 按钮之间保留完整纸面', () => {
  for (const width of [390, 446, 612, 864, 1366]) {
    const view = { left: 64, width: width - 64, height: 400 }
    const obstacles = [
      { left: 12, right: 270, top: 346 },
      { left: 64, right: 272, top: 260 },
      { left: width - 101, right: width - 12, top: 352 },
    ]
    for (const aspect of [0.4, 2 / 3, 1, 1.5, 3]) {
      const box = { x: -46, y: 172, width: 360 * aspect, height: 360 }
      const fits = [
        fitPageViewport({ bounds: box, view, toolbarBottom: 82, controls: obstacles }),
        fitBoardViewport([box], view, obstacles),
      ]
      for (const fit of fits) {
        assert.ok(fit && fit.zoom > 0)
        const left = fit.pan.x + box.x * fit.zoom
        const right = left + box.width * fit.zoom
        const bottom = fit.pan.y + (box.y + box.height) * fit.zoom
        assert.ok(left >= view.left && right <= width)
        for (const control of obstacles) {
          assert.ok(
            bottom <= control.top - 11.99 ||
              right <= control.left - 11.99 ||
              left >= control.right + 11.99,
          )
        }
      }
    }
  }
})

test('参考图拖到窗口外或视口缩小时保持标题按钮可见', () => {
  const area = { width: 1060, height: 720 }
  assert.deepEqual(containReference({ pos: { x: 999, y: 676 }, width: 328, height: 390, area }), {
    x: 724,
    y: 322,
  })
  assert.deepEqual(containReference({ pos: { x: -100, y: -10 }, width: 328, height: 390, area }), {
    x: 8,
    y: 42,
  })
  assert.deepEqual(
    containReference({
      pos: { x: 400, y: 130 },
      width: 400,
      height: 400,
      area: { width: 640, height: 480 },
    }),
    {
      x: 232,
      y: 72,
    },
  )
})
test('大图在有平移时仍以光标为缩放中心，往返缩放不漂移', () => {
  const center = { x: 165, y: 115 }
  const pan = { x: 8, y: -21 }
  const next = zoomAtPoint({ pos: pan, oldZoom: 1, newZoom: 2, point: center })
  assert.equal((center.x - next.x) / 2, center.x - pan.x)
  assert.equal((center.y - next.y) / 2, center.y - pan.y)
  assert.deepEqual(zoomAtPoint({ pos: next, oldZoom: 2, newZoom: 1, point: center }), pan)
})

test('剧本分镜保留原段落分页，增删段落时不把断点挪给下一个镜头', () => {
  const first = updateStoryPreview([], '旧城\n\n拐角\n\n回头\n\n道别')
  const boundary = first[2].id
  const edited = updateStoryPreview(first, '旧城\n\n拐角\n\n回头，“你好”\n\n道别')
  assert.equal(edited[2].id, boundary)
  assert.equal(edited[2].lines.length, 1)
  const added = updateStoryPreview(edited, '旧城\n\n拐角\n\n拥抱\n\n回头，“你好”\n\n道别')
  assert.equal(added[3].id, boundary)
  assert.notEqual(added[2].id, boundary)
  const removed = updateStoryPreview(added, '旧城\n\n拐角\n\n拥抱\n\n道别')
  assert.equal(
    removed.some((s) => s.id === boundary),
    false,
  )
  assert.equal(removed.at(-1)?.id, first.at(-1)?.id)
})

test('分镜斜格的方向键沿格线法向精确位移，移动量不随缩放改变', () => {
  const line = { start: [0, 0] as [number, number], end: [100, 20] as [number, number], edges: [] }
  const delta = layoutStep(line, 'ArrowDown', 10)
  assert.ok(Math.abs(Math.hypot(...delta) - 10) < 1e-8 && delta[1] > 0)
  assert.ok(Math.abs(100 * delta[0] + 20 * delta[1]) < 1e-8)
  const vertical = { ...line, end: [-25, 100] as [number, number] }
  const left = layoutStep(vertical, 'ArrowLeft', 1)
  assert.ok(left[0] < 0 && Math.abs(Math.hypot(...left) - 1) < 1e-8)
  assert.deepEqual(layoutStep({ ...line, end: line.start }, 'ArrowLeft', 1), [0, 0])
  const drag = {
    divider: line,
    panelId: 'p',
    edge: 0,
    handle: 'middle' as const,
    solo: false,
    delta,
  }
  assert.match(layoutFeedback(drag), /10 px/)
  assert.match(layoutFeedback({ ...drag, handle: 'end' }), /倾角/)
  assert.match(layoutFeedback({ ...drag, limit: '画格不能翻转' }), /画格不能翻转/)
})

test('取景器把连续的变焦和滑杆拖动合并，独立的调节可以分别撤销和重做', () => {
  const h = useEditHistory({ angle: 0, zoom: 1 })
  h.update({ angle: 0, zoom: 1.1 }, 'zoom', 1000)
  h.update({ angle: 0, zoom: 1.3 }, 'zoom', 1100)
  h.update({ angle: 8, zoom: 1.3 }, 'angle', 1300)
  h.update({ angle: 11, zoom: 1.3 }, 'angle', 1500)
  h.endGroup()
  h.update({ angle: 12, zoom: 1.3 }, 'angle', 1550)
  h.step({ isUndo: true })
  assert.deepEqual(h.value.value, { angle: 11, zoom: 1.3 })
  h.step({ isUndo: true })
  assert.deepEqual(h.value.value, { angle: 0, zoom: 1.3 })
  h.step({ isUndo: true })
  assert.deepEqual(h.value.value, { angle: 0, zoom: 1 })
  assert.equal(h.canUndo.value, false)
  h.step({ isUndo: false })
  assert.deepEqual(h.value.value, { angle: 0, zoom: 1.3 })
  h.update({ angle: 0, zoom: 1.3 })
  assert.equal(h.canRedo.value, true)
  h.update({ angle: -30, zoom: 0.8 })
  assert.equal(h.canRedo.value, false)
})

test('暂停调节后独立记录，历史数量受限，撤回到首条不会越界', () => {
  const h = useEditHistory('initial', 2)
  h.update('a', 'wheel', 0)
  h.update('b', 'wheel', 500)
  h.update('c', 'wheel', 1200)
  for (let i = 0; i < 10; i++) {
    h.step({ isUndo: true })
  }
  assert.equal(h.value.value, 'a')
  for (let i = 0; i < 10; i++) {
    h.step({ isUndo: false })
  }
  assert.equal(h.value.value, 'c')
})
