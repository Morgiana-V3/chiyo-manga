<template>
  <dialog
    ref="dialog"
    class="view--gpt-image-config-dialog gpt-dialog dialog-panel"
    aria-label="GPT 生图配置"
    @keydown.stop="saveShortcut($event, () => save({ isGenerate: false }))"
    @cancel.prevent="requestCancel"
  >
    <header class="section-heading-row">
      <h2 class="section-title">GPT 生图</h2>
      <button
        aria-label="关闭"
        class="icon-button control-btn"
        :disabled="isSaving"
        @click="draft.dismiss"
      >
        <X :size="16" />
      </button>
    </header>
    <fieldset
      class="field-group"
      :disabled="isSaving"
    >
      <BlockingLinkPanel
        v-if="blocking"
        v-model="blocking"
      />
      <label class="field-label"
        >提示词<textarea
          v-model="recipe.prompt"
          class="memo-input"
          autofocus
          rows="5"
          maxlength="10000"
          spellcheck="false"
          placeholder="描述画面，或指定参考图的修改方式…"
        />
      </label>
      <ModelField
        v-model="recipe.model"
        label="生图模型"
        :options="models"
        :invalid="!recipe.model.trim()"
        @open="loadModels"
      />
      <small
        v-if="isLoadingModels || modelHint"
        class="tip-text"
        role="status"
        >{{ isLoadingModels ? '正在获取模型列表…' : modelHint }}</small
      >
      <div class="gpt-row">
        <strong class="emphasis-text">画幅</strong>
        <div class="gpt-segments">
          <button
            v-for="(label, size) in sizes"
            :key="size"
            class="control-btn"
            :aria-pressed="recipe.size === size"
            @click="recipe.size = size"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <div class="gpt-row">
        <strong class="emphasis-text">参考图 ({{ recipe.references.length }} / 16)</strong>
        <div class="gpt-segments">
          <button
            class="control-btn"
            :aria-pressed="scope === 'global'"
            @click="scope = 'global'"
          >
            全局素材</button
          ><button
            class="control-btn"
            :aria-pressed="scope === 'board'"
            @click="scope = 'board'"
          >
            本画布
          </button>
        </div>
      </div>
      <Dropdown
        model-value=""
        aria-label="添加参考图"
        :disabled="!choices.length || recipe.references.length >= 16"
        :options="[
          { value: '', label: choices.length ? '添加参考图' : '暂无可添加的素材' },
          ...choices,
        ]"
        @update:model-value="add"
      />
      <div
        v-if="thumbnails.length"
        class="gpt-thumbs"
      >
        <button
          v-for="({ reference, asset, crop }, index) in thumbnails"
          :key="index"
          class="control-btn"
          :aria-label="'移除参考图 ' + (index + 1)"
          :title="'移除 ' + (asset?.name ?? '参考图')"
          @click="recipe.references.splice(index, 1)"
        >
          <ReferenceCropPreview
            v-if="asset && crop"
            :asset="asset"
            :crop="crop"
            :label="asset.name"
          /><img
            v-else
            class="media-img"
            :width="thumbnailSize(reference.assetId)?.width"
            :height="thumbnailSize(reference.assetId)?.height"
            :src="assetUrl(reference.assetId)"
            alt=""
          /><X :size="12" />
        </button>
      </div>
    </fieldset>
    <footer class="section-footer">
      <span
        v-if="error || card.errorMessage"
        class="item-text"
        role="alert"
        >{{ error || card.errorMessage }}</span
      >
      <span
        v-else-if="reason"
        class="item-text"
        role="status"
        >{{ reason }}</span
      >
      <button
        class="control-btn"
        :disabled="isSaving"
        @click="closeDialog()"
      >
        取消</button
      ><button
        class="control-btn"
        :disabled="isSaving || !recipe.model.trim()"
        aria-keyshortcuts="Control+S"
        title="仅保存 (Ctrl+S)"
        @click="save({ isGenerate: false })"
      >
        {{ isSaving && !isGenerating ? '保存中…' : '仅保存' }}</button
      ><button
        class="primary control-btn"
        :disabled="isSaving || !recipe.model.trim() || !recipe.prompt.trim()"
        @click="save({ isGenerate: true })"
      >
        {{ isGenerating ? '提交中…' : '保存并生成' }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 编辑 GPT 生图卡片的提示、参考和输出选项，明确区分保存配方与提交任务。 */
import { computed, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'

import {
  thumbnailSize,
  editorFeedback,
  editorSession,
  editorDialog,
  assetUrl,
  error,
  referenceLibrary,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import { saveShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { boardAssetIds, gptImageRecipeSchema, type GptImageCard } from '@/shared/board/element'
import type { BlockingLink } from '@/shared/blocking/scene-blocking'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import ModelField from '@/renderer/src/view/agent/ModelField.vue'
import BlockingLinkPanel from '@/renderer/src/view/blocking/BlockingLinkPanel.vue'
import ReferenceCropPreview from '@/renderer/src/view/asset/ReferenceCropPreview.vue'

const props = defineProps<{ card: GptImageCard; boardId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const recipe = reactive(gptImageRecipeSchema.parse(props.card.recipe))
const blocking = ref<BlockingLink | null | undefined>(props.card.blocking)
const draft = useDialogDraft('GPT 生图配置', () => [recipe, blocking.value], closeDialog)
const models = ref<string[]>([])
const isLoadingModels = ref(false)
const modelHint = ref('')
const isGenerating = ref(false)
const reason = computed(() => {
  if (!recipe.model.trim()) return '请填写生图模型'
  return recipe.prompt.trim() ? '' : '填写提示词后可生成'
})
const loadModels = async () => {
  if (isLoadingModels.value || models.value.length) return
  isLoadingModels.value = true
  try {
    const result = await window.chiyo.aiSettingsModels({ service: 'gpt-image' })
    models.value = result.models ?? []
    modelHint.value = result.ok ? '' : '暂时无法获取列表，可手动填写模型'
  } catch {
    modelHint.value = '暂时无法获取列表，可手动填写模型'
  } finally {
    isLoadingModels.value = false
  }
}
const isSaving = ref(false)
const scope = ref<'global' | 'board'>('board')
const sizes = { auto: '自动', '1024x1536': '竖版', '1024x1024': '方形', '1536x1024': '横版' }
const assets = computed(() => state.value?.project.assets ?? [])
const choices = computed(() => {
  const project = state.value?.project
  if (!project) {
    return []
  }
  const localIds = boardAssetIds(project, props.boardId)
  const library =
    scope.value === 'global'
      ? referenceLibrary.value
      : assets.value.filter(
          (asset) => localIds.has(asset.id) || asset.originBoardId === (props.boardId ?? 'default'),
        )
  return library
    .flatMap((asset) => [
      { value: asset.id, label: asset.name, assetId: asset.id, viewId: undefined },
      ...(asset.referenceViews ?? []).map((view) => ({
        value: asset.id + '/' + view.id,
        label: asset.name + ' · ' + view.name,
        assetId: asset.id,
        viewId: view.id,
      })),
    ])
    .filter(
      (choice) =>
        !recipe.references.some(
          (ref) => ref.assetId === choice.assetId && ref.viewId === choice.viewId,
        ),
    )
})
const thumbnails = computed(() =>
  recipe.references.map((reference) => {
    const asset = assets.value.find((asset) => asset.id === reference.assetId)
    return {
      reference,
      asset,
      crop: asset?.referenceViews?.find((view) => view.id === reference.viewId),
    }
  }),
)
const add = (value: string) => {
  const choice = choices.value.find((choice) => choice.value === value)
  if (choice && recipe.references.length < 16) {
    recipe.references.push({ assetId: choice.assetId, viewId: choice.viewId })
  }
}
const save = async ({ isGenerate }: { isGenerate: boolean }) => {
  if (isSaving.value || !recipe.model.trim() || (isGenerate && !recipe.prompt.trim())) {
    return
  }
  isGenerating.value = isGenerate
  isSaving.value = true
  try {
    const operationResult = await commandService.execute({
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { gptRecipe: { ...recipe, model: recipe.model.trim() }, blocking: blocking.value },
    })
    if (!operationResult.success) {
      return
    }
    draft.markSaved()
    if (isGenerate) {
      const result = await commandService.run(async () => {
        if (!(await window.chiyo.aiSettingsGet()).hasGptImageApiKey) {
          editorFeedback.notify('已保存配置，设置密钥后可从节点生成')
          editorDialog.openSettings('gpt')
        } else {
          editorSession.applyReply(await window.chiyo.boardRunGptImage(props.card.id))
        }
      })
      if (!result.success) return
    } else {
      editorFeedback.notify('GPT 生图配置已保存')
    }
    closeDialog()
  } finally {
    isGenerating.value = false
    isSaving.value = false
  }
}
onMounted(() => dialog.value?.showModal())

const requestCancel = createCancelHandler(isSaving, draft.dismiss)
</script>

<style lang="less" scoped>
:where(.view--gpt-image-config-dialog) {
  &.gpt-dialog {
    width: min(560px, 92vw);
    max-height: 90vh;
    padding: 0;
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text);
  }

  &.gpt-dialog[open] {
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
  }

  .section-heading-row,
  .section-footer,
  .gpt-row,
  .gpt-segments,
  .gpt-thumbs {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .section-heading-row,
  .section-footer {
    justify-content: space-between;
    padding: 12px 18px;
  }

  .section-footer .control-btn {
    flex: none;
  }

  .section-heading-row {
    border-bottom: 1px solid var(--line);
  }

  .section-title {
    font-size: 15px;
  }

  .field-group {
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: max-content;
    min-width: 0;
    min-height: 0;
    padding: 16px 18px;
    margin: 0;
    overflow: auto;
  }

  .field-group .field-label {
    margin: 0;
  }

  .memo-input {
    width: 100%;
    resize: none;
  }

  .gpt-row {
    justify-content: space-between;
  }

  .gpt-segments {
    gap: 3px;
  }

  .gpt-segments .control-btn {
    border: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .gpt-segments [aria-pressed='true'] {
    background: var(--surface-raised);
    color: var(--text);
  }

  .gpt-thumbs {
    padding: 3px;
    overflow: auto;
  }

  .gpt-thumbs .control-btn {
    position: relative;
    flex: 0 0 48px;
    height: 48px;
    padding: 0;
    overflow: hidden;
  }

  .gpt-thumbs .media-img,
  .gpt-thumbs :where(.vector-img, .lucide):first-child {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }

  .gpt-thumbs :where(.vector-img, .lucide):last-child {
    position: absolute;
    top: 1px;
    right: 1px;
    border-radius: 50%;
    background: var(--surface);
  }

  .section-footer {
    justify-content: flex-end;
    border-top: 1px solid var(--line);
  }

  .section-footer .item-text {
    flex: 1;
    min-width: 0;
    max-height: 15vh;
    overflow: auto;
    font-size: 12px;
    color: var(--danger-text);
    overflow-wrap: anywhere;
    user-select: text;
  }

  .tip-text,
  .section-footer [role='status'] {
    color: var(--text-muted);
  }
}
</style>
