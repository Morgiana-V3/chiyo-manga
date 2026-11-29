<script setup lang="ts">
import { allBoardItems, cardImageId, isGenerationCard } from '../../../shared/board'
import { execute, error } from '../editor'
import { computed, onMounted, ref, watch } from 'vue'
import { Check, RefreshCw, Columns2, SlidersHorizontal, X } from 'lucide-vue-next'
import type { PageAnnotation } from '../../../shared/annotations'
import { useAnimatedDialog } from '../backdrop-close'
import { renderPanelInk } from '../print-page'
import { adoptAnnotationCandidate, assetUrl, enqueueAnnotations, run, state } from '../editor'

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
const loadingSource = ref(false)
const adopting = ref(false)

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
    let current = true
    cleanup(() => {
      current = false
    })
    originalUrl.value = snapshot ? assetUrl(snapshot) : ''
    loadingSource.value = false
    if (snapshot || !page.value || !panel.value) return
    const targetPage = page.value
    const targetPanel = panel.value
    loadingSource.value = true
    await run(async () => {
      const url = await renderPanelInk(targetPage, targetPanel)
      if (current) originalUrl.value = url
    })
    if (current) loadingSource.value = false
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
async function adopt(switchDisplay = true): Promise<void> {
  if (!activeCandidate.value || adopting.value) {
    return
  }
  adopting.value = true
  try {
    if (props.annotation.cardSource) {
      await execute({
        type: 'board.annotation.adopt',
        cardId: props.pageId,
        annotationId: props.annotation.id,
        assetId: activeCandidate.value.id,
        switchDisplay,
      })
      if (!error.value) close()
      return
    }
    const ok = await adoptAnnotationCandidate(
      props.annotation.id,
      activeCandidate.value.id,
      props.pageId,
    )
    if (ok) {
      close()
    }
  } finally {
    adopting.value = false
  }
}

async function rerun(): Promise<void> {
  await enqueueAnnotations([props.annotation.id], props.pageId)
  close()
}

onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="review-dialog"
    aria-label="批注候选大图审稿对比"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <header class="review-header">
      <div>
        <h2>
          批注 #{{ annotation.index }} ·
          {{ card?.title ?? panel?.name ?? (annotation.cardSource ? '图片卡' : '画格') }} 审稿对比
        </h2>
        <p class="muted">{{ annotation.prompt || '（无提示词）' }}</p>
      </div>
      <div class="header-tools">
        <button
          type="button"
          :class="{ active: viewMode === 'split' }"
          @click="viewMode = 'split'"
        >
          <Columns2 :size="14" />并排对比
        </button>
        <button
          type="button"
          :class="{ active: viewMode === 'slider' }"
          @click="viewMode = 'slider'"
        >
          <SlidersHorizontal :size="14" />滑动对比
        </button>
        <button
          type="button"
          class="icon-button"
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
      <span class="muted">候选版本：</span>
      <button
        v-for="(item, index) in candidates"
        :key="item.id"
        type="button"
        :class="{ active: activeCandidate?.id === item.id }"
        @click="selectedCandidateId = item.id"
      >
        版本 {{ candidates.length - index }}
        <span v-if="annotation.adoptedAssetId === item.id">（已采用）</span>
      </button>
    </div>

    <div
      v-if="viewMode === 'split'"
      class="split-stage"
    >
      <figure>
        <figcaption>{{ snapshotId ? '提交时原图' : '当前格内墨稿' }}</figcaption>
        <div class="stage-frame">
          <img
            v-if="originalUrl"
            :src="originalUrl"
            alt="原格墨稿"
          />
          <span
            v-else
            class="muted"
          >
            {{ loadingSource ? '正在渲染原格…' : '暂无预览' }}
          </span>
        </div>
      </figure>
      <figure>
        <figcaption>
          GPT 修订候选
          <small v-if="activeCandidate">
            {{ activeCandidate.width }} × {{ activeCandidate.height }} px
          </small>
        </figcaption>
        <div class="stage-frame">
          <img
            v-if="activeCandidate"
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
      <label class="slider-control">
        拖动对比 · 候选显示 {{ slider }}%
        <input
          v-model.number="slider"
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
          :src="originalUrl"
          alt="原图"
        />
        <img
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
      <span class="muted">同页已定稿画格对照：</span>
      <div class="adjacent-thumbs">
        <figure
          v-for="adj in adjacentPanels"
          :key="adj.assetId"
        >
          <img
            :src="assetUrl(adj.assetId)"
            :alt="adj.panelName"
          />
          <figcaption>{{ adj.panelName }} (#{{ adj.index }})</figcaption>
        </figure>
      </div>
    </div>

    <footer class="review-footer">
      <button
        type="button"
        @click="rerun"
      >
        <RefreshCw :size="14" />再生成一版
      </button>
      <div class="footer-right">
        <template v-if="stale"
          ><span>基于旧版本</span
          ><button
            :disabled="adopting"
            @click="adopt(false)"
          >
            仅追加版本
          </button></template
        >
        <button
          type="button"
          @click="close()"
        >
          暂不采用
        </button>
        <button
          type="button"
          class="primary"
          :disabled="
            !activeCandidate || adopting || annotation.adoptedAssetId === activeCandidate.id
          "
          @click="adopt(true)"
        >
          <Check :size="14" />
          {{
            annotation.adoptedAssetId === activeCandidate?.id
              ? '当前版本已采用'
              : annotation.cardSource
                ? '采用并展示'
                : '采用此图到本格'
          }}
        </button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped lang="less">
.review-dialog {
  width: min(1040px, 92vw);
  max-height: 90vh;
  overflow: auto;
  padding: 20px;
  color: #e7e3e7;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;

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
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;

  figure {
    margin: 0;
  }

  figcaption {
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
  background: #17181c;
  border: 1px solid var(--line);
  border-radius: 6px;

  img {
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
  background: #17181c;
  border: 1px solid var(--line);
  border-radius: 6px;

  img {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
}

.adjacent-strip {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--line);
}

.adjacent-thumbs {
  display: flex;
  gap: 10px;
  margin-top: 8px;
  overflow-x: auto;

  figure {
    margin: 0;
    width: 108px;
    flex-shrink: 0;
  }

  img {
    width: 108px;
    height: 76px;
    object-fit: contain;
    background: #17181c;
    border: 1px solid var(--line);
    border-radius: 4px;
  }

  figcaption {
    margin-top: 4px;
    font-size: 10px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
</style>
