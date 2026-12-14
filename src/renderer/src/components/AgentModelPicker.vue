<script setup lang="ts">
import { computed, ref } from 'vue'
import { ChevronDown, Cpu, Settings2 } from 'lucide-vue-next'
import AgentPicker, { type PickerGroup } from './AgentPicker.vue'

import { chatModel, configuredChatModels } from '../board/workspace-chat-model'

const props = defineProps<{ model: string; open: boolean; disabled: boolean }>()
const emit = defineEmits<{ toggle: []; close: []; choose: [name: string]; settings: [] }>()
const button = ref<HTMLButtonElement>()
const current = computed(() => chatModel(props.model))
const groups = computed<PickerGroup[]>(() => [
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

function openPicker() {
  if (configuredChatModels.value.length) emit('toggle')
  else emit('settings')
}

function dismiss(restoreFocus = true) {
  emit('close')
  if (restoreFocus) button.value?.focus({ preventScroll: true })
}
</script>

<template>
  <button
    ref="button"
    type="button"
    class="composer-model"
    :aria-label="model ? '切换对话模型' : '配置对话模型'"
    :aria-haspopup="model ? 'listbox' : 'dialog'"
    :aria-expanded="open"
    :disabled="disabled"
    :title="current ? current.name + ' · ' + current.detail : '在设置中添加对话模型'"
    @pointerdown.prevent
    @click="openPicker"
    @keydown.down.prevent="!open && openPicker()"
  >
    <span>{{ current?.name || '配置模型' }}</span
    ><ChevronDown :size="12" />
  </button>
  <AgentPicker
    v-if="open"
    flat
    label="搜索对话模型"
    :groups="groups"
    :button-anchor="button"
    @choose="emit('choose', $event.id)"
    @close="dismiss"
  >
    <button
      type="button"
      class="model-settings"
      @click="emit('settings')"
    >
      <Settings2 :size="13" />模型与 API 设置
    </button>
  </AgentPicker>
</template>

<style scoped lang="less">
.composer-model {
  min-width: 0;
  max-width: 170px;
  min-height: 26px;
  gap: 4px;
  margin-left: auto;
  padding: 0 6px;
  color: var(--text-muted);
  background: transparent;
  border: 0;
  font-size: 12px;
}

.composer-model span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.composer-model:hover:enabled,
.composer-model[aria-expanded='true'] {
  color: var(--text);
  background: var(--surface);
}

.model-settings {
  width: 100%;
  margin-top: 4px;
  justify-content: flex-start;
  border: 0;
  border-top: 1px solid var(--line);
  border-radius: 0;
  background: transparent;
  color: var(--text-muted);
  font-size: 12px;
}
</style>
