<template>
  <dialog
    ref="dialog"
    class="view--nai-v5-config-dialog vfive-dialog dialog-panel"
    aria-label="V5 生图配置"
    spellcheck="false"
    @input="clearValidation"
    @cancel.prevent="tryClose"
    @keydown.stop="saveShortcut($event, saveAndClose)"
  >
    <header class="recipe-header section-heading-row">
      <input
        v-model="titleDraft"
        class="recipe-title field-input"
        :disabled="isSaving"
        aria-label="节点标题"
        spellcheck="false"
        maxlength="200"
      /><span class="info-pill item-text">V5 · {{ form.width }}×{{ form.height }}</span
      ><button
        class="icon-button control-btn"
        aria-label="关闭"
        :disabled="isSaving"
        @click="tryClose"
      >
        <X :size="16" />
      </button>
    </header>
    <nav
      class="recipe-tabs"
      aria-label="生图配置分页"
      @keydown="navigateChoices({ event: $event })"
    >
      <button
        v-for="(label, key) in configTabs"
        :key="key"
        class="control-btn"
        :aria-label="label"
        :disabled="isSaving"
        :tabindex="tab === key ? 0 : -1"
        :aria-current="tab === key ? 'page' : undefined"
        @click="tab = key"
      >
        {{ label }}
        <small
          v-if="key === 'positions'"
          class="tip-text"
          :class="{ 'is-placed': !!placed }"
          >{{ placed ? placed + ' 人' : '自动' }}</small
        >
      </button>
    </nav>
    <div
      :key="tab"
      class="recipe-content"
      :inert="isSaving"
    >
      <BlockingLinkPanel
        v-if="blocking && (tab === 'prompt' || tab === 'positions')"
        v-model="blocking"
        :recipe="form"
      />
      <template v-if="tab === 'prompt'">
        <section class="recipe-group content-section">
          <label class="field-label"
            >{{ form.seriesPrompt?.trim() ? '本格画面' : '正面提示词'
            }}<textarea
              id="vfive-prompt"
              v-model="form.prompt"
              class="memo-input"
              autofocus
              :aria-invalid="invalid === 'vfive-prompt' || undefined"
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
          <details class="shot-description disclosure">
            <summary class="disclosure-title">
              固定描述
              <span class="item-text">{{
                form.seriesPrompt?.trim() ? '已启用 · 下一格可沿用' : '人物与画风'
              }}</span>
            </summary>
            <textarea
              v-model="form.seriesPrompt"
              class="memo-input"
              aria-label="固定描述"
              rows="4"
              spellcheck="false"
              maxlength="10000"
              placeholder="写下希望保持一致的发型、衣着和笔触。"
            />
            <small class="shot-hint tip-text"
              >生成时放在本格描述前。右键节点选「沿用设定画下一格」可保留这段文字、参考图和角色，重写动作与机位。</small
            >
          </details>
          <details
            class="shot-description disclosure"
            :open="!!form.emptyBalloon"
          >
            <summary class="disclosure-title">
              留白气泡<span class="item-text">{{ balloonScopeLabel }}</span>
            </summary>
            <div class="bubble-direction">
              <Dropdown
                aria-label="留白气泡类型"
                :options="bubbleOptions"
                :model-value="form.emptyBalloon?.kind ?? ''"
                @update:model-value="bubbleKind"
              />
              <template v-if="form.emptyBalloon">
                <button
                  class="control-btn"
                  type="button"
                  :aria-pressed="form.emptyBalloon.side === 'left'"
                  @click="form.emptyBalloon.side = 'left'"
                >
                  左侧
                </button>
                <button
                  class="control-btn"
                  type="button"
                  :aria-pressed="form.emptyBalloon.side === 'right'"
                  @click="form.emptyBalloon.side = 'right'"
                >
                  右侧
                </button>
              </template>
            </div>
            <small class="shot-hint tip-text"
              >让 V5 在原稿中留出气泡。入格后选「只排字」填入对白，先检查气泡有没有挡脸。</small
            >
            <small
              v-if="
                form.emptyBalloon &&
                /no (?:speech|bubble|balloon)|without (?:speech|balloon)|(?:不要|禁止|无)气泡/i.test(
                  [form.seriesPrompt, form.prompt].join(' '),
                )
              "
              class="shot-hint tip-text"
              >画面描述里可能还有禁止气泡的要求，请核对上方文字。</small
            >
          </details>
          <label class="field-label"
            >负面提示词<textarea
              v-model="form.negative"
              class="memo-input"
              rows="2"
              spellcheck="false"
              maxlength="10000"
              placeholder="需要避免的元素…"
            />
          </label>
        </section>
        <button
          v-if="characterRefs || form.subjects.length || layout"
          class="position-link control-btn"
          @click="showPosition()"
        >
          <span class="item-text">{{
            characterRefs ? '人物参考 × ' + characterRefs : roles.length + ' 个角色'
          }}</span>
          <span class="item-text"
            >{{ placed ? placed + ' 个角色已指定站位' : '自动构图' }} · 调整站位 ›</span
          >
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
        ><section class="recipe-group content-section">
          <div class="model-row">
            <h3 class="subsection-title">模型版本</h3>
            <div class="segmented">
              <button
                v-for="(label, model) in modelNames"
                :key="model"
                class="control-btn"
                :aria-pressed="form.model === model"
                @click="form.model = model"
              >
                {{ label }}
              </button>
            </div>
          </div>
          <h3 class="subsection-title">画幅尺寸</h3>
          <div class="size-presets">
            <button
              v-for="preset in sizePresets"
              :key="preset.label"
              class="control-btn"
              :aria-pressed="form.width === preset.w && form.height === preset.h"
              @click="applySize(preset)"
            >
              <i
                class="format-shape"
                :style="{ aspectRatio: preset.w / preset.h }"
              /><strong class="emphasis-text">{{ preset.label }}</strong
              ><small class="tip-text">{{ preset.w }}×{{ preset.h }}</small>
            </button>
          </div>
          <div class="field-grid">
            <label class="field-label"
              >宽度 · px<input
                id="vfive-width"
                v-model.number="form.width"
                class="field-input"
                :aria-invalid="invalid === 'vfive-width' || undefined"
                type="number"
                min="64"
                max="2048"
                step="64" /></label
            ><label class="field-label"
              >高度 · px<input
                id="vfive-height"
                v-model.number="form.height"
                class="field-input"
                :aria-invalid="invalid === 'vfive-height' || undefined"
                type="number"
                min="64"
                max="2048"
                step="64"
            /></label>
          </div>
        </section>
        <section class="recipe-group content-section">
          <label class="slider-field field-label"
            >采样步数<input
              v-model.number="form.steps"
              class="field-input"
              type="range"
              min="1"
              max="50"
            /><output class="result-text">{{ form.steps }}</output></label
          >
          <label class="slider-field field-label"
            >引导强度<input
              v-model.number="form.scale"
              class="field-input"
              type="range"
              min="0"
              max="10"
              step="0.1"
            /><output class="result-text">{{ form.scale.toFixed(1) }}</output></label
          >
          <div class="seed-row">
            <label
              class="field-label"
              for="vfive-seed"
              >随机种子</label
            ><input
              id="vfive-seed"
              v-model="seedText"
              class="field-input"
              :aria-invalid="invalid === 'vfive-seed' || undefined"
              inputmode="numeric"
              spellcheck="false"
              placeholder="留空随机"
            /><button
              class="control-btn"
              @click="randomSeed"
            >
              随机
            </button>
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
    <footer class="recipe-footer section-footer">
      <span
        v-if="target && !validationError && !error"
        class="target-label item-text"
        :title="target.page.name + ' · ' + target.panel.name"
      >
        {{ target.page.name }} · {{ target.panel.name }}{{ creating ? ' · 保存时创建节点' : '' }}
      </span>
      <span
        v-if="validationError || error"
        class="item-text"
        role="alert"
        >{{ validationError || error }}</span
      ><button
        class="control-btn"
        :disabled="isSaving"
        @click="closeDialog()"
      >
        取消</button
      ><button
        class="control-btn"
        :disabled="isSaving"
        aria-keyshortcuts="Control+S"
        title="仅保存 (Ctrl+S)"
        @click="saveAndClose"
      >
        {{ isSaving && !isGenerating ? '保存中…' : '仅保存' }}</button
      ><button
        class="primary control-btn"
        :disabled="isSaving"
        @click="saveAndGenerate"
      >
        {{ isGenerating ? '提交中…' : '保存并生成' }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 编辑 NovelAI V5 卡片配方，协调角色定位、参考图、镜头和采样参数。 */
import { computed, nextTick, onMounted, reactive, ref } from 'vue'
import { X } from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { saveShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import {
  allBoardItems,
  findCanvasBoard,
  findTargetPanel,
  resolveBlocking,
  naiV5RecipeSchema,
  needsPanelDescription,
  type NaiV5Card,
  type NaiV5Recipe,
} from '@/shared/board/element'
import { emptyBalloonTypes, type EmptyBalloon } from '@/shared/lettering/empty-balloon'
import { blockingSubjects, type BlockingLink } from '@/shared/blocking/scene-blocking'
import { outputAsset, configTabs, type V5ConfigTab } from '@/renderer/src/service/agent'
import { linkedPanelShot, panelPositionGuide } from '@/renderer/src/service/storyboard'
import { isLayerLocked } from '@/shared/layer/layers'
import {
  editorFeedback,
  editorSession,
  editorDialog,
  error,
  state,
  commandService,
} from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import ShotCameraPanel from '@/renderer/src/view/camera/ShotCameraPanel.vue'
import BlockingLinkPanel from '@/renderer/src/view/blocking/BlockingLinkPanel.vue'

import V5PositionEditor from './V5PositionEditor.vue'
import V5ReferencesPanel from './V5ReferencesPanel.vue'

const props = defineProps<{
  card: NaiV5Card
  boardId?: string
  initialTab?: V5ConfigTab
  creating?: boolean
}>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const isSaving = ref(false)
const isGenerating = ref(false)
const isCreated = ref(false)
const invalid = ref('')
const clearValidation = () => {
  invalid.value = ''
  validationError.value = ''
}
const flag = (field: string, message: string): never => {
  invalid.value = field
  throw new UserIssue(message)
}
const focusInvalid = () => {
  void nextTick(() => {
    const field = dialog.value?.querySelector<HTMLElement>('#' + invalid.value)
    field?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'nearest' })
  })
}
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
const bubbleKind = (value: string) => {
  if (!value) {
    delete form.emptyBalloon
    return
  }
  if (Object.hasOwn(emptyBalloonTypes, value)) {
    form.emptyBalloon = {
      kind: value as EmptyBalloon['kind'],
      side: form.emptyBalloon?.side ?? 'right',
    }
  }
}
const target = computed(
  () => state.value && findTargetPanel(state.value.project, props.card.targetPanel),
)
const guide = computed(
  () =>
    target.value &&
    panelPositionGuide({
      page: target.value.page,
      panel: target.value.panel,
      width: form.width,
      height: form.height,
    }),
)
const seedText = ref(form.seed !== undefined ? String(form.seed) : '')
const tab = ref<V5ConfigTab>(props.initialTab ?? 'prompt')
const draft = useDialogDraft(
  'V5 生图配置',
  () => [form, titleDraft.value, seedText.value, blocking.value],
  closeDialog,
)
const validSize = (size: number) => {
  return Number.isInteger(size) && size >= 64 && size <= 2048 && size % 64 === 0
}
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

const applySize = (preset: (typeof sizePresets)[number]) => {
  clearValidation()
  form.width = preset.w
  form.height = preset.h
}
const randomSeed = () => {
  clearValidation()
  seedText.value = String(crypto.getRandomValues(new Uint32Array(1))[0])
}
const positionIndex = ref(0)
const roles = computed(() => (layout.value ? blockingSubjects(form, layout.value) : form.subjects))
const placed = computed(() => roles.value.filter((role) => role.center).length)
const characterRefs = computed(
  () => form.references.filter((ref) => ref.role === 'character').length,
)
const showPosition = (index = 0) => {
  positionIndex.value = index
  tab.value = 'positions'
}

const buildRecipe = (): NaiV5Recipe => {
  if (!validSize(form.width) || !validSize(form.height)) {
    tab.value = 'params'
    const isWidth = !validSize(form.width)
    flag(
      isWidth ? 'vfive-width' : 'vfive-height',
      (isWidth ? '宽度' : '高度') + '应为 64 的倍数，范围 64–2048 px',
    )
  }
  const rawSeed = seedText.value.trim()
  let parsedSeed: number | undefined
  if (rawSeed) {
    if (!/^\d+$/.test(rawSeed)) {
      tab.value = 'params'
      flag('vfive-seed', '随机种子必须为 0 到 4294967295 之间的整数，或留空自动随机')
    }
    const numeric = Number(rawSeed)
    if (!Number.isSafeInteger(numeric) || numeric < 0 || numeric > 4294967295) {
      tab.value = 'params'
      flag('vfive-seed', '随机种子超出范围（0 ~ 4294967295）')
    }
    parsedSeed = numeric
  }
  for (const [index, subject] of form.subjects.entries()) {
    if (!subject.prompt.trim()) {
      showPosition(index)
      flag('v5-role-prompt', '请填写角色 ' + (index + 1) + ' 的描述，或移除该角色')
    }
    if (subject.center?.some((value) => !Number.isFinite(value) || value < 0 || value > 1)) {
      showPosition(index)
      throw new UserIssue('角色 ' + (index + 1) + ' 的坐标须介于 0 和 1 之间')
    }
  }
  return naiV5RecipeSchema.parse({
    ...form,
    seed: parsedSeed,
  })
}

const persistRecipe = async (): Promise<boolean> => {
  clearValidation()
  let recipe: NaiV5Recipe
  try {
    recipe = buildRecipe()
  } catch (caught) {
    validationError.value = outcome.fromIssue(caught, '配置参数无效').message
    return false
  }
  const title = titleDraft.value.trim() || 'NovelAI V5 生图'
  const project = state.value?.project
  const board = project && findCanvasBoard(project, props.boardId)
  let operationResult: Awaited<ReturnType<typeof commandService.execute>>
  if (props.creating && !isCreated.value) {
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
    operationResult = await commandService.execute(
      { type: 'board.item.add', boardId: props.boardId, item: { ...props.card, title, recipe } },
      project?.revision,
    )
    if (operationResult.success) {
      isCreated.value = true
      editorFeedback.notifyUndo('已在画布创建本格的 V5 节点')
    }
  } else {
    operationResult = await commandService.execute({
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { title, recipe, blocking: blocking.value },
    })
  }
  if (operationResult.success) {
    draft.markSaved()
  }
  validationError.value = operationResult.success ? '' : operationResult.message
  return !validationError.value
}

const tryClose = (): void => {
  if (!isSaving.value) {
    draft.dismiss()
  }
}

const saveAndClose = async (): Promise<void> => {
  if (isSaving.value) {
    return
  }
  isSaving.value = true
  try {
    if (await persistRecipe()) {
      if (!props.creating) {
        editorFeedback.notify('V5 生图配置已保存')
      }
      closeDialog()
    }
  } finally {
    isSaving.value = false
    if (invalid.value) {
      focusInvalid()
    }
  }
}

const saveAndGenerate = async (): Promise<void> => {
  if (isSaving.value) {
    return
  }
  isSaving.value = true
  try {
    isGenerating.value = true
    if (needsPanelDescription(form)) {
      tab.value = 'prompt'
      validationError.value = '请先写下本格画面，也可以仅保存配方'
      invalid.value = 'vfive-prompt'
      return
    }
    if (!(await persistRecipe())) {
      return
    }
    await commandService.run(async () => {
      const settings = await window.chiyo.aiSettingsGet()
      if (!settings.hasNaiToken) {
        editorFeedback.notify('已保存配置，设置密钥后可从节点生成')
        editorDialog.openSettings('nai')
        closeDialog()
        return
      }
      editorSession.applyReply(await window.chiyo.boardRunNaiV5(props.card.id))
      closeDialog()
    })
  } finally {
    isSaving.value = false
    if (invalid.value) {
      focusInvalid()
    }
    isGenerating.value = false
  }
}

onMounted(() => dialog.value?.showModal())

const balloonScopeLabel = computed(() => {
  const balloon = form.emptyBalloon
  if (!balloon) return '只用于本格'
  const side = balloon.side === 'right' ? '右侧' : '左侧'
  return emptyBalloonTypes[balloon.kind][0] + ' · ' + side
})
</script>

<style lang="less" scoped>
:where(.view--nai-v5-config-dialog) {
  &.vfive-dialog {
    width: min(680px, calc(100vw - 48px));
    height: min(608px, calc(100vh - 56px));
    padding: 0;
    overflow: hidden;
    border: 1px solid #ffffff20;
    border-radius: 14px;
    background: #1e1f24;
    box-shadow: 0 24px 80px #0005;
    color: var(--text);
  }

  &.vfive-dialog[open] {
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
    flex: 1;
    width: auto;
    min-width: 0;
    padding: 5px;
    border-color: transparent;
    background: transparent;
    font-size: 15px;
    font-weight: 600;
  }

  .recipe-title:hover {
    border-color: var(--line);
  }

  .recipe-tabs {
    display: flex;
    gap: 20px;
    padding: 0 22px;
    border-bottom: 1px solid var(--line);
    background: #24252b;
  }

  .recipe-tabs .control-btn {
    padding: 9px 1px;
    border: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    background: transparent;
    color: var(--text-muted);
  }

  .recipe-tabs [aria-current] {
    border-bottom-color: var(--accent);
    color: #efd0da;
  }

  .recipe-content {
    min-height: 0;
    padding: 16px 18px;
    overflow: auto;
    overscroll-behavior: contain;
    animation: surface-in var(--motion-fast) var(--ease-out);
  }

  .recipe-content > .blocking-link {
    margin-bottom: 10px;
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

  .bubble-direction > .control-btn {
    flex-shrink: 0;
    padding: 6px 10px;
  }

  .bubble-direction > [aria-pressed='true'] {
    background: var(--surface-sunken);
    color: var(--accent);
  }

  .shot-description {
    font-size: 12px;
  }

  .shot-description .disclosure-title {
    color: #dad9df;
    cursor: pointer;
  }

  .shot-description .item-text {
    margin-left: 6px;
    font-size: 11px;
    color: #aaaab6;
  }

  .shot-description .memo-input {
    width: 100%;
    margin: 9px 0 5px;
  }

  .shot-hint {
    display: block;
    font-size: 11px;
    color: #adacb8;
    line-height: 1.6;
  }

  .recipe-group .field-label {
    margin: 0;
  }

  .subsection-title,
  .emphasis-text {
    font-size: 12px;
    font-weight: 600;
  }

  .recipe-tabs .tip-text {
    padding: 2px 5px;
    border-radius: 4px;
    background: #ffffff0d;
    font-size: 10px;
    color: var(--text-muted);
  }

  .recipe-tabs .tip-text.is-placed {
    color: var(--accent);
  }

  .position-link {
    justify-content: space-between;
    width: 100%;
    padding: 10px 14px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .position-link .item-text:last-child {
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
    gap: 7px;
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }

  .size-presets .control-btn {
    display: grid;
    gap: 4px;
    justify-items: center;
    padding: 9px 3px;
    background: #212228;
  }

  .size-presets [aria-pressed='true'] {
    border-color: #8c6575;
    background: #332b33;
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
    min-width: 0;
    max-height: 15vh;
    margin-right: auto;
    overflow: auto;
    font-size: 12px;
    color: var(--danger-text);
    overflow-wrap: anywhere;
    user-select: text;
  }

  .recipe-footer .target-label {
    overflow: hidden;
    font-size: 12px;
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .recipe-footer .control-btn {
    flex: none;
  }
}
</style>
