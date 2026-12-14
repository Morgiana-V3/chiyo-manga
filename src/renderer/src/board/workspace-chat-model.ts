import { ref } from 'vue'
import type { AiSettingsPublic } from '../../../shared/annotations'
import {
  aiProviders,
  effortLabel,
  providerForUrl,
  reasoningLevels,
  type ChatProfile,
} from '../../../shared/chat-profiles'

const legacyKey = 'chiyo:workspace-chat-model'
export const configuredChatModels = ref<
  { id: string; name: string; profileId: string; detail: string }[]
>([])
const defaultModel = ref('')

export function readProfiles(settings: AiSettingsPublic): ChatProfile[] {
  if (settings.agentProfiles?.length) return structuredClone(settings.agentProfiles)
  const previous = settings.agentModel ?? localStorage.getItem(legacyKey)?.trim()
  const models = settings.agentModels ?? (previous ? [previous] : [])
  const baseUrl = settings.baseUrl ?? aiProviders.openai.baseUrl
  const provider = providerForUrl(baseUrl)
  const efforts: ChatProfile['efforts'] = {}
  for (const model of models) {
    if (reasoningLevels(provider, model).includes(settings.reasoningEffort))
      efforts[model] = settings.reasoningEffort
  }
  return [
    {
      id: 'primary',
      name: '',
      provider,
      baseUrl,
      models,
      model: previous && models.includes(previous) ? previous : models[0],
      efforts,
    },
  ]
}

export function profileOptions(profiles: ChatProfile[]) {
  const labels = profiles.map((p) => p.name.trim() || aiProviders[p.provider].label)
  return profiles.map((profile, index) => ({
    id: profile.id,
    label:
      labels.indexOf(labels[index]) === index
        ? labels[index]
        : labels[index] + ' (' + (index + 1) + ')',
  }))
}

export function applyChatModels(settings: AiSettingsPublic) {
  const profiles = readProfiles(settings)
  const options = profileOptions(profiles)
  configuredChatModels.value = profiles.flatMap((p, index) =>
    p.models.map((name) => ({
      id: p.id === 'primary' ? name : p.id + ':' + name,
      name,
      profileId: p.id,
      detail: [options[index].label, effortLabel(name, p.efforts[name] ?? 'auto')].join(' · '),
    })),
  )
  const preferred =
    profiles.find((p) => p.id === settings.agentDefaultId && p.model) ??
    profiles.find((p) => p.model)
  defaultModel.value =
    configuredChatModels.value.find(
      (entry) => entry.profileId === preferred?.id && entry.name === preferred?.model,
    )?.id ??
    configuredChatModels.value[0]?.id ??
    ''
  if (settings.agentModels !== undefined) localStorage.removeItem(legacyKey)
}
export function chatModel(id: string) {
  return configuredChatModels.value.find((entry) => entry.id === id)
}
export function conversationModel(choice?: string) {
  return choice && chatModel(choice) ? choice : defaultModel.value
}
export async function restoreChatModel() {
  applyChatModels(await window.chiyo.aiSettingsGet())
}
