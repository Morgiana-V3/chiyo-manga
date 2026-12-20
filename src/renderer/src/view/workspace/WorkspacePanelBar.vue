<template>
  <nav
    class="view--workspace-panel-bar panel-bar"
    aria-label="左侧栏面板"
  >
    <button
      class="control-btn"
      type="button"
      aria-label="素材管理"
      :aria-expanded="!!panel"
      :aria-controls="onBoard ? 'workspace-panel' : undefined"
      :data-tooltip="panelHint"
      @click="$emit('toggle')"
    >
      <component
        :is="panel ? PanelLeftClose : PanelLeftOpen"
        :size="16"
        aria-hidden="true"
      />
      <span class="panel-name">素材管理</span>
    </button>
  </nav>
</template>

<script lang="ts" setup>
/** 显示素材管理入口和当前展开状态，向工作台请求展开或收起左侧栏。 */
import { computed } from 'vue'
import { PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'

import type { WorkspaceLeftDockPanel } from '@/renderer/src/view/workspace/WorkspaceLeftDock'

const props = defineProps<{ panel?: WorkspaceLeftDockPanel; onBoard: boolean }>()
defineEmits<{ toggle: [] }>()

const panelHint = computed(() => {
  if (props.panel) return '收起左侧栏'
  return props.onBoard ? '展开左侧栏' : '回到画布并展开左侧栏'
})
</script>

<style lang="less" scoped>
:where(.view--workspace-panel-bar) {
  &.panel-bar {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: none;
    user-select: none;
    -webkit-app-region: no-drag;
  }

  &.panel-bar::after {
    content: '';
    width: 1px;
    height: 16px;
    margin-inline: 5px 1px;
    background: var(--line);
  }

  .control-btn {
    gap: 7px;
    min-height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .control-btn:hover,
  .control-btn[aria-expanded='true'] {
    background: var(--control-hover);
    color: var(--text);
  }

  .control-btn[aria-expanded='true'] :where(.vector-img, .lucide) {
    color: var(--accent);
  }

  @media (width <= 780px) {
    .panel-name,
    &.panel-bar::after {
      display: none;
    }

    .control-btn {
      padding-inline: 7px;
    }
  }
}
</style>
