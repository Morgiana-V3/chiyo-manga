<script setup lang="ts">
import { PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import type { WorkspacePanel } from './WorkspaceLeftDock.vue'

defineProps<{ panel?: WorkspacePanel; onBoard: boolean }>()
defineEmits<{ toggle: [] }>()
</script>

<template>
  <nav
    class="panel-bar"
    aria-label="左侧栏面板"
  >
    <button
      type="button"
      :aria-expanded="!!panel"
      :aria-controls="onBoard ? 'workspace-panel' : undefined"
      :data-tooltip="panel ? '收起左侧栏' : onBoard ? '展开左侧栏' : '回到画布并展开左侧栏'"
      @click="$emit('toggle')"
    >
      <component
        :is="panel ? PanelLeftClose : PanelLeftOpen"
        :size="16"
        aria-hidden="true"
      />
      素材管理
    </button>
  </nav>
</template>

<style scoped lang="less">
.panel-bar {
  display: flex;
  flex: none;
  align-items: center;
  gap: 6px;
  user-select: none;
  -webkit-app-region: no-drag;
}

.panel-bar::after {
  content: '';
  height: 16px;
  width: 1px;
  margin-inline: 5px 1px;
  background: var(--line);
}

button {
  gap: 7px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  min-height: 28px;
  padding: 0 10px;
  font-size: 12px;
  white-space: nowrap;
}

button:hover,
button[aria-expanded='true'] {
  color: var(--text);
  background: var(--control-hover);
}

button[aria-expanded='true'] svg {
  color: var(--accent);
}
</style>
