/** 验证未知响应、提前断开和并发提示不会泄露内容或误触发付费重试。 */
import assert from 'node:assert/strict'
import test from 'node:test'

import { networkLimits } from '@/main/config/limits'
import { readBoundedResponse } from '@/main/lib/http'
import { inspectServiceError } from '@/main/lib/service-response'

test('读取媒体响应时按实际字节统计，超过上限中止流且释放读取锁', async () => {
  const body = new Uint8Array([17, 42, 99])
  assert.deepEqual(await readBoundedResponse(new Response(body), 3), Buffer.from(body))
  for (const declared of ['2', '3', '9']) {
    let cancelled = 0
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(body)
      },
      cancel() {
        cancelled++
        throw new Error('连接已经关闭')
      },
    })
    const reply = new Response(stream, { headers: { 'content-length': declared } })
    await assert.rejects(readBoundedResponse(reply, 2, '图片太大'), /图片太大/)
    assert.equal(cancelled, 1)
    assert.equal(stream.locked, false)
  }
})

test('只有明确的 V5 并发拒绝能进入等待逻辑，普通限流、超长响应和正文中的引用均被拒绝', async () => {
  const marker = 'Concurrent generation is locked'
  for (const raw of [marker, JSON.stringify({ error: { message: marker } })]) {
    const result = await inspectServiceError(new Response(raw, { status: 429 }), 'NovelAI')
    assert.equal(result.isConcurrencyLocked, true)
  }
  for (const raw of [
    'try later',
    'private-script ' + marker,
    JSON.stringify({ prompt: marker }),
    marker + ' '.repeat(networkLimits.diagnosticBytes),
  ]) {
    const result = await inspectServiceError(new Response(raw, { status: 429 }), 'NovelAI')
    assert.equal(result.isConcurrencyLocked, false)
    assert.doesNotMatch(result.issue.message, /private-script|Concurrent/)
  }
})

test('服务诊断区分模型参数、图片字段和端点，不对超时和服务端异常建议切换端点', async () => {
  for (const [status, text, endpoint, field] of [
    [400, 'invalid model', false, false],
    [422, 'image[] field is required', false, true],
    [400, 'Please use /chat/completions for this model', true, false],
    [422, 'invalid parameter note data:image/png;base64,AAA=', false, false],
    [422, 'unknown field: image[]', false, true],
    [404, 'unknown route', true, false],
    [408, 'unsupported endpoint', false, false],
    [500, 'unsupported endpoint', false, false],
  ] as const) {
    const result = await inspectServiceError(
      Response.json({ message: text, debug: 'key-else' }, { status }),
      'GPT 生图',
    )
    assert.equal(result.isEndpointRejected, endpoint)
    assert.equal(result.isImageFieldRejected, field)
    assert.ok(!result.issue.message.includes(text))
    assert.doesNotMatch(result.issue.message, /key-else/)
  }
})
