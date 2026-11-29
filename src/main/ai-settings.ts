import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { aiSettingsSchema, type AiSettings, type AiSettingsPublic } from '../shared/annotations'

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
  const { apiKey, naiToken, gptImageApiKey } = stored(dir)
  return {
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
  merged.apiKey = cleanCredential(merged.apiKey)
  merged.naiToken = cleanCredential(merged.naiToken)
  merged.gptImageApiKey = cleanCredential(merged.gptImageApiKey)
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
  const { apiKey, naiToken, gptImageApiKey, ...publicSettings } = settings
  const hasEnvKey = isOfficialOpenAI(settings.baseUrl) && !!process.env.OPENAI_API_KEY?.trim()
  return {
    ...publicSettings,
    hasGptImageApiKey: !!gptImageApiKey,
    hasApiKey: !!(apiKey || hasEnvKey),
    hasNaiToken: !!naiToken,
  }
}
