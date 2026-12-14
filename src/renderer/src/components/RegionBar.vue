<script setup lang="ts">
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
import { composition } from '../board/composition-context'
import { activeRegion, selected } from '../editor'
import {
  exportRegion,
  invertRegion,
  regionBusy,
  regionLayer,
  removeRegion,
  selectRegion,
} from '../board/use-art-region'
import AppSelect from './AppSelect.vue'

const emit = defineEmits<{ close: []; repair: [] }>()
const options = computed(() =>
  (selected.value?.regions ?? []).map((r) => ({ value: r.id, label: r.name })),
)
</script>
<template>
  <div
    class="composition-controls region-bar"
    role="toolbar"
    aria-label="画稿选区工具"
    @wheel.stop
  >
    <button
      aria-label="新建选区"
      data-tooltip="拖动圈选，按住 Shift 框选"
      :aria-pressed="composition.tool === 'region'"
      :disabled="regionBusy"
      @click="composition.tool = 'region'"
    >
      <Lasso :size="16" />
    </button>
    <button
      aria-label="挖空选区"
      data-tooltip="圈去多余部分，也可按住 Alt 拖动"
      :aria-pressed="composition.tool === 'region-erase'"
      :disabled="!activeRegion || activeRegion.inverted || regionBusy"
      @click="composition.tool = 'region-erase'"
    >
      <MinusCircle :size="16" />
    </button>
    <div
      v-if="options.length"
      class="selector"
    >
      <AppSelect
        aria-label="切换画稿选区"
        :options="options"
        :model-value="activeRegion?.id ?? ''"
        :disabled="regionBusy"
        @update:model-value="selectRegion"
      />
    </div>
    <span
      v-else
      class="hint"
      >拖动圈选 · Shift 框选</span
    >
    <template v-if="activeRegion">
      <button
        v-if="!activeRegion.inverted"
        class="text-control repair-action"
        data-tooltip="选择模型，预览修稿"
        data-shortcut="Enter"
        :disabled="regionBusy"
        @click="emit('repair')"
      >
        <WandSparkles :size="15" />AI 修稿
      </button>
      <span
        v-if="composition.tool === 'region-erase'"
        class="hint"
        >圈去多余部分</span
      >
      <button
        class="text-control"
        :aria-pressed="!!activeRegion.inverted"
        :disabled="regionBusy"
        data-tooltip="交换选区内外，作用于整张源图"
        @click="invertRegion"
      >
        <FlipHorizontal :size="14" />{{ activeRegion.inverted ? '恢复正选' : '反选' }}
      </button>
      <button
        class="text-control"
        :disabled="regionBusy"
        data-tooltip="提取为独立图层并保留原稿"
        @click="regionLayer()"
      >
        <CopyPlus :size="15" />提取图层
      </button>
      <button
        aria-label="导出蒙版 PNG"
        data-tooltip="按原图像素导出黑白蒙版"
        :disabled="regionBusy"
        @click="exportRegion"
      >
        <Download :size="15" />
      </button>
      <button
        aria-label="删除选区"
        data-tooltip="只移除当前选区"
        data-shortcut="Delete"
        :disabled="regionBusy"
        @click="removeRegion"
      >
        <Trash2 :size="15" />
      </button>
    </template>
    <button
      class="finish-composition"
      aria-label="完成圈选"
      data-tooltip="返回选择工具"
      data-shortcut="Esc"
      @click="emit('close')"
    >
      <Check :size="16" />
    </button>
  </div>
</template>
<style scoped lang="less">
.region-bar > .repair-action {
  color: var(--accent);
  background: var(--accent-soft);
  flex-shrink: 0;
}

.region-bar .selector {
  width: clamp(96px, 10vw, 152px);
  min-width: 0;
  margin: 0 5px;
}

.region-bar .hint {
  color: var(--text-muted);
  margin: 0 8px;
  font-size: 12px;
  white-space: nowrap;
}
</style>
