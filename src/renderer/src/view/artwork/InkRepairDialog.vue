<template>
  <dialog
    ref="dialog"
    class="view--ink-repair-dialog paper-dialog ink-dialog dialog-panel"
    aria-label="AI 修稿"
    tabindex="-1"
    @keydown.stop
    @cancel.prevent="dismiss"
  >
    <header class="section-heading-row">
      <WandSparkles :size="18" />
      <h2 class="section-title">AI 修稿</h2>
      <span class="item-text">{{ region.name }}</span>
      <button
        type="button"
        aria-label="关闭修稿"
        class="icon-button control-btn"
        :disabled="isSaving"
        @click="dismiss"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section class="content-section">
        <svg
          class="vector-img"
          role="img"
          :aria-label="preview && !isOriginal ? '贴回效果' : '修稿取景'"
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
            class="vector-img"
            :x="isWhole ? 0 : rect.left"
            :y="isWhole ? 0 : rect.top"
            :width="isWhole ? asset.width : rect.width"
            :height="isWhole ? asset.height : rect.height"
            :viewBox="
              isWhole ? all.join(' ') : [rect.left, rect.top, rect.width, rect.height].join(' ')
            "
            overflow="hidden"
          >
            <image
              :href="assetUrl(asset.id)"
              :width="asset.width"
              :height="asset.height"
              class="original-img"
              :class="{ 'is-mono': layer.grayscale }"
            />
            <image
              v-if="preview && !isOriginal"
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
              class="control-btn"
              :aria-pressed="!isWhole"
              @click="isWhole = false"
            >
              局部
            </button>
            <button
              class="control-btn"
              :aria-pressed="isWhole"
              @click="isWhole = true"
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
              class="control-btn"
              :aria-pressed="isOriginal"
              @click="isOriginal = true"
            >
              原稿
            </button>
            <button
              class="control-btn"
              :aria-pressed="!isOriginal"
              @click="isOriginal = false"
            >
              贴回效果
            </button>
          </div>
        </div>
      </section>
      <aside class="side-content">
        <label class="field-label"
          >修稿模型<Dropdown
            v-model="provider"
            :options="options"
            aria-label="修稿模型"
            :disabled="isLocked || !settings"
        /></label>
        <button
          v-if="settings && !ready[provider]"
          class="control-btn"
          :disabled="isLocked"
          @click="openSettings"
        >
          配置 {{ repairProviders[provider] }} 密钥
        </button>
        <label
          v-if="references.length > 1"
          class="field-label"
          >参考图
          <Dropdown
            v-model="reference"
            aria-label="修稿参考图"
            :options="references"
            :disabled="isLocked"
          />
        </label>
        <img
          v-if="reference"
          class="media-img"
          :width="thumbnailSize(reference)?.width"
          :height="thumbnailSize(reference)?.height"
          :src="assetUrl(reference)"
          alt="所选参考图"
        />
        <label class="field-label"
          >修改要求<textarea
            v-model="instruction"
            class="memo-input"
            :disabled="isLocked"
            maxlength="1500"
            rows="5"
            placeholder="例如，去掉猫爪旁的小字，接上门板网点。"
            @keydown.ctrl.enter.prevent="submitShortcut($event, generate)"
          />
        </label>
        <p
          v-if="provider === 'nai'"
          class="desc-text"
        >
          用英文描述改完的样子。V5 以 0.36 强度重绘局部，参考图用于人物和服装。
        </p>
        <p class="desc-text">
          将选区周围 {{ rect.width }} × {{ rect.height }} 像素的画稿、修改要求{{
            reference ? '及参考图' : ''
          }}发送至 {{ destination }}。
        </p>
        <p
          v-if="error"
          class="desc-text"
          role="alert"
        >
          {{ error }}
        </p>
      </aside>
    </div>
    <footer class="section-footer">
      <span
        class="item-text"
        role="status"
        >{{ status }}</span
      >
      <button
        v-if="isRunning"
        class="control-btn"
        @click="discard"
      >
        停止生成
      </button>
      <button
        v-else-if="preview"
        class="control-btn"
        :disabled="isSaving"
        @click="discard"
      >
        调整要求
      </button>
      <button
        v-else
        class="control-btn"
        @click="close()"
      >
        取消
      </button>
      <button
        v-if="preview"
        class="primary control-btn"
        :disabled="isSaving || state?.busy"
        @click="apply"
      >
        仅贴回选区
      </button>
      <button
        v-else
        class="primary control-btn"
        :disabled="isLocked || !ready[provider] || !instruction.trim() || state?.busy"
        data-tooltip="发送修改要求并生成预览"
        data-shortcut="Ctrl+Enter"
        aria-keyshortcuts="Control+Enter"
        @click="generate"
      >
        <LoaderCircle
          v-if="isRunning"
          class="spinning"
          :size="15"
        />
        {{ isRunning ? '生成中' : '生成预览' }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 提交局部修补预览，核对原稿版本与返回选区后由作者确认回贴。 */
import { computed, onMounted, onBeforeUnmount, ref, useId, watch } from 'vue'
import { LoaderCircle, WandSparkles, X } from 'lucide-vue-next'

import { outcome } from '@/shared/outcome'
import {
  thumbnailSize,
  editorFeedback,
  editorSession,
  editorDialog,
  isAiSettingsOpen,
  assetUrl,
  state,
  confirmation,
} from '@/renderer/src/service/editor'
import type { AiSettingsPublic, Asset, Layer } from '@/shared/model'
import type { Region } from '@/shared/artwork/regions'
import { repairCrop, repairProviders, type RepairProvider } from '@/shared/artwork/ink-repair'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { regionShape } from '@/renderer/src/service/artwork'
import { submitShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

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
const shape = regionShape({ points: region.points, holes: region.holes })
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
const isRunning = ref(false)
const isSaving = ref(false)
const preview = ref('')
const isOriginal = ref(false)
const isWhole = ref(false)
const error = ref('')
const edits = useDialogDraft('修稿要求', () => [instruction.value, reference.value], close)
let jobId = ''
let isDisposed = false
const isBusy = computed(() => isRunning.value || isSaving.value)
const isLocked = computed(() => isBusy.value || !!preview.value)
const view = computed(() => (isWhole.value ? all : square).join(' '))
const status = computed(() => {
  if (isRunning.value) return '正在生成，取消后服务商仍可能计费。'
  if (preview.value) return '只贴回选区内的内容，原稿保留在下层。'
  return '生成会使用所选服务的额度。'
})
const message = (e: unknown) => {
  return outcome.fromIssue(e, '修稿失败，请重试。').message
}
const openSettings = () => {
  editorDialog.openSettings(provider.value)
}
const discard = async () => {
  const id = jobId
  jobId = ''
  preview.value = ''
  isOriginal.value = false
  error.value = ''
  if (id) {
    await window.chiyo.repairCancel(id).catch(() => {
      if (!isDisposed) {
        error.value = '未能确认任务已取消，请先核对服务商记录。'
      }
    })
  }
  isRunning.value = false
}
const generate = async () => {
  if (
    isLocked.value ||
    state.value?.busy ||
    !instruction.value.trim() ||
    !ready.value[provider.value]
  )
    return
  isRunning.value = true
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
    if (!isDisposed && jobId === id) {
      preview.value = result
      isWhole.value = false
      isOriginal.value = false
    }
  } catch (e) {
    if (jobId === id) {
      error.value = message(e)
      jobId = ''
    }
  } finally {
    if (jobId === id || !jobId) {
      isRunning.value = false
    }
  }
}
const apply = async () => {
  if (isBusy.value || !preview.value || !jobId) return
  isSaving.value = true
  try {
    const host = await window.chiyo.repairApply(jobId)
    jobId = ''
    if (
      (state.value?.documentSession ?? 0) === session &&
      host.project.id === state.value?.project.id
    ) {
      if (host.project.revision >= state.value.project.revision) {
        editorSession.applyReply(host)
      }
      editorFeedback.notifyUndo('已贴回选区，原稿已保留')
    }
    close()
  } catch (e) {
    error.value = message(e)
  } finally {
    isSaving.value = false
  }
}
const dismiss = () => {
  if (isSaving.value || confirmation.value) return
  if (isRunning.value || preview.value) {
    const id = jobId
    const isPreviouslyRunning = isRunning.value
    editorFeedback.requestConfirmation({
      title: isPreviouslyRunning ? '停止本次修稿？' : '放弃修稿预览？',
      message: isPreviouslyRunning
        ? '已发送的请求仍可能计费。停止后会保留修改要求。'
        : '关闭后将丢弃尚未贴回的预览和本次输入的要求。原稿保持不变。',
      action: isPreviouslyRunning ? '停止生成' : '放弃预览',
      confirm: () => {
        if (jobId !== id) return
        if (!isPreviouslyRunning) {
          close()
        } else if (isRunning.value) {
          void discard()
        }
      },
    })
    return
  }
  edits.dismiss()
}
const readSettings = async ({ isInitial = false }: { isInitial?: boolean } = {}) => {
  try {
    settings.value = await window.chiyo.aiSettingsGet()
    if (isInitial) {
      provider.value = options.find((o) => ready.value[o.value])?.value ?? 'banana'
    }
    error.value = ''
  } catch (e) {
    error.value = message(e)
  }
}
watch(isAiSettingsOpen, (open) => {
  if (!open && !isDisposed) {
    void readSettings()
  }
})
onMounted(() => {
  dialog.value?.showModal()
  void readSettings({ isInitial: true })
})
onBeforeUnmount(() => {
  isDisposed = true
  if (!isSaving.value && jobId) {
    void discard()
  }
})
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--ink-repair-dialog) {
  &.ink-dialog {
    width: min(890px, 94vw);
    height: min(620px, 90vh);
  }

  .content-section :where(.vector-img, .lucide) {
    width: 100%;
    min-width: 0;
    height: 100%;
  }

  :where(.original-img).is-mono {
    filter: grayscale(1);
  }

  .view-modes {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 10px;
  }

  .side-content {
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow: auto;
  }

  .side-content .field-label {
    display: grid;
    gap: 6px;
    margin: 0;
  }

  .side-content .media-img {
    width: 100%;
    height: 74px;
    object-fit: contain;
  }

  .side-content .desc-text {
    overflow-wrap: anywhere;
  }

  .side-content [role='alert'] {
    color: var(--danger);
  }

  @media (width <= 680px) {
    .order-body {
      grid-template-columns: 1fr;
      grid-template-rows: minmax(165px, 1fr) minmax(140px, 1fr);
    }

    .side-content {
      border-top: 1px solid var(--line);
      border-left: 0;
    }
  }
}
</style>
