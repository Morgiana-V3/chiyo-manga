import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { aiSettingsSchema, type AiSettings, type AiSettingsPublic } from '../shared/annotations'

function parseBaseUrl(raw: string): URL {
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
  return parsed
}

function isOfficialOpenAI(baseUrl: string): boolean {
  try {
    return new URL(baseUrl).hostname === 'api.openai.com'
  } catch {
    return false
  }
}

function stored(dir: string) {
  const file = join(dir, 'ai-settings.json')
  return aiSettingsSchema.parse(existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {})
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
  const nextUrl = parseBaseUrl(merged.baseUrl)
  let prevOrigin = ''
  try {
    prevOrigin = new URL(prev.baseUrl).origin
  } catch {
    prevOrigin = ''
  }
  // Changing API origin without providing a new key clears the old key so credentials never leak.
  if (prevOrigin && nextUrl.origin !== prevOrigin && patch.apiKey === undefined) {
    merged.apiKey = ''
  }
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'ai-settings.json')
  writeFileSync(file + '.tmp', JSON.stringify(merged, null, 2), { mode: 0o600 })
  renameSync(file + '.tmp', file)
  return loadAiSettings(dir)
}

export function publicAiSettings(settings: AiSettings): AiSettingsPublic {
  const { apiKey, naiToken, ...publicSettings } = settings
  const hasEnvKey = isOfficialOpenAI(settings.baseUrl) && !!process.env.OPENAI_API_KEY?.trim()
  return { ...publicSettings, hasApiKey: !!(apiKey || hasEnvKey), hasNaiToken: !!naiToken }
}
