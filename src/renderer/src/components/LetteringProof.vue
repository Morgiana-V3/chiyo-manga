<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ArrowUpRight, BookOpen, Scan } from 'lucide-vue-next'
import type { Layer, Page } from '../../../shared/model'
import { letteringOutline } from '../../../shared/lettering'
import { resolvedArtwork } from '../../../shared/layers'
import { state, execute, notifyUndo, error } from '../editor'
import { locateComposition } from '../session'
import { review } from '../lettering-session'
import { proofFit, type ProofRow } from '../lettering-review'
import { layoutBalloonText } from '../balloon-text'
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
const preview = ref(false)
const saving = ref(false)
watch([() => props.row.key, () => props.row.spacing, () => props.canAdjust], () => {
  preview.value = false
})
// Use the original viewing window for both versions. Let the paper show the change.
const previewLayers = computed(() => {
  const patch = props.row.spacing
  if (!preview.value || !patch || !props.canAdjust) return layers.value
  const copy = {
    ...props.page,
    layers: props.page.layers.map((l) => (l.id === props.row.layer.id ? { ...l, ...patch } : l)),
  }
  return resolvedArtwork(copy, state.value?.project.assets ?? [], 'final')
})
async function adjust() {
  const source = state.value
  const { spacing: patch, layer, page } = props.row
  if (!source || !patch || !props.canAdjust || saving.value || !preview.value) return
  const rev = source.project.revision
  const session = source.documentSession
  saving.value = true
  try {
    await execute(() => {
      if (session !== state.value?.documentSession || source.project.id !== state.value?.project.id)
        throw new Error('工程已切换，请重新预览')
      return { type: 'layer.update', pageId: page.id, id: layer.id, patch }
    }, rev)
    if (!error.value && session === state.value?.documentSession)
      notifyUndo('已贴合文字，保留原字号和断句')
  } finally {
    preview.value = false
    saving.value = false
  }
}
const paper = ref<HTMLElement>()
const aspect = ref(1)
const observer = new ResizeObserver(([{ contentRect }]) => {
  if (contentRect.width && contentRect.height) aspect.value = contentRect.width / contentRect.height
})
onMounted(() => {
  if (paper.value) observer.observe(paper.value)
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
function pick(event: PointerEvent, layer: Layer) {
  if (!event.button && ['balloon', 'text'].includes(layer.kind)) emit('pick', layer.id)
}
</script>
<template>
  <aside
    class="proof"
    aria-label="原稿对照"
  >
    <header>
      <strong>{{ row.folio }}</strong>
      <span>{{ row.panel?.name ?? page.name }}</span>
      <div
        class="segmented"
        role="group"
        aria-label="对照范围"
      >
        <button
          :aria-pressed="!review.fullPage"
          @click="review.fullPage = false"
        >
          <Scan :size="13" />局部
        </button>
        <button
          :aria-pressed="review.fullPage"
          @click="review.fullPage = true"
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
        :viewBox="viewBox"
        aria-label="校对效果预览"
      >
        <svg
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
      <span>留白较多</span>
      <div
        class="segmented"
        role="group"
        aria-label="气泡大小对照"
      >
        <button
          :aria-pressed="!preview"
          @click="preview = false"
        >
          原样
        </button>
        <button
          :aria-pressed="preview"
          @click="preview = true"
        >
          预览贴合
        </button>
      </div>
      <button
        v-if="preview"
        class="primary"
        :disabled="saving"
        @click="adjust"
      >
        收紧这个气泡
      </button>
    </div>
    <blockquote v-if="row.link">{{ row.link.anchor.text }}</blockquote>
    <footer>
      <span>{{ row.kind }} · {{ target.vertical ? '竖排' : '横排' }} </span>
      <span
        v-if="fit.overflow"
        class="warning"
        role="status"
        >文字溢出</span
      >
      <span
        v-else-if="fit.size < target.fontSize"
        class="warning"
        role="status"
        >已缩至 {{ fit.size }} px</span
      >
      <span v-else>{{ target.fontSize }} px</span>
      <button
        :disabled="state?.busy"
        data-tooltip="在画布中打开原稿"
        @click="locateComposition(page.id, undefined, row.layer.id)"
      >
        回到画布 <ArrowUpRight :size="14" />
      </button>
    </footer>
  </aside>
</template>

<style scoped lang="less">
.proof {
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 12px 16px;
  background: var(--surface-sunken);
  border-right: 1px solid var(--line);
}

.fit-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin-top: 10px;
  gap: 8px;
  color: var(--text-muted);
  font-size: 12px;

  .primary {
    margin-left: auto;
  }
}

header,
footer {
  display: flex;
  align-items: center;
  gap: 9px;
  font-size: 12px;
  color: var(--text-muted);

  strong {
    color: var(--text);
  }

  > span {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  :last-child:is(button, .segmented) {
    margin-left: auto;
    flex-shrink: 0;
  }
}

header {
  padding-bottom: 12px;
}

footer {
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

.paper > svg {
  display: block;
  width: 100%;
  height: 100%;
}

blockquote {
  border-left: 2px solid var(--line-strong);
  margin: 12px 0 0;
  padding-left: 10px;
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  color: var(--text-muted);
  max-height: 5.1em;
  overflow: auto;
}
</style>
<style lang="less">
.proof [data-pass='lettering'] {
  cursor: pointer;
}
</style>
