<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { computed, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'
import {
  allBoardItems,
  findCanvasBoard,
  findTargetPanel,
  resolveBlocking,
  naiV5RecipeSchema,
  needsPanelDescription,
  type NaiV5Card,
  type NaiV5Recipe,
} from '../../../shared/board'
import { emptyBalloonTypes, type EmptyBalloon } from '../../../shared/empty-balloon'
import AppSelect from './AppSelect.vue'
import ShotCameraPanel from '../board/ShotCameraPanel.vue'
import V5PositionEditor from '../board/V5PositionEditor.vue'
import BlockingLinkPanel from '../board/BlockingLinkPanel.vue'
import { blockingSubjects, type BlockingLink } from '../../../shared/scene-blocking'
import { outputAsset, configTabs, type V5ConfigTab } from '../board/nai-v5'
import V5ReferencesPanel from '../board/V5ReferencesPanel.vue'
import { linkedPanelShot, panelPositionGuide } from '../board/panel-shots'
import { isLayerLocked } from '../../../shared/layers'
import { aiSettingsOpen, aiSettingsTab, error, execute, notifyUndo, run, state } from '../editor'

const props = defineProps<{
  card: NaiV5Card
  boardId?: string
  initialTab?: V5ConfigTab
  creating?: boolean
}>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const saving = ref(false)
const validationError = ref('')
const titleDraft = ref(props.card.title ?? 'NovelAI V5 生图')
const form = reactive<NaiV5Recipe>(JSON.parse(JSON.stringify(props.card.recipe)))
const blocking = ref<BlockingLink | null | undefined>(props.card.blocking)
const layout = computed(
  () => state.value && resolveBlocking(state.value.project, blocking.value ?? undefined),
)
const bubbleOptions = [
  { value: '', label: '不指定' },
  ...Object.entries(emptyBalloonTypes).map(([value, [label]]) => ({ value, label })),
]
function bubbleKind(value: string) {
  if (!value) {
    delete form.emptyBalloon
    return
  }
  if (Object.hasOwn(emptyBalloonTypes, value))
    form.emptyBalloon = {
      kind: value as EmptyBalloon['kind'],
      side: form.emptyBalloon?.side ?? 'right',
    }
}
const target = computed(
  () => state.value && findTargetPanel(state.value.project, props.card.targetPanel),
)
const guide = computed(
  () =>
    target.value &&
    panelPositionGuide(target.value.page, target.value.panel, form.width, form.height),
)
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
const positionIndex = ref(0)
const roles = computed(() => (layout.value ? blockingSubjects(form, layout.value) : form.subjects))
const placed = computed(() => roles.value.filter((role) => role.center).length)
const characterRefs = computed(
  () => form.references.filter((ref) => ref.role === 'character').length,
)
function showPosition(index = 0) {
  positionIndex.value = index
  tab.value = 'positions'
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
      showPosition(index)
      throw new Error('请填写角色 ' + (index + 1) + ' 的描述，或移除该角色')
    }
    if (subject.center?.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
      showPosition(index)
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
  const title = titleDraft.value.trim() || 'NovelAI V5 生图'
  const project = state.value?.project
  const board = project && findCanvasBoard(project, props.boardId)
  if (props.creating) {
    if (
      !target.value ||
      !board ||
      isLayerLocked(target.value.page.layers, target.value.panel) ||
      !board.items.some(
        (i) => i.kind === 'page' && i.pageId === target.value?.page.id && !i.locked,
      ) ||
      !project ||
      linkedPanelShot(allBoardItems(project), target.value.page.id, target.value.panel.id)
    ) {
      validationError.value = '目标画格已变更，请关闭后重新打开配方'
      return false
    }
    await execute(
      { type: 'board.item.add', boardId: props.boardId, item: { ...props.card, title, recipe } },
      project?.revision,
    )
    if (!error.value) notifyUndo('已在画布创建本格的 V5 节点')
  } else {
    await execute({
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { title, recipe, blocking: blocking.value },
    })
  }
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
    if (needsPanelDescription(form)) {
      tab.value = 'prompt'
      validationError.value = '请先写下本格画面，也可以仅保存配方'
      return
    }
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
    @input="validationError = ''"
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
        :aria-label="label"
        :aria-current="tab === key ? 'page' : undefined"
        @click="tab = key"
      >
        {{ label }}
        <small
          v-if="key === 'positions'"
          :class="{ placed: !!placed }"
          >{{ placed ? placed + ' 人' : '自动' }}</small
        >
      </button>
    </nav>
    <div
      :key="tab"
      class="recipe-content"
    >
      <BlockingLinkPanel
        v-if="blocking && (tab === 'prompt' || tab === 'positions')"
        v-model="blocking"
        :recipe="form"
      />
      <template v-if="tab === 'prompt'">
        <section class="recipe-group">
          <label
            >{{ form.seriesPrompt?.trim() ? '本格画面' : '正面提示词'
            }}<textarea
              v-model="form.prompt"
              rows="4"
              spellcheck="false"
              maxlength="10000"
              :placeholder="
                form.seriesPrompt?.trim()
                  ? '只写这一格的动作、表情和景别…'
                  : '描述画面构图、镜头与风格…'
              "
            />
          </label>
          <details class="shot-description">
            <summary>
              固定描述
              <span>{{ form.seriesPrompt?.trim() ? '已启用 · 下一格可沿用' : '人物与画风' }}</span>
            </summary>
            <textarea
              v-model="form.seriesPrompt"
              aria-label="固定描述"
              rows="4"
              spellcheck="false"
              maxlength="10000"
              placeholder="写下希望保持一致的发型、衣着和笔触。"
            />
            <small class="shot-hint"
              >生成时放在本格描述前。右键节点选「沿用设定画下一格」可保留这段文字、参考图和角色，重写动作与机位。</small
            >
          </details>
          <details
            class="shot-description"
            :open="!!form.emptyBalloon"
          >
            <summary>
              留白气泡<span>{{
                form.emptyBalloon
                  ? emptyBalloonTypes[form.emptyBalloon.kind][0] +
                    ' · ' +
                    (form.emptyBalloon.side === 'right' ? '右侧' : '左侧')
                  : '只用于本格'
              }}</span>
            </summary>
            <div class="bubble-direction">
              <AppSelect
                aria-label="留白气泡类型"
                :options="bubbleOptions"
                :model-value="form.emptyBalloon?.kind ?? ''"
                @update:model-value="bubbleKind"
              />
              <template v-if="form.emptyBalloon">
                <button
                  type="button"
                  :aria-pressed="form.emptyBalloon.side === 'left'"
                  @click="form.emptyBalloon.side = 'left'"
                >
                  左侧
                </button>
                <button
                  type="button"
                  :aria-pressed="form.emptyBalloon.side === 'right'"
                  @click="form.emptyBalloon.side = 'right'"
                >
                  右侧
                </button>
              </template>
            </div>
            <small class="shot-hint"
              >让 V5 在原稿中留出气泡。入格后选「只排字」填入对白，先检查气泡有没有挡脸。</small
            >
            <small
              v-if="
                form.emptyBalloon &&
                /no (?:speech|bubble|balloon)|without (?:speech|balloon)|(?:不要|禁止|无)气泡/i.test(
                  [form.seriesPrompt, form.prompt].join(' '),
                )
              "
              class="shot-hint"
              >画面描述里可能还有禁止气泡的要求，请核对上方文字。</small
            >
          </details>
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
        <button
          v-if="characterRefs || form.subjects.length || layout"
          class="position-link"
          @click="showPosition()"
        >
          <span>{{
            characterRefs ? '人物参考 × ' + characterRefs : roles.length + ' 个角色'
          }}</span>
          <span>{{ placed ? placed + ' 个角色已指定站位' : '自动构图' }} · 调整站位 ›</span>
        </button>
      </template>
      <ShotCameraPanel
        v-else-if="tab === 'camera'"
        v-model="form.camera"
        :scene="layout"
        :recipe="{ ...form, subjects: roles }"
        :target="target"
        :board-id="boardId"
        :image-id="outputAsset(card)"
        @positions="showPosition()"
        @size="Object.assign(form, $event)"
      />
      <V5PositionEditor
        v-else-if="tab === 'positions'"
        v-model="form.subjects"
        v-model:index="positionIndex"
        v-model:plane="form.plane"
        :layout="layout"
        :width="form.width"
        :height="form.height"
        :image-id="form.img2img?.assetId ?? outputAsset(card)"
        :view-id="form.img2img?.viewId"
        :reference-count="characterRefs"
        :guide="guide"
      />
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
        @positions="showPosition()"
      />
    </div>
    <footer class="recipe-footer">
      <span
        v-if="target && !validationError && !error"
        class="target-label"
      >
        {{ target.page.name }} · {{ target.panel.name }}{{ creating ? ' · 保存时创建节点' : '' }}
      </span>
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

.recipe-content > .blocking-link {
  margin-bottom: 10px;
}

.preset-note {
  margin: 0 0 10px;
  color: var(--text-muted);
}

.bubble-direction {
  display: flex;
  align-items: center;
  gap: 5px;
  margin: 8px 0;
}

.bubble-direction > :first-child {
  flex: 1;
  min-width: 0;
}

.bubble-direction > button {
  flex-shrink: 0;
  padding: 6px 10px;
}

.bubble-direction > [aria-pressed='true'] {
  color: var(--accent);
  background: var(--surface-inset);
}

.shot-description {
  font-size: 12px;
}

.shot-description summary {
  cursor: pointer;
  color: #dad9df;
}

.shot-description span {
  margin-left: 6px;
  color: #aaaab6;
  font-size: 11px;
}

.shot-description textarea {
  width: 100%;
  margin: 9px 0 5px;
}

.shot-hint {
  display: block;
  font-size: 11px;
  color: #adacb8;
  line-height: 1.6;
}

.recipe-group label {
  margin: 0;
}

h3,
strong {
  font-size: 12px;
  font-weight: 600;
}

.recipe-tabs small {
  padding: 2px 5px;
  border-radius: 4px;
  background: #ffffff0d;
  color: var(--text-muted);
  font-size: 10px;
}

.recipe-tabs small.placed {
  color: var(--accent);
}

.position-link {
  width: 100%;
  justify-content: space-between;
  padding: 10px 14px;
  color: var(--text-muted);
  font-size: 12px;
}

.position-link span:last-child {
  color: var(--text);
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

.recipe-footer [role='alert'],
.recipe-footer .target-label {
  margin-right: auto;
  max-height: 55px;
  overflow: auto;
  color: #eab3bf;
  font-size: 11px;
}

.recipe-footer .target-label {
  color: var(--text-muted);
  white-space: nowrap;
  text-overflow: ellipsis;
  overflow: hidden;
  font-size: 12px;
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
