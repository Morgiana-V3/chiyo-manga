<template>
  <dialog
    ref="dialog"
    class="view--annotation-review-dialog review-dialog dialog-panel"
    aria-label="批注候选大图审稿对比"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <header class="review-header section-heading-row">
      <div>
        <h2 class="section-title">
          批注 #{{ annotation.index }} ·
          {{ card?.title ?? panel?.name ?? (annotation.cardSource ? '图片卡' : '画格') }} 审稿对比
        </h2>
        <p class="muted desc-text">{{ annotation.prompt || '（无提示词）' }}</p>
      </div>
      <div class="header-tools">
        <button
          class="toggle-option control-btn"
          type="button"
          :class="{ 'is-active': viewMode === 'split' }"
          @click="viewMode = 'split'"
        >
          <Columns2 :size="14" />并排对比
        </button>
        <button
          class="toggle-option control-btn"
          type="button"
          :class="{ 'is-active': viewMode === 'slider' }"
          @click="viewMode = 'slider'"
        >
          <SlidersHorizontal :size="14" />滑动对比
        </button>
        <button
          type="button"
          class="icon-button control-btn"
          aria-label="关闭审稿"
          @click="close()"
        >
          <X :size="16" />
        </button>
      </div>
    </header>

    <div
      v-if="candidates.length > 1"
      class="version-strip"
    >
      <span class="muted item-text">候选版本：</span>
      <button
        v-for="(item, index) in candidates"
        :key="item.id"
        class="toggle-option control-btn"
        type="button"
        :class="{ 'is-active': activeCandidate?.id === item.id }"
        @click="selectedCandidateId = item.id"
      >
        版本 {{ candidates.length - index }}
        <span
          v-if="annotation.adoptedAssetId === item.id"
          class="item-text"
          >（已采用）</span
        >
      </button>
    </div>

    <div
      v-if="viewMode === 'split'"
      class="split-stage"
    >
      <figure class="media-frame">
        <figcaption class="media-caption">
          {{ snapshotId ? '提交时原图' : '当前格内墨稿' }}
        </figcaption>
        <div class="stage-frame">
          <img
            v-if="originalUrl"
            class="media-img"
            :width="(thumbnailSize(snapshotId) ?? panel)?.width"
            :height="(thumbnailSize(snapshotId) ?? panel)?.height"
            :src="originalUrl"
            alt="原格墨稿"
          />
          <span
            v-else
            class="muted item-text"
          >
            {{ isLoadingSource ? '正在渲染原格…' : '暂无预览' }}
          </span>
        </div>
      </figure>
      <figure class="media-frame">
        <figcaption class="media-caption">
          GPT 修订候选
          <small
            v-if="activeCandidate"
            class="tip-text"
          >
            {{ activeCandidate.width }} × {{ activeCandidate.height }} px
          </small>
        </figcaption>
        <div class="stage-frame">
          <img
            v-if="activeCandidate"
            class="media-img"
            :width="activeCandidate.width"
            :height="activeCandidate.height"
            :src="assetUrl(activeCandidate.id)"
            alt="GPT 候选图"
          />
        </div>
      </figure>
    </div>

    <div
      v-else
      class="slider-stage"
    >
      <label class="slider-control field-label">
        拖动对比 · 候选显示 {{ slider }}%
        <input
          v-model.number="slider"
          class="field-input"
          type="range"
          min="0"
          max="100"
        />
      </label>
      <div
        v-if="activeCandidate"
        class="slider-canvas"
        :style="{ aspectRatio: `${activeCandidate.width} / ${activeCandidate.height}` }"
      >
        <img
          v-if="originalUrl"
          class="media-img"
          :width="(thumbnailSize(snapshotId) ?? panel)?.width"
          :height="(thumbnailSize(snapshotId) ?? panel)?.height"
          :src="originalUrl"
          alt="原图"
        />
        <img
          class="media-img"
          :width="activeCandidate.width"
          :height="activeCandidate.height"
          :src="assetUrl(activeCandidate.id)"
          alt="候选图"
          :style="{ clipPath: `inset(0 ${100 - slider}% 0 0)` }"
        />
      </div>
    </div>

    <div
      v-if="adjacentPanels.length"
      class="adjacent-strip"
    >
      <span class="muted item-text">同页已定稿画格对照：</span>
      <div class="adjacent-thumbs">
        <figure
          v-for="adj in adjacentPanels"
          :key="adj.assetId"
          class="media-frame"
        >
          <img
            class="media-img"
            :width="thumbnailSize(adj.assetId)?.width"
            :height="thumbnailSize(adj.assetId)?.height"
            :src="assetUrl(adj.assetId)"
            :alt="adj.panelName"
          />
          <figcaption class="media-caption">{{ adj.panelName }} (#{{ adj.index }})</figcaption>
        </figure>
      </div>
    </div>

    <footer class="review-footer section-footer">
      <button
        class="control-btn"
        type="button"
        @click="rerun"
      >
        <RefreshCw :size="14" />再生成一版
      </button>
      <div class="footer-right">
        <template v-if="stale"
          ><span class="item-text">基于旧版本</span
          ><button
            class="control-btn"
            :disabled="isAdopting"
            @click="adopt({ isDisplaySwitchRequested: false })"
          >
            仅追加版本
          </button></template
        >
        <button
          class="control-btn"
          type="button"
          @click="close()"
        >
          暂不采用
        </button>
        <button
          type="button"
          class="primary control-btn"
          :disabled="
            !activeCandidate || isAdopting || annotation.adoptedAssetId === activeCandidate.id
          "
          @click="adopt({ isDisplaySwitchRequested: true })"
        >
          <Check :size="14" />
          {{ adoptionLabel }}
        </button>
      </div>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 对照批注原图和候选返图，按当前批注确认采用或保留原稿。 */
import { computed, onMounted, ref, watch } from 'vue'
import { Check, RefreshCw, Columns2, SlidersHorizontal, X } from 'lucide-vue-next'

import {
  thumbnailSize,
  commandService,
  assetUrl,
  state,
  annotationService,
} from '@/renderer/src/service/editor'
import { allBoardItems, cardImageId, isGenerationCard } from '@/shared/board/element'
import type { PageAnnotation } from '@/shared/review/annotations'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { printService } from '@/renderer/src/service/export'

const props = defineProps<{ pageId: string; annotation: PageAnnotation }>()
const emit = defineEmits<{ close: [] }>()

const dialog = ref<HTMLDialogElement>()
const page = computed(() => state.value?.project.pages.find((p) => p.id === props.pageId))
const close = useAnimatedDialog(dialog, () => emit('close'))
const viewMode = ref<'split' | 'slider'>('split')
const slider = ref(50)
const selectedCandidateId = ref(
  props.annotation.candidateAssetIds[props.annotation.candidateAssetIds.length - 1] ?? '',
)
const originalUrl = ref('')
const isLoadingSource = ref(false)
const isAdopting = ref(false)

const candidates = computed(() => {
  const assets = state.value?.project.assets ?? []
  return [...props.annotation.candidateAssetIds]
    .reverse()
    .map((id) => assets.find((item) => item.id === id))
    .filter((item): item is NonNullable<typeof item> => !!item)
})

const activeCandidate = computed(
  () =>
    candidates.value.find((item) => item.id === selectedCandidateId.value) ?? candidates.value[0],
)

const panel = computed(() =>
  page.value?.layers.find(
    (layer) => layer.id === props.annotation.panelId && layer.kind === 'panel',
  ),
)

const adjacentPanels = computed(() => {
  if (!page.value || !panel.value) {
    return []
  }
  const project = state.value?.project
  if (!project) {
    return []
  }
  return (page.value.annotations ?? [])
    .filter((ann) => ann.id !== props.annotation.id && ann.adoptedAssetId)
    .map((ann) => ({
      index: ann.index,
      panelName: page.value?.layers.find((l) => l.id === ann.panelId)?.name ?? '画格',
      assetId: ann.adoptedAssetId!,
    }))
    .slice(0, 4)
})

watch(
  () => props.annotation.candidateAssetIds.length,
  () => {
    const ids = props.annotation.candidateAssetIds
    if (!selectedCandidateId.value || !ids.includes(selectedCandidateId.value)) {
      const latest = ids[ids.length - 1]
      if (latest) {
        selectedCandidateId.value = latest
      }
    }
  },
)

const snapshotId = computed(
  () =>
    activeCandidate.value?.annotationResult?.sourceSnapshotAssetId ??
    props.annotation.sourceSnapshotAssetId,
)
watch(
  [snapshotId, () => props.pageId, () => props.annotation.panelId],
  async ([snapshot], _, cleanup) => {
    let isCurrent = true
    cleanup(() => {
      isCurrent = false
    })
    originalUrl.value = snapshot ? assetUrl(snapshot) : ''
    isLoadingSource.value = false
    if (snapshot || !page.value || !panel.value) return
    const targetPage = page.value
    const targetPanel = panel.value
    isLoadingSource.value = true
    await commandService.run(async () => {
      const url = await printService.renderPanelInk(targetPage, targetPanel)
      if (isCurrent) {
        originalUrl.value = url
      }
    })
    if (isCurrent) {
      isLoadingSource.value = false
    }
  },
  { immediate: true },
)

const card = computed(
  () => state.value && allBoardItems(state.value.project).find((c) => c.id === props.pageId),
)
const stale = computed(
  () =>
    card.value &&
    isGenerationCard(card.value) &&
    cardImageId(card.value) !== props.annotation.cardSource?.assetId,
)
const adopt = async ({
  isDisplaySwitchRequested = true,
}: { isDisplaySwitchRequested?: boolean } = {}): Promise<void> => {
  if (!activeCandidate.value || isAdopting.value) {
    return
  }
  isAdopting.value = true
  try {
    if (props.annotation.cardSource) {
      const operationResult = await commandService.execute({
        type: 'board.annotation.adopt',
        cardId: props.pageId,
        annotationId: props.annotation.id,
        assetId: activeCandidate.value.id,
        switchDisplay: isDisplaySwitchRequested,
      })
      if (operationResult.success) {
        close()
      }
      return
    }
    const isSuccessful = await annotationService.adoptAnnotationCandidate(
      props.annotation.id,
      activeCandidate.value.id,
      props.pageId,
    )
    if (isSuccessful) {
      close()
    }
  } finally {
    isAdopting.value = false
  }
}

const rerun = async (): Promise<void> => {
  await annotationService.enqueueAnnotations([props.annotation.id], props.pageId)
  close()
}

onMounted(() => dialog.value?.showModal())

const adoptionLabel = computed(() => {
  if (props.annotation.adoptedAssetId === activeCandidate.value?.id) return '当前版本已采用'
  return props.annotation.cardSource ? '采用并展示' : '采用此图到本格'
})
</script>

<style lang="less" scoped>
:where(.view--annotation-review-dialog) {
  &.review-dialog {
    width: min(1040px, 92vw);
    max-height: 90vh;
    padding: 20px;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: #e7e3e7;

    &::backdrop {
      background: rgb(0 0 0 / 36%);
    }
  }

  .review-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
  }

  .header-tools {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .version-strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 12px;
  }

  .split-stage {
    display: grid;
    gap: 14px;
    grid-template-columns: repeat(2, minmax(0, 1fr));

    .media-frame {
      margin: 0;
    }

    .media-caption {
      display: flex;
      justify-content: space-between;
      margin-bottom: 6px;
      color: #c7c8d2;
    }
  }

  .stage-frame {
    display: flex;
    align-items: center;
    justify-content: center;
    height: min(56vh, 520px);
    padding: 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #17181c;

    .media-img {
      max-width: 100%;
      max-height: 100%;
      object-fit: contain;
    }
  }

  .slider-stage {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .slider-control {
    width: min(440px, 100%);
    margin: 0;
  }

  .slider-canvas {
    position: relative;
    width: min(640px, 100%);
    max-height: 56vh;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #17181c;

    .media-img {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      object-fit: contain;
    }
  }

  .adjacent-strip {
    padding-top: 12px;
    margin-top: 14px;
    border-top: 1px solid var(--line);
  }

  .adjacent-thumbs {
    display: flex;
    gap: 10px;
    margin-top: 8px;
    overflow-x: auto;

    .media-frame {
      flex-shrink: 0;
      width: 108px;
      margin: 0;
    }

    .media-img {
      width: 108px;
      height: 76px;
      object-fit: contain;
      border: 1px solid var(--line);
      border-radius: 4px;
      background: #17181c;
    }

    .media-caption {
      margin-top: 4px;
      overflow: hidden;
      font-size: 10px;
      color: var(--text-muted);
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  }

  .review-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-top: 16px;
  }

  .footer-right {
    display: flex;
    gap: 8px;
  }
}
</style>
