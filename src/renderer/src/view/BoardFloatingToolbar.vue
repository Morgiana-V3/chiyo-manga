<template>
  <div
    ref="toolBar"
    class="view--board-floating-toolbar board-element-tools"
    :style="toolStyle"
    :class="{ 'is-measuring': !toolSize.width, 'is-compact': isCompact }"
    role="group"
    :aria-label="`${title}的工具`"
    @dblclick.stop
    @wheel.stop
  >
    <template v-if="selection">
      <button
        class="icon-button control-btn"
        aria-label="创建分组"
        data-tooltip="创建分组"
        data-shortcut="Ctrl+G"
        :disabled="busy"
        @click="emit('group')"
      >
        <Group :size="15" />
      </button>
      <button
        v-for="tool in layoutTools"
        :key="tool.label"
        class="icon-button control-btn"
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
        class="board-bar-divider item-text"
        aria-hidden="true"
      />
      <button
        v-for="locked in [true, false]"
        :key="String(locked)"
        class="icon-button control-btn"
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
        class="icon-button control-btn"
        aria-label="引用到 AI"
        data-tooltip="引用到 AI"
        :disabled="busy"
        @click="emit('quote')"
      >
        <AtSign :size="15" />
      </button>
      <button
        class="icon-button board-tool-danger control-btn"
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
        class="control-btn"
        :disabled="busy"
        @click="editorReview.openAnnotation({ cardId: item.id })"
      >
        批注修图
      </button>
      <template v-if="'recipe' in item">
        <button
          v-if="item.kind === 'gpt-image'"
          class="control-btn"
          :disabled="busy || isGenerating(item)"
          @click="emit('configure', 'prompt')"
        >
          <BoardToolIcons name="prompt" />编辑提示词
        </button>
        <template v-else
          ><button
            v-for="(label, tab) in {
              prompt: '提示词',
              positions: '站位',
              references: '参考图',
              params: '参数',
            }"
            :key="tab"
            class="control-btn"
            :disabled="busy || isGenerating(item)"
            @click="emit('configure', tab)"
          >
            <BoardToolIcons :name="tab" />{{ label }}
          </button></template
        >
        <button
          v-if="item.runAssetIds.length"
          class="control-btn"
          @click="versions"
        >
          <BoardToolIcons name="versions" />版本
        </button>
        <Popover
          v-if="versionMenu"
          v-bind="versionMenu"
          label="生成版本"
          @close="versionMenu = undefined"
        >
          <header class="view--board-floating-toolbar version-heading section-heading-row">
            <strong class="emphasis-text">生成版本</strong
            ><span class="item-text">{{ item.runAssetIds.length }} 版</span>
          </header>
          <div
            v-for="(id, index) in [...item.runAssetIds].reverse()"
            :key="id"
            class="view--board-floating-toolbar version-row"
          >
            <button
              class="control-btn"
              :aria-pressed="id === outputAsset(item)"
              :disabled="busy"
              @pointerdown="startVersionDrag($event, id)"
              @click="showVersion(id)"
            >
              <img
                class="media-img"
                :width="thumbnailSize(id)?.width"
                :height="thumbnailSize(id)?.height"
                draggable="false"
                :src="assetUrl(id)"
                alt=""
              />v{{ item.runAssetIds.length - index }}
            </button>
            <button
              class="control-btn"
              :disabled="busy"
              title="提取为画布图片"
              aria-label="提取为画布图片"
              @click="emit('extract', id)"
            >
              <BoardToolIcons name="duplicate" />
            </button>
            <button
              class="control-btn"
              :disabled="
                busy ||
                state?.project.assets.find((asset) => asset.id === id)?.libraryRole === 'reference'
              "
              @click="collect(id)"
            >
              加入参考设定
            </button>
          </div>
        </Popover>
        <span
          class="board-bar-divider item-text"
          aria-hidden="true"
        />
        <button
          class="control-btn"
          :class="{ 'is-stopping': isGenerating(item) }"
          :disabled="busy"
          @click="emit('generate')"
        >
          <BoardToolIcons :name="isGenerating(item) ? 'stop' : 'generate'" />{{
            isGenerating(item) ? '停止' : '生成'
          }}
        </button>
      </template>
      <template v-else-if="isEmptyImage">
        <button
          class="control-btn"
          type="button"
          :disabled="busy"
          @click="emit('upload')"
        >
          <ImageUp :size="14" />上传图片
        </button>
        <button
          class="control-btn"
          type="button"
          :disabled="busy"
          @click="emit('browse')"
        >
          <FolderOpen :size="14" />从素材库选择
        </button>
      </template>
      <button
        v-else-if="item.kind === 'image'"
        class="control-btn"
        type="button"
        :disabled="busy"
        @click="emit('primary')"
      >
        <BoardToolIcons name="composition" />用图片构图
      </button>
      <template v-else-if="item.kind === 'camera'">
        <button
          class="control-btn"
          type="button"
          :disabled="busy || item.locked"
          @click="emit('primary')"
        >
          <Camera :size="14" />打开取景器
        </button>
        <button
          v-if="item.blocking && 'sourceCardId' in item.blocking"
          class="control-btn"
          type="button"
          aria-label="接下一格"
          data-tooltip="复制站位，锁定当前机位接下一格"
          :disabled="busy"
          @click="emit('continueShot')"
        >
          <StepForward :size="14" /><template v-if="!isCompact">接下一格</template>
        </button>
        <button
          class="control-btn"
          type="button"
          :disabled="busy"
          @click="emit('quote')"
        >
          <AtSign :size="14" />引用到 AI
        </button>
      </template>
      <template v-else-if="item.kind === 'blocking'">
        <button
          class="control-btn"
          type="button"
          :disabled="busy || item.locked"
          @click="emit('primary')"
        >
          <MapPin :size="14" />编辑站位
        </button>
        <button
          class="control-btn"
          type="button"
          aria-label="画阻挡物"
          :aria-pressed="isDrawing"
          :data-tooltip="isDrawing ? '在站位图内拖出矩形，Esc 取消' : '画矩形阻挡物'"
          :disabled="busy || item.locked || (item.layout.obstacles?.length ?? 0) >= maxObstacles"
          @click="emit('drawObstacle')"
        >
          <SquareDashed :size="14" /><template v-if="!isCompact">{{
            isDrawing ? '取消绘制' : '画阻挡物'
          }}</template>
        </button>
        <button
          class="control-btn"
          type="button"
          aria-label="新建 3D 镜头"
          data-tooltip="从这张站位图取景"
          :disabled="busy"
          @click="emit('addCamera')"
        >
          <Camera :size="14" /><template v-if="!isCompact">3D 镜头</template>
        </button>
        <button
          class="control-btn"
          type="button"
          aria-label="接下一格"
          data-tooltip="复制站位并对照前后两格，有一个镜头时同时沿用机位"
          :disabled="busy"
          @click="emit('continueShot')"
        >
          <StepForward :size="14" /><template v-if="!isCompact">接下一格</template>
        </button>
        <button
          class="control-btn"
          type="button"
          :disabled="busy"
          @click="emit('quote')"
        >
          <AtSign :size="14" />引用到 AI
        </button>
      </template>
      <button
        v-else-if="item.kind === 'text'"
        class="control-btn"
        type="button"
        :disabled="busy"
        @click="emit('primary')"
      >
        <StickyNote
          v-if="item.note"
          :size="15"
        /><BoardToolIcons
          v-else
          name="text"
        />{{ item.note ? '编辑备注' : '编辑文字' }}
      </button>
      <button
        v-else-if="item.kind === 'page'"
        class="control-btn"
        type="button"
        :disabled="busy || item.locked"
        data-shortcut="Enter"
        @click="emit('primary')"
      >
        <BoardToolIcons name="composition" />编辑漫画页
      </button>
      <template v-if="item.kind === 'portal'">
        <button
          type="button"
          class="portal-target control-btn"
          :title="portalLabel"
          aria-label="更换联动目标"
          :aria-expanded="!!choosingPortal"
          :disabled="busy || item.locked"
          @click="emit('retarget', $event.currentTarget as HTMLElement)"
        >
          <SquareArrowOutUpRight :size="15" /><span class="item-text">{{ portalLabel }}</span
          ><ChevronDown :size="13" />
        </button>
        <button
          type="button"
          class="icon-button control-btn"
          :disabled="busy || !portal"
          aria-label="前往源画布"
          data-tooltip="前往源画布"
          @click="emit('primary')"
        >
          <ArrowUpRight :size="16" />
        </button>
      </template>
      <template v-if="item.kind === 'page'">
        <button
          class="control-btn"
          type="button"
          :disabled="busy"
          @click="emit('duplicate')"
        >
          <BoardToolIcons name="duplicate" />复制为备选
        </button>
        <button
          class="control-btn"
          aria-label="添加页面备注"
          data-tooltip="添加页面备注"
          type="button"
          :disabled="busy"
          @click="emit('note')"
        >
          <StickyNote :size="15" />备注
        </button>
        <button
          class="control-btn"
          type="button"
          aria-label="页面验收"
          data-tooltip="新建或定位这一版的验收单"
          :disabled="busy"
          @click="emit('review')"
        >
          <ClipboardCheck :size="15" />验收
        </button>
        <button
          v-if="pickLabel"
          class="control-btn"
          type="button"
          :disabled="busy"
          @click="emit('chooseVersion')"
        >
          <Check :size="14" />{{ pickLabel }}
        </button>
      </template>
      <button
        v-if="
          (item.kind === 'image' && item.assetId) ||
          item.kind === 'blocking' ||
          item.kind === 'camera'
        "
        class="control-btn"
        :disabled="busy"
        @click="emit('fromImage')"
      >
        <BoardToolIcons name="vfive" />新建 V5 生图</button
      ><button
        v-if="
          (item.kind === 'image' && item.assetId) ||
          item.kind === 'blocking' ||
          item.kind === 'camera'
        "
        class="control-btn"
        :disabled="busy"
        @click="emit('fromGpt')"
      >
        <BoardToolIcons name="gpt" />新建 GPT 生图
      </button>
      <button
        type="button"
        class="icon-button control-btn"
        aria-label="重命名"
        data-tooltip="重命名元素"
        data-shortcut="F2"
        :disabled="busy"
        @click="emit('rename')"
      >
        <BoardToolIcons name="rename" /><template v-if="'recipe' in item && !isCompact"
          >重命名</template
        >
      </button>
      <button
        v-if="!isEmptyImage && item.kind !== 'page' && !('recipe' in item)"
        type="button"
        class="icon-button control-btn"
        aria-label="创建副本"
        data-tooltip="创建副本"
        data-shortcut="Ctrl+D"
        :disabled="busy"
        @click="emit('duplicate')"
      >
        <BoardToolIcons name="duplicate" />
      </button>
      <button
        v-if="
          !isEmptyImage && item.kind !== 'portal' && item.kind !== 'review' && !('recipe' in item)
        "
        type="button"
        class="icon-button control-btn"
        aria-label="导出元素 PNG"
        title="导出元素 PNG"
        :disabled="busy || exporting"
        @click="emit('export')"
      >
        <BoardToolIcons name="export" />
      </button>
      <button
        class="icon-button control-btn"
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
        class="board-bar-divider item-text"
        aria-hidden="true"
      />
      <button
        type="button"
        class="icon-button board-tool-danger control-btn"
        :aria-label="removeLabel"
        :data-tooltip="removeLabel === '删除' ? '从画布移除' : removeLabel"
        data-shortcut="Del"
        :disabled="busy || isDrawing"
        @click="emit('remove')"
      >
        <BoardToolIcons name="remove" /><template v-if="'recipe' in item && !isCompact"
          >删除</template
        >
      </button>
    </template>
  </div>
</template>

<script lang="ts" setup>
/** 根据当前节点及选择范围显示可用工具，跟随画面位置更新。 */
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
  MapPin,
  StickyNote,
  ClipboardCheck,
  Camera,
  StepForward,
  SquareDashed,
  Group,
  Trash2,
  FolderOpen,
  ImageUp,
  LockKeyhole,
  UnlockKeyhole,
  Check,
  SquareArrowOutUpRight,
  ArrowUpRight,
  ChevronDown,
} from 'lucide-vue-next'
import { ref, computed, watch } from 'vue'

import {
  thumbnailSize,
  editorReview,
  assetUrl,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import { cardImageId, generatedCardHeight } from '@/shared/board'
import { maxObstacles } from '@/shared/scene-obstacles'
import { resolvePortal } from '@/shared/board-portals'
import { workspaceService } from '@/renderer/src/store/workspace'
import type { LayoutAxis, LayoutMode } from '@/renderer/src/service/selection-layout'
import Popover from '@/renderer/src/component/Popover.vue'
import { isGenerating, outputAsset, type V5ConfigTab } from '@/renderer/src/service/nai-v5'
import {
  captionHeight,
  railSafeLeft,
  computeFloatingBarStyle,
  type BoardBox,
} from '@/renderer/src/service/board-geometry'
import type { CanvasItem } from '@/renderer/src/hook/board-items'

import BoardToolIcons from './BoardToolIcons.vue'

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
  choosingPortal?: boolean
  obstacleTool?: { id?: number }
}>()
const emit = defineEmits<{
  assetPointer: [event: PointerEvent, id: string, onStart: () => void]
  arrange: [axis: LayoutAxis, mode: LayoutMode]
  lockMany: [locked: boolean]
  quote: []
  group: []
  configure: [tab: V5ConfigTab]
  generate: []
  fromGpt: []
  fromImage: []
  extract: [id: string]
  upload: []
  browse: []
  primary: []
  drawObstacle: []
  continueShot: []
  addCamera: []
  chooseVersion: []
  retarget: [trigger: HTMLElement]
  rename: []
  duplicate: []
  note: []
  review: []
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
const portal = computed(() =>
  props.item.kind === 'portal' && state.value
    ? resolvePortal(state.value.project, props.item.target)
    : undefined,
)
const portalLabel = computed(() => {
  const source = portal.value
  if (!source || props.item.kind !== 'portal') return '重新选择联动目标'
  if (!props.item.target.itemId) return source.boardName + ' / 整张画布'
  return source.boardName === source.name ? source.name : source.boardName + ' / ' + source.name
})
const isEmptyImage = computed(() => props.item.kind === 'image' && !props.item.assetId)
const pickLabel = computed(() => {
  const item = props.item
  if (item.kind !== 'page') return
  return workspaceService.getBoardVersionCommand(item.pageId, props.boardId)?.label
})
const versionMenu = ref<{ x: number; y: number }>()
const versions = (event: MouseEvent) => {
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  versionMenu.value = { x: bounds.left, y: bounds.bottom }
}
const startVersionDrag = (event: PointerEvent, id: string) => {
  emit('assetPointer', event, id, () => {
    versionMenu.value = undefined
  })
}
const showVersion = (id: string) => {
  const image = state.value?.project.assets.find((asset) => asset.id === id)
  if (!image) {
    return
  }
  void commandService.execute({
    type: 'board.item.update',
    boardId: props.boardId,
    id: props.item.id,
    patch: { displayedAssetId: id, height: generatedCardHeight(props.item.width, image) },
  })
}
const collect = (id: string) => {
  void commandService.execute({ type: 'asset.update', id, patch: { libraryRole: 'reference' } })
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

const isCompact = computed(() => props.view.width - railSafeLeft < 715)
const isDrawing = computed(() => !!props.obstacleTool && !props.obstacleTool.id)
const removeLabel = computed(() => {
  if (props.obstacleTool?.id) {
    return '删除阻挡物'
  }
  return props.item.kind === 'page' ? '移出当前画布' : '删除'
})
const toolStyle = computed(() => {
  const rect = {
    left: railSafeLeft,
    right: props.view.width - 8,
    top: 8,
    bottom: props.view.height - 58,
  }
  const caption = props.selection || props.item.kind === 'portal' ? 0 : captionHeight * props.zoom
  return computeFloatingBarStyle({
    anchor: props.anchor,
    barSize: toolSize.value,
    bounds: rect,
    captionHeight: caption,
  })
})
</script>

<style lang="less" scoped>
:where(.view--board-floating-toolbar) {
  &.board-element-tools.is-measuring {
    visibility: hidden;
  }

  .portal-target {
    max-width: min(252px, 34vw);
  }

  .portal-target .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .portal-target :where(.vector-img, .lucide) {
    flex: none;
  }

  .portal-target[aria-expanded='true'] {
    background: var(--control-hover);
  }

  &.version-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 8px;
    margin-bottom: 8px;
    border-bottom: 1px solid var(--line);
  }

  &.version-heading .item-text {
    font-size: 11px;
    color: var(--text-muted);
  }

  &.version-row {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-top: 6px;
  }

  &.version-row .control-btn {
    padding: 3px 5px;
  }

  &.version-row .control-btn:first-child {
    justify-content: flex-start;
    gap: 8px;
    flex: 1;
    cursor: grab;
    touch-action: none;
  }

  &.version-row .control-btn:first-child:active {
    cursor: grabbing;
  }

  &.version-row .media-img {
    width: 32px;
    height: 34px;
    object-fit: cover;
    border-radius: 4px;
  }

  &.version-row [aria-pressed='true'] {
    border-color: var(--accent);
  }

  &.board-element-tools.is-compact {
    gap: 2px;

    > .control-btn:not(.icon-button) {
      gap: 3px;
      padding-inline: 6px;
      font-size: 12px;
    }
  }
}
</style>
