<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { onMounted, reactive, ref } from 'vue'
import { Trash2, X, LocateFixed } from 'lucide-vue-next'
import { naiV5RecipeSchema, type NaiV5Card, type NaiV5Recipe } from '../../../shared/board'
import V5PositionEditor from '../board/V5PositionEditor.vue'
import {
  subjectColor,
  subjectPosition,
  outputAsset,
  configTabs,
  type V5ConfigTab,
} from '../board/nai-v5'
import V5ReferencesPanel from '../board/V5ReferencesPanel.vue'
import { aiSettingsOpen, aiSettingsTab, error, execute, run, state } from '../editor'

const props = defineProps<{ card: NaiV5Card; boardId?: string; initialTab?: V5ConfigTab }>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const saving = ref(false)
const validationError = ref('')
const titleDraft = ref(props.card.title ?? 'NovelAI V5 生图')
const form = reactive<NaiV5Recipe>(JSON.parse(JSON.stringify(props.card.recipe)))
const seedText = ref(form.seed !== undefined ? String(form.seed) : '')
const tab = ref<V5ConfigTab>(props.initialTab ?? 'prompt')
const modelNames = {
  'nai-diffusion-5-full': 'V5 Full',
  'nai-diffusion-5-curated': 'V5 Curated',
} as const

const sizePresets = [
  { label: '竖版漫页', w: 832, h: 1216 },
  { label: '方形画格', w: 1024, h: 1024 },
  { label: '横版跨格', w: 1216, h: 832 },
  { label: '高竖格', w: 768, h: 1344 },
]

function applySize(preset: (typeof sizePresets)[number]) {
  form.width = preset.w
  form.height = preset.h
}
function randomSeed() {
  seedText.value = String(crypto.getRandomValues(new Uint32Array(1))[0])
}
const positionIndex = ref<number>()
function setCenter(index: number, center?: [number, number]) {
  form.subjects[index].center = center
}
function addSubject(): void {
  if (form.subjects.length >= 22) {
    return
  }
  form.subjects.push({
    prompt: '',
    negative: '',
  })
}

function removeSubject(index: number): void {
  form.subjects.splice(index, 1)
}

function buildRecipe(): NaiV5Recipe {
  if (
    ![form.width, form.height].every(
      (size) => Number.isInteger(size) && size >= 64 && size <= 2048 && size % 64 === 0,
    )
  ) {
    tab.value = 'params'
    throw new Error('宽高须为 64 至 2048 之间的 64 倍数')
  }
  const rawSeed = seedText.value.trim()
  let parsedSeed: number | undefined
  if (rawSeed) {
    if (!/^\d+$/.test(rawSeed)) {
      tab.value = 'params'
      throw new Error('随机种子必须为 0 到 4294967295 之间的整数，或留空自动随机')
    }
    const numeric = Number(rawSeed)
    if (!Number.isSafeInteger(numeric) || numeric < 0 || numeric > 4294967295) {
      tab.value = 'params'
      throw new Error('随机种子超出范围（0 ~ 4294967295）')
    }
    parsedSeed = numeric
  }
  for (const [index, subject] of form.subjects.entries()) {
    if (!subject.prompt.trim()) {
      tab.value = 'prompt'
      throw new Error('请填写角色 ' + (index + 1) + ' 的描述，或移除该角色')
    }
    if (subject.center?.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
      tab.value = 'prompt'
      throw new Error('角色 ' + (index + 1) + ' 的坐标须介于 0 和 1 之间')
    }
  }
  return naiV5RecipeSchema.parse({
    ...form,
    seed: parsedSeed,
  })
}

async function persistRecipe(): Promise<boolean> {
  validationError.value = ''
  let recipe: NaiV5Recipe
  try {
    recipe = buildRecipe()
  } catch (caught) {
    validationError.value = caught instanceof Error ? caught.message : '配置参数无效'
    return false
  }
  await execute({
    type: 'board.item.update',
    boardId: props.boardId,
    id: props.card.id,
    patch: {
      title: titleDraft.value.trim() || 'NovelAI V5 生图',
      recipe,
    },
  })
  validationError.value = error.value
  return !validationError.value
}

function tryClose(): void {
  if (!saving.value) {
    closeDialog()
  }
}

async function saveAndClose(): Promise<void> {
  if (saving.value) {
    return
  }
  saving.value = true
  try {
    if (await persistRecipe()) {
      closeDialog()
    }
  } finally {
    saving.value = false
  }
}

async function saveAndGenerate(): Promise<void> {
  if (saving.value) {
    return
  }
  saving.value = true
  try {
    if (!(await persistRecipe())) {
      return
    }
    await run(async () => {
      const settings = await window.chiyo.aiSettingsGet()
      if (!settings.hasNaiToken) {
        aiSettingsTab.value = 'nai'
        aiSettingsOpen.value = true
        closeDialog()
        return
      }
      state.value = await window.chiyo.boardRunNaiV5(props.card.id)
      closeDialog()
    })
  } finally {
    saving.value = false
  }
}

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="vfive-dialog"
    aria-label="V5 生图配置"
    spellcheck="false"
    @cancel.prevent="tryClose"
    @keydown.stop
  >
    <header class="recipe-header">
      <input
        v-model="titleDraft"
        class="recipe-title"
        aria-label="节点标题"
        spellcheck="false"
        maxlength="200"
      /><span class="info-pill">V5 · {{ form.width }}×{{ form.height }}</span
      ><button
        class="icon-button"
        aria-label="关闭"
        :disabled="saving"
        @click="tryClose"
      >
        <X :size="16" />
      </button>
    </header>
    <nav
      class="recipe-tabs"
      aria-label="生图配置分页"
    >
      <button
        v-for="(label, key) in configTabs"
        :key="key"
        :aria-current="tab === key ? 'page' : undefined"
        @click="tab = key"
      >
        {{ label }}
      </button>
    </nav>
    <div
      :key="tab"
      class="recipe-content"
    >
      <template v-if="tab === 'prompt'">
        <section class="recipe-group">
          <label
            >正面提示词<textarea
              v-model="form.prompt"
              rows="4"
              spellcheck="false"
              maxlength="10000"
              placeholder="描述画面构图、镜头与风格…"
            />
          </label>
          <label
            >负面提示词<textarea
              v-model="form.negative"
              rows="2"
              spellcheck="false"
              maxlength="10000"
              placeholder="需要避免的元素…"
            />
          </label>
        </section>
        <section class="recipe-group">
          <div class="section-heading">
            <h3>
              角色提示词 <small>({{ form.subjects.length }} / 22)</small>
            </h3>
            <button
              class="position-edit"
              :disabled="!form.subjects.length"
              @click="positionIndex = 0"
            >
              编辑位置
            </button>
            <button
              :disabled="form.subjects.length >= 22"
              @click="addSubject"
            >
              添加角色
            </button>
          </div>
          <div
            v-for="(subject, index) in form.subjects"
            :key="index"
            class="subject-card"
          >
            <div class="section-heading">
              <strong
                class="subject-badge"
                :style="{ color: subjectColor(index) }"
                >角色 {{ index + 1 }}</strong
              ><small>{{ subjectPosition(subject.center) }}</small
              ><button
                class="icon-button"
                :aria-label="'定位角色 ' + (index + 1)"
                @click="positionIndex = index"
              >
                <LocateFixed :size="14" /></button
              ><button
                class="icon-button"
                :aria-label="'删除角色 ' + (index + 1)"
                @click="removeSubject(index)"
              >
                <Trash2 :size="14" />
              </button>
            </div>
            <label
              >角色描述<textarea
                v-model="subject.prompt"
                rows="2"
                maxlength="3000"
                spellcheck="false"
                placeholder="动作、表情与朝向…"
              />
            </label>
            <label
              >负向描述<input
                v-model="subject.negative"
                maxlength="2000"
                spellcheck="false"
                placeholder="可选"
            /></label>
          </div></section
      ></template>
      <template v-else-if="tab === 'params'"
        ><section class="recipe-group">
          <div class="model-row">
            <h3>模型版本</h3>
            <div class="segmented">
              <button
                v-for="(label, model) in modelNames"
                :key="model"
                :aria-pressed="form.model === model"
                @click="form.model = model"
              >
                {{ label }}
              </button>
            </div>
          </div>
          <h3>画幅尺寸</h3>
          <div class="size-presets">
            <button
              v-for="preset in sizePresets"
              :key="preset.label"
              :aria-pressed="form.width === preset.w && form.height === preset.h"
              @click="applySize(preset)"
            >
              <i
                class="format-shape"
                :style="{ aspectRatio: preset.w / preset.h }"
              /><strong>{{ preset.label }}</strong
              ><small>{{ preset.w }}×{{ preset.h }}</small>
            </button>
          </div>
          <div class="field-grid">
            <label
              >宽度 · px<input
                v-model.number="form.width"
                type="number"
                min="64"
                max="2048"
                step="64" /></label
            ><label
              >高度 · px<input
                v-model.number="form.height"
                type="number"
                min="64"
                max="2048"
                step="64"
            /></label>
          </div>
        </section>
        <section class="recipe-group">
          <label class="slider-field"
            >采样步数<input
              v-model.number="form.steps"
              type="range"
              min="1"
              max="50"
            /><output>{{ form.steps }}</output></label
          >
          <label class="slider-field"
            >引导强度<input
              v-model.number="form.scale"
              type="range"
              min="0"
              max="10"
              step="0.1"
            /><output>{{ form.scale.toFixed(1) }}</output></label
          >
          <div class="seed-row">
            <label for="vfive-seed">随机种子</label
            ><input
              id="vfive-seed"
              v-model="seedText"
              inputmode="numeric"
              spellcheck="false"
              placeholder="留空随机"
            /><button @click="randomSeed">随机</button>
          </div>
        </section></template
      >
      <V5ReferencesPanel
        v-else
        v-model="form.references"
        v-model:base="form.img2img"
        :recipe="form"
      />
    </div>
    <V5PositionEditor
      v-if="positionIndex !== undefined"
      :width="form.width"
      :height="form.height"
      :start="positionIndex"
      :subjects="form.subjects"
      :image-id="form.img2img?.assetId ?? outputAsset(card)"
      :view-id="form.img2img?.viewId"
      @position="setCenter"
      @close="positionIndex = undefined"
    />
    <footer class="recipe-footer">
      <span
        v-if="validationError || error"
        role="alert"
        >{{ validationError || error }}</span
      ><button
        :disabled="saving"
        @click="tryClose"
      >
        取消</button
      ><button
        :disabled="saving"
        @click="saveAndClose"
      >
        仅保存</button
      ><button
        class="primary"
        :disabled="saving"
        @click="saveAndGenerate"
      >
        保存并生成
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.vfive-dialog {
  width: min(680px, calc(100vw - 48px));
  height: min(608px, calc(100vh - 56px));
  padding: 0;
  overflow: hidden;
  color: var(--text);
  background: #1e1f24;
  border: 1px solid #ffffff20;
  border-radius: 14px;
  box-shadow: 0 24px 80px #0005;
}

.vfive-dialog[open] {
  display: grid;
  grid-template-rows: auto auto minmax(0, 1fr) auto;
}

.recipe-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 17px 9px;
  background: #24252b;
}

.recipe-title {
  width: auto;
  min-width: 0;
  flex: 1;
  padding: 5px;
  font-size: 15px;
  font-weight: 600;
  background: transparent;
  border-color: transparent;
}

.recipe-title:hover {
  border-color: var(--line);
}

.recipe-tabs {
  display: flex;
  gap: 20px;
  padding: 0 22px;
  background: #24252b;
  border-bottom: 1px solid var(--line);
}

.recipe-tabs button {
  padding: 9px 1px;
  color: var(--text-muted);
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  border-radius: 0;
}

.recipe-tabs [aria-current] {
  color: #efd0da;
  border-bottom-color: var(--accent);
}

.recipe-content {
  min-height: 0;
  padding: 16px 18px;
  overflow: auto;
  overscroll-behavior: contain;
}

.recipe-group label {
  margin: 0;
}

h3,
strong {
  font-size: 12px;
  font-weight: 600;
}

h3 small {
  margin-left: 6px;
  font-weight: 400;
}

.position-edit,
.subject-card small {
  margin-left: auto;
}

.subject-badge {
  padding: 3px 7px;
  border-radius: 5px;
  background: #ffffff09;
}

.subject-card {
  display: grid;
  gap: 10px;
  padding: 12px;
  border-radius: 8px;
  background: #202126;
}

.model-row,
.seed-row {
  display: flex;
  align-items: center;
  gap: 12px;
}

.model-row {
  justify-content: space-between;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--line);
}

.size-presets {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 7px;
}

.size-presets button {
  display: grid;
  justify-items: center;
  gap: 4px;
  padding: 9px 3px;
  background: #212228;
}

.size-presets [aria-pressed='true'] {
  background: #332b33;
  border-color: #8c6575;
  color: #f2d2dc;
}

.format-shape {
  height: 19px;
  margin-bottom: 3px;
  border: 1px solid currentcolor;
  border-radius: 2px;
  opacity: 0.7;
}

.seed-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
}

.recipe-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 18px;
  border-top: 1px solid var(--line);
  background: #24252b;
}

.recipe-footer span {
  margin-right: auto;
  max-height: 55px;
  overflow: auto;
  color: #eab3bf;
  font-size: 11px;
}

.recipe-footer button {
  flex: none;
}
</style>

<style lang="less">
.recipe-content .recipe-group {
  display: grid;
  gap: 10px;
  margin-bottom: 10px;
  padding: 12px 14px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: #26272d;
}

.recipe-content .recipe-group:last-child {
  margin-bottom: 0;
}
</style>
