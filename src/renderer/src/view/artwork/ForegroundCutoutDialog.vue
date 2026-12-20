<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="view--foreground-cutout-dialog paper-dialog cutout-dialog dialog-panel"
      aria-label="自动去白底"
      tabindex="-1"
      @keydown.stop
      @cancel.prevent="requestCancel"
    >
      <header class="section-heading-row">
        <ScanLine :size="18" />
        <h2 class="section-title">自动去白底</h2>
        <span class="item-text">{{ source.name }}</span>
        <button
          type="button"
          class="icon-button control-btn"
          aria-label="关闭去白底"
          :disabled="isSaving"
          @click="close()"
        >
          <X :size="17" />
        </button>
      </header>
      <section class="content-section">
        <div class="cutout-stage">
          <img
            class="media-img"
            :width="source.width"
            :height="source.height"
            :src="isSourceVisible ? assetUrl(source.id) : preview"
            :alt="isSourceVisible ? '原稿' : '透明前景预览'"
            draggable="false"
          />
        </div>
        <div
          v-if="preview"
          class="segmented"
          role="group"
          aria-label="前景对照"
        >
          <button
            class="control-btn"
            :aria-pressed="isSourceVisible"
            @click="isOriginal = true"
          >
            原稿
          </button>
          <button
            class="control-btn"
            :aria-pressed="!isSourceVisible"
            @click="isOriginal = false"
          >
            透明前景
          </button>
        </div>
        <p
          v-if="isStale"
          class="desc-text"
          role="alert"
        >
          工程已变化，请重新打开自动去白底。
        </p>
        <p
          v-else-if="failure"
          class="desc-text"
          role="alert"
        >
          {{ failure }}
          <button
            v-if="!preview"
            class="control-btn"
            :disabled="isBusy"
            @click="render"
          >
            重试
          </button>
        </p>
        <p
          v-else-if="isPending"
          class="desc-text"
          role="status"
        >
          正在分离白底…
        </p>
        <p
          v-else
          class="desc-text"
        >
          只在本机移除与图边相连的白底。{{
            partial ? '仅用于圈选的出格部分。' : '透明前景将放在新图层，原稿保留。'
          }}
        </p>
      </section>
      <footer class="section-footer">
        <button
          v-if="canRepair"
          type="button"
          class="repair control-btn"
          :disabled="isBusy"
          title="返回原稿圈选修改范围，不发送图片"
          @click="close(() => emit('repair'))"
        >
          <WandSparkles :size="15" />转到 AI 修稿
        </button>
        <button
          class="control-btn"
          :disabled="isSaving"
          @click="close()"
        >
          取消
        </button>
        <button
          class="primary control-btn"
          :disabled="isPending || isBusy || !preview"
          @click="save"
        >
          {{ saveLabel }}
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 预览前景分离结果，调整保留范围并将确认的前景写入工程。 */
import { computed, onMounted, ref } from 'vue'
import { ScanLine, WandSparkles, X } from 'lucide-vue-next'

import { UserIssue, outcome } from '@/shared/outcome'
import { whitePaperMatte } from '@/shared/artwork/foreground'
import type { Asset } from '@/shared/model'
import { state, assetUrl, editorFeedback } from '@/renderer/src/service/editor'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

const props = defineProps<{
  source: Asset
  revision: number
  layerId: string
  pageId: string
  partial: boolean
  canRepair: boolean
}>()
const emit = defineEmits<{ close: []; repair: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const session = state.value?.documentSession
const recipe = whitePaperMatte(props.source)
const isStale = computed(
  () =>
    state.value?.documentSession !== session ||
    state.value?.project.revision !== props.revision ||
    props.source.id !== recipe.sourceId ||
    props.source.sha256 !== recipe.sourceHash,
)
const preview = ref('')
const isOriginal = ref(false)
const isPending = ref(false)
const isSaving = ref(false)
const failure = ref('')
const isSourceVisible = computed(() => isOriginal.value || !preview.value)
const isBusy = computed(() => !!state.value?.busy || isStale.value || isSaving.value)
const message = (e: unknown) => {
  return outcome.fromIssue(e, '未能提取前景，请重试。').message
}
const render = async () => {
  if (isPending.value || isBusy.value) return
  isPending.value = true
  failure.value = ''
  try {
    const result = await window.chiyo.foreground({
      recipe,
      revision: props.revision,
      isSaving: false,
    })
    if (!result.url) {
      throw new UserIssue('未生成预览，请重试。')
    }
    preview.value = result.url
    isOriginal.value = false
  } catch (cause) {
    failure.value = message(cause)
  } finally {
    isPending.value = false
  }
}
const save = async () => {
  if (isBusy.value || isPending.value || !preview.value) return
  isSaving.value = true
  try {
    const result = await window.chiyo.extractForeground({
      recipe,
      revision: props.revision,
      pageId: props.pageId,
      layerId: props.layerId,
      isPartial: props.partial,
    })
    if (!result.assetId) {
      throw new UserIssue('未能写入透明前景。')
    }
    editorFeedback.notifyUndo(props.partial ? '已为局部出格应用透明前景' : '已新建透明前景层')
    close()
  } catch (cause) {
    failure.value = message(cause)
  } finally {
    isSaving.value = false
  }
}
onMounted(() => {
  dialog.value?.showModal()
  void render()
})

const saveLabel = computed(() => {
  if (isSaving.value) return '正在写入…'
  return props.partial ? '用于局部出格' : '新建前景层'
})

const requestCancel = createCancelHandler(isSaving, close)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--foreground-cutout-dialog) {
  &.cutout-dialog {
    width: min(740px, 94vw);
    height: min(700px, 90vh);
  }

  .content-section {
    gap: 12px;
    grid-template-rows: minmax(0, 1fr) auto auto;
  }

  .cutout-stage {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    min-height: 0;
    overflow: hidden;
    border-radius: 6px;
    background: var(--surface-raised);
  }

  .cutout-stage .media-img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    background: repeating-conic-gradient(#515157 0% 25%, #424249 0% 50%) 0 0 / 18px 18px;
  }

  .segmented {
    justify-self: center;
  }

  .desc-text {
    margin: 0;
    font-size: 13px;
    color: var(--text-muted);
    text-align: center;
  }

  .desc-text[role='alert'] {
    color: var(--danger);
  }

  .section-footer {
    justify-content: flex-end;
  }

  .repair {
    margin-right: auto;
  }
}
</style>
