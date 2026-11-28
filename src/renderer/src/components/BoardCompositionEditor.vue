<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import {
  CircleCheck,
  Eraser,
  Layers3,
  MapPin,
  MessageCircle,
  MousePointer2,
  PanelsTopLeft,
  PenLine,
  Scissors,
  Spline,
  Type,
} from 'lucide-vue-next'
import { isLayerLocked, subtreeIds } from '../../../shared/layers'
import { renameRequest } from '../context-menu'
import { execute, page, placeAsset as addAssetLayer, selected, state } from '../editor'
import { copyLayer, duplicateLayer, pasteLayers } from '../layer-clipboard'
import PageCanvas from './PageCanvas.vue'

const props = defineProps<{
  pageId: string
  width: number
  height: number
  boardZoom?: number
  toolbarHost?: HTMLElement
  layersOpen?: boolean
}>()
const emit = defineEmits<{ close: []; toggleLayers: [] }>()
const assetMime = 'application/x-chiyo-asset'

const root = ref<HTMLElement>()
const canvas = ref<InstanceType<typeof PageCanvas>>()
const tool = ref('select')
const pageIsActive = computed(() => page.value?.id === props.pageId)
const layer = computed(() => (pageIsActive.value ? selected.value : undefined))
const locked = computed(
  () => !!(layer.value && page.value && isLayerLocked(page.value.layers, layer.value)),
)
const canRemoveLayer = computed(() => {
  const target = layer.value
  const layers = page.value?.layers
  if (!target || !layers || locked.value) {
    return false
  }
  const descendants = subtreeIds(layers, target.id)
  return !layers.some((entry) => descendants.has(entry.id) && entry.locked)
})
const activePanel = computed(() =>
  page.value?.layers.find(
    (item) =>
      item.kind === 'panel' && (item.id === layer.value?.id || item.id === layer.value?.parentId),
  ),
)
const zoom = computed(() => {
  if (!page.value) {
    return 1
  }
  return Math.min((props.width - 2) / page.value.width, (props.height - 2) / page.value.height)
})

const tools = [
  { id: 'select', key: 'v', label: '选择 (V)', icon: MousePointer2 },
  { id: 'panel', key: 'f', label: '画格 (F)', icon: PanelsTopLeft },
  { id: 'knife', key: 'k', label: '切分画格 (K)', icon: Scissors },
  { id: 'nodes', key: 'n', label: '调整节点 (N)', icon: Spline },
  { id: 'balloon', key: 'b', label: '气泡 (B)', icon: MessageCircle },
  { id: 'text', key: 't', label: '文字 (T)', icon: Type },
  { id: 'pen', key: 'p', label: '黑笔 (P)', icon: PenLine },
  { id: 'white', key: 'e', label: '白笔 (E)', icon: Eraser },
  { id: 'annotate', key: 'a', label: '批注 (A)', icon: MapPin },
]

const availableTools = computed(() =>
  tools.filter((entry) => {
    if (entry.id === 'knife') {
      return !!activePanel.value
    }
    if (entry.id === 'nodes') {
      return layer.value?.kind === 'panel' || layer.value?.kind === 'balloon'
    }
    return true
  }),
)

watch(availableTools, (entries) => {
  if (!entries.some((entry) => entry.id === tool.value)) {
    tool.value = 'select'
  }
})

function chooseTool(id: string): void {
  if (state.value?.busy || !pageIsActive.value) {
    return
  }
  canvas.value?.cancelGesture()
  tool.value = id
  root.value?.focus({ preventScroll: true })
}

function handleKey(event: KeyboardEvent): void {
  if (event.isComposing || event.keyCode === 229) {
    return
  }
  const target = event.target as HTMLElement
  const typing =
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    if (typing) {
      target.blur()
      root.value?.focus({ preventScroll: true })
    } else if (!canvas.value?.cancelGesture()) {
      emit('close')
    }
    return
  }
  if (typing || event.altKey || state.value?.busy) {
    return
  }
  const key = event.key.toLowerCase()
  if (event.ctrlKey || event.metaKey) {
    if (['c', 'v', 'd'].includes(key)) {
      event.preventDefault()
      event.stopPropagation()
      if (key === 'c' && layer.value) {
        copyLayer(layer.value.id)
      } else if (key === 'v') {
        void pasteLayers()
      } else if (key === 'd' && layer.value) {
        void duplicateLayer(layer.value.id)
      }
    }
    return
  }
  if (event.key === 'F2' && layer.value && !locked.value) {
    event.preventDefault()
    event.stopPropagation()
    if (!props.layersOpen) {
      emit('toggleLayers')
    }
    renameRequest.value = layer.value.id
    return
  }
  if (['Delete', 'Backspace'].includes(event.key) && layer.value) {
    event.preventDefault()
    event.stopPropagation()
    removeLayer()
    return
  }
  const active = availableTools.value.find((entry) => entry.key === key)
  if (active) {
    event.preventDefault()
    event.stopPropagation()
    chooseTool(active.id)
  }
}

function removeLayer(): void {
  if (layer.value && canRemoveLayer.value && !state.value?.busy) {
    void execute({ type: 'layer.remove', pageId: props.pageId, id: layer.value.id })
  }
}

function dragOver(event: DragEvent): void {
  if (event.dataTransfer?.types.includes(assetMime)) {
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = 'copy'
  }
}

function dropAsset(event: DragEvent): void {
  const id = event.dataTransfer?.getData(assetMime)
  if (!id || !pageIsActive.value) {
    return
  }
  event.preventDefault()
  event.stopPropagation()
  void placeAsset(id)
}

async function placeAsset(id: string): Promise<boolean> {
  if (!pageIsActive.value) {
    return false
  }
  const asset = state.value?.project.assets.find((entry) => entry.id === id)
  return asset ? addAssetLayer(asset, activePanel.value ?? layer.value) : false
}

defineExpose({ placeAsset })

onMounted(() => root.value?.focus({ preventScroll: true }))
</script>

<template>
  <section
    v-if="pageIsActive"
    ref="root"
    class="board-composition-editor"
    aria-label="画布内构图编辑"
    tabindex="-1"
    @pointerdown.stop
    @dblclick.stop
    @contextmenu.stop
    @dragover="dragOver"
    @drop="dropAsset"
    @keydown="handleKey"
  >
    <PageCanvas
      ref="canvas"
      v-model:tool="tool"
      class="composition-artwork"
      :zoom="zoom"
      :board-zoom="boardZoom"
      :show-guides="false"
      :split-gap="20"
      embedded
    />

    <Teleport
      v-if="toolbarHost"
      :to="toolbarHost"
    >
      <div
        class="composition-controls"
        role="toolbar"
        aria-label="构图工具"
        @wheel.stop
        @keydown="handleKey"
      >
        <button
          v-for="entry in tools"
          :key="entry.id"
          type="button"
          :aria-label="entry.label"
          :title="entry.label"
          :aria-pressed="tool === entry.id"
          :disabled="state?.busy || !availableTools.includes(entry)"
          @click="chooseTool(entry.id)"
        >
          <component
            :is="entry.icon"
            :size="16"
          />
        </button>
        <button
          type="button"
          :aria-pressed="layersOpen"
          :aria-label="layersOpen ? '收起图层' : '展开图层'"
          :title="layersOpen ? '收起图层' : '展开图层'"
          @click="emit('toggleLayers')"
        >
          <Layers3 :size="16" />
        </button>
        <button
          type="button"
          class="finish-composition"
          aria-label="结束构图编辑"
          title="完成编辑 (Esc)"
          @click="emit('close')"
        >
          <CircleCheck :size="16" />
        </button>
      </div>
    </Teleport>
  </section>
</template>

<style scoped lang="less">
.board-composition-editor {
  position: relative;
  width: 100%;
  height: 100%;
}

.composition-controls {
  display: flex;
  max-width: 100%;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 2px;
  padding: 4px;
  pointer-events: auto;
  background: var(--surface);
  border: 1px solid var(--workspace-line, var(--line));
  border-radius: var(--workspace-radius);
  box-shadow: 0 2px 8px #0002;
  cursor: default;
}

.composition-controls button {
  width: 29px;
  min-height: 30px;
  padding: 0;
  background: transparent;
  border-color: transparent;
}

.composition-controls button:hover {
  background: var(--surface-raised);
}

.composition-controls button[aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-raised);
}

.composition-controls .finish-composition {
  margin-left: 3px;
  color: var(--accent);
}
</style>
