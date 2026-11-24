<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { naiPrompts, naiSampling, samplerNames, samplers } from '../../../shared/nai-controls'
import NaiParameters from './NaiParameters.vue'
import RegionOverlay from './RegionOverlay.vue'
import SubjectPrompts from './SubjectPrompts.vue'
import ReferenceViewPicker from './ReferenceViewPicker.vue'
import { maskSvg } from '../../../shared/regions'
import { WandSparkles, RefreshCw, ImagePlus } from 'lucide-vue-next'
import {
  generationInputSchema,
  type GenerationInput,
  type GenerationSubject,
} from '../../../shared/model'
import {
  state,
  referenceLibrary as library,
  selected,
  page,
  run,
  assetUrl,
  activeRegion,
  activeRegionId,
  regionGenerationRequest,
  candidateReview,
} from '../editor'

const input = reactive<GenerationInput>(
  generationInputSchema.parse({
    compositionNoise: 0,
    prompt: 'monochrome, greyscale, manga, clean lineart, screentone, ',
  }),
)
const tab = ref<'create' | 'parameters' | 'history'>('create')
const controlTabs = [
  { id: 'create', name: '创作' },
  { id: 'parameters', name: '参数' },
  { id: 'history', name: '记录' },
] as const
const count = ref(1)
const activeStep = ref(0)
const batchSize = ref(0)
const stop = ref(false)
const feedback = ref('')
onBeforeUnmount(() => {
  stop.value = true
})
const provider = ref<'novelprompt' | 'comfy-qwen' | 'nai-precise'>('nai-precise')
const local = computed(() => provider.value === 'comfy-qwen')
const precise = computed(() => provider.value === 'nai-precise')
const imagesMode = computed(() => local.value || precise.value)
const tokenDraft = ref('')
const tokenReady = ref(false)
const characterStrength = ref(0.9)
const styleStrength = ref(0.65)
const subjects = ref<GenerationSubject[]>([])
const castSource = ref<GenerationInput['castSource']>()
watch(
  () => state.value?.project.id,
  () => {
    castSource.value = undefined
    subjects.value = []
  },
)
onActivated(async () => {
  tokenReady.value = await window.chiyo.preciseReady()
})
async function setToken() {
  tokenReady.value = await window.chiyo.setPreciseToken(tokenDraft.value)
  tokenDraft.value = ''
}
const firstReference = ref('')
const secondReference = ref('')
const firstView = ref('')
const secondView = ref('')
const firstAsset = computed(() =>
  state.value?.project.assets.find((a) => a.id === firstReference.value),
)
const secondAsset = computed(() =>
  state.value?.project.assets.find((a) => a.id === secondReference.value),
)
watch(firstReference, () => {
  firstView.value = ''
  if (!firstReference.value || secondReference.value === firstReference.value)
    secondReference.value = ''
})
watch(secondReference, () => {
  secondView.value = ''
})
const referenceCrops = computed(() =>
  [firstAsset.value, secondAsset.value].flatMap((a, i) => {
    const view = a?.referenceViews?.find(
      (v) => v.id === (i === 0 ? firstView.value : secondView.value),
    )
    return a && view ? [{ ...view, assetId: a.id }] : []
  }),
)
const resolution = ref(640)
const localIds = computed(() => [firstReference.value, secondReference.value].filter(Boolean))
const localReady = computed(
  () =>
    (localIds.value.length === 0
      ? precise.value
      : !!firstReference.value && firstReference.value !== secondReference.value) &&
    localIds.value.every((id) => library.value.some((asset) => asset.id === id)),
)
const status = ref('')
const checking = ref(false)
const mode = ref<'generate' | 'inpaint' | 'composition'>('generate')
const inpaint = computed(() => mode.value === 'inpaint')
const maxSteps = computed(() => (local.value || (inpaint.value && !precise.value) ? 28 : 50))
watch(maxSteps, (n) => {
  if (input.steps > n) input.steps = n
})
const preview = computed(() =>
  naiPrompts(
    input.prompt,
    input.negative,
    precise.value ? 'v4.5' : input.version,
    input.qualityTags,
    input.ucPreset,
  ),
)
const history = computed(() => [...(state.value?.project.generations ?? [])].reverse())
function reuseSampling(r: GenerationInput) {
  Object.assign(input, {
    steps: Math.min(maxSteps.value, r.steps),
    scale: r.scale,
    seed: r.seed,
    sampler: r.sampler,
    noiseSchedule: naiSampling(r).noise_schedule,
    cfgRescale: r.cfgRescale ?? 0,
    qualityTags: r.qualityTags ?? false,
    ucPreset: r.ucPreset ?? 'none',
  })
  tab.value = 'parameters'
}

const compositionId = ref('')
const compositionView = ref<'visible' | 'draft'>('visible')
const composition = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === compositionId.value),
)
const targetPanel = computed(() =>
  selected.value?.kind === 'panel'
    ? selected.value
    : page.value?.layers.find((l) => l.kind === 'panel' && l.id === selected.value?.parentId),
)
function useComposition(id: string) {
  compositionId.value = id
  const asset = composition.value
  if (!asset) return
  const scale = Math.min(1, 2048 / Math.max(asset.width, asset.height))
  input.width = Math.max(64, Math.round((asset.width * scale) / 64) * 64)
  input.height = Math.max(64, Math.round((asset.height * scale) / 64) * 64)
}
async function captureComposition() {
  await run(async () => {
    if (!page.value || !state.value) return
    const asset = await window.chiyo.captureComposition(
      page.value.id,
      state.value.project.revision,
      targetPanel.value?.id,
      compositionView.value,
    )
    state.value = await window.chiyo.state()
    useComposition(asset.id)
  })
}
const useSavedRegion = ref(false)
const useGuide = ref(false)
const guideGray = ref(75)
const sourceAsset = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === input.sourceAssetId),
)
const guideMaskUrl = computed(() => {
  const source = sourceAsset.value
  if (
    !precise.value ||
    !useGuide.value ||
    !inpaint.value ||
    !source ||
    !useSavedRegion.value ||
    !activeRegion.value
  )
    return undefined
  return (
    'data:image/svg+xml;charset=utf-8,' +
    encodeURIComponent(maskSvg(activeRegion.value, source.width, source.height))
  )
})
function prepareRegion(): void {
  if (!selected.value?.assetId || !activeRegion.value) return
  tab.value = 'create'
  provider.value = 'nai-precise'
  const ids = [...new Set([...activeRegion.value.referenceIds, ...selected.value.referenceIds])]
  const refs = ids.map((id) => library.value.find((asset) => asset.id === id))
  const main =
    refs.find((asset) => asset && asset.kind !== 'style') ??
    refs.find((asset) => asset?.kind === 'style')
  firstReference.value = main?.id ?? ''
  secondReference.value =
    refs.find((asset) => asset?.kind === 'style' && asset.id !== main?.id)?.id ?? ''
  mode.value = 'inpaint'
  useSavedRegion.value = true
  input.sourceAssetId = selected.value.assetId
  input.prompt = [
    selected.value.prompt || input.prompt,
    activeRegion.value.state,
    activeRegion.value.notes,
  ]
    .filter(Boolean)
    .join(', ')
}
watch(regionGenerationRequest, prepareRegion, { immediate: true })
const region = reactive({ x: 0, y: 0, width: 256, height: 256 })
const generatedAssets = computed(
  () =>
    state.value?.project.assets.filter(
      (asset) =>
        precise.value ||
        state.value?.project.generations.some((record) => record.resultAssetId === asset.id),
    ) ?? [],
)
const referenceCount = computed(
  () =>
    new Set([
      ...(selected.value?.referenceIds ?? []),
      ...(inpaint.value && useSavedRegion.value ? (activeRegion.value?.referenceIds ?? []) : []),
    ]).size,
)
async function check(): Promise<void> {
  checking.value = true
  await run(async () => {
    status.value = JSON.stringify(await window.chiyo.providerStatus(), null, 2)
  })
  checking.value = false
}
function useDescription(): void {
  if (selected.value?.prompt) {
    input.prompt = selected.value.prompt
  }
}
async function generate(): Promise<void> {
  if (activeStep.value || state.value?.busy) return
  activeStep.value = 1
  batchSize.value = local.value ? 1 : count.value
  stop.value = false
  feedback.value = ''
  let completed = 0
  try {
    await run(async () => {
      if (!state.value) {
        return
      }
      const request: GenerationInput = {
        ...input,
        provider: provider.value,
        version: precise.value ? 'v4.5' : input.version,
        compositionNoise:
          precise.value && mode.value === 'composition' ? input.compositionNoise : undefined,
        subjects: !local.value && subjects.value.length ? subjects.value : undefined,
        castSource: !local.value && subjects.value.length ? castSource.value : undefined,
        characterStrength: precise.value ? characterStrength.value : undefined,
        styleStrength: precise.value ? styleStrength.value : undefined,
        referenceResolution: local.value ? resolution.value : undefined,
        targetLayerId:
          inpaint.value && selected.value?.assetId !== input.sourceAssetId
            ? undefined
            : selected.value?.id,
        referenceIds: imagesMode.value ? localIds.value : (selected.value?.referenceIds ?? []),
        referenceCrops:
          precise.value && referenceCrops.value.length ? referenceCrops.value : undefined,
        sourceAssetId: inpaint.value ? input.sourceAssetId : undefined,
        compositionAssetId:
          precise.value && mode.value === 'composition' ? compositionId.value : undefined,
        guideGray: precise.value && inpaint.value && useGuide.value ? guideGray.value : undefined,
        rectangles: inpaint.value && !useSavedRegion.value ? [{ ...region }] : [],
        regionId: inpaint.value && useSavedRegion.value ? activeRegionId.value : undefined,
      }
      const snapshot = generationInputSchema.parse(JSON.parse(JSON.stringify(request)))
      const projectId = state.value.project.id
      let revision = state.value.project.revision
      for (let i = 0; i < batchSize.value && !stop.value; i++) {
        if (state.value?.project.id !== projectId || state.value.project.revision !== revision)
          break
        activeStep.value = i + 1
        const id = crypto.randomUUID()
        const seed = snapshot.seed === undefined ? undefined : (snapshot.seed + i) >>> 0
        const next = await window.chiyo.generate({ ...snapshot, seed }, revision, id)
        if (state.value?.project.id !== projectId || next.project.id !== projectId) break
        state.value = next
        const record = next.project.generations.find((g) => g.id === id)
        if (record?.status !== 'succeeded') {
          throw new Error(record?.message || '未收到完成回执')
        }
        completed++
        if (record.stopReason) break
        revision = next.project.revision
      }
    })
  } finally {
    feedback.value = '完成 ' + completed + ' / ' + batchSize.value + ' 张'
    if (completed) tab.value = 'history'
    activeStep.value = 0
  }
}
async function recover(id: string): Promise<void> {
  await run(async () => {
    state.value = await window.chiyo.recoverGeneration(id)
  })
}
</script>

<template>
  <section class="generation-panel">
    <div class="section-heading">
      <h2>{{ local ? '本地生图' : 'NovelAI 生图控制台' }}</h2>
      <button
        v-if="!imagesMode"
        class="icon-button"
        aria-label="检查 NovelPrompt 连接和余额"
        title="检查连接和余额"
        :disabled="checking"
        @click="check"
      >
        <RefreshCw :size="15" />
      </button>
    </div>
    <label
      >生图服务<select
        v-model="provider"
        :disabled="!!activeStep"
        aria-label="生图服务"
        @change="mode = 'generate'"
      >
        <option value="novelprompt">NovelAI · NovelPrompt</option>
        <option value="nai-precise">NovelAI V4.5 · 直连</option>
        <option value="comfy-qwen">本地 ComfyUI · Qwen Image 2.1</option>
      </select></label
    >
    <nav
      class="control-tabs"
      aria-label="生图控制台"
    >
      <button
        v-for="item in controlTabs"
        :key="item.id"
        :aria-pressed="tab === item.id"
        @click="tab = item.id"
      >
        {{ item.name }}
      </button>
    </nav>
    <fieldset
      class="control-body"
      :disabled="!!activeStep"
    >
      <div v-show="tab === 'create'">
        <details
          v-if="precise"
          :open="!tokenReady"
        >
          <summary>会话凭证 · {{ tokenReady ? '已就绪' : '待设置' }}</summary>
          <label
            >NovelAI 会话密钥<input
              v-model="tokenDraft"
              type="password"
              autocomplete="off"
              :placeholder="tokenReady ? '已就绪，可更换' : '输入 Token'"
          /></label>
          <button
            :disabled="!tokenDraft.trim() && !tokenReady"
            @click="setToken"
          >
            {{ tokenDraft.trim() || !tokenReady ? '使用此密钥' : '清除会话密钥' }}
          </button>
        </details>
        <p
          v-if="!imagesMode"
          class="muted provider-caption"
        >
          使用当前 NovelPrompt 开发实例的配置与额度。
        </p>
        <details v-if="status && !imagesMode">
          <summary>连接与余额</summary>
          <pre class="provider-status">{{ status }}</pre>
        </details>
        <div
          v-if="!local"
          class="button-row"
        >
          <button
            :class="{ active: mode === 'generate' }"
            @click="mode = 'generate'"
          >
            文生图</button
          ><button
            :class="{ active: inpaint }"
            @click="mode = 'inpaint'"
          >
            局部重绘
          </button>
          <button
            v-if="precise"
            :class="{ active: mode === 'composition' }"
            @click="mode = 'composition'"
          >
            按构图生图
          </button>
        </div>
        <label
          >提示词<textarea
            v-model="input.prompt"
            rows="5"
          /></label
        ><button
          v-if="selected?.prompt"
          class="full-width"
          @click="useDescription"
        >
          使用所选对象的画面描述
        </button>
        <label
          >负面提示词<textarea
            v-model="input.negative"
            rows="2"
          />
        </label>
        <SubjectPrompts
          v-if="!local"
          v-model="subjects"
          v-model:origin="castSource"
        />
        <details
          v-if="imagesMode"
          :open="local || localIds.length > 0"
        >
          <summary>{{ local ? '参考图' : '精准参考（可选）' }} · {{ localIds.length }} 张</summary>
          <label
            >第一张参考图<select v-model="firstReference">
              <option value="">选择主参考</option>
              <option
                v-for="asset in library"
                :key="asset.id"
                :value="asset.id"
              >
                {{ asset.name }} · v{{ asset.version }}
              </option>
            </select></label
          >
          <ReferenceViewPicker
            v-if="precise && firstAsset"
            :key="firstAsset.id"
            v-model="firstView"
            :asset="firstAsset"
            label="主参考"
          />
          <label
            >第二张参考图<select
              v-model="secondReference"
              :disabled="!firstReference"
            >
              <option value="">无</option>
              <option
                v-for="asset in library"
                :key="asset.id"
                :value="asset.id"
                :disabled="asset.id === firstReference"
              >
                {{ asset.name }} · v{{ asset.version }}
              </option>
            </select></label
          >
          <ReferenceViewPicker
            v-if="precise && secondAsset"
            :key="'style-' + secondAsset.id"
            v-model="secondView"
            :asset="secondAsset"
            label="画风参考"
          />
          <label v-if="local"
            >参考分辨率<select v-model.number="resolution">
              <option
                v-for="size in [384, 512, 640, 768, 1024]"
                :key="size"
                :value="size"
              >
                {{ size }} px
              </option>
            </select></label
          >
          <p
            v-if="local"
            class="muted"
          >
            图片送至本机 127.0.0.1:8188。画幅跟随第一张，可在提示词中用
            &lt;image1&gt;、&lt;image2&gt; 指定各图用途。
          </p>
          <template v-if="precise && localIds.length">
            <div class="field-grid">
              <label
                >人物强度<input
                  v-model.number="characterStrength"
                  type="number"
                  min=".01"
                  max="1"
                  step=".05" /></label
              ><label
                >画风强度<input
                  v-model.number="styleStrength"
                  type="number"
                  min=".01"
                  max="1"
                  step=".05"
              /></label>
            </div>
            <p class="muted">第二张图按画风参考发送。使用精准参考可能额外消耗 Anlas。</p></template
          >
        </details>
        <template v-if="precise && mode === 'composition'">
          <label
            >构图取景内容<select v-model="compositionView">
              <option value="visible">画布上的可见画面</option>
              <option value="draft">仅可见草稿层</option>
            </select></label
          >
          <button
            :disabled="state?.busy"
            @click="captureComposition"
          >
            {{ targetPanel ? '截取当前格为构图稿' : '截取当前页为构图稿' }}
          </button>
          <label
            >构图底稿<select
              :value="compositionId"
              @change="useComposition(($event.target as HTMLSelectElement).value)"
            >
              <option value="">选择工程素材</option>
              <option
                v-for="asset in state?.project.assets"
                :key="asset.id"
                :value="asset.id"
              >
                {{ asset.name }} · v{{ asset.version }}
              </option>
            </select></label
          >
          <img
            v-if="composition"
            :src="assetUrl(composition.id)"
            class="composition-preview"
            alt="将发送的构图底稿"
          />
          <label
            >重画幅度 · {{ input.strength
            }}<input
              v-model.number="input.strength"
              type="range"
              min=".01"
              max="1"
              step=".01"
          /></label>
          <label
            >构图噪声 · {{ input.compositionNoise ?? 0
            }}<input
              v-model.number="input.compositionNoise"
              aria-label="构图噪声"
              type="range"
              min="0"
              max="0.99"
              step="0.01"
          /></label>
          <p class="muted">数值越高，动作和构图的变化越大。宽高比不同时，底稿等比缩放并补白。</p>
        </template>
        <label v-if="inpaint"
          >原图<select v-model="input.sourceAssetId">
            <option :value="undefined">选择重绘底稿</option>
            <option
              v-for="asset in generatedAssets"
              :key="asset.id"
              :value="asset.id"
            >
              {{ asset.name }} · v{{ asset.version }}
            </option>
          </select></label
        >
        <template v-if="inpaint">
          <label v-if="activeRegion"
            ><input
              v-model="useSavedRegion"
              type="checkbox"
            />使用画稿选区：{{ activeRegion.name }}</label
          >
          <p
            v-if="useSavedRegion && (!activeRegion || selected?.assetId !== input.sourceAssetId)"
            role="alert"
          >
            请选择原画稿上的有效选区。
          </p>
          <svg
            v-if="
              sourceAsset &&
              ((useSavedRegion && activeRegion && selected) ||
                (!useSavedRegion && precise && useGuide))
            "
            :viewBox="`0 0 ${sourceAsset.width} ${sourceAsset.height}`"
            class="region-mask-preview"
          >
            <image
              :href="assetUrl(sourceAsset.id)"
              :width="sourceAsset.width"
              :height="sourceAsset.height"
            />
            <RegionOverlay
              v-if="useSavedRegion && activeRegion && selected && !guideMaskUrl"
              :layer="{
                ...selected,
                sourceCrop: undefined,
                x: 0,
                y: 0,
                rotation: 0,
                width: sourceAsset.width,
                height: sourceAsset.height,
              }"
              :points="activeRegion.points"
              :holes="activeRegion.holes"
              :inverted="activeRegion.inverted"
              :zoom="0.4"
            />
            <template v-if="guideMaskUrl">
              <defs>
                <mask
                  id="infill-guide-preview"
                  maskUnits="userSpaceOnUse"
                  x="0"
                  y="0"
                  :width="sourceAsset.width"
                  :height="sourceAsset.height"
                >
                  <image
                    :href="guideMaskUrl"
                    :width="sourceAsset.width"
                    :height="sourceAsset.height"
                  />
                </mask>
              </defs>
              <rect
                :width="sourceAsset.width"
                :height="sourceAsset.height"
                :fill="`rgb(${guideGray},${guideGray},${guideGray})`"
                mask="url(#infill-guide-preview)"
              />
            </template>
            <rect
              v-if="!useSavedRegion && useGuide"
              v-bind="region"
              :fill="`rgb(${guideGray},${guideGray},${guideGray})`"
            />
          </svg>
          <p
            v-if="useSavedRegion"
            class="muted"
          >
            {{
              activeRegion?.inverted ? '修改轮廓外的区域' : '修改粉色轮廓内的区域，挖空部分保留'
            }}。发送实际 PNG 蒙版，结果先进入候选。
          </p>
        </template>
        <template v-if="inpaint && !useSavedRegion"
          ><p class="muted">重绘选区 · 原图像素坐标</p>
          <div class="field-grid">
            <label
              >X<input
                v-model.number="region.x"
                type="number"
                min="0" /></label
            ><label
              >Y<input
                v-model.number="region.y"
                type="number"
                min="0" /></label
            ><label
              >宽<input
                v-model.number="region.width"
                type="number"
                min="1" /></label
            ><label
              >高<input
                v-model.number="region.height"
                type="number"
                min="1"
            /></label>
          </div>
        </template>
        <label v-if="inpaint"
          >重绘强度<input
            v-model.number="input.strength"
            type="number"
            min=".01"
            max="1"
            step=".05"
        /></label>
        <label v-if="precise && inpaint"
          ><input
            v-model="useGuide"
            type="checkbox"
          />用灰阶草图指示新增物件的位置</label
        >
        <label v-if="precise && inpaint && useGuide"
          >选区底色 · {{ guideGray }} / 255<input
            v-model.number="guideGray"
            type="range"
            min="0"
            max="255"
        /></label>
        <p
          v-if="referenceCount && !imagesMode"
          class="reference-warning"
        >
          已绑定
          {{ referenceCount }}
          份参考。当前宿主接口只接收提示词，不传参考图片；绑定本身不能保证角色一致。
        </p>
        <label
          v-if="referenceCount && !imagesMode"
          class="checkbox-label"
          ><input
            v-model="input.acknowledgeTextOnly"
            type="checkbox"
          />本次仅传提示词，参考供 Agent 看图编排</label
        >
        <details v-if="!local">
          <summary>核对正负提示词</summary>
          <pre class="provider-status">{{ preview.base }}</pre>
          <pre
            v-if="preview.negative"
            class="provider-status"
            >{{ preview.negative }}</pre>
        </details>
      </div>
      <div v-show="tab === 'parameters'">
        <NaiParameters
          v-if="!local"
          :input="input"
          :direct="precise"
          :inpaint="inpaint"
          :source-size="
            sourceAsset ? sourceAsset.width + ' × ' + sourceAsset.height + ' px' : undefined
          "
          :count="count"
          @patch="Object.assign(input, $event)"
          @count="count = $event"
        />
        <label v-else
          >步数<input
            v-model.number="input.steps"
            type="number"
            min="1"
            max="28"
        /></label>
      </div>
    </fieldset>
    <section v-if="tab === 'history'">
      <p v-if="!history.length">本工程还没有生成记录。</p>
      <p
        v-if="feedback"
        role="status"
      >
        {{ feedback }}
      </p>
      <div
        v-for="record in history"
        :key="record.id"
        class="generation-result"
      >
        <img
          v-if="record.resultAssetId"
          :src="assetUrl(record.resultAssetId)"
          alt="生成候选画稿"
        />
        <p>{{ record.message }}</p>
        <p v-if="record.stopReason">{{ record.stopReason }}</p>
        <p
          v-if="record.input.castSource"
          class="muted"
        >
          角色承接自 {{ record.input.castSource.label }}
        </p>
        <template v-if="record.input.provider !== 'comfy-qwen'">
          <p>
            {{ record.input.steps }} 步 ·
            {{ samplerNames[samplers.indexOf(naiSampling(record.input).sampler)] }} · 种子
            {{ record.input.seed ?? '未记录' }}
          </p>
          <button
            v-if="!local"
            :disabled="!!activeStep"
            @click="reuseSampling(record.input)"
          >
            沿用采样参数
          </button></template
        >
        <small class="operation-id">{{ record.id }}</small
        ><button
          v-if="record.resultAssetId"
          class="full-width"
          @click="
            candidateReview = {
              assetId: record.resultAssetId,
              targetLayerId: record.input.targetLayerId,
              sourceAssetId: record.input.sourceAssetId,
            }
          "
        >
          <ImagePlus :size="14" />比较与采用</button
        ><button
          v-if="record.status === 'unknown'"
          class="full-width"
          @click="recover(record.id)"
        >
          查询原操作，不重试
        </button>
        <details v-if="record.receipt">
          <summary>执行回执</summary>
          <pre class="provider-status">{{ record.receipt }}</pre>
        </details>
      </div>
    </section>
    <footer
      v-if="tab !== 'history' || activeStep"
      class="control-submit"
    >
      <p v-if="!local">
        {{ inpaint ? '局部重绘' : mode === 'composition' ? '构图生图' : '文生图' }} ·
        {{ input.steps }} 步 · {{ input.seed === undefined ? '随机种子' : '种子 ' + input.seed }}
      </p>
      <button
        class="primary full-width"
        :disabled="
          !!activeStep ||
          state?.busy ||
          (inpaint && !input.sourceAssetId) ||
          (mode === 'composition' && !composition) ||
          (inpaint &&
            useSavedRegion &&
            (!activeRegion || selected?.assetId !== input.sourceAssetId)) ||
          !input.prompt.trim() ||
          (!local && subjects.some((subject) => !subject.prompt.trim())) ||
          (imagesMode
            ? !localReady || (precise && !tokenReady)
            : referenceCount > 0 && !input.acknowledgeTextOnly)
        "
        @click="generate"
      >
        <WandSparkles :size="15" />{{
          state?.busy ? '正在执行…' : '生成 ' + (local ? 1 : count) + ' 张'
        }}
      </button>
      <p
        v-if="!imagesMode"
        class="muted provider-caption"
      >
        可能消耗 Anlas，以当前宿主权限和实际余额为准。
      </p>
      <button
        v-if="activeStep && activeStep < batchSize"
        :disabled="stop"
        @click="stop = true"
      >
        {{ stop ? '将在本张后停止' : '停止后续生成' }}
      </button>
      <small role="status">{{
        activeStep ? '正在提交第 ' + activeStep + ' / ' + batchSize + ' 张' : feedback
      }}</small>
    </footer>
  </section>
</template>

<style scoped lang="less">
.composition-preview,
.region-mask-preview {
  width: 100%;
  max-height: 230px;
  background: #191a1e;
  margin: 8px 0;
}

.composition-preview {
  object-fit: contain;
}

.control-body {
  padding: 0;
  margin: 0;
  border: 0;
  min-width: 0;
}

.control-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 4px;
  margin: 10px 0;
}

.control-tabs button[aria-pressed='true'] {
  color: var(--accent);
  border-color: var(--accent);
}

.control-submit {
  position: sticky;
  bottom: 0;
  padding: 8px 0;
  background: var(--panel, #24242a);
  z-index: 1;
}

.control-submit p {
  margin: 0 0 5px;
  font-size: 11px;
}

.generation-panel details {
  margin: 8px 0;
}

.generation-panel summary {
  cursor: pointer;
}
</style>
