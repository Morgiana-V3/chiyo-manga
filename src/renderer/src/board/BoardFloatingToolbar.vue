<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { PanelsTopLeft, Pencil, Type, Copy, Download, AtSign, Trash2 } from 'lucide-vue-next'
import { railSafeLeft, computeFloatingBarStyle, type BoardBox } from './geometry'
import { captionHeight, type CanvasItem } from './board-items'
const props = defineProps<{
  item: CanvasItem
  title: string
  anchor: BoardBox
  view: { width: number; height: number }
  zoom: number
  busy?: boolean
  exporting: boolean
}>()
const emit = defineEmits<{
  primary: []
  rename: []
  duplicate: []
  export: []
  quote: []
  remove: []
}>()
const toolBar = ref<HTMLElement>()
const toolSize = ref({ width: 0, height: 0 })
watch(
  toolBar,
  (bar, _, cleanup) => {
    if (!bar) {
      return
    }
    const measure = (): void => {
      toolSize.value = { width: bar.offsetWidth, height: bar.offsetHeight }
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(bar)
    cleanup(() => observer.disconnect())
  },
  { flush: 'post' },
)

const toolStyle = computed(() =>
  computeFloatingBarStyle(
    props.anchor,
    toolSize.value,
    { left: railSafeLeft, right: props.view.width - 8, top: 8, bottom: props.view.height - 8 },
    captionHeight * props.zoom,
  ),
)
</script>
<template>
  <div
    ref="toolBar"
    class="board-element-tools"
    :style="toolStyle"
    role="group"
    :aria-label="`${title}的工具`"
    @dblclick.stop
    @wheel.stop
  >
    <button
      v-if="item.kind === 'image'"
      type="button"
      :disabled="busy"
      @click="emit('primary')"
    >
      <PanelsTopLeft :size="14" />用图片构图
    </button>
    <button
      v-else
      type="button"
      :disabled="busy"
      @click="emit('primary')"
    >
      <Pencil :size="14" />{{ item.kind === 'text' ? '编辑文字' : '编辑构图' }}
    </button>
    <button
      type="button"
      class="icon-button"
      aria-label="重命名元素"
      title="重命名元素"
      :disabled="busy"
      @click="emit('rename')"
    >
      <Type :size="15" />
    </button>
    <button
      v-if="item.kind !== 'page'"
      type="button"
      class="icon-button"
      aria-label="创建副本"
      title="创建副本"
      :disabled="busy"
      @click="emit('duplicate')"
    >
      <Copy :size="14" />
    </button>
    <button
      type="button"
      class="icon-button"
      aria-label="导出元素 PNG"
      title="导出元素 PNG"
      :disabled="busy || exporting"
      @click="emit('export')"
    >
      <Download :size="15" />
    </button>
    <button
      type="button"
      class="icon-button"
      aria-label="引用到 AI"
      title="引用到 AI"
      @click="emit('quote')"
    >
      <AtSign :size="15" />
    </button>
    <span
      class="board-bar-divider"
      aria-hidden="true"
    />
    <button
      type="button"
      class="icon-button board-tool-danger"
      aria-label="从画布移除"
      title="从画布移除"
      :disabled="busy"
      @click="emit('remove')"
    >
      <Trash2 :size="15" />
    </button>
  </div>
</template>
