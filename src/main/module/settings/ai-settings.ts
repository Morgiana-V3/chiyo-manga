/** 读写本机 AI 服务配置，按服务来源隔离凭据并生成可交给界面的公开设置。 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { services } from '@/main/config/services'
import { UserIssue } from '@/shared/outcome'
import {
  aiSettingsSchema,
  type AiSettings,
  type AiSettingsPublic,
} from '@/shared/review/annotations'
import { reasoningLevels, type AiProvider } from '@/shared/agent/chat-profiles'
import { environment } from '@/main/config/environment'
import { atomicFile } from '@/main/lib/atomic-file'

/**
 * 解析服务地址并校验协议和主机是否合法。
 * @example parseBaseUrl(raw)
 */
export const parseBaseUrl = (raw: string): URL => {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new UserIssue('API 地址格式无效，请输入完整的 HTTPS 地址', 'INVALID_INPUT')
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new UserIssue(
      'API 地址仅支持 HTTPS（本地测试仅允许 localhost / 127.0.0.1）',
      'SERVICE_UNAVAILABLE',
    )
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new UserIssue('API 地址不能包含账号、密码、查询参数或片段')
  }
  return parsed
}

/**
 * 按来源判断是否使用 OpenAI 官方地址，地址无效时返回 false。
 * @example isOfficialOpenAI(baseUrl)
 */
export const isOfficialOpenAI = (baseUrl: string): boolean => {
  try {
    return new URL(baseUrl).origin === services.openAiOrigin
  } catch {
    return false
  }
}

const stored = (dir: string) => {
  const file = join(dir, 'ai-settings.json')
  return aiSettingsSchema.parse(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
}

/**
 * 去掉凭据首尾空白和可选的 Bearer 前缀。
 * @example cleanCredential('Bearer ' + token)
 */
export const cleanCredential = (value: string) => {
  return value
    .trim()
    .replace(/^Bearer(?:\s+|$)/i, '')
    .trim()
}

/**
 * 读取本机保存的各服务凭据，供主进程内部使用。
 * @example aiSettingsService.getLocalSecrets(dir)
 */
const localAiSecrets = (dir: string) => {
  const { apiKey, naiToken, gptImageApiKey, agentKeys } = stored(dir)
  return {
    ...(agentKeys && { agentKeys }),
    gptImageApiKey: cleanCredential(gptImageApiKey),
    apiKey: cleanCredential(apiKey),
    naiToken: cleanCredential(naiToken),
  }
}

/**
 * 读取并校验本机 AI 设置，缺失的配置使用默认值。
 * @example aiSettingsService.load(dir)
 */
const loadAiSettings = (dir: string): AiSettings => {
  const settings = stored(dir)
  if (!settings.apiKey && isOfficialOpenAI(settings.baseUrl)) {
    settings.apiKey = environment.openAiKey
  }
  return settings
}

/**
 * 合并并保存设置，切换服务来源时检查凭据能否继续使用。
 * @example aiSettingsService.save(dir, { baseUrl })
 */
const saveAiSettings = (dir: string, patch: Partial<AiSettings>) => {
  const prev = stored(dir)
  const merged = aiSettingsSchema.parse({ ...prev, ...patch })
  if (merged.agentProfiles) {
    const profiles = merged.agentProfiles
    if (
      profiles[0]?.id !== 'primary' ||
      new Set(profiles.map((p) => p.id)).size !== profiles.length
    ) {
      throw new UserIssue('对话配置编号无效', 'INVALID_INPUT')
    }
    const keys: Record<string, string> = {}
    for (const p of profiles) {
      const origin = parseBaseUrl(p.baseUrl).origin
      p.models = [...new Set(p.models)]
      if (!p.model || !p.models.includes(p.model)) {
        p.model = p.models[0]
      }
      p.efforts = Object.fromEntries(
        Object.entries(p.efforts).filter(
          ([id, effort]) =>
            p.models.includes(id) && reasoningLevels(p.provider, id).includes(effort),
        ),
      )
      if (p.id === 'primary') {
        continue
      }
      const previous = prev.agentProfiles?.find((entry) => entry.id === p.id)
      const key = cleanCredential(merged.agentKeys?.[p.id] ?? '')
      if (
        previous &&
        parseBaseUrl(previous.baseUrl).origin !== origin &&
        key === prev.agentKeys?.[p.id]
      ) {
        continue
      }
      if (key) {
        keys[p.id] = key
      }
    }
    merged.agentKeys = keys
    const primary = profiles[0]
    merged.baseUrl = primary.baseUrl
    merged.agentModels = primary.models
    merged.agentModel = primary.model
    if (!profiles.some((p) => p.id === merged.agentDefaultId && p.model)) {
      merged.agentDefaultId = profiles.find((p) => p.model)?.id
    }
  }
  if (merged.agentModels !== undefined) {
    merged.agentModels = [...new Set(merged.agentModels)]
    if (!merged.agentModel || !merged.agentModels.includes(merged.agentModel)) {
      merged.agentModel = merged.agentModels[0]
    }
  }
  merged.apiKey = cleanCredential(merged.apiKey)
  merged.naiToken = cleanCredential(merged.naiToken)
  merged.gptImageApiKey = cleanCredential(merged.gptImageApiKey)
  if (merged.bananaApiKey !== undefined) {
    merged.bananaApiKey = cleanCredential(merged.bananaApiKey)
  }
  if (
    parseBaseUrl(merged.gptImageBaseUrl).origin !== parseBaseUrl(prev.gptImageBaseUrl).origin &&
    merged.gptImageApiKey === cleanCredential(prev.gptImageApiKey)
  ) {
    merged.gptImageApiKey = ''
  }
  const nextUrl = parseBaseUrl(merged.baseUrl)
  let prevOrigin = ''
  try {
    prevOrigin = new URL(prev.baseUrl).origin
  } catch {
    prevOrigin = ''
  }
  // 服务地址跨来源变更时若未提供新密钥，必须清空旧凭据，避免把它发给新服务。
  if (
    prevOrigin &&
    nextUrl.origin !== prevOrigin &&
    (patch.apiKey === undefined || merged.apiKey === cleanCredential(prev.apiKey))
  ) {
    merged.apiKey = ''
  }
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'ai-settings.json')
  atomicFile.replace(file, JSON.stringify(merged, null, 2))
  return loadAiSettings(dir)
}

/**
 * 生成供界面展示的设置，隐藏密钥原文。
 * @example aiSettingsService.getPublicSettings(settings)
 */
const publicAiSettings = (settings: AiSettings): AiSettingsPublic => {
  const { apiKey, naiToken, gptImageApiKey, bananaApiKey, ...publicSettings } = settings
  delete publicSettings.agentKeys
  const hasEnvKey = isOfficialOpenAI(settings.baseUrl) && !!environment.openAiKey
  return {
    ...publicSettings,
    hasGptImageApiKey: !!gptImageApiKey,
    hasBananaApiKey: !!bananaApiKey,
    hasApiKey: !!(apiKey || hasEnvKey),
    hasNaiToken: !!naiToken,
  }
}

export type ChatRuntime = AiSettings & {
  /** 对话服务商，省略时根据服务地址和配置解析。 */
  provider?: AiProvider
}

/**
 * 按模型和配置标识解析对话服务地址及可用凭据。
 * @example aiSettingsService.getChatRuntime(settings, model, profileId)
 */
const chatRuntime = (settings: AiSettings, model: string, profileId?: string): ChatRuntime => {
  if (!settings.agentProfiles?.length && (!profileId || profileId === 'primary')) return settings
  const profile = settings.agentProfiles?.find(
    (p) => p.id === (profileId ?? settings.agentDefaultId ?? 'primary'),
  )
  if (!profile || !profile.models.includes(model)) {
    throw new UserIssue('对话模型已移除，请重新选择')
  }
  const apiKey = profile.id === 'primary' ? settings.apiKey : settings.agentKeys?.[profile.id]
  const effort = profile.efforts[model]
  return {
    ...settings,
    baseUrl: profile.baseUrl,
    provider: profile.provider,
    apiKey: apiKey || (isOfficialOpenAI(profile.baseUrl) ? environment.openAiKey : '') || '',
    reasoningEffort:
      effort && reasoningLevels(profile.provider, model).includes(effort) ? effort : 'auto',
  }
}

/**
 * 管理本机服务配置和凭据，区分内部运行参数与界面可见设置。
 * @example aiSettingsService.load(dir)
 */
const aiSettingsService = {
  getLocalSecrets: localAiSecrets,
  load: loadAiSettings,
  save: saveAiSettings,
  getPublicSettings: publicAiSettings,
  getChatRuntime: chatRuntime,
}

export { aiSettingsService }
