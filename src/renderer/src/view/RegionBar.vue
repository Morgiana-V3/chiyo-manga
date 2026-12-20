<template>
  <div
    class="view--region-bar composition-controls region-bar"
    role="toolbar"
    aria-label="画稿选区工具"
    @wheel.stop
  >
    <button
      class="control-btn"
      aria-label="新建选区"
      data-tooltip="拖动圈选，按住 Shift 框选"
      :aria-pressed="composition.tool === 'region'"
      :disabled="isRegionBusy"
      @click="compositionService.selectTool('region')"
    >
      <Lasso :size="16" />
    </button>
    <button
      class="control-btn"
      aria-label="挖空选区"
      data-tooltip="圈去多余部分，也可按住 Alt 拖动"
      :aria-pressed="composition.tool === 'region-erase'"
      :disabled="!activeRegion || activeRegion.inverted || isRegionBusy"
      @click="compositionService.selectTool('region-erase')"
    >
      <MinusCircle :size="16" />
    </button>
    <div
      v-if="options.length"
      class="selector"
    >
      <Dropdown
        aria-label="切换画稿选区"
        :options="options"
        :model-value="activeRegion?.id ?? ''"
        :disabled="isRegionBusy"
        @update:model-value="regionService.selectRegion"
      />
    </div>
    <span
      v-else
      class="hint item-text"
      >拖动圈选 · Shift 框选</span
    >
    <template v-if="activeRegion">
      <button
        v-if="!activeRegion.inverted"
        class="text-control repair-action control-btn"
        data-tooltip="选择模型，预览修稿"
        data-shortcut="Enter"
        :disabled="isRegionBusy"
        @click="emit('repair')"
      >
        <WandSparkles :size="15" />AI 修稿
      </button>
      <span
        v-if="composition.tool === 'region-erase'"
        class="hint item-text"
        >圈去多余部分</span
      >
      <button
        class="text-control control-btn"
        :aria-pressed="!!activeRegion.inverted"
        :disabled="isRegionBusy"
        data-tooltip="交换选区内外，作用于整张源图"
        @click="regionService.invertRegion"
      >
        <FlipHorizontal :size="14" />{{ activeRegion.inverted ? '恢复正选' : '反选' }}
      </button>
      <button
        class="text-control control-btn"
        :disabled="isRegionBusy"
        data-tooltip="提取为独立图层并保留原稿"
        @click="regionService.createRegionLayer()"
      >
        <CopyPlus :size="15" />提取图层
      </button>
      <button
        class="control-btn"
        aria-label="导出蒙版 PNG"
        data-tooltip="按原图像素导出黑白蒙版"
        :disabled="isRegionBusy"
        @click="regionService.exportRegion"
      >
        <Download :size="15" />
      </button>
      <button
        class="control-btn"
        aria-label="删除选区"
        data-tooltip="只移除当前选区"
        data-shortcut="Delete"
        :disabled="isRegionBusy"
        @click="regionService.removeRegion"
      >
        <Trash2 :size="15" />
      </button>
    </template>
    <button
      class="finish-composition control-btn"
      aria-label="完成圈选"
      data-tooltip="返回选择工具"
      data-shortcut="Esc"
      @click="emit('close')"
    >
      <Check :size="16" />
    </button>
  </div>
</template>

<script lang="ts" setup>
/** 展示区域编辑工具和当前可执行的选区操作，提供确认与取消入口。 */
import { computed } from 'vue'
import {
  Check,
  CopyPlus,
  Download,
  FlipHorizontal,
  Lasso,
  MinusCircle,
  Trash2,
  WandSparkles,
} from 'lucide-vue-next'

import { compositionService, composition } from '@/renderer/src/store/composition-context'
import { activeRegion, selected } from '@/renderer/src/service/editor'
import { isRegionBusy, regionService } from '@/renderer/src/hook/use-art-region'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const emit = defineEmits<{ close: []; repair: [] }>()
const options = computed(() =>
  (selected.value?.regions ?? []).map((r) => ({ value: r.id, label: r.name })),
)
</script>

<style lang="less" scoped>
:where(.view--region-bar) {
  &.region-bar > .repair-action {
    flex-shrink: 0;
    background: var(--accent-soft);
    color: var(--accent);
  }

  &.region-bar .selector {
    width: clamp(96px, 10vw, 152px);
    min-width: 0;
    margin: 0 5px;
  }

  &.region-bar .hint {
    margin: 0 8px;
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
  }
}
</style>
