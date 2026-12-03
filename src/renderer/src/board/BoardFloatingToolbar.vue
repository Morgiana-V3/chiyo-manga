<script setup lang="ts">
import type { LayoutAxis, LayoutMode } from './selection-layout'
import {
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalDistributeCenter,
  AlignVerticalDistributeCenter,
  AtSign,
  Trash2,
  FolderOpen,
  ImageUp,
  LockKeyhole,
  UnlockKeyhole,
} from 'lucide-vue-next'
import { cardImageId, generatedCardHeight } from '../../../shared/board'
import BoardPopover from './BoardPopover.vue'
import { annotatingCardId, assetUrl, execute, state } from '../editor'
import { isGenerating, outputAsset, type V5ConfigTab } from './nai-v5'
import { ref, computed, watch } from 'vue'
import BoardToolIcons from './BoardToolIcons.vue'
import { railSafeLeft, computeFloatingBarStyle, type BoardBox } from './geometry'
import { captionHeight, type CanvasItem } from './board-items'
const props = defineProps<{
  boardId?: string
  selection?: CanvasItem[]
  item: CanvasItem
  title: string
  anchor: BoardBox
  view: { width: number; height: number }
  zoom: number
  busy?: boolean
  exporting: boolean
}>()
const emit = defineEmits<{
  assetPointer: [event: PointerEvent, id: string, onStart: () => void]
  arrange: [axis: LayoutAxis, mode: LayoutMode]
  lockMany: [locked: boolean]
  quote: []
  configure: [tab: V5ConfigTab]
  generate: []
  fromGpt: []
  fromImage: []
  extract: [id: string]
  upload: []
  browse: []
  primary: []
  rename: []
  duplicate: []
  export: []
  toggleLock: []
  remove: []
}>()
const layoutTools = [
  { axis: 'x', mode: 'start', label: '左对齐', icon: AlignHorizontalJustifyStart },
  { axis: 'x', mode: 'center', label: '水平居中', icon: AlignHorizontalJustifyCenter },
  { axis: 'x', mode: 'end', label: '右对齐', icon: AlignHorizontalJustifyEnd },
  { axis: 'y', mode: 'start', label: '顶对齐', icon: AlignVerticalJustifyStart },
  { axis: 'y', mode: 'center', label: '垂直居中', icon: AlignVerticalJustifyCenter },
  { axis: 'y', mode: 'end', label: '底对齐', icon: AlignVerticalJustifyEnd },
  { axis: 'x', mode: 'distribute', label: '水平等距分布', icon: AlignHorizontalDistributeCenter },
  { axis: 'y', mode: 'distribute', label: '垂直等距分布', icon: AlignVerticalDistributeCenter },
] as const
const emptyImage = computed(() => props.item.kind === 'image' && !props.item.assetId)
const versionMenu = ref<{ x: number; y: number }>()
function versions(event: MouseEvent) {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  versionMenu.value = { x: bounds.left, y: bounds.bottom }
}
function startVersionDrag(event: PointerEvent, id: string) {
  emit('assetPointer', event, id, () => {
    versionMenu.value = undefined
  })
}
function showVersion(id: string) {
  const image = state.value?.project.assets.find((asset) => asset.id === id)
  if (!image) {
    return
  }
  void execute({
    type: 'board.item.update',
    boardId: props.boardId,
    id: props.item.id,
    patch: { displayedAssetId: id, height: generatedCardHeight(props.item.width, image) },
  })
}
function collect(id: string) {
  void execute({ type: 'asset.update', id, patch: { libraryRole: 'reference' } })
}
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
    props.selection ? 0 : captionHeight * props.zoom,
  ),
)
</script>
<template>
  <div
    ref="toolBar"
    class="board-element-tools"
    :style="toolStyle"
    :class="{ 'is-measuring': !toolSize.width }"
    role="group"
    :aria-label="`${title}的工具`"
    @dblclick.stop
    @wheel.stop
  >
    <template v-if="selection">
      <button
        v-for="tool in layoutTools"
        :key="tool.label"
        class="icon-button"
        :aria-label="tool.label"
        :data-tooltip="tool.label"
        :disabled="
          busy ||
          selection.every((entry) => entry.locked) ||
          (tool.mode === 'distribute' && selection.length < 3)
        "
        @click="emit('arrange', tool.axis, tool.mode)"
      >
        <component
          :is="tool.icon"
          :size="15"
        />
      </button>
      <span
        class="board-bar-divider"
        aria-hidden="true"
      />
      <button
        v-for="locked in [true, false]"
        :key="String(locked)"
        class="icon-button"
        :aria-label="locked ? '批量锁定' : '批量解锁'"
        :data-tooltip="locked ? '批量锁定' : '批量解锁'"
        :disabled="busy || selection.every((entry) => !!entry.locked === locked)"
        @click="emit('lockMany', locked)"
      >
        <component
          :is="locked ? LockKeyhole : UnlockKeyhole"
          :size="15"
        />
      </button>
      <button
        class="icon-button"
        aria-label="引用到 AI"
        data-tooltip="引用到 AI"
        :disabled="busy"
        @click="emit('quote')"
      >
        <AtSign :size="15" />
      </button>
      <button
        class="icon-button board-tool-danger"
        aria-label="删除所选元素"
        data-tooltip="删除所选元素"
        data-shortcut="Del"
        :disabled="busy || selection.every((entry) => entry.locked)"
        @click="emit('remove')"
      >
        <Trash2 :size="15" />
      </button>
    </template>
    <template v-else>
      <button
        v-if="cardImageId(item)"
        :disabled="busy"
        @click="annotatingCardId = item.id"
      >
        批注修图
      </button>
      <template v-if="'recipe' in item">
        <button
          v-if="item.kind === 'gpt-image'"
          :disabled="busy || isGenerating(item)"
          @click="emit('configure', 'prompt')"
        >
          <BoardToolIcons name="prompt" />编辑提示词
        </button>
        <template v-else
          ><button
            v-for="(label, tab) in { prompt: '提示词', params: '参数', references: '参考图' }"
            :key="tab"
            :disabled="busy || isGenerating(item)"
            @click="emit('configure', tab)"
          >
            <BoardToolIcons :name="tab" />{{ label }}
          </button></template
        >
        <button
          v-if="item.runAssetIds.length"
          @click="versions"
        >
          <BoardToolIcons name="versions" />版本
        </button>
        <BoardPopover
          v-if="versionMenu"
          v-bind="versionMenu"
          label="生成版本"
          @close="versionMenu = undefined"
        >
          <header class="version-heading">
            <strong>生成版本</strong><span>{{ item.runAssetIds.length }} 版</span>
          </header>
          <div
            v-for="(id, index) in [...item.runAssetIds].reverse()"
            :key="id"
            class="version-row"
          >
            <button
              :aria-pressed="id === outputAsset(item)"
              :disabled="busy"
              @pointerdown="startVersionDrag($event, id)"
              @click="showVersion(id)"
            >
              <img
                draggable="false"
                :src="assetUrl(id)"
                alt=""
              />v{{ item.runAssetIds.length - index }}
            </button>
            <button
              :disabled="busy"
              title="提取为画布图片"
              aria-label="提取为画布图片"
              @click="emit('extract', id)"
            >
              <BoardToolIcons name="duplicate" />
            </button>
            <button
              :disabled="
                busy ||
                state?.project.assets.find((asset) => asset.id === id)?.libraryRole === 'reference'
              "
              @click="collect(id)"
            >
              加入参考设定
            </button>
          </div>
        </BoardPopover>
        <span
          class="board-bar-divider"
          aria-hidden="true"
        />
        <button
          :class="{ 'stop-button': isGenerating(item) }"
          :disabled="busy"
          @click="emit('generate')"
        >
          <BoardToolIcons :name="isGenerating(item) ? 'stop' : 'generate'" />{{
            isGenerating(item) ? '停止' : '生成'
          }}
        </button>
      </template>
      <template v-else-if="emptyImage">
        <button
          type="button"
          :disabled="busy"
          @click="emit('upload')"
        >
          <ImageUp :size="14" />上传图片
        </button>
        <button
          type="button"
          :disabled="busy"
          @click="emit('browse')"
        >
          <FolderOpen :size="14" />从素材库选择
        </button>
      </template>
      <button
        v-else-if="item.kind === 'image'"
        type="button"
        :disabled="busy"
        @click="emit('primary')"
      >
        <BoardToolIcons name="composition" />用图片构图
      </button>
      <button
        v-else-if="item.kind === 'text'"
        type="button"
        :disabled="busy"
        @click="emit('primary')"
      >
        <BoardToolIcons name="text" />编辑文字
      </button>
      <button
        v-if="item.kind === 'image' && item.assetId"
        :disabled="busy"
        @click="emit('fromImage')"
      >
        <BoardToolIcons name="vfive" />新建 V5 生图</button
      ><button
        v-if="item.kind === 'image' && item.assetId"
        :disabled="busy"
        @click="emit('fromGpt')"
      >
        <BoardToolIcons name="gpt" />新建 GPT 生图
      </button>
      <button
        type="button"
        class="icon-button"
        aria-label="重命名"
        data-tooltip="重命名元素"
        data-shortcut="F2"
        :disabled="busy"
        @click="emit('rename')"
      >
        <BoardToolIcons name="rename" /><template v-if="'recipe' in item">重命名</template>
      </button>
      <button
        v-if="!emptyImage && item.kind !== 'page' && !('recipe' in item)"
        type="button"
        class="icon-button"
        aria-label="创建副本"
        data-tooltip="创建副本"
        data-shortcut="Ctrl+D"
        :disabled="busy"
        @click="emit('duplicate')"
      >
        <BoardToolIcons name="duplicate" />
      </button>
      <button
        v-if="!emptyImage && !('recipe' in item)"
        type="button"
        class="icon-button"
        aria-label="导出元素 PNG"
        title="导出元素 PNG"
        :disabled="busy || exporting"
        @click="emit('export')"
      >
        <BoardToolIcons name="export" />
      </button>
      <button
        class="icon-button"
        :aria-label="item.locked ? '解锁' : '锁定'"
        :title="item.locked ? '解锁' : '锁定'"
        :disabled="busy"
        @click="emit('toggleLock')"
      >
        <component
          :is="item.locked ? LockKeyhole : UnlockKeyhole"
          :size="15"
        />
      </button>
      <span
        class="board-bar-divider"
        aria-hidden="true"
      />
      <button
        type="button"
        class="icon-button board-tool-danger"
        :aria-label="item.kind === 'page' ? '移出当前画布' : '删除'"
        :data-tooltip="item.kind === 'page' ? '移出当前画布' : '从画布移除'"
        data-shortcut="Del"
        :disabled="busy"
        @click="emit('remove')"
      >
        <BoardToolIcons name="remove" /><template v-if="'recipe' in item">删除</template>
      </button>
    </template>
  </div>
</template>
<style scoped lang="less">
.board-element-tools.is-measuring {
  visibility: hidden;
}

.version-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-bottom: 8px;
  margin-bottom: 8px;
  border-bottom: 1px solid var(--line);
}

.version-heading span {
  font-size: 11px;
  color: var(--text-muted);
}

.version-row {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-top: 6px;
}

.version-row button {
  padding: 3px 5px;
}

.version-row button:first-child {
  flex: 1;
  cursor: grab;
  touch-action: none;
  justify-content: flex-start;
  gap: 8px;
}

.version-row button:first-child:active {
  cursor: grabbing;
}

.version-row img {
  width: 32px;
  height: 34px;
  object-fit: cover;
  border-radius: 4px;
}

.version-row [aria-pressed='true'] {
  border-color: var(--accent);
}
</style>
