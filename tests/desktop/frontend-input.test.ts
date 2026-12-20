/** 校验外部拖动的按键、操作去重、失败重放和会话切换保护。 */
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'
import type { BrowserWindow } from 'electron'

import { frontendInput, ProjectStore } from '@/main/module/project'
import { canvasDragSchema } from '@/shared/desktop/view'

const setup = (t: TestContext) => {
  const root = mkdtempSync(join(tmpdir(), 'chiyo-drag-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const store = new ProjectStore(root, { root, dataDirectory: root, mode: 'test', mcpConfig: '' })
  const events: Electron.InputEvent[] = []
  const content = {
    executeJavaScript: async (script: string) =>
      script.startsWith('window.chiyoCanvasPoints')
        ? [
            { x: 2, y: 3 },
            { x: 8, y: 15 },
          ]
        : '',
    sendInputEvent: (event: Electron.InputEvent) => events.push(event),
    isDestroyed: () => false,
  }
  const host = { webContents: content, isDestroyed: () => false, show: () => {}, focus: () => {} }
  const drag = frontendInput(host as unknown as BrowserWindow, store)
  const input = canvasDragSchema.parse({
    operation_id: randomUUID(),
    expected_revision: store.project.revision,
    from: [2, 3],
    to: [8, 15],
    step_delay_ms: 20,
    alt: true,
    shift: true,
  })
  return { drag, store, input, events, content }
}

test('按下、移动和放开传递相同修饰键，重复请求只产生一次拖动', async (t) => {
  const { drag, input, events, store } = setup(t)
  const receipt = await drag(input)
  assert.equal(events.length, 18)
  assert.deepEqual(
    events.map((item) => item.type),
    ['mouseDown', ...Array(16).fill('mouseMove'), 'mouseUp'],
  )
  for (const event of events) {
    assert.ok(event.modifiers?.includes('alt'))
    assert.ok(event.modifiers?.includes('shift'))
  }
  assert.deepEqual(await drag(input), receipt)
  await assert.rejects(drag({ ...input, alt: false }), { code: 'INVALID_INPUT' })
  store.projectSession++
  await assert.rejects(drag(input), { code: 'PROJECT_CHANGED' })
  assert.equal(events.length, 18)
})

test('拖动中断后清理按键，重放同一失败保留错误码且不重复操作', async (t) => {
  const { drag, input, events, content } = setup(t)
  t.mock.method(console, 'warn', () => {})
  const send = content.sendInputEvent
  content.sendInputEvent = (event) => {
    if (event.type === 'mouseMove') {
      throw new Error('本机私有路径')
    }
    return send(event)
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    await assert.rejects(drag(input), {
      code: 'INTERNAL_ERROR',
      message: '操作未完成，请检查当前工程和文件状态。',
    })
  }
  assert.deepEqual(
    events.map((item) => item.type),
    ['mouseDown', 'keyDown', 'keyUp', 'mouseUp'],
  )
  content.sendInputEvent = send
  await drag({ ...input, operation_id: randomUUID() })
  assert.equal(events.length, 22)
})

test('坐标换算途中重新打开同工程时，不向新会话发出拖动', async (t) => {
  const { drag, input, store, events } = setup(t)
  const pending = drag(input)
  store.projectSession++
  await assert.rejects(pending, { code: 'PROJECT_CHANGED' })
  assert.equal(events.length, 0)
})
