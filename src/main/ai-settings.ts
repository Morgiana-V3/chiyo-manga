import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { aiSettingsSchema, type AiSettings, type AiSettingsPublic } from '../shared/annotations'
import { reasoningLevels, type AiProvider } from '../shared/chat-profiles'

export function parseBaseUrl(raw: string): URL {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('API 地址格式无效，请输入完整的 HTTPS 地址')
  }
  const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLocal)) {
    throw new Error('API 地址仅支持 HTTPS（本地测试仅允许 localhost / 127.0.0.1）')
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('API 地址不能包含账号、密码、查询参数或片段')
  }
  return parsed
}

function isOfficialOpenAI(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).origin === 'https://api.openai.com'
  } catch {
    return false
  }
}

function stored(dir: string) {
  const file = join(dir, 'ai-settings.json')
  return aiSettingsSchema.parse(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
}

export function cleanCredential(value: string) {
  return value
    .trim()
    .replace(/^Bearer(?:\s+|$)/i, '')
    .trim()
}

export function localAiSecrets(dir: string) {
  const { apiKey, naiToken, gptImageApiKey, agentKeys } = stored(dir)
  return {
    ...(agentKeys && { agentKeys }),
    gptImageApiKey: cleanCredential(gptImageApiKey),
    apiKey: cleanCredential(apiKey),
    naiToken: cleanCredential(naiToken),
  }
}

export function loadAiSettings(dir: string): AiSettings {
  const settings = stored(dir)
  if (!settings.apiKey && isOfficialOpenAI(settings.baseUrl)) {
    settings.apiKey = process.env.OPENAI_API_KEY?.trim() ?? ''
  }
  return settings
}

export function saveAiSettings(dir: string, patch: Partial<AiSettings>) {
  const prev = stored(dir)
  const merged = aiSettingsSchema.parse({ ...prev, ...patch })
  if (merged.agentProfiles) {
    const profiles = merged.agentProfiles
    if (
      profiles[0]?.id !== 'primary' ||
      new Set(profiles.map((p) => p.id)).size !== profiles.length
    )
      throw new Error('对话配置编号无效')
    const keys: Record<string, string> = {}
    for (const p of profiles) {
      const origin = parseBaseUrl(p.baseUrl).origin
      p.models = [...new Set(p.models)]
      if (!p.model || !p.models.includes(p.model)) p.model = p.models[0]
      p.efforts = Object.fromEntries(
        Object.entries(p.efforts).filter(
          ([id, effort]) =>
            p.models.includes(id) && reasoningLevels(p.provider, id).includes(effort),
        ),
      )
      if (p.id === 'primary') continue
      const previous = prev.agentProfiles?.find((entry) => entry.id === p.id)
      const key = cleanCredential(merged.agentKeys?.[p.id] ?? '')
      if (
        previous &&
        parseBaseUrl(previous.baseUrl).origin !== origin &&
        key === prev.agentKeys?.[p.id]
      )
        continue
      if (key) keys[p.id] = key
    }
    merged.agentKeys = keys
    const primary = profiles[0]
    merged.baseUrl = primary.baseUrl
    merged.agentModels = primary.models
    merged.agentModel = primary.model
    if (!profiles.some((p) => p.id === merged.agentDefaultId && p.model))
      merged.agentDefaultId = profiles.find((p) => p.model)?.id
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
  if (merged.bananaApiKey !== undefined) merged.bananaApiKey = cleanCredential(merged.bananaApiKey)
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
  // Changing API origin without providing a new key clears the old key so credentials never leak.
  if (
    prevOrigin &&
    nextUrl.origin !== prevOrigin &&
    (patch.apiKey === undefined || merged.apiKey === cleanCredential(prev.apiKey))
  ) {
    merged.apiKey = ''
  }
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'ai-settings.json')
  writeFileSync(file + '.tmp', JSON.stringify(merged, null, 2), { mode: 0o600 })
  renameSync(file + '.tmp', file)
  return loadAiSettings(dir)
}

export function publicAiSettings(settings: AiSettings): AiSettingsPublic {
  const { apiKey, naiToken, gptImageApiKey, bananaApiKey, ...publicSettings } = settings
  delete publicSettings.agentKeys
  const hasEnvKey = isOfficialOpenAI(settings.baseUrl) && !!process.env.OPENAI_API_KEY?.trim()
  return {
    ...publicSettings,
    hasGptImageApiKey: !!gptImageApiKey,
    hasBananaApiKey: !!bananaApiKey,
    hasApiKey: !!(apiKey || hasEnvKey),
    hasNaiToken: !!naiToken,
  }
}

export type ChatRuntime = AiSettings & { provider?: AiProvider }
export function chatRuntime(settings: AiSettings, model: string, profileId?: string): ChatRuntime {
  if (!settings.agentProfiles?.length && (!profileId || profileId === 'primary')) return settings
  const profile = settings.agentProfiles?.find(
    (p) => p.id === (profileId ?? settings.agentDefaultId ?? 'primary'),
  )
  if (!profile || !profile.models.includes(model)) throw new Error('对话模型已移除，请重新选择')
  const apiKey = profile.id === 'primary' ? settings.apiKey : settings.agentKeys?.[profile.id]
  const effort = profile.efforts[model]
  return {
    ...settings,
    baseUrl: profile.baseUrl,
    provider: profile.provider,
    apiKey:
      apiKey || (isOfficialOpenAI(profile.baseUrl) ? process.env.OPENAI_API_KEY?.trim() : '') || '',
    reasoningEffort:
      effort && reasoningLevels(profile.provider, model).includes(effort) ? effort : 'auto',
  }
}
