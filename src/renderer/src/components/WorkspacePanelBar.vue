<script setup lang="ts">
import { BookOpen, Images, Layers, ListTree, PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import type { WorkspacePanel } from './WorkspaceLeftDock.vue'

defineProps<{ panel?: WorkspacePanel; onBoard: boolean }>()
defineEmits<{ toggle: [panel?: WorkspacePanel] }>()
const panels = [
  { id: 'layers', name: '图层', icon: Layers },
  { id: 'elements', name: '元素', icon: ListTree },
  { id: 'assets', name: '素材', icon: Images },
  { id: 'library', name: '资料库', icon: BookOpen },
] as const
</script>

<template>
  <nav
    class="panel-bar"
    aria-label="左侧栏面板"
  >
    <button
      type="button"
      class="fold"
      :aria-expanded="!!panel"
      :aria-controls="onBoard ? 'workspace-panel' : undefined"
      :aria-label="panel ? '收起左侧栏' : '展开左侧栏'"
      :data-tooltip="panel ? '收起左侧栏' : onBoard ? '展开左侧栏' : '回到画布并展开左侧栏'"
      @click="$emit('toggle')"
    >
      <component
        :is="panel ? PanelLeftClose : PanelLeftOpen"
        :size="17"
        aria-hidden="true"
      />
    </button>
    <div class="panel-tools">
      <button
        v-for="entry in panels"
        :key="entry.id"
        type="button"
        :aria-label="entry.name"
        :aria-pressed="panel === entry.id"
        :aria-controls="onBoard ? 'workspace-panel' : undefined"
        :data-tooltip="onBoard ? entry.name : '回到画布并打开' + entry.name"
        @click="$emit('toggle', entry.id)"
      >
        <component
          :is="entry.icon"
          :size="15"
          aria-hidden="true"
        />
        <span>{{ entry.name }}</span>
      </button>
    </div>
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

.panel-tools {
  display: flex;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--surface-sunken);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 4%);
}

button {
  gap: 5px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  min-height: 26px;
  padding: 0 10px;
  white-space: nowrap;
}

.fold {
  width: 28px;
  min-height: 28px;
  padding: 0;
  color: var(--text);
}

button:hover {
  color: var(--text);
  background: var(--control-hover);
}

button[aria-pressed='true'] {
  color: var(--text);
  background: var(--control-hover);
  box-shadow: inset 0 0 0 1px rgb(255 255 255 / 7%);
}

button[aria-pressed='true'] svg {
  color: var(--accent);
}

@media (width < 1260px) {
  .panel-tools button {
    width: 31px;
    padding: 0;
  }

  span {
    display: none;
  }
}
</style>
