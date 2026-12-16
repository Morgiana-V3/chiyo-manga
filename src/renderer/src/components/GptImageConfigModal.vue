<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { computed, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import { boardAssetIds, gptImageRecipeSchema, type GptImageCard } from '../../../shared/board'
import {
  aiSettingsOpen,
  aiSettingsTab,
  assetUrl,
  error,
  execute,
  referenceLibrary,
  run,
  state,
} from '../editor'
import ModelField from '../board/ModelField.vue'
import BlockingLinkPanel from '../board/BlockingLinkPanel.vue'
import type { BlockingLink } from '../../../shared/scene-blocking'
import AppSelect from './AppSelect.vue'
import ReferenceCropPreview from './ReferenceCropPreview.vue'
const props = defineProps<{ card: GptImageCard; boardId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const recipe = reactive(gptImageRecipeSchema.parse(props.card.recipe))
const blocking = ref<BlockingLink | null | undefined>(props.card.blocking)
const models = ref<string[]>([])
const saving = ref(false)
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
function add(value: string) {
  const choice = choices.value.find((choice) => choice.value === value)
  if (choice && recipe.references.length < 16) {
    recipe.references.push({ assetId: choice.assetId, viewId: choice.viewId })
  }
}
async function save(generate: boolean) {
  if (saving.value) {
    return
  }
  saving.value = true
  try {
    await execute({
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { gptRecipe: { ...recipe, model: recipe.model.trim() }, blocking: blocking.value },
    })
    if (error.value) {
      return
    }
    if (generate) {
      await run(async () => {
        if (!(await window.chiyo.aiSettingsGet()).hasGptImageApiKey) {
          aiSettingsTab.value = 'gpt'
          aiSettingsOpen.value = true
        } else {
          state.value = await window.chiyo.boardRunGptImage(props.card.id)
        }
      })
    }
    if (!error.value) {
      closeDialog()
    }
  } finally {
    saving.value = false
  }
}
onMounted(async () => {
  dialog.value?.showModal()
  const result = await window.chiyo.aiSettingsModels({ service: 'gpt-image' })
  models.value = result.models ?? []
})
</script>
<template>
  <dialog
    ref="dialog"
    class="gpt-dialog"
    aria-label="GPT 生图配置"
    @keydown.stop
    @cancel.prevent="!saving && closeDialog()"
  >
    <header>
      <h2>GPT 生图</h2>
      <button
        aria-label="关闭"
        class="icon-button"
        :disabled="saving"
        @click="closeDialog()"
      >
        <X :size="16" />
      </button>
    </header>
    <fieldset :disabled="saving">
      <BlockingLinkPanel
        v-if="blocking"
        v-model="blocking"
      />
      <label
        >提示词<textarea
          v-model="recipe.prompt"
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
      />
      <div class="gpt-row">
        <strong>画幅</strong>
        <div class="gpt-segments">
          <button
            v-for="(label, size) in sizes"
            :key="size"
            :aria-pressed="recipe.size === size"
            @click="recipe.size = size"
          >
            {{ label }}
          </button>
        </div>
      </div>
      <div class="gpt-row">
        <strong>参考图 ({{ recipe.references.length }} / 16)</strong>
        <div class="gpt-segments">
          <button
            :aria-pressed="scope === 'global'"
            @click="scope = 'global'"
          >
            全局素材</button
          ><button
            :aria-pressed="scope === 'board'"
            @click="scope = 'board'"
          >
            本画布
          </button>
        </div>
      </div>
      <AppSelect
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
            :src="assetUrl(reference.assetId)"
            alt=""
          /><X :size="12" />
        </button>
      </div>
    </fieldset>
    <footer>
      <span
        v-if="error || card.errorMessage"
        role="alert"
        >{{ error || card.errorMessage }}</span
      ><button
        :disabled="saving"
        @click="closeDialog()"
      >
        取消</button
      ><button
        :disabled="saving || !recipe.model.trim()"
        @click="save(false)"
      >
        仅保存</button
      ><button
        class="primary"
        :disabled="saving || !recipe.model.trim() || !recipe.prompt.trim()"
        @click="save(true)"
      >
        保存并生成
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.gpt-dialog {
  width: min(560px, 92vw);
  max-height: 90vh;
  padding: 0;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 12px;
}

header,
footer,
.gpt-row,
.gpt-segments,
.gpt-thumbs {
  display: flex;
  align-items: center;
  gap: 8px;
}

header,
footer {
  padding: 12px 18px;
  justify-content: space-between;
}

header {
  border-bottom: 1px solid var(--line);
}

h2 {
  font-size: 15px;
}

fieldset {
  display: grid;
  gap: 12px;
  padding: 16px 18px;
  margin: 0;
}

fieldset label {
  margin: 0;
}

textarea {
  width: 100%;
  resize: none;
}

.gpt-row {
  justify-content: space-between;
}

.gpt-segments {
  gap: 3px;
}

.gpt-segments button {
  border: 0;
  background: transparent;
  color: var(--text-muted);
}

.gpt-segments [aria-pressed='true'] {
  color: var(--text);
  background: var(--surface-raised);
}

.gpt-thumbs {
  overflow: auto;
  padding: 3px;
}

.gpt-thumbs button {
  position: relative;
  flex: 0 0 48px;
  height: 48px;
  overflow: hidden;
  padding: 0;
}

.gpt-thumbs img,
.gpt-thumbs svg:first-child {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.gpt-thumbs svg:last-child {
  position: absolute;
  right: 1px;
  top: 1px;
  background: var(--surface);
  border-radius: 50%;
}

footer {
  justify-content: flex-end;
  border-top: 1px solid var(--line);
}

footer span {
  flex: 1;
  min-width: 0;
  overflow-wrap: anywhere;
  color: var(--accent);
}
</style>
