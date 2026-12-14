import { computed, ref, watch } from 'vue'
import {
  aiProviders,
  chatProfileSchema,
  presets,
  reasoningLevels,
  type AiProvider,
  type ChatProfile,
} from '../../../shared/chat-profiles'
import type { AiSettingsPublic, AiSettings } from '../../../shared/annotations'
import { profileOptions, readProfiles } from './workspace-chat-model'

type Draft = ChatProfile & { key: string }
function blank(id: string): Draft {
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

function origin(raw: string) {
  try {
    return new URL(raw).origin
  } catch {
    return ''
  }
}

export function useChatProfiles() {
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

  function load(data: AiSettingsPublic, secrets: Pick<AiSettings, 'apiKey' | 'agentKeys'>) {
    profiles.value = readProfiles(data).map((p) => ({
      ...p,
      key: (p.id === 'primary' ? secrets.apiKey : secrets.agentKeys?.[p.id]) ?? '',
    }))
    defaultId.value = data.agentDefaultId ?? 'primary'
    selected.value = defaultId.value
  }
  function patch() {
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
  function addProfile() {
    const draft = blank(crypto.randomUUID())
    profiles.value.push(draft)
    selected.value = draft.id
  }
  function removeProfile() {
    if (active.value.id === 'primary') return
    profiles.value = profiles.value.filter((p) => p.id !== selected.value)
    if (defaultId.value === selected.value)
      defaultId.value = profiles.value.find((p) => p.models.length)?.id ?? 'primary'
    selected.value = defaultId.value
  }
  watch(selected, () => {
    query.value = ''
  })
  function changeUrl(url: string) {
    const profile = active.value
    if (profile.key && origin(profile.baseUrl) !== origin(url)) profile.key = ''
    profile.baseUrl = url
  }
  function changeProvider(provider: AiProvider) {
    if (provider === active.value.provider) return
    const profile = active.value
    profile.provider = provider
    if (provider !== 'openai-compatible') changeUrl(aiProviders[provider].baseUrl)
    for (const model of profile.models) {
      if (!reasoningLevels(provider, model).includes(profile.efforts[model]))
        profile.efforts[model] = 'auto'
    }
    query.value = ''
  }
  function makeDefault(id: string) {
    defaultId.value = active.value.id
    active.value.model = id
  }
  function addModel(raw: string) {
    const id = raw.trim()
    if (!id || id.length > 150) return
    const profile = active.value
    if (!profile.models.includes(id)) {
      profile.models.push(id)
      profile.efforts[id] = 'auto'
    }
    if (!profile.model) profile.model = id
    if (!profiles.value.some((p) => p.id === defaultId.value && p.models.length)) makeDefault(id)
    query.value = ''
  }
  function removeModel(id: string) {
    const profile = active.value
    profile.models = profile.models.filter((name) => name !== id)
    delete profile.efforts[id]
    if (profile.model === id) profile.model = profile.models[0]
    if (!profile.model && defaultId.value === profile.id)
      defaultId.value = profiles.value.find((p) => p.model)?.id ?? 'primary'
  }
  return {
    active,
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
