import { z } from 'zod'
import type { AiConnectionResult } from '../shared/model'
import { cleanCredential, loadAiSettings, localAiSecrets, parseBaseUrl } from './ai-settings'
import { mainFetch } from './http'
import { providerSchema, profileIdSchema } from '../shared/chat-profiles'

const inputSchema = z.object({
  provider: providerSchema.optional(),
  profileId: profileIdSchema.optional(),
  service: z.enum(['nai', 'openai', 'gpt-image']),
  naiToken: z.string().optional(),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  chatModel: z.string().optional(),
})

function diagnosticMessages(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value]
  }
  if (Array.isArray(value)) {
    return value.flatMap(diagnosticMessages)
  }
  if (value && typeof value === 'object') {
    const error = value as Record<string, unknown>
    return [error.message, error.error].flatMap(diagnosticMessages)
  }
  return []
}

export async function serviceError(response: Response, key: string, service: string) {
  const causes: Record<number, string> = {
    400: '请求参数无效',
    401:
      service === 'NovelAI'
        ? 'Token 无效或已被重新生成，请在 NovelAI 账户设置重新获取 Persistent API Token'
        : 'API Key 无效或已过期',
    402: '余额或订阅不足',
    403: '没有访问权限',
    429: '请求过于频繁，请稍后重试',
  }
  const cause =
    causes[response.status] ?? (response.status >= 500 ? '服务端暂时不可用' : '请求失败')
  const body = await response.text()
  let detail = body
  try {
    const parsed = JSON.parse(body)
    detail = [...new Set(diagnosticMessages(parsed))].join(' · ')
  } catch {
    // Some relays return a plain text diagnostic.
  }
  const message = [service + ' · HTTP ' + response.status, cause, detail.trim()]
    .filter(Boolean)
    .join(' · ')
  return (key ? message.replaceAll(key, '[已隐藏]') : message).slice(0, 1000)
}

export async function testAiConnection(
  dir: string,
  raw: unknown,
  fetchImpl = mainFetch,
): Promise<AiConnectionResult> {
  const start = Date.now()
  const finish = (ok: boolean, message: string) => ({ ok, message, latencyMs: Date.now() - start })
  const input = inputSchema.safeParse(raw)
  if (!input.success) {
    return finish(false, '测试参数无效')
  }
  const draft = input.data
  const settings = loadAiSettings(dir)
  const nai = draft.service === 'nai'
  let url = 'https://image.novelai.net/user/subscription'
  let key = cleanCredential(draft.naiToken ?? settings.naiToken)
  if (!nai) {
    try {
      const image = draft.service === 'gpt-image'
      const extra =
        !image && draft.profileId && draft.profileId !== 'primary' ? draft.profileId : undefined
      const profile = settings.agentProfiles?.find((p) => p.id === extra)
      const savedUrl = image ? settings.gptImageBaseUrl : (profile?.baseUrl ?? settings.baseUrl)
      const chatKey = extra ? (settings.agentKeys?.[extra] ?? '') : settings.apiKey
      const savedKey = image ? settings.gptImageApiKey : chatKey
      const base = parseBaseUrl((draft.baseUrl ?? savedUrl).trim())
      const sameOrigin = base.origin === new URL(savedUrl).origin
      key = cleanCredential(draft.apiKey ?? (sameOrigin ? savedKey : ''))
      const local = localAiSecrets(dir)
      const previousKey = extra ? local.agentKeys?.[extra] : local.apiKey
      if (!sameOrigin && key === (image ? local.gptImageApiKey : previousKey)) {
        key = ''
      }
      if (!image && !key && base.origin === 'https://api.openai.com') {
        key = cleanCredential(process.env.OPENAI_API_KEY ?? '')
      }
      url = base.href.replace(/\/+$/, '') + '/models'
    } catch (error) {
      return finish(false, error instanceof Error ? error.message : 'API 地址无效')
    }
  }
  if (!key) {
    return finish(false, nai ? '请输入 NovelAI Token' : '请输入此服务的 API Key')
  }
  const signal = AbortSignal.timeout(15000)
  try {
    const response = await fetchImpl(url, {
      method: 'GET',
      headers:
        draft.service === 'openai' && draft.provider === 'anthropic'
          ? { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
          : { Authorization: 'Bearer ' + key, Accept: 'application/json' },
      redirect: 'error',
      signal,
    })
    if (!nai && [404, 405].includes(response.status)) {
      return finish(false, '服务可达，未提供 /models 接口，无法确认认证及模型权限')
    }
    if (!response.ok) {
      return finish(false, await serviceError(response, key, nai ? 'NovelAI' : 'AI 服务'))
    }
    const body = await response.json()
    if (nai) {
      const subscription = z
        .object({
          tier: z.number().int().nonnegative(),
          // V5 usage refills separately from the Anlas balance. Some endpoints
          // omit it or return a rounded 0% while a generation is available.
          usage: z
            .object({
              isNegative: z.boolean().optional(),
              percent: z.number().min(0).max(100).optional(),
            })
            .optional()
            .catch(undefined),
          trainingStepsLeft: z
            .object({
              fixedTrainingStepsLeft: z.number().optional(),
              purchasedTrainingSteps: z.number().optional(),
            })
            .optional(),
        })
        .safeParse(body)
      if (!subscription.success) {
        return finish(false, '服务返回了无效的订阅信息')
      }
      const { tier, trainingStepsLeft, usage } = subscription.data
      const balance =
        trainingStepsLeft &&
        Object.values(trainingStepsLeft).some((value) => typeof value === 'number')
          ? '剩余 ' +
            ((trainingStepsLeft.fixedTrainingStepsLeft ?? 0) +
              (trainingStepsLeft.purchasedTrainingSteps ?? 0)) +
            ' Anlas'
          : '余额未提供'
      const details = [['Free', 'Tablet', 'Scroll', 'Opus'][tier] ?? '等级 ' + tier, balance]
      if (tier === 3) {
        if (usage?.isNegative) details.push('V5 订阅额度暂时用尽，继续生成可能扣除 Anlas')
        else if (usage?.percent) details.push('V5 订阅额度剩余 ' + usage.percent + '%')
      }
      return finish(true, details.join(' · '))
    }
    const models = z.object({ data: z.array(z.object({ id: z.string() })) }).safeParse(body)
    if (!models.success) {
      return finish(false, '服务可达，模型列表格式无效')
    }
    const available = [
      ...new Set(models.data.data.map((model) => model.id.trim()).filter(Boolean)),
    ].sort()
    const model = draft.model ?? draft.chatModel
    const message = model && !available.includes(model) ? '认证成功 · 所选模型未列出' : '认证成功'
    return { ...finish(true, message), models: available }
  } catch (error) {
    const reason = error instanceof Error ? error.name + ' ' + error.message : ''
    if (signal.aborted || /timeout|timed.?out/i.test(reason)) {
      return finish(false, '连接超时，请检查代理或稍后重试')
    }
    if (/proxy|tunnel/i.test(reason)) {
      return finish(false, '系统代理连接失败，请检查代理配置')
    }
    if (error instanceof SyntaxError) {
      return finish(false, '服务可达，响应不是有效的 JSON')
    }
    return finish(false, '无法读取服务响应，请检查网络、系统代理及服务地址')
  }
}
