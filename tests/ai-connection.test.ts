import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { type TestContext } from 'node:test'

import { testAiConnection, aiSettingsService } from '@/main/module/settings'

const temporarySettings = async (t: TestContext) => {
  const dir = await mkdtemp(join(tmpdir(), 'chiyo-connection-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('已添加的对话模型去重保存，移除默认模型和清空列表后重新读取一致', async (t) => {
  const dir = await temporarySettings(t)
  const previous = aiSettingsService.save(dir, { agentModel: 'existing' })
  assert.equal(previous.agentModel, 'existing')
  assert.equal(previous.agentModels, undefined)
  aiSettingsService.save(dir, {
    agentModels: ['existing', ' second ', 'second'],
    agentModel: 'second',
  })
  const saved = aiSettingsService.getPublicSettings(aiSettingsService.load(dir))
  assert.deepEqual(saved.agentModels, ['existing', 'second'])
  assert.equal(saved.agentModel, 'second')
  assert.equal(aiSettingsService.save(dir, { agentModels: ['existing'] }).agentModel, 'existing')
  aiSettingsService.save(dir, { agentModels: [] })
  const cleared = aiSettingsService.save(dir, { reasoningEffort: 'low' })
  assert.deepEqual(cleared.agentModels, [])
  assert.equal(cleared.agentModel, undefined)
})

test('同名对话模型按配置隔离密钥和思考强度，换域名或移除配置时清除原密钥', async (t) => {
  const dir = await temporarySettings(t)
  const id = randomUUID()
  const model = 'gpt-6.3-astra'
  const primary = {
    id: 'primary',
    provider: 'openai' as const,
    name: '主配置',
    baseUrl: 'https://api.openai.com/v1',
    models: [model, 'gpt-4.1'],
    model,
    efforts: { [model]: 'max' as const, 'gpt-4.1': 'high' as const },
  }
  const second = {
    ...primary,
    id,
    provider: 'openai-compatible' as const,
    baseUrl: 'https://example.com/v1',
    efforts: { [model]: 'ultra' as const },
  }
  aiSettingsService.save(dir, {
    apiKey: 'key-A',
    agentProfiles: [primary, second],
    agentKeys: { [id]: 'Bearer key-B' },
    agentDefaultId: id,
  })
  const settings = aiSettingsService.load(dir)
  assert.equal(aiSettingsService.getChatRuntime(settings, model, 'primary').reasoningEffort, 'max')
  assert.equal(
    aiSettingsService.getChatRuntime(settings, 'gpt-4.1', 'primary').reasoningEffort,
    'auto',
  )
  assert.equal(aiSettingsService.getChatRuntime(settings, model, id).reasoningEffort, 'ultra')
  assert.equal(aiSettingsService.getChatRuntime(settings, model, id).apiKey, 'key-B')
  assert.equal(aiSettingsService.getChatRuntime(settings, model).baseUrl, second.baseUrl)
  assert.equal(aiSettingsService.getChatRuntime(settings, model, 'primary').apiKey, 'key-A')
  assert.doesNotMatch(
    JSON.stringify(aiSettingsService.getPublicSettings(settings)),
    /key-A|key-B|agentKeys/,
  )
  const changed = aiSettingsService.save(dir, {
    agentProfiles: [primary, { ...second, baseUrl: 'https://other.example/v1' }],
  })
  assert.equal(aiSettingsService.getChatRuntime(changed, model, id).apiKey, '')
  const removed = aiSettingsService.save(dir, { agentProfiles: [primary] })
  assert.equal(removed.agentDefaultId, 'primary')
  assert.throws(() => aiSettingsService.getChatRuntime(removed, model, id), /重新选择/)
})

test('仅回显本地密钥，清空后环境凭据仅用于官方服务', async (t) => {
  const dir = await temporarySettings(t)
  const previous = process.env.OPENAI_API_KEY
  process.env.OPENAI_API_KEY = 'env-only-key'
  t.after(() => {
    if (previous === undefined) {
      delete process.env.OPENAI_API_KEY
    } else {
      process.env.OPENAI_API_KEY = previous
    }
  })
  aiSettingsService.save(dir, {
    gptImageApiKey: ' Bearer sk-image ',
    naiToken: ' Bearer pst-local ',
    apiKey: ' Bearer sk-local ',
  })
  assert.deepEqual(aiSettingsService.getLocalSecrets(dir), {
    gptImageApiKey: 'sk-image',
    naiToken: 'pst-local',
    apiKey: 'sk-local',
  })
  aiSettingsService.save(dir, { gptImageApiKey: '', naiToken: '', apiKey: '' })
  assert.deepEqual(aiSettingsService.getLocalSecrets(dir), {
    gptImageApiKey: '',
    naiToken: '',
    apiKey: '',
  })
  const publicSettings = aiSettingsService.getPublicSettings(aiSettingsService.load(dir))
  assert.equal(publicSettings.hasApiKey, true)
  assert.ok(
    !(
      'gptImageApiKey' in publicSettings ||
      'apiKey' in publicSettings ||
      'naiToken' in publicSettings
    ),
  )
  let isCalled = false
  const forbidden = await testAiConnection(
    dir,
    { service: 'openai', baseUrl: 'https://relay.example/v1' },
    async () => {
      isCalled = true
      return Response.json({})
    },
  )
  assert.equal(forbidden.ok, false)
  assert.equal(isCalled, false)
})

test('NovelAI 使用草稿 Token 读取订阅等级、余额、耗时，401 隐去密钥', async (t) => {
  const dir = await temporarySettings(t)
  const input = { service: 'nai', naiToken: ' Bearer mock-pst ' }
  const result = await testAiConnection(dir, input, async (url, options) => {
    assert.equal(url, 'https://image.novelai.net/user/subscription')
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer mock-pst')
    assert.equal(options?.method, 'GET')
    return Response.json({
      tier: 3,
      trainingStepsLeft: { fixedTrainingStepsLeft: 250, purchasedTrainingSteps: 10 },
    })
  })
  assert.equal(result.ok, true)
  assert.match(result.message, /Opus.*260 Anlas/)
  assert.ok(result.latencyMs >= 0)
  const failed = await testAiConnection(dir, input, async () =>
    Response.json({ message: 'invalid mock-pst' }, { status: 401 }),
  )
  assert.match(
    failed.message,
    /NovelAI · HTTP 401 · Token 无效或已被重新生成，请在 NovelAI 账户设置重新获取 Persistent API Token/,
  )
  assert.ok(!failed.message.includes('mock-pst'))
})
test('NovelAI 的 V5 订阅额度与 Anlas 分开显示，取整为零时只按服务端标记提示额外扣费', async (t) => {
  const dir = await temporarySettings(t)
  const check = async (usage: unknown, tier = 3) => {
    const result = await testAiConnection(dir, { service: 'nai', naiToken: 'mock-pst' }, async () =>
      Response.json({ tier, trainingStepsLeft: { purchasedTrainingSteps: 30 }, usage }),
    )
    assert.equal(result.ok, true)
    assert.match(result.message, /30 Anlas/)
    return result.message
  }
  assert.match(await check({ isNegative: true, percent: 0 }), /订阅额度暂时用尽.*扣除 Anlas/)
  assert.match(await check({ isNegative: false, percent: 12 }), /V5 订阅额度剩余 12%/)
  for (const data of [null, {}, { percent: 0, isNegative: false }, { percent: 'unavailable' }]) {
    assert.doesNotMatch(await check(data), /V5/)
  }
  assert.doesNotMatch(await check({ isNegative: true, percent: 0 }, 1), /V5/)
})

test('兼容服务认证、模型命中、非法地址及缺少 models 的中转', async (t) => {
  const dir = await temporarySettings(t)
  aiSettingsService.save(dir, {
    baseUrl: 'https://relay.example/v1/',
    apiKey: 'sk-fixture',
    model: 'image-model',
  })
  const input = { service: 'openai', chatModel: 'absent' }
  const result = await testAiConnection(dir, input, async (url, options) => {
    assert.equal(url, 'https://relay.example/v1/models')
    assert.equal(new Headers(options?.headers).get('authorization'), 'Bearer sk-fixture')
    return Response.json({ data: [{ id: 'image-model' }] })
  })
  assert.equal(result.ok, true)
  assert.match(result.message, /认证成功.*所选模型未列出/)
  for (const baseUrl of [
    'http://relay.example/v1',
    'file:///tmp',
    'invalid',
    'https://user:pass@relay.example',
  ]) {
    let isCalled = false
    const failed = await testAiConnection(dir, { ...input, baseUrl }, async () => {
      isCalled = true
      return Response.json({})
    })
    assert.equal(failed.ok, false)
    assert.equal(isCalled, false)
  }
  for (const status of [401, 404, 405]) {
    const failed = await testAiConnection(dir, input, async () =>
      Response.json({ error: { message: 'invalid sk-fixture' } }, { status }),
    )
    assert.equal(failed.ok, false)
    assert.ok(!failed.message.includes('sk-fixture'))
    assert.match(failed.message, status === 401 ? /401.*无效/ : /未提供.*models/)
  }
})

test('网络异常与超时均返回中文诊断，异常原文中的密钥不会传给界面', async (t) => {
  const dir = await temporarySettings(t)
  for (const [reason, expected] of [
    ['ERR_PROXY_CONNECTION_FAILED', '代理'],
    ['ETIMEDOUT', '超时'],
  ]) {
    const failure = await testAiConnection(
      dir,
      { service: 'nai', naiToken: 'pst-secret' },
      async () => {
        throw new Error(reason + ' pst-secret')
      },
    )
    assert.equal(failure.ok, false)
    assert.ok(failure.message.includes(expected))
    assert.ok(!failure.message.includes('pst-secret'))
  }
})

test('主 Agent 和 GPT 独立读取模型，排序去重，更换域名时不携带旧凭据', async (t) => {
  const dir = await temporarySettings(t)
  aiSettingsService.save(dir, {
    baseUrl: 'https://chat.example/v1',
    apiKey: 'agent-key',
    gptImageBaseUrl: 'https://image.example/v1',
    gptImageApiKey: 'image-key',
  })
  for (const service of ['openai', 'gpt-image'] as const) {
    const isImage = service === 'gpt-image'
    const result = await testAiConnection(dir, { service }, async (url, init) => {
      assert.equal(url, 'https://' + (isImage ? 'image' : 'chat') + '.example/v1/models')
      assert.equal(
        new Headers(init?.headers).get('authorization'),
        'Bearer ' + (isImage ? 'image-key' : 'agent-key'),
      )
      return Response.json({ data: [{ id: 'zeta' }, { id: 'beta' }, { id: 'beta' }] })
    })
    assert.deepEqual(result.models, ['beta', 'zeta'])
  }
  const rejected = await testAiConnection(
    dir,
    { service: 'gpt-image', baseUrl: 'https://different.example', apiKey: 'image-key' },
    async () => assert.fail('旧凭据不应跨域请求'),
  )
  assert.equal(rejected.ok, false)
  assert.equal(
    aiSettingsService.save(dir, { gptImageBaseUrl: 'https://different.example' }).gptImageApiKey,
    '',
  )
})
