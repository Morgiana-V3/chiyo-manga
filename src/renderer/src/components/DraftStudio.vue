<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { page, state, execute, error, assetUrl } from '../editor'
import { generationInputSchema, type GenerationSubject } from '../../../shared/model'
import { isReference } from '../../../shared/draft-studio'
import { draftCaptions, importNovelPrompt } from '../../../shared/novel-draft'
import SubjectPrompts from './SubjectPrompts.vue'
import DraftPanels from './DraftPanels.vue'
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const stage = ref<'review' | 'page'>(page.value?.approvedDraft ? 'page' : 'review')
const project = computed(() => state.value!.project)
const works = computed(() =>
  project.value.assets.filter((a) => !isReference(project.value, a) && !a.panelEdit),
)
const styles = computed(() =>
  project.value.assets.filter((a) => a.kind === 'style' && isReference(project.value, a)),
)
const legacy = ref(false)
const nativeReview = ref(false)
const showRejected = ref(false)
const candidates = computed(() =>
  [...works.value]
    .reverse()
    .filter(
      (a) =>
        (legacy.value ||
          a.provenance === '作者导入整页草稿' ||
          project.value.generations.some(
            (g) => g.resultAssetId === a.id && g.input.purpose === 'page-draft',
          )) &&
        (showRejected.value || !a.draftRejected),
    ),
)
const chosen = ref(
  candidates.value.find((a) =>
    project.value.generations.some(
      (g) => g.resultAssetId === a.id && g.input.purpose === 'page-draft',
    ),
  )?.id ?? '',
)
const draft = computed(() => project.value.assets.find((a) => a.id === chosen.value))
const styleId = ref(
  [...project.value.pages].reverse().find((p) => p.approvedDraft?.styleId)?.approvedDraft
    ?.styleId ?? '',
)
const toneLpi = ref(
  [...project.value.pages].reverse().find((p) => p.approvedDraft)?.approvedDraft?.toneLpi ?? 0,
)
const prompt = ref('')
const artistPrompt = ref('')
const seed = ref<number | ''>('')
const steps = ref(23)
const scale = ref(5)
const pasted = ref('')
const pinnedId = ref('')
const pinned = computed(() => project.value.assets.find((a) => a.id === pinnedId.value))
const recipe = computed(
  () =>
    project.value.generations.find(
      (g) => g.resultAssetId === chosen.value && g.input.purpose === 'page-draft',
    )?.input,
)
function importText() {
  try {
    const fields = importNovelPrompt(pasted.value)
    generationInputSchema.parse({ ...fields, purpose: 'page-draft', provider: 'nai-precise' })
    prompt.value = fields.prompt
    negative.value = fields.negative
    subjects.value = fields.subjects
    artistPrompt.value = ''
    pasted.value = ''
    message.value = '已填入总提示词、全局负面与 ' + fields.subjects.length + ' 个出场位置。'
  } catch (e) {
    message.value = String(e)
  }
}
function restoreRecipe() {
  const r = recipe.value
  if (!r) return
  if (
    r.referenceIds.some((id) => !styles.value.some((a) => a.id === id)) ||
    r.referenceIds.length > 1 ||
    r.compositionAssetId ||
    r.sourceAssetId ||
    r.referenceCrops?.length ||
    r.styleStrength !== undefined
  ) {
    message.value = '这张候选使用了本工作台无法原样恢复的参考设置。'
    return
  }
  prompt.value = r.prompt
  negative.value = r.negative
  artistPrompt.value = r.artistPrompt ?? ''
  subjects.value = JSON.parse(JSON.stringify(r.subjects ?? []))
  dimensions.value = r.width + 'x' + r.height
  steps.value = r.steps
  scale.value = r.scale
  seed.value = r.seed ?? ''
  styleId.value = r.referenceIds[0] ?? ''
  pinnedId.value = chosen.value
  message.value = '已载入这张候选的生成参数。改动后点生成，可与原候选对照。'
}
const subjects = ref<GenerationSubject[]>([])
const negative = ref('')
const dimensions = ref('832x1216')
const mapRatio = computed(() => {
  const [w, h] = dimensions.value.split('x').map(Number)
  return w / h
})
const mapImage = computed(() =>
  draft.value && Math.abs(draft.value.width / draft.value.height - mapRatio.value) < 0.001
    ? assetUrl(draft.value.id)
    : undefined,
)
const formats = computed(() => [
  ...new Set(['832x1216', '1024x1024', '1216x832', dimensions.value]),
])
const captions = computed(() =>
  draftCaptions({
    prompt: prompt.value.trim(),
    artistPrompt: artistPrompt.value,
    negative: negative.value,
    subjects: subjects.value,
  }),
)
const hasContent = computed(
  () => !!prompt.value.trim() || subjects.value.some((s) => s.prompt.trim()),
)
const pageName = ref('')
const outputWidth = ref(1600)
const busy = ref(false)
const message = ref('')
const token = ref('')
const ready = ref(false)
const localBusy = computed(() => busy.value || state.value?.busy)
async function perform(task: () => Promise<void>) {
  if (localBusy.value) return
  message.value = ''
  busy.value = true
  try {
    await task()
  } catch (e) {
    message.value = String(e)
  } finally {
    busy.value = false
  }
}
async function setToken() {
  await perform(async () => {
    ready.value = await window.chiyo.setPreciseToken(token.value)
    token.value = ''
  })
}
async function generate() {
  await perform(async () => {
    const [width, height] = dimensions.value.split('x').map(Number)
    const request = generationInputSchema.parse({
      purpose: 'page-draft',
      provider: 'nai-precise',
      prompt: prompt.value.trim(),
      artistPrompt: artistPrompt.value.trim() || undefined,
      steps: steps.value,
      scale: scale.value,
      seed: seed.value === '' ? undefined : seed.value,
      negative: negative.value,
      subjects: subjects.value,
      width,
      height,
      referenceIds: styleId.value ? [styleId.value] : [],
      version: 'v4.5',
    })
    const op = crypto.randomUUID()
    state.value = await window.chiyo.generate(
      JSON.parse(JSON.stringify(request)),
      project.value.revision,
      op,
    )
    const result = project.value.generations.find((g) => g.id === op)
    if (result?.resultAssetId) chosen.value = result.resultAssetId
    else message.value = result?.message || '未收到候选，请查看制作记录。'
  })
}
async function importDraft() {
  await perform(async () => {
    const a = await window.chiyo.importStudioDraft()
    if (a) {
      state.value = await window.chiyo.state()
      chosen.value = a.id
    }
  })
}
async function reviewStatus() {
  await perform(async () => {
    if (!draft.value) return
    const rejected = !draft.value.draftRejected
    await execute({ type: 'asset.update', id: draft.value.id, patch: { draftRejected: rejected } })
    if (error.value) throw new Error(error.value)
    if (rejected && !showRejected.value) chosen.value = ''
  })
}
async function confirm() {
  await perform(async () => {
    if (!draft.value) return
    await execute({
      type: 'draft.confirm',
      assetId: draft.value.id,
      pageId: crypto.randomUUID(),
      styleId: styleId.value || undefined,
      toneLpi: toneLpi.value || undefined,
      confirmedAt: new Date().toISOString(),
      name: pageName.value.trim() || draft.value.name,
      width: outputWidth.value,
    })
    if (error.value) throw new Error(error.value)
    stage.value = 'page'
  })
}
watch(chosen, () => {
  pageName.value = draft.value?.name ?? ''
})
onMounted(async () => {
  dialog.value?.showModal()
  ready.value = await window.chiyo.preciseReady()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="draft-studio"
    aria-label="整页底稿工作台"
    @close.self="emit('close')"
    @keydown.stop
    @cancel="localBusy && $event.preventDefault()"
  >
    <header class="section-heading">
      <h2>整页底稿工作台</h2>
      <button
        :disabled="localBusy"
        @click="dialog?.close()"
      >
        关闭
      </button>
    </header>
    <nav>
      <button
        :aria-pressed="stage === 'review'"
        @click="stage = 'review'"
      >
        整页草稿与审稿</button
      ><button
        :disabled="!page?.approvedDraft"
        :aria-pressed="stage === 'page'"
        @click="stage = 'page'"
      >
        已确认底稿 · 划格与修订
      </button>
    </nav>
    <div
      v-if="stage === 'review'"
      class="draft-columns"
    >
      <section>
        <h3>整页草稿 · NovelAI V4.5</h3>
        <details>
          <summary>从 NovelPrompt 导入提示词</summary>
          <label
            >完整分节文本<textarea
              v-model="pasted"
              rows="4"
              placeholder="粘贴 NovelPrompt「复制完整提示词」的内容"
            />
          </label>
          <button
            :disabled="!pasted.trim() || localBusy"
            @click="importText"
          >
            用粘贴内容替换提示词
          </button>
        </details>
        <label
          >画师串 / 画风词<input
            v-model="artistPrompt"
            maxlength="2000"
            placeholder="可选，保留 artist: 和数值权重写法"
        /></label>
        <label
          >总提示词<textarea
            v-model="prompt"
            rows="4"
            placeholder="页内事件、主次格、阅读动线、镜头远近、人物与道具特征、画风"
          />
        </label>
        <SubjectPrompts
          v-model="subjects"
          whole-page
          :map-ratio="mapRatio"
          :map-image="mapImage"
        />
        <label
          >画风母版<select v-model="styleId">
            <option value="">沿用底稿画风</option>
            <option
              v-for="a in styles"
              :key="a.id"
              :value="a.id"
            >
              {{ a.name }}
            </option>
          </select></label
        >
        <label
          >全页网点标尺<select v-model.number="toneLpi">
            <option :value="0">按画风母版目视核对</option>
            <option
              v-for="n in [30, 45, 60, 75]"
              :key="n"
              :value="n"
            >
              {{ n }} LPI · 45°
            </option>
          </select></label
        ><label
          >草稿画幅<select v-model="dimensions">
            <option
              v-for="f in formats"
              :key="f"
            >
              {{ f }}
            </option>
          </select></label
        >
        <label>负面提示词<input v-model="negative" /></label>
        <details>
          <summary>种子与采样参数</summary>
          <label
            >种子<input
              v-model.number="seed"
              type="number"
              min="0"
              max="4294967295"
              step="1"
              placeholder="留空随机"
          /></label>
          <label
            >采样步数<input
              v-model.number="steps"
              type="number"
              min="1"
              max="28"
          /></label>
          <label
            >提示词引导强度<input
              v-model.number="scale"
              type="number"
              min="0"
              max="10"
              step="0.1"
          /></label>
        </details>
        <details>
          <summary>核对将发送的提示词</summary>
          <p>全页</p>
          <pre>{{ captions.input }}</pre>
          <template
            v-for="(char, i) in captions.v4_prompt.caption.char_captions"
            :key="i"
          >
            <p>
              出场 {{ i + 1 }} ·
              {{
                captions.v4_prompt.use_coords
                  ? char.centers[0].x + ', ' + char.centers[0].y
                  : '自由站位'
              }}
            </p>
            <pre>{{ char.char_caption }}</pre>
            <pre v-if="subjects[i].negative">角色负面 · {{ subjects[i].negative }}</pre>
          </template>
          <pre v-if="negative">全局负面 · {{ negative }}</pre>
        </details>
        <label v-if="!ready"
          >本次会话 NovelAI Token<input
            v-model="token"
            type="password"
            autocomplete="off"
        /></label>
        <button
          v-if="!ready"
          :disabled="!token.trim()"
          @click="setToken"
        >
          设置 NovelAI 凭证
        </button>
        <button
          :disabled="!ready || !hasContent || localBusy"
          @click="generate"
        >
          生成整页草稿（NovelAI）
        </button>
        <button
          :disabled="localBusy"
          @click="importDraft"
        >
          导入已有整页草稿…
        </button>
      </section>
      <section>
        <h3>作者审稿</h3>
        <label
          ><span
            ><input
              v-model="legacy"
              type="checkbox"
            />
            从旧工作图选择</span
          ></label
        ><label
          ><span
            ><input
              v-model="showRejected"
              type="checkbox"
            />
            显示退回候选</span
          ></label
        ><label
          >待审底稿<select v-model="chosen">
            <option value="">选择候选</option>
            <option
              v-for="a in candidates"
              :key="a.id"
              :value="a.id"
            >
              {{ a.name }} · {{ a.width }} × {{ a.height }}
            </option>
          </select></label
        >
        <template v-if="draft"
          ><button @click="nativeReview = !nativeReview">
            {{ nativeReview ? '适合窗口' : '按原始像素审稿' }}
          </button>
          <div
            v-if="recipe"
            class="draft-compare-tools"
          >
            <span
              >种子 {{ recipe.seed ?? '未记录' }} · {{ recipe.steps }} 步 · 引导
              {{ recipe.scale }}</span
            >
            <button
              :disabled="localBusy"
              @click="restoreRecipe"
            >
              取回参数并固定种子
            </button>
          </div>
          <button
            v-if="pinnedId !== chosen"
            @click="pinnedId = chosen"
          >
            固定这张图作对照
          </button>
          <button
            v-if="pinned"
            @click="pinnedId = ''"
          >
            取消固定对照
          </button>
          <div
            class="draft-pair"
            :class="{ paired: pinned && pinned.id !== chosen }"
          >
            <figure v-if="pinned && pinned.id !== chosen">
              <figcaption>对照 · {{ pinned.name }}</figcaption>
              <div
                class="draft-paper"
                :class="{ native: nativeReview }"
              >
                <img
                  class="draft-preview"
                  :src="assetUrl(pinned.id)"
                  alt="固定对照底稿"
                />
              </div>
            </figure>
            <figure>
              <figcaption v-if="pinned && pinned.id !== chosen">待审 · {{ draft.name }}</figcaption>
              <div
                class="draft-paper"
                :class="{ native: nativeReview }"
              >
                <img
                  class="draft-preview"
                  :src="assetUrl(draft.id)"
                  alt="整页底稿预览"
                />
              </div>
            </figure>
          </div>
          <button
            :disabled="localBusy"
            @click="reviewStatus"
          >
            {{ draft.draftRejected ? '恢复为待审' : '退回这张候选' }}
          </button>
          <p>请核对读序、景别变化、人物站位、留白和网点。确认后以这张原图划格。</p>
          <label
            >画页名称<input
              v-model="pageName"
              maxlength="200"
          /></label>
          <label
            >成页宽度（px）<input
              v-model.number="outputWidth"
              type="number"
              min="256"
              max="6000"
          /></label>
          <p>
            源稿 {{ draft.width }} × {{ draft.height }} px · 成页 {{ outputWidth }} ×
            {{ Math.round((outputWidth * draft.height) / draft.width) }} px
          </p>
          <button
            :disabled="localBusy || draft.draftRejected"
            @click="confirm"
          >
            确认这张底稿并建立画页
          </button>
        </template>
      </section>
    </div>
    <DraftPanels
      v-else-if="page?.approvedDraft"
      :key="page.id"
      :page="page"
    />
    <p
      v-if="message"
      role="alert"
    >
      {{ message }}
    </p>
  </dialog>
</template>
<style scoped>
.draft-studio {
  width: min(1100px, 96vw);
  max-height: 93vh;
  overflow: auto;
  padding: 20px;
}

.draft-studio nav {
  display: flex;
  gap: 8px;
  margin-bottom: 14px;
}

.draft-studio button[aria-pressed='true'] {
  border-color: var(--accent, #ce8498);
}

.draft-columns {
  display: grid;
  grid-template-columns: minmax(210px, 0.85fr) minmax(260px, 1.15fr);
  gap: 20px;
}

.draft-columns section,
.draft-columns label {
  display: grid;
  align-content: start;
  gap: 6px;
}

.draft-pair.paired {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.draft-pair figure {
  min-width: 0;
  margin: 0;
}

.draft-columns pre {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.draft-compare-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.draft-paper.native {
  max-height: 50vh;
  overflow: auto;
}

.draft-paper.native img {
  width: auto;
  max-width: none;
  max-height: none;
}

.draft-preview {
  width: 100%;
  max-height: 46vh;
  object-fit: contain;
  background: #232329;
}

@media (width <= 740px) {
  .draft-columns {
    grid-template-columns: 1fr;
  }
}
</style>
