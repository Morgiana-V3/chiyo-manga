import { ref } from 'vue'

const storageKey = 'chiyo:workspace-chat-model'
const defaultModel = 'gpt-4.1-mini'
export const chatModel = ref(localStorage.getItem(storageKey) || defaultModel)

export function saveChatModel(name: string) {
  chatModel.value = name.trim() || defaultModel
  localStorage.setItem(storageKey, chatModel.value)
}

// Older installations kept the conversation model only in renderer storage.
export async function restoreChatModel() {
  const settings = await window.chiyo.aiSettingsGet()
  if (settings.agentModel) {
    saveChatModel(settings.agentModel)
  }
}
