<template>
  <aside
    class="view--lettering-proof proof"
    aria-label="原稿对照"
  >
    <header class="section-heading-row">
      <strong class="emphasis-text">{{ row.folio }}</strong>
      <span class="item-text">{{ row.panel?.name ?? page.name }}</span>
      <div
        class="segmented"
        role="group"
        aria-label="对照范围"
      >
        <button
          class="control-btn"
          :aria-pressed="!review.fullPage"
          @click="letteringSession.updateView({ fullPage: false })"
        >
          <Scan :size="13" />局部
        </button>
        <button
          class="control-btn"
          :aria-pressed="review.fullPage"
          @click="letteringSession.updateView({ fullPage: true })"
        >
          <BookOpen :size="13" />整页
        </button>
      </div>
    </header>
    <div
      ref="paper"
      class="paper"
    >
      <svg
        class="vector-img"
        :viewBox="viewBox"
        aria-label="校对效果预览"
      >
        <svg
          class="vector-img"
          :width="page.width"
          :height="page.height"
          overflow="hidden"
        >
          <rect
            :width="page.width"
            :height="page.height"
            fill="white"
          />
          <ArtworkSurface
            :layers="previewLayers"
            :storyboard-view="page.storyboard ? 'preview' : undefined"
            interactive
            @down="pick"
          />
        </svg>
      </svg>
    </div>
    <div
      v-if="row.spacing && canAdjust"
      class="fit-tools"
    >
      <span class="item-text">留白较多</span>
      <div
        class="segmented"
        role="group"
        aria-label="气泡大小对照"
      >
        <button
          class="control-btn"
          :aria-pressed="!isPreview"
          @click="isPreview = false"
        >
          原样
        </button>
        <button
          class="control-btn"
          :aria-pressed="isPreview"
          @click="isPreview = true"
        >
          预览贴合
        </button>
      </div>
      <button
        v-if="isPreview"
        class="primary control-btn"
        :disabled="isSaving"
        @click="adjust"
      >
        收紧这个气泡
      </button>
    </div>
    <blockquote
      v-if="row.link"
      class="quote-block"
    >
      {{ row.link.anchor.text }}
    </blockquote>
    <footer class="section-footer">
      <span class="item-text">{{ row.kind }} · {{ target.vertical ? '竖排' : '横排' }} </span>
      <span
        v-if="fit.overflow"
        class="warning item-text"
        role="status"
        >文字溢出</span
      >
      <span
        v-else-if="fit.size < target.fontSize"
        class="warning item-text"
        role="status"
        >已缩至 {{ fit.size }} px</span
      >
      <span
        v-else
        class="item-text"
        >{{ target.fontSize }} px</span
      >
      <button
        class="control-btn"
        :disabled="state?.busy"
        data-tooltip="在画布中打开原稿"
        @click="
          workspaceService.locateComposition({
            pageId: page.id,
            annotationId: undefined,
            layerId: row.layer.id,
          })
        "
      >
        回到画布 <ArrowUpRight :size="14" />
      </button>
    </footer>
  </aside>
</template>

<script lang="ts" setup>
/** 在画面中预览台词校样，标明当前检查的文字框及溢出风险。 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ArrowUpRight, BookOpen, Scan } from 'lucide-vue-next'

import { UserIssue } from '@/shared/outcome'
import type { Layer, Page } from '@/shared/model'
import { letteringOutline } from '@/shared/lettering'
import { resolvedArtwork } from '@/shared/layers'
import { state, commandService, editorFeedback } from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'
import { letteringSession, review } from '@/renderer/src/store/lettering-session'
import { proofFit, type ProofRow } from '@/renderer/src/service/lettering-review'
import { layoutBalloonText } from '@/renderer/src/service/balloon-text'

import ArtworkSurface from './ArtworkSurface.vue'

const props = defineProps<{ page: Page; row: ProofRow; canAdjust?: boolean }>()
const emit = defineEmits<{ pick: [id: string] }>()
const layers = computed(() =>
  resolvedArtwork(props.page, state.value?.project.assets ?? [], 'final'),
)
const target = computed(
  () => layers.value.find((l) => l.id === props.row.layer.id) ?? props.row.layer,
)
const fit = computed(() => proofFit(target.value, layoutBalloonText))
const isPreview = ref(false)
const isSaving = ref(false)
watch([() => props.row.key, () => props.row.spacing, () => props.canAdjust], () => {
  isPreview.value = false
})
// 前后版本使用相同的观察范围，让纸面变化可以直接对照。
const previewLayers = computed(() => {
  const patch = props.row.spacing
  if (!isPreview.value || !patch || !props.canAdjust) return layers.value
  const copy = {
    ...props.page,
    layers: props.page.layers.map((l) => (l.id === props.row.layer.id ? { ...l, ...patch } : l)),
  }
  return resolvedArtwork(copy, state.value?.project.assets ?? [], 'final')
})
const adjust = async () => {
  const source = state.value
  const { spacing: patch, layer, page } = props.row
  if (!source || !patch || !props.canAdjust || isSaving.value || !isPreview.value) return
  const rev = source.project.revision
  const session = source.documentSession
  isSaving.value = true
  try {
    const operationResult = await commandService.execute(() => {
      if (
        session !== state.value?.documentSession ||
        source.project.id !== state.value?.project.id
      ) {
        throw new UserIssue('工程已切换，请重新预览', 'PROJECT_CHANGED')
      }
      return { type: 'layer.update', pageId: page.id, id: layer.id, patch }
    }, rev)
    if (operationResult.success && session === state.value?.documentSession) {
      editorFeedback.notifyUndo('已贴合文字，保留原字号和断句')
    }
  } finally {
    isPreview.value = false
    isSaving.value = false
  }
}
const paper = ref<HTMLElement>()
const aspect = ref(1)
const observer = new ResizeObserver(([{ contentRect }]) => {
  if (contentRect.width && contentRect.height) {
    aspect.value = contentRect.width / contentRect.height
  }
})
onMounted(() => {
  if (paper.value) {
    observer.observe(paper.value)
  }
})
onUnmounted(() => observer.disconnect())
const viewBox = computed(() => {
  const { width, height } = props.page
  if (review.fullPage) return [0, 0, width, height].join(' ')
  const outline = letteringOutline(target.value)
  const xs = outline.map(([x]) => x)
  const ys = outline.map(([, y]) => y)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const w = Math.max(...xs) - left
  const h = Math.max(...ys) - top
  const pad = Math.max(45, Math.min(w, h) * 0.4)
  const targetHeight = Math.min(height, Math.max(245, h + pad * 2))
  const wide = Math.min(width, Math.max(300, w + pad * 2, targetHeight * aspect.value))
  const high = Math.min(height, Math.max(targetHeight, wide / aspect.value))
  const x = Math.min(width - wide, Math.max(0, left + (w - wide) / 2))
  const y = Math.min(height - high, Math.max(0, top + (h - high) / 2))
  return [x, y, wide, high].join(' ')
})
const pick = (event: PointerEvent, layer: Layer) => {
  if (!event.button && ['balloon', 'text'].includes(layer.kind)) {
    emit('pick', layer.id)
  }
}
</script>

<style lang="less" scoped>
:where(.view--lettering-proof) {
  &.proof {
    --lettering-cursor: pointer;

    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 12px 16px;
    border-right: 1px solid var(--line);
    background: var(--surface-sunken);
  }

  .fit-tools {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
    font-size: 12px;
    color: var(--text-muted);

    .primary {
      margin-left: auto;
    }
  }

  .section-heading-row,
  .section-footer {
    display: flex;
    align-items: center;
    gap: 9px;
    font-size: 12px;
    color: var(--text-muted);

    .emphasis-text {
      color: var(--text);
    }

    > .item-text {
      min-width: 0;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    :last-child:is(.control-btn, .segmented) {
      flex-shrink: 0;
      margin-left: auto;
    }
  }

  .section-heading-row {
    padding-bottom: 12px;
  }

  .section-footer {
    padding-top: 12px;
  }

  .warning {
    color: #ebc896;
  }

  .paper {
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }

  .paper > :where(.vector-img, .lucide) {
    display: block;
    width: 100%;
    height: 100%;
  }

  .quote-block {
    max-height: 5.1em;
    padding-left: 10px;
    margin: 12px 0 0;
    overflow: auto;
    border-left: 2px solid var(--line-strong);
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
}
</style>
