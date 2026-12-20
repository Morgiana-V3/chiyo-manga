/** 根据服务类型试连目标地址，检查可用模型并提供脱敏的连接诊断。 */
import { z } from 'zod'

import { UserIssue } from '@/shared/outcome'
import { inspectServiceError } from '@/main/lib/service-response'
import { failureService } from '@/main/lib/failure'
import { services } from '@/main/config/services'
import { networkLimits } from '@/main/config/limits'
import type { AiConnectionResult } from '@/shared/model'
import { providerSchema, profileIdSchema } from '@/shared/agent/chat-profiles'
import { environment } from '@/main/config/environment'
import { mainFetch, readBoundedResponse, cancelResponse } from '@/main/lib/http'

import { isOfficialOpenAI, cleanCredential, parseBaseUrl, aiSettingsService } from './ai-settings'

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

/**
 * 根据服务返回的状态和可识别诊断生成脱敏提示，任意服务原文都不会返回给调用方。
 * @example await serviceError(response, key, 'NovelAI')
 */
export const serviceError = async (response: Response, key: string, service: string) => {
  const result = await inspectServiceError(response, service, key)
  return result.issue.message
}

/**
 * 按服务类型验证连接和认证，兼容服务通过 GET /models 检查可用性。
 * @example await testAiConnection(dir, raw, fetchImpl)
 */
export const testAiConnection = async (
  dir: string,
  raw: unknown,
  fetchImpl = mainFetch,
): Promise<AiConnectionResult> => {
  const start = Date.now()
  const finish = ({ isOk, message }: { isOk: boolean; message: string }) => ({
    ok: isOk,
    message,
    latencyMs: Date.now() - start,
  })
  const input = inputSchema.safeParse(raw)
  if (!input.success) {
    return finish({ isOk: false, message: '测试参数无效' })
  }
  const draft = input.data
  const settings = aiSettingsService.load(dir)
  const isNai = draft.service === 'nai'
  let url = services.novelAiOrigin + '/user/subscription'
  let key = cleanCredential(draft.naiToken ?? settings.naiToken)
  if (!isNai) {
    try {
      const isImage = draft.service === 'gpt-image'
      const extra =
        !isImage && draft.profileId && draft.profileId !== 'primary' ? draft.profileId : undefined
      const profile = settings.agentProfiles?.find((p) => p.id === extra)
      const savedUrl = isImage ? settings.gptImageBaseUrl : (profile?.baseUrl ?? settings.baseUrl)
      const chatKey = extra ? (settings.agentKeys?.[extra] ?? '') : settings.apiKey
      const savedKey = isImage ? settings.gptImageApiKey : chatKey
      const base = parseBaseUrl((draft.baseUrl ?? savedUrl).trim())
      const isSameOrigin = base.origin === new URL(savedUrl).origin
      key = cleanCredential(draft.apiKey ?? (isSameOrigin ? savedKey : ''))
      const local = aiSettingsService.getLocalSecrets(dir)
      const previousKey = extra ? local.agentKeys?.[extra] : local.apiKey
      if (!isSameOrigin && key === (isImage ? local.gptImageApiKey : previousKey)) {
        key = ''
      }
      if (!isImage && !key && isOfficialOpenAI(base.href)) {
        key = cleanCredential(environment.openAiKey)
      }
      url = base.href.replace(/\/+$/, '') + '/models'
    } catch (error) {
      return finish({
        isOk: false,
        message: failureService.report('settings.connectionAddress', error).message,
      })
    }
  }
  if (!key) {
    return finish({
      isOk: false,
      message: isNai ? '请输入 NovelAI Token' : '请输入此服务的 API Key',
    })
  }
  const signal = AbortSignal.timeout(networkLimits.testMs)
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
    if (!isNai && [404, 405].includes(response.status)) {
      await cancelResponse(response)
      return finish({
        isOk: false,
        message: '服务可达，未提供 /models 接口，无法确认认证及模型权限',
      })
    }
    if (!response.ok) {
      return finish({
        isOk: false,
        message: await serviceError(response, key, isNai ? 'NovelAI' : 'AI 服务'),
      })
    }
    const bytes = await readBoundedResponse(
      response,
      networkLimits.modelListBytes,
      '连接检测返回数据过大，请核对服务地址。',
    )
    const body = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    if (isNai) {
      const subscription = z
        .object({
          tier: z.number().int().nonnegative(),
          // V5 次数与 Anlas 余额分开恢复。接口可能省略次数字段，也可能在尚可生成时将比例舍入为零。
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
        return finish({ isOk: false, message: '服务返回了无效的订阅信息' })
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
        if (usage?.isNegative) {
          details.push('V5 订阅额度暂时用尽，继续生成可能扣除 Anlas')
        } else if (usage?.percent) {
          details.push('V5 订阅额度剩余 ' + usage.percent + '%')
        }
      }
      return finish({ isOk: true, message: details.join(' · ') })
    }
    const models = z.object({ data: z.array(z.object({ id: z.string() })) }).safeParse(body)
    if (!models.success) {
      return finish({ isOk: false, message: '服务可达，模型列表格式无效' })
    }
    const available = [
      ...new Set(models.data.data.map((model) => model.id.trim()).filter(Boolean)),
    ].sort()
    const model = draft.model ?? draft.chatModel
    const message = model && !available.includes(model) ? '认证成功 · 所选模型未列出' : '认证成功'
    return { ...finish({ isOk: true, message }), models: available }
  } catch (error) {
    if (error instanceof UserIssue) return finish({ isOk: false, message: error.message })
    const reason = error instanceof Error ? error.name + ' ' + error.message : ''
    if (signal.aborted || /timeout|timed.?out/i.test(reason)) {
      return finish({ isOk: false, message: '连接超时，请检查代理或稍后重试' })
    }
    if (/proxy|tunnel/i.test(reason)) {
      return finish({ isOk: false, message: '系统代理连接失败，请检查代理配置' })
    }
    if (error instanceof SyntaxError) {
      return finish({ isOk: false, message: '服务可达，响应不是有效的 JSON' })
    }
    return finish({ isOk: false, message: '无法读取服务响应，请检查网络、系统代理及服务地址' })
  }
}
