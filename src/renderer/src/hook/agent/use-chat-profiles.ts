/** 编辑画布 AI 的服务配置，切换服务来源时区分已保存的凭据和当前输入。 */
import { computed, ref, watch } from 'vue'

import {
  aiProviders,
  chatProfileSchema,
  presets,
  reasoningLevels,
  type AiProvider,
  type ChatProfile,
} from '@/shared/agent/chat-profiles'
import type { AiSettingsPublic, AiSettings } from '@/shared/review/annotations'
import { profileOptions, readProfiles } from '@/renderer/src/store/workspace-chat-model'

type Draft = ChatProfile & { key: string }
const blank = (id: string): Draft => {
  return {
    id,
    name: '',
    provider: 'openai',
    models: [],
    efforts: {},
    key: '',
    baseUrl: aiProviders.openai.baseUrl,
  }
}

/**
 * 提取服务地址的来源，无法解析时返回空字符串。
 * @example serviceOrigin('https://api.openai.com/v1')
 */
export const serviceOrigin = (raw: string) => {
  try {
    return new URL(raw).origin
  } catch {
    return ''
  }
}

/**
 * 编辑多套对话服务配置，管理当前项和默认项。
 * @example useChatProfiles()
 */
export const useChatProfiles = () => {
  const profiles = ref<Draft[]>([blank('primary')])
  const selected = ref('primary')
  const defaultId = ref('primary')
  const active = computed(
    () => profiles.value.find((p) => p.id === selected.value) ?? profiles.value[0],
  )
  const query = ref('')
  const suggestions = computed(() =>
    active.value.provider === 'openai-compatible'
      ? Object.values(presets).flat()
      : presets[active.value.provider],
  )
  const profileNames = computed(() => profileOptions(profiles.value))

  const load = (data: AiSettingsPublic, secrets: Pick<AiSettings, 'apiKey' | 'agentKeys'>) => {
    profiles.value = readProfiles(data).map((p) => ({
      ...p,
      key: (p.id === 'primary' ? secrets.apiKey : secrets.agentKeys?.[p.id]) ?? '',
    }))
    defaultId.value = data.agentDefaultId ?? 'primary'
    selected.value = defaultId.value
  }
  const patch = () => {
    const [primary, ...others] = profiles.value
    return {
      agentProfiles: profiles.value.map((p) => chatProfileSchema.parse(p)),
      agentKeys: Object.fromEntries(others.map((p) => [p.id, p.key])),
      agentDefaultId: defaultId.value,
      agentModels: [...primary.models],
      agentModel: primary.model,
      baseUrl: primary.baseUrl.trim(),
      apiKey: primary.key,
      reasoningEffort: primary.model
        ? (primary.efforts[primary.model] ?? 'auto')
        : ('auto' as const),
    }
  }
  const addProfile = () => {
    const draft = blank(crypto.randomUUID())
    profiles.value.push(draft)
    selected.value = draft.id
  }
  const removeProfile = () => {
    if (active.value.id === 'primary') return
    profiles.value = profiles.value.filter((p) => p.id !== selected.value)
    if (defaultId.value === selected.value) {
      defaultId.value = profiles.value.find((p) => p.models.length)?.id ?? 'primary'
    }
    selected.value = defaultId.value
  }
  watch(selected, () => {
    query.value = ''
  })
  const changeUrl = (url: string) => {
    const profile = active.value
    if (profile.key && serviceOrigin(profile.baseUrl) !== serviceOrigin(url)) {
      profile.key = ''
    }
    profile.baseUrl = url
  }
  const changeProvider = (provider: AiProvider) => {
    if (provider === active.value.provider) return
    const profile = active.value
    profile.provider = provider
    if (provider !== 'openai-compatible') {
      changeUrl(aiProviders[provider].baseUrl)
    }
    for (const model of profile.models) {
      if (!reasoningLevels(provider, model).includes(profile.efforts[model])) {
        profile.efforts[model] = 'auto'
      }
    }
    query.value = ''
  }
  const makeDefault = (id: string) => {
    defaultId.value = active.value.id
    active.value.model = id
  }
  const addModel = (raw: string) => {
    const id = raw.trim()
    if (!id || id.length > 150) return
    const profile = active.value
    if (!profile.models.includes(id)) {
      profile.models.push(id)
      profile.efforts[id] = 'auto'
    }
    if (!profile.model) {
      profile.model = id
    }
    if (!profiles.value.some((p) => p.id === defaultId.value && p.models.length)) {
      makeDefault(id)
    }
    query.value = ''
  }
  const removeModel = (id: string) => {
    const profile = active.value
    profile.models = profile.models.filter((name) => name !== id)
    delete profile.efforts[id]
    if (profile.model === id) {
      profile.model = profile.models[0]
    }
    if (!profile.model && defaultId.value === profile.id) {
      defaultId.value = profiles.value.find((p) => p.model)?.id ?? 'primary'
    }
  }
  return {
    active,
    profiles,
    selected,
    defaultId,
    query,
    suggestions,
    profileNames,
    load,
    patch,
    addProfile,
    removeProfile,
    changeProvider,
    changeUrl,
    addModel,
    removeModel,
    makeDefault,
  }
}
