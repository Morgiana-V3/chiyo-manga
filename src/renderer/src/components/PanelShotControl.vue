<script setup lang="ts">
import { computed, ref } from 'vue'
import { findCanvasBoard, outputAsset, type NaiV5Card } from '../../../shared/board'
import type { Layer, Page } from '../../../shared/model'
import { makeAdoptAction } from '../../../shared/result-adoption'
import { panelShotChoices, planPanelShots } from '../board/panel-shots'
import { isGenerating } from '../board/nai-v5'
import NovelAiQuill from '../board/NovelAiQuill.vue'
import {
  assetUrl,
  documentKey,
  error,
  execute,
  notice,
  notifyUndo,
  state,
  waitForEdits,
} from '../editor'
import AppSelect from './AppSelect.vue'
import NaiV5ConfigModal from './NaiV5ConfigModal.vue'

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
    ? panelShotChoices(state.value.project, props.page, props.panel.id, props.boardId)
    : [],
)
const choice = computed(
  () => choices.value.find((option) => option.card.id === chosenId.value) ?? choices.value[0],
)
const linked = computed(() => choice.value?.card)
const editing = ref<{ card: NaiV5Card; creating: boolean; boardId?: string }>()
const generating = computed(() => linked.value && isGenerating(linked.value))
const result = computed(() => linked.value && outputAsset(linked.value))
const adopted = computed(() =>
  props.page.layers.some(
    (l) => l.parentId === props.panel.id && l.kind === 'image' && l.assetId === result.value,
  ),
)

async function configure() {
  // Clicking here can commit the panel description (blur) and open the editor in one event.
  const doc = documentKey.value
  await waitForEdits()
  if (
    doc !== documentKey.value ||
    props.disabled ||
    !state.value ||
    generating.value ||
    linked.value?.locked
  )
    return
  if (linked.value) {
    editing.value = { card: linked.value, boardId: choice.value.boardId, creating: false }
    return
  }
  if (items.value.length >= 300) {
    notice.value = '画布已达 300 个节点，请先清理一些节点'
    return
  }
  const [draft] = planPanelShots(state.value.project, props.boardId, props.itemId, [props.panel])
  if (draft) editing.value = { card: draft, boardId: props.boardId, creating: true }
  else notice.value = '请先选择页面内可编辑的画格'
}
async function adopt() {
  if (!state.value || !linked.value || props.disabled || !result.value || adopted.value) return
  await execute(
    makeAdoptAction(state.value.project, linked.value, props.page, props.panel),
    state.value.project.revision,
  )
  if (!error.value) notifyUndo('已将 V5 画稿放入本格')
}
</script>

<template>
  <div class="panel-shot">
    <div
      v-if="choices.length > 1 && linked"
      class="shot-choices"
    >
      <AppSelect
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
      :disabled="disabled || !!linked?.locked || generating"
      class="shot-config"
      :title="
        linked?.locked
          ? '生图节点已锁定'
          : linked
            ? '打开本格的 V5 配方 · ' + choice.name
            : '按画格比例和分镜说明准备配方，保存时创建节点'
      "
      @click="configure"
    >
      <NovelAiQuill :size="14" />{{
        generating ? 'V5 生图中' : linked ? '本格 V5 配方' : '本格用 V5 作画'
      }}
    </button>
    <button
      v-if="result"
      class="adopt-result"
      :disabled="disabled || adopted || generating"
      type="button"
      @click="adopt"
    >
      <img
        :src="assetUrl(result)"
        alt=""
      />{{ adopted ? '已采用' : '采用到本格' }}
    </button>
  </div>
  <Teleport to="body">
    <NaiV5ConfigModal
      v-if="editing"
      :card="editing.card"
      :board-id="editing.boardId"
      :creating="editing.creating"
      @close="editing = undefined"
    />
  </Teleport>
</template>
<style scoped lang="less">
.panel-shot {
  display: flex;
  align-items: center;
  gap: 5px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}

.panel-shot button {
  flex: 1;
  font-size: 12px;
  min-height: 30px;
  padding: 4px 7px;
  white-space: nowrap;
}

.shot-choices {
  flex: 1 0 100%;
  min-width: 0;
  width: 100%;
}

.adopt-result img {
  width: 20px;
  height: 20px;
  object-fit: contain;
}
</style>
