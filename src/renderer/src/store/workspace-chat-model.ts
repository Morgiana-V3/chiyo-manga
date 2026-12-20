/** 整理本地对话服务配置与可用模型，保存画布助手的模型和推理选项。 */
import { readonly, ref } from 'vue'

import type { AiSettingsPublic } from '@/shared/review/annotations'
import {
  aiProviders,
  effortLabel,
  providerForUrl,
  reasoningLevels,
  type ChatProfile,
} from '@/shared/agent/chat-profiles'

const legacyKey = 'chiyo:workspace-chat-model'
const availableModels = ref<{ id: string; name: string; profileId: string; detail: string }[]>([])
const defaultModel = ref('')

/**
 * 从设置读取对话服务配置。
 * @example readProfiles(settings)
 */
export const readProfiles = (settings: AiSettingsPublic): ChatProfile[] => {
  if (settings.agentProfiles?.length) return structuredClone(settings.agentProfiles)
  const previous = settings.agentModel ?? localStorage.getItem(legacyKey)?.trim()
  const models = settings.agentModels ?? (previous ? [previous] : [])
  const baseUrl = settings.baseUrl ?? aiProviders.openai.baseUrl
  const provider = providerForUrl(baseUrl)
  const efforts: ChatProfile['efforts'] = {}
  for (const model of models) {
    if (reasoningLevels(provider, model).includes(settings.reasoningEffort)) {
      efforts[model] = settings.reasoningEffort
    }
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

/**
 * 将对话服务配置展开为可选模型列表。
 * @example profileOptions(profiles)
 */
export const profileOptions = (profiles: ChatProfile[]) => {
  const labels = profiles.map((p) => p.name.trim() || aiProviders[p.provider].label)
  return profiles.map((profile, index) => ({
    id: profile.id,
    label:
      labels.indexOf(labels[index]) === index
        ? labels[index]
        : labels[index] + ' (' + (index + 1) + ')',
  }))
}

/**
 * 根据设置更新可用对话模型和默认选择。
 * @example chatModelService.applyChatModels(settings)
 */
const applyChatModels = (settings: AiSettingsPublic) => {
  const profiles = readProfiles(settings)
  const options = profileOptions(profiles)
  availableModels.value = profiles.flatMap((p, index) =>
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
    availableModels.value.find(
      (entry) => entry.profileId === preferred?.id && entry.name === preferred?.model,
    )?.id ??
    availableModels.value[0]?.id ??
    ''
  if (settings.agentModels !== undefined) {
    localStorage.removeItem(legacyKey)
  }
}

/**
 * 按标识查找可用对话模型，找不到时返回 undefined。
 * @example chatModelService.getChatModel(id)
 */
const chatModel = (id: string) => {
  return availableModels.value.find((entry) => entry.id === id)
}

/**
 * 优先沿用会话选中的模型，模型不可用时回退到默认项。
 * @example chatModelService.getConversationModel(choice)
 */
const conversationModel = (choice?: string) => {
  return choice && chatModel(choice) ? choice : defaultModel.value
}

/**
 * 读取已保存的服务设置并恢复对话模型选项。
 * @example await chatModelService.restoreChatModel()
 */
const restoreChatModel = async () => {
  applyChatModels(await window.chiyo.aiSettingsGet())
}

const configuredChatModels = readonly(availableModels)

export { configuredChatModels }

/**
 * 解析并恢复当前会话可用的对话模型。
 * @example chatModelService.getConversationModel(choice)
 */
const chatModelService = {
  applyChatModels,
  getChatModel: chatModel,
  getConversationModel: conversationModel,
  restoreChatModel,
}

export { chatModelService }
