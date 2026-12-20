<template>
  <div class="view--panel-shot-control panel-shot">
    <div
      v-if="choices.length > 1 && linked"
      class="shot-choices"
    >
      <Dropdown
        aria-label="绑定此格的 V5 配方"
        :model-value="linked.id"
        :options="
          choices.map((entry) => ({
            value: entry.card.id,
            label:
              entry.name +
              ' / ' +
              (entry.card.title || '未命名配方') +
              (entry.adopted ? ' · 已采用' : ''),
          }))
        "
        @update:model-value="chosenId = $event"
      />
    </div>
    <button
      type="button"
      :disabled="disabled || !!linked?.locked || isLinkedShotGenerating"
      class="shot-config control-btn"
      :title="recipeHint"
      @click="configure"
    >
      <NovelAiQuill :size="14" />{{ recipeLabel }}
    </button>
    <button
      v-if="result"
      class="adopt-result control-btn"
      :disabled="disabled || isAdopted || isLinkedShotGenerating"
      type="button"
      @click="adopt"
    >
      <img
        class="media-img"
        :width="thumbnailSize(result)?.width"
        :height="thumbnailSize(result)?.height"
        :src="assetUrl(result)"
        alt=""
      />{{ isAdopted ? '已采用' : '采用到本格' }}
    </button>
  </div>
  <Teleport to="body">
    <NaiV5ConfigDialog
      v-if="editing"
      :card="editing.card"
      :board-id="editing.boardId"
      :creating="editing.creating"
      @close="editing = undefined"
    />
  </Teleport>
</template>

<script lang="ts" setup>
/** 为画格选择绑定的 V5 配方，查看生成状态并把确认的返图采用到本格。 */
import { computed, ref } from 'vue'

import {
  thumbnailSize,
  editorFeedback,
  assetUrl,
  documentKey,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import { findCanvasBoard, outputAsset, type NaiV5Card } from '@/shared/board/element'
import type { Layer, Page } from '@/shared/model'
import { makeAdoptAction } from '@/shared/board/result-adoption'
import { panelShotChoices, planPanelShots } from '@/renderer/src/service/storyboard'
import { isGenerating } from '@/renderer/src/service/agent'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import NaiV5ConfigDialog from '@/renderer/src/view/generation/NaiV5ConfigDialog.vue'

const props = defineProps<{
  page: Page
  panel: Layer
  itemId: string
  boardId?: string
  disabled: boolean
}>()
const items = computed(() =>
  state.value ? (findCanvasBoard(state.value.project, props.boardId)?.items ?? []) : [],
)
const chosenId = ref('')
const choices = computed(() =>
  state.value
    ? panelShotChoices({
        project: state.value.project,
        page: props.page,
        panelId: props.panel.id,
        activeBoardId: props.boardId,
      })
    : [],
)
const choice = computed(
  () => choices.value.find((option) => option.card.id === chosenId.value) ?? choices.value[0],
)
const linked = computed(() => choice.value?.card)
const editing = ref<{ card: NaiV5Card; creating: boolean; boardId?: string }>()
const isLinkedShotGenerating = computed(() => linked.value && isGenerating(linked.value))
const result = computed(() => linked.value && outputAsset(linked.value))
const isAdopted = computed(() =>
  props.page.layers.some(
    (l) => l.parentId === props.panel.id && l.kind === 'image' && l.assetId === result.value,
  ),
)

const configure = async () => {
  // 一次点击可能先因失焦提交画格说明，再打开配方编辑器。
  const doc = documentKey.value
  await commandService.waitForEdits()
  if (
    doc !== documentKey.value ||
    props.disabled ||
    !state.value ||
    isLinkedShotGenerating.value ||
    linked.value?.locked
  )
    return
  if (linked.value) {
    editing.value = { card: linked.value, boardId: choice.value.boardId, creating: false }
    return
  }
  if (items.value.length >= 300) {
    editorFeedback.notify('画布已达 300 个节点，请先清理一些节点')
    return
  }
  const [draft] = planPanelShots({
    project: state.value.project,
    boardId: props.boardId,
    itemId: props.itemId,
    panels: [props.panel],
  })
  if (draft) {
    editing.value = { card: draft, boardId: props.boardId, creating: true }
  } else {
    editorFeedback.notify('请先选择页面内可编辑的画格')
  }
}
const adopt = async () => {
  if (!state.value || !linked.value || props.disabled || !result.value || isAdopted.value) return
  const operationResult = await commandService.execute(
    makeAdoptAction({
      project: state.value.project,
      source: linked.value,
      page: props.page,
      panel: props.panel,
    }),
    state.value.project.revision,
  )
  if (operationResult.success) {
    editorFeedback.notifyUndo('已将 V5 画稿放入本格')
  }
}

const recipeHint = computed(() => {
  if (linked.value?.locked) return '生图节点已锁定'
  if (linked.value && choice.value) return '打开本格的 V5 配方 · ' + choice.value.name
  return '按画格比例和分镜说明准备配方，保存时创建节点'
})

const recipeLabel = computed(() => {
  if (isLinkedShotGenerating.value) return 'V5 生图中'
  return linked.value ? '本格 V5 配方' : '本格用 V5 作画'
})
</script>

<style lang="less" scoped>
:where(.view--panel-shot-control) {
  &.panel-shot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
    margin-bottom: 8px;
  }

  &.panel-shot .control-btn {
    flex: 1;
    min-height: 30px;
    padding: 4px 7px;
    font-size: 12px;
    white-space: nowrap;
  }

  .shot-choices {
    flex: 1 0 100%;
    width: 100%;
    min-width: 0;
  }

  .adopt-result .media-img {
    width: 20px;
    height: 20px;
    object-fit: contain;
  }
}
</style>
