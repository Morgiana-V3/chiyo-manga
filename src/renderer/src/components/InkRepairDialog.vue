<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref, useId } from 'vue'
import { LoaderCircle, WandSparkles, X } from 'lucide-vue-next'
import type { AiSettingsPublic, Asset, Layer } from '../../../shared/model'
import type { Region } from '../../../shared/regions'
import { repairCrop, repairProviders, type RepairProvider } from '../../../shared/ink-repair'
import { useAnimatedDialog } from '../backdrop-close'
import { regionShape } from '../board/art-region'
import { aiSettingsOpen, aiSettingsTab, assetUrl, notifyUndo, state } from '../editor'
import AppSelect from './AppSelect.vue'

const props = defineProps<{ pageId: string; layer: Layer; asset: Asset; region: Region }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const { asset, region, pageId, layer } = props
const session = state.value?.documentSession ?? 0
const { rect, side, padX, padY } = repairCrop(asset, region)
const square = [rect.left - padX, rect.top - padY, side, side]
const all = [0, 0, asset.width, asset.height]
const cropId = 'repair-' + useId().replaceAll(':', '')
const shape = regionShape(region.points, region.holes)
  .flatMap((poly) =>
    poly.map(
      (ring) => 'M' + ring.map(([x, y]) => [x * asset.width, y * asset.height]).join('L') + 'Z',
    ),
  )
  .join(' ')
const settings = ref<AiSettingsPublic>()
const provider = ref<RepairProvider>('banana')
const options = (Object.keys(repairProviders) as RepairProvider[]).map((value) => ({
  value,
  label: repairProviders[value],
}))
const ready = computed(() => ({
  banana: settings.value?.hasBananaApiKey,
  gpt: settings.value?.hasGptImageApiKey,
  nai: settings.value?.hasNaiToken,
}))
const destination = computed(() => {
  if (provider.value === 'banana') return 'go.penguin.ooo'
  if (provider.value === 'nai') return 'image.novelai.net'
  try {
    return new URL(settings.value?.gptImageBaseUrl ?? '').host
  } catch {
    return 'GPT 生图服务'
  }
})
const reference = ref('')
const references = computed(() => [
  { value: '', label: '仅用选区附近的画稿' },
  ...(state.value?.project.assets ?? [])
    .filter((a) => a.id !== asset.id)
    .sort(
      (a, b) =>
        Number(region.referenceIds.includes(b.id)) - Number(region.referenceIds.includes(a.id)),
    )
    .map((a) => ({
      value: a.id,
      label: (region.referenceIds.includes(a.id) ? '已绑定 · ' : '') + a.name + ' · v' + a.version,
    })),
])
const instruction = ref(region.notes.slice(0, 1500))
const running = ref(false)
const saving = ref(false)
const preview = ref('')
const original = ref(false)
const whole = ref(false)
const error = ref('')
let jobId = ''
let disposed = false
const busy = computed(() => running.value || saving.value)
const locked = computed(() => busy.value || !!preview.value)
const view = computed(() => (whole.value ? all : square).join(' '))
const status = computed(() => {
  if (running.value) return '正在生成，取消后服务商仍可能计费。'
  if (preview.value) return '只贴回选区内的内容，原稿保留在下层。'
  return '生成会使用所选服务的额度。'
})
function message(e: unknown) {
  return (e instanceof Error ? e.message : '修稿失败，请重试。').replace(
    /^Error invoking remote method '[^']+': (Error: )?/,
    '',
  )
}
function openSettings() {
  close(() => {
    emit('close')
    aiSettingsTab.value = provider.value
    aiSettingsOpen.value = true
  })
}
async function discard() {
  const id = jobId
  jobId = ''
  preview.value = ''
  original.value = false
  error.value = ''
  if (id) await window.chiyo.repairCancel(id).catch(() => {})
  running.value = false
}
async function generate() {
  if (locked.value || !instruction.value.trim() || !ready.value[provider.value]) return
  running.value = true
  error.value = ''
  const id = crypto.randomUUID()
  jobId = id
  try {
    const result = await window.chiyo.repairPreview({
      session,
      jobId: id,
      pageId,
      layerId: layer.id,
      assetId: asset.id,
      regionId: region.id,
      instruction: instruction.value.trim(),
      provider: provider.value,
      referenceId: reference.value || undefined,
    })
    if (!disposed && jobId === id) {
      preview.value = result
      whole.value = false
      original.value = false
    }
  } catch (e) {
    if (jobId === id) {
      error.value = message(e)
      jobId = ''
    }
  } finally {
    if (jobId === id || !jobId) running.value = false
  }
}
async function apply() {
  if (busy.value || !preview.value || !jobId) return
  saving.value = true
  try {
    const host = await window.chiyo.repairApply(jobId)
    jobId = ''
    if (
      (state.value?.documentSession ?? 0) === session &&
      host.project.id === state.value?.project.id
    ) {
      if (host.project.revision >= state.value.project.revision) state.value = host
      notifyUndo('已贴回选区，原稿已保留')
    }
    close()
  } catch (e) {
    error.value = message(e)
  } finally {
    saving.value = false
  }
}
function dismiss() {
  if (saving.value) return
  if (running.value) {
    void discard()
    return
  }
  close()
}
onMounted(async () => {
  dialog.value?.showModal()
  try {
    settings.value = await window.chiyo.aiSettingsGet()
    provider.value = options.find((o) => ready.value[o.value])?.value ?? 'banana'
  } catch (e) {
    error.value = message(e)
  }
})
onBeforeUnmount(() => {
  disposed = true
  if (!saving.value && jobId) void discard()
})
</script>

<template>
  <dialog
    ref="dialog"
    class="paper-dialog ink-dialog"
    aria-label="AI 修稿"
    tabindex="-1"
    @keydown.stop
    @cancel.prevent="dismiss"
  >
    <header>
      <WandSparkles :size="18" />
      <h2>AI 修稿</h2>
      <span>{{ region.name }}</span>
      <button
        type="button"
        aria-label="关闭修稿"
        class="icon-button"
        :disabled="saving"
        @click="!saving && close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section>
        <svg
          role="img"
          :aria-label="preview && !original ? '贴回效果' : '修稿取景'"
          :viewBox="view"
        >
          <defs>
            <clipPath :id="cropId">
              <path
                :d="shape"
                clip-rule="evenodd"
              />
            </clipPath>
          </defs>
          <rect
            :x="square[0]"
            :y="square[1]"
            :width="side"
            :height="side"
            fill="white"
          />
          <svg
            :x="whole ? 0 : rect.left"
            :y="whole ? 0 : rect.top"
            :width="whole ? asset.width : rect.width"
            :height="whole ? asset.height : rect.height"
            :viewBox="
              whole ? all.join(' ') : [rect.left, rect.top, rect.width, rect.height].join(' ')
            "
            overflow="hidden"
          >
            <image
              :href="assetUrl(asset.id)"
              :width="asset.width"
              :height="asset.height"
              :class="{ mono: layer.grayscale }"
            />
            <image
              v-if="preview && !original"
              :href="preview"
              :x="square[0]"
              :y="square[1]"
              :width="side"
              :height="side"
              :clip-path="'url(#' + cropId + ')'"
            />
            <g v-if="!preview">
              <path
                :d="shape"
                fill="none"
                stroke="#fff"
                stroke-width="3"
                vector-effect="non-scaling-stroke"
              />
              <path
                :d="shape"
                fill="none"
                stroke="#181818"
                stroke-width="1.5"
                stroke-dasharray="4 3"
                vector-effect="non-scaling-stroke"
              />
            </g>
          </svg>
        </svg>
        <div class="view-modes">
          <div
            class="segmented"
            role="group"
            aria-label="取景范围"
          >
            <button
              :aria-pressed="!whole"
              @click="whole = false"
            >
              局部
            </button>
            <button
              :aria-pressed="whole"
              @click="whole = true"
            >
              全图
            </button>
          </div>
          <div
            v-if="preview"
            class="segmented"
            role="group"
            aria-label="修稿对比"
          >
            <button
              :aria-pressed="original"
              @click="original = true"
            >
              原稿
            </button>
            <button
              :aria-pressed="!original"
              @click="original = false"
            >
              贴回效果
            </button>
          </div>
        </div>
      </section>
      <aside>
        <label
          >修稿模型<AppSelect
            v-model="provider"
            :options="options"
            aria-label="修稿模型"
            :disabled="locked || !settings"
        /></label>
        <button
          v-if="settings && !ready[provider]"
          @click="openSettings"
        >
          配置 {{ repairProviders[provider] }} 密钥
        </button>
        <label v-if="references.length > 1"
          >参考图
          <AppSelect
            v-model="reference"
            aria-label="修稿参考图"
            :options="references"
            :disabled="locked"
          />
        </label>
        <img
          v-if="reference"
          :src="assetUrl(reference)"
          alt="所选参考图"
        />
        <label
          >修改要求<textarea
            v-model="instruction"
            :disabled="locked"
            maxlength="1500"
            rows="5"
            placeholder="例如，去掉猫爪旁的小字，接上门板网点。"
            @keydown.ctrl.enter.prevent="generate"
          />
        </label>
        <p v-if="provider === 'nai'">
          用英文描述改完的样子。V5 以 0.36 强度重绘局部，参考图用于人物和服装。
        </p>
        <p>
          将选区周围 {{ rect.width }} × {{ rect.height }} 像素的画稿、修改要求{{
            reference ? '及参考图' : ''
          }}发送至 {{ destination }}。
        </p>
        <p
          v-if="error"
          role="alert"
        >
          {{ error }}
        </p>
      </aside>
    </div>
    <footer>
      <span role="status">{{ status }}</span>
      <button
        v-if="running"
        @click="discard"
      >
        停止生成
      </button>
      <button
        v-else-if="preview"
        :disabled="saving"
        @click="discard"
      >
        调整要求
      </button>
      <button
        v-else
        @click="close()"
      >
        取消
      </button>
      <button
        v-if="preview"
        class="primary"
        :disabled="saving || state?.busy"
        @click="apply"
      >
        仅贴回选区
      </button>
      <button
        v-else
        class="primary"
        :disabled="locked || !ready[provider] || !instruction.trim() || state?.busy"
        @click="generate"
      >
        <LoaderCircle
          v-if="running"
          class="spinning"
          :size="15"
        />
        {{ running ? '生成中' : '生成预览' }}
      </button>
    </footer>
  </dialog>
</template>

<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.ink-dialog {
  width: min(890px, 94vw);
  height: min(620px, 90vh);
}

section svg {
  min-width: 0;
  width: 100%;
  height: 100%;
}

.mono {
  filter: grayscale(1);
}

.view-modes {
  display: flex;
  justify-content: center;
  gap: 10px;
  flex-wrap: wrap;
}

aside {
  display: flex;
  flex-direction: column;
  gap: 14px;
  overflow: auto;
}

aside label {
  display: grid;
  gap: 6px;
  margin: 0;
}

aside img {
  width: 100%;
  height: 74px;
  object-fit: contain;
}

aside p {
  overflow-wrap: anywhere;
}

aside [role='alert'] {
  color: var(--danger);
}

@media (width <= 680px) {
  .order-body {
    grid-template-columns: 1fr;
    grid-template-rows: minmax(165px, 1fr) minmax(140px, 1fr);
  }

  aside {
    border-left: 0;
    border-top: 1px solid var(--line);
  }
}
</style>
