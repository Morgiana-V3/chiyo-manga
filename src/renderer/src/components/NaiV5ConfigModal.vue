<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { Plus, Trash2, Sparkles, X, Check } from 'lucide-vue-next'
import {
  estimateNaiV5Anlas,
  naiV5RecipeSchema,
  type NaiV5Card,
  type NaiV5Recipe,
  type NaiV5Reference,
} from '../../../shared/board'
import type { Asset } from '../../../shared/model'
import { aiSettingsOpen, assetUrl, execute, notice, referenceLibrary, run, state } from '../editor'

const props = defineProps<{ card: NaiV5Card }>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
const saving = ref(false)
const validationError = ref('')
const titleDraft = ref(props.card.title ?? 'NovelAI V5 生图')
const form = reactive<NaiV5Recipe>(JSON.parse(JSON.stringify(props.card.recipe)))
const seedText = ref(form.seed !== undefined ? String(form.seed) : '')
const showSubjects = ref(form.subjects.length > 0)

const sizePresets = [
  { label: '竖版漫页 832×1216', w: 832, h: 1216 },
  { label: '方形画格 1024×1024', w: 1024, h: 1024 },
  { label: '横版跨格 1216×832', w: 1216, h: 832 },
  { label: '高竖格 768×1344', w: 768, h: 1344 },
]

const cost = computed(() => estimateNaiV5Anlas(form))

function assetById(id: string): Asset | undefined {
  return state.value?.project.assets.find((item) => item.id === id)
}

function defaultRole(asset: Asset): NaiV5Reference['role'] {
  if (asset.kind === 'outfit') {
    return 'outfit'
  }
  if (asset.kind === 'style') {
    return 'style'
  }
  return 'character'
}

function isSelected(assetId: string, viewId?: string): boolean {
  return form.references.some(
    (item) => item.assetId === assetId && (item.viewId ?? '') === (viewId ?? ''),
  )
}

function toggleRef(asset: Asset, viewId?: string): void {
  const existingIndex = form.references.findIndex(
    (item) => item.assetId === asset.id && (item.viewId ?? '') === (viewId ?? ''),
  )
  if (existingIndex !== -1) {
    form.references.splice(existingIndex, 1)
    return
  }
  if (form.references.length >= 6) {
    notice.value = '单次 V5 请求最多支持 6 张精确参考图'
    return
  }
  const role = defaultRole(asset)
  form.references.push({
    assetId: asset.id,
    ...(viewId ? { viewId } : {}),
    role,
    strength: role === 'style' ? 0.8 : 1.0,
    ...(role === 'character' ? { preferSameOutfit: true } : {}),
  })
}

function addSubject(): void {
  if (form.subjects.length >= 22) {
    return
  }
  showSubjects.value = true
  form.subjects.push({
    prompt: '',
    negative: '',
    center: [0.5, 0.5],
  })
}

function removeSubject(index: number): void {
  form.subjects.splice(index, 1)
}

function buildRecipe(): NaiV5Recipe {
  const rawSeed = seedText.value.trim()
  let parsedSeed: number | undefined
  if (rawSeed) {
    if (!/^\d+$/.test(rawSeed)) {
      throw new Error('随机种子必须为 0 到 4294967295 之间的整数，或留空自动随机')
    }
    const numeric = Number(rawSeed)
    if (!Number.isSafeInteger(numeric) || numeric < 0 || numeric > 4294967295) {
      throw new Error('随机种子超出范围（0 ~ 4294967295）')
    }
    parsedSeed = numeric
  }
  const cleanSubjects = form.subjects
    .filter((s) => s.prompt.trim().length > 0)
    .map((s) => ({
      prompt: s.prompt.trim(),
      negative: s.negative ?? '',
      ...(s.center ? { center: s.center } : {}),
    }))
  return naiV5RecipeSchema.parse({
    ...form,
    seed: parsedSeed,
    subjects: cleanSubjects,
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
  let ok = false
  await run(async () => {
    await execute({
      type: 'board.item.update',
      id: props.card.id,
      patch: {
        title: titleDraft.value.trim() || 'NovelAI V5 生图',
        recipe,
      },
    })
    ok = true
  })
  return ok
}

function tryClose(): void {
  if (!saving.value) {
    emit('close')
  }
}

async function saveAndClose(): Promise<void> {
  if (saving.value) {
    return
  }
  saving.value = true
  try {
    if (await persistRecipe()) {
      emit('close')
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
        aiSettingsOpen.value = true
        throw new Error('请先在 AI 设置中填写 NovelAI Persistent Token')
      }
      state.value = await window.chiyo.boardRunNaiV5(props.card.id)
      notice.value = 'NovelAI V5 任务已提交到后台队列，你可以继续操作画布'
      emit('close')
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
    class="v5-dialog"
    aria-label="NovelAI V5 精确参考生图配置"
    @cancel.prevent="tryClose"
    @close.self="tryClose"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>NovelAI Diffusion V5 · 精确参考生图配置</h2>
      <button
        type="button"
        class="icon-button"
        aria-label="关闭"
        :disabled="saving"
        @click="tryClose"
      >
        <X :size="16" />
      </button>
    </header>

    <p
      v-if="validationError"
      class="v5-error"
      role="alert"
    >
      {{ validationError }}
    </p>

    <div class="v5-grid">
      <div class="v5-col">
        <div class="field-grid">
          <label>
            卡片标题
            <input
              v-model="titleDraft"
              maxlength="120"
            />
          </label>
          <label>
            V5 模型版本
            <select v-model="form.model">
              <option value="nai-diffusion-5-full">NovelAI V5 Full（通用完整版）</option>
              <option value="nai-diffusion-5-curated">NovelAI V5 Curated（精选漫画风）</option>
            </select>
          </label>
        </div>

        <label>
          正面提示词（画面构图、景别、镜头语言、风格）
          <textarea
            v-model="form.prompt"
            rows="4"
            placeholder="monochrome, greyscale, manga, clean lineart, screentone, dynamic angle..."
          />
        </label>

        <label>
          负面提示词
          <textarea
            v-model="form.negative"
            rows="2"
            placeholder="blurry, lowres, speech bubble, text, watermark..."
          />
        </label>

        <div class="preset-row">
          <button
            v-for="preset in sizePresets"
            :key="preset.label"
            type="button"
            class="chip"
            :class="{ active: form.width === preset.w && form.height === preset.h }"
            @click="
              () => {
                form.width = preset.w
                form.height = preset.h
              }
            "
          >
            {{ preset.label }}
          </button>
        </div>

        <div class="field-grid three-col">
          <label>
            步数 (Steps)
            <input
              v-model.number="form.steps"
              type="number"
              min="1"
              max="50"
            />
          </label>
          <label>
            引导 (Scale)
            <input
              v-model.number="form.scale"
              type="number"
              min="0"
              max="10"
              step="0.5"
            />
          </label>
          <label>
            种子 (留空随机)
            <input
              v-model="seedText"
              placeholder="随机"
            />
          </label>
        </div>

        <div class="subjects-section">
          <div class="section-heading">
            <h3>多角色独立坐标提示（V5 支持最多 22 人 · 当前 {{ form.subjects.length }}）</h3>
            <button
              type="button"
              class="chip"
              :disabled="form.subjects.length >= 22"
              @click="addSubject"
            >
              <Plus :size="11" />添加角色站位
            </button>
          </div>
          <div
            v-if="showSubjects && form.subjects.length"
            class="subjects-list"
          >
            <div
              v-for="(subject, idx) in form.subjects"
              :key="idx"
              class="subject-row"
            >
              <div class="subject-head">
                <strong>角色 {{ idx + 1 }}</strong>
                <div class="coords">
                  <span>X</span>
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    :value="subject.center?.[0] ?? 0.5"
                    @input="
                      subject.center = [
                        Number(($event.target as HTMLInputElement).value),
                        subject.center?.[1] ?? 0.5,
                      ]
                    "
                  />
                  <span>Y</span>
                  <input
                    type="number"
                    min="0"
                    max="1"
                    step="0.05"
                    :value="subject.center?.[1] ?? 0.5"
                    @input="
                      subject.center = [
                        subject.center?.[0] ?? 0.5,
                        Number(($event.target as HTMLInputElement).value),
                      ]
                    "
                  />
                  <button
                    type="button"
                    class="icon-button"
                    @click="removeSubject(idx)"
                  >
                    <Trash2 :size="12" />
                  </button>
                </div>
              </div>
              <input
                v-model="subject.prompt"
                placeholder="该角色的动作、表情、朝向描述…"
              />
            </div>
          </div>
        </div>
      </div>

      <div class="v5-col">
        <div class="section-heading">
          <h3>V5 精确参考（人物 / 服装 / 画风 · {{ form.references.length }} / 6）</h3>
          <span class="anlas-pill">参考附加费 +{{ cost.referenceCost }} Anlas</span>
        </div>
        <p class="muted">
          支持人物、新增服装参考（Outfit）与画风混搭。每张参考约附加 5
          Anlas；精细局部微调建议出图后在漫画页用 GPT 批注完成。
        </p>

        <div
          v-if="form.references.length"
          class="active-refs"
        >
          <div
            v-for="(item, idx) in form.references"
            :key="`${item.assetId}-${item.viewId ?? ''}-${idx}`"
            class="active-ref-row"
          >
            <img
              v-if="assetById(item.assetId)"
              :src="assetUrl(item.assetId)"
              alt=""
            />
            <div class="active-ref-controls">
              <div class="active-ref-top">
                <strong>{{ assetById(item.assetId)?.name ?? '素材' }}</strong>
                <select v-model="item.role">
                  <option value="character">人物 Character</option>
                  <option value="outfit">服装 Outfit (V5新)</option>
                  <option value="style">画风 Style</option>
                </select>
                <button
                  type="button"
                  class="icon-button"
                  @click="form.references.splice(idx, 1)"
                >
                  <X :size="12" />
                </button>
              </div>
              <div class="active-ref-bottom">
                <label class="inline-slider">
                  强度 {{ item.strength.toFixed(2) }}
                  <input
                    v-model.number="item.strength"
                    type="range"
                    min="0.05"
                    max="5"
                    step="0.05"
                  />
                </label>
                <label
                  v-if="item.role !== 'outfit'"
                  class="inline-check"
                >
                  <input
                    v-model="item.preferSameOutfit"
                    type="checkbox"
                  />
                  Prefer same outfit
                </label>
              </div>
            </div>
          </div>
        </div>

        <div class="library-pick-grid">
          <p
            v-if="!referenceLibrary.length"
            class="muted"
          >
            尚未导入参考设定图。可在设定素材库导入人物/服装/画风图后在此勾选。
          </p>
          <div
            v-for="asset in referenceLibrary"
            :key="asset.id"
            class="pick-wrap"
          >
            <button
              type="button"
              class="pick-card"
              :class="{ active: isSelected(asset.id) }"
              @click="toggleRef(asset)"
            >
              <img
                :src="assetUrl(asset.id)"
                :alt="asset.name"
                loading="lazy"
              />
              <span>{{ asset.name }}</span>
              <span
                v-if="isSelected(asset.id)"
                class="pick-check"
              >
                <Check :size="11" />
              </span>
            </button>
            <div
              v-if="asset.referenceViews?.length"
              class="view-chips"
            >
              <button
                v-for="view in asset.referenceViews"
                :key="view.id"
                type="button"
                class="chip"
                :class="{ active: isSelected(asset.id, view.id) }"
                @click="toggleRef(asset, view.id)"
              >
                特写: {{ view.name }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <footer class="dialog-footer">
      <button
        type="button"
        :disabled="saving"
        @click="tryClose"
      >
        取消
      </button>
      <button
        type="button"
        :disabled="saving"
        @click="saveAndClose"
      >
        仅保存配方
      </button>
      <button
        type="button"
        class="primary"
        :disabled="saving"
        @click="saveAndGenerate"
      >
        <Sparkles :size="14" />保存并立即生成（V5）
      </button>
    </footer>
  </dialog>
</template>

<style scoped lang="less">
.v5-dialog {
  width: min(980px, 94vw);
  max-height: 90vh;
  overflow-y: auto;
  padding: 20px;
  color: #e7e3e7;
  background: #24252a;
  border: 1px solid #4c4d56;
  border-radius: 10px;

  &::backdrop {
    background: rgb(0 0 0 / 68%);
  }
}

.v5-error {
  margin: 10px 0 0;
  padding: 8px 10px;
  font-size: 12px;
  color: #f7b6ba;
  background: rgb(72 30 35 / 80%);
  border: 1px solid #8c3f48;
  border-radius: 6px;
}

.v5-grid {
  display: grid;
  grid-template-columns: 1.05fr 0.95fr;
  gap: 18px;
  margin-top: 12px;
}

.v5-col {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}

.preset-row,
.view-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.chip {
  min-height: 24px;
  padding: 2px 8px;
  font-size: 11px;
}

.three-col {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.anlas-pill {
  padding: 2px 8px;
  font-size: 11px;
  color: #f4d38c;
  background: #3d3320;
  border-radius: 10px;
}

.active-refs {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.active-ref-row {
  display: flex;
  gap: 8px;
  padding: 6px;
  background: #2c282e;
  border: 1px solid #59444f;
  border-radius: 6px;

  img {
    width: 44px;
    height: 44px;
    object-fit: cover;
    border-radius: 4px;
    flex-shrink: 0;
  }
}

.active-ref-controls {
  display: flex;
  flex-direction: column;
  gap: 5px;
  flex: 1;
  min-width: 0;
}

.active-ref-top,
.active-ref-bottom {
  display: flex;
  align-items: center;
  gap: 6px;

  strong {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 11px;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  select {
    width: auto;
    padding: 2px 6px;
    font-size: 11px;
  }
}

.inline-slider,
.inline-check {
  display: inline-flex;
  flex-direction: row;
  align-items: center;
  gap: 5px;
  margin: 0;
  font-size: 10px;
  white-space: nowrap;

  input[type='range'] {
    width: 80px;
  }

  input[type='checkbox'] {
    width: auto;
  }
}

.library-pick-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  max-height: 260px;
  padding: 6px;
  overflow-y: auto;
  background: #1c1d21;
  border: 1px solid var(--line);
  border-radius: 6px;
}

.pick-wrap {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.pick-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 4px;
  background: #27282e;

  img {
    width: 100%;
    height: 68px;
    object-fit: contain;
    background: #16171a;
    border-radius: 3px;
  }

  span {
    overflow: hidden;
    font-size: 10px;
    text-align: left;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.pick-check {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 17px;
  height: 17px;
  color: #16171a;
  background: var(--accent);
  border-radius: 50%;
}

.subjects-section {
  padding-top: 8px;
  border-top: 1px solid var(--line);
}

.subjects-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 150px;
  margin-top: 6px;
  overflow-y: auto;
}

.subject-row {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 6px;
  background: #1d1e23;
  border: 1px solid var(--line);
  border-radius: 5px;
}

.subject-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
}

.coords {
  display: flex;
  align-items: center;
  gap: 4px;

  input {
    width: 52px;
    padding: 2px 4px;
    font-size: 11px;
  }
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 16px;
}
</style>
