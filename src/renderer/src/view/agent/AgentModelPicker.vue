<template>
  <button
    ref="button"
    type="button"
    class="view--agent-model-picker composer-model control-btn"
    :aria-label="model ? '切换对话模型' : '配置对话模型'"
    :aria-haspopup="model ? 'listbox' : 'dialog'"
    :aria-expanded="open"
    :disabled="disabled"
    :title="current ? current.name + ' · ' + current.detail : '在设置中添加对话模型'"
    @pointerdown.prevent
    @click="openPicker"
    @keydown.down.prevent="openWithKeyboard"
  >
    <span class="item-text">{{ current?.name || '配置模型' }}</span
    ><ChevronDown :size="12" />
  </button>
  <AgentPicker
    v-if="open"
    flat
    label="搜索对话模型"
    :groups="groups"
    :button-anchor="button"
    @choose="emit('choose', $event.id)"
    @close="dismiss({ isFocusRestored: $event })"
  >
    <button
      type="button"
      class="view--agent-model-picker model-settings control-btn"
      @click="emit('settings')"
    >
      <Settings2 :size="13" />模型与 API 设置
    </button>
  </AgentPicker>
</template>

<script lang="ts" setup>
/** 列出已配置的对话模型与推理选项，切换当前画布的提问配置。 */
import { computed, ref } from 'vue'
import { ChevronDown, Cpu, Settings2 } from 'lucide-vue-next'

import { configuredChatModels, chatModelService } from '@/renderer/src/store/workspace-chat-model'
import { AgentPicker, type AgentPickerGroup } from '@/renderer/src/view/agent/AgentPicker'

const props = defineProps<{ model: string; open: boolean; disabled: boolean }>()
const emit = defineEmits<{ toggle: []; close: []; choose: [name: string]; settings: [] }>()
const button = ref<HTMLButtonElement>()
const current = computed(() => chatModelService.getChatModel(props.model))
const groups = computed<AgentPickerGroup[]>(() => [
  {
    label: '对话模型',
    icon: Cpu,
    items: configuredChatModels.value.map(({ id, name, detail }) => ({
      id,
      name,
      detail,
      selected: id === props.model,
    })),
  },
])

const openPicker = () => {
  if (configuredChatModels.value.length) {
    emit('toggle')
  } else {
    emit('settings')
  }
}

const dismiss = ({ isFocusRestored = true }: { isFocusRestored?: boolean } = {}) => {
  emit('close')
  if (isFocusRestored) {
    button.value?.focus({ preventScroll: true })
  }
}

const openWithKeyboard = () => {
  if (!props.open) {
    openPicker()
  }
}
</script>

<style lang="less" scoped>
:where(.view--agent-model-picker) {
  &.composer-model {
    gap: 4px;
    min-width: 0;
    max-width: 170px;
    min-height: 26px;
    padding: 0 6px;
    margin-left: auto;
    border: 0;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
  }

  &.composer-model .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  &.composer-model:hover:enabled,
  &.composer-model[aria-expanded='true'] {
    background: var(--surface);
    color: var(--text);
  }

  &.model-settings {
    justify-content: flex-start;
    width: 100%;
    margin-top: 4px;
    border: 0;
    border-top: 1px solid var(--line);
    border-radius: 0;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
  }
}
</style>
