<script setup lang="ts">
import { computed } from 'vue'
import { resolveBlocking, type GenerationCard } from '../../../shared/board'
import type { BlockingLayout } from '../../../shared/scene-blocking'
import BlockingPreview from './BlockingPreview.vue'
import CameraPreview from './CameraPreview.vue'
import ReferenceCropPreview from '../components/ReferenceCropPreview.vue'
import { assetUrl, state } from '../editor'
import { isGenerating, outputAsset, statusLabel } from './nai-v5'
const props = defineProps<{ card: GenerationCard; preview?: BlockingLayout }>()
const result = computed(() => outputAsset(props.card))
const layout = computed(
  () => props.preview ?? (state.value && resolveBlocking(state.value.project, props.card.blocking)),
)
const blockingLabel = computed(() => {
  if (!props.card.blocking || !layout.value) {
    return ''
  }
  const mode = 'snapshot' in props.card.blocking ? '固定站位' : '跟随站位图'
  if (layout.value.lens) return 'snapshot' in props.card.blocking ? '固定镜头' : '跟随 3D 镜头'
  return mode + ' · ' + layout.value.actors.length + ' 人'
})
const placed = computed(
  () => props.card.kind === 'nai-v5' && props.card.recipe.subjects.some((s) => s.center),
)
const base = computed(() => (props.card.kind === 'nai-v5' ? props.card.recipe.img2img : undefined))
const asset = computed(() =>
  state.value?.project.assets.find((entry) => entry.id === base.value?.assetId),
)
const crop = computed(() =>
  asset.value?.referenceViews?.find((view) => view.id === base.value?.viewId),
)
const status = computed(() => {
  const card = props.card
  if (card.status === 'failed') {
    return card.errorMessage || '生成失败，请重试'
  }
  if (isGenerating(card)) {
    return statusLabel(card)
  }
  if (!result.value && base.value) {
    const detail = card.recipe.references.length
      ? '精确参考×' + card.recipe.references.length
      : base.value.strength.toFixed(2)
    return '图生图 · ' + detail
  }
  if (result.value || (!card.recipe.prompt.trim() && !card.recipe.references.length)) {
    return ''
  }
  if (card.kind === 'gpt-image') {
    return (
      card.recipe.model +
      (card.recipe.references.length ? ' · 参考图×' + card.recipe.references.length : '')
    )
  }
  if (card.recipe.references.length) {
    return 'V5 · 精确参考×' + card.recipe.references.length
  }
  return 'V5 · ' + card.recipe.width + '×' + card.recipe.height
})
</script>
<template>
  <div
    class="vfive-art"
    :class="{ 'has-layout': layout }"
  >
    <img
      v-if="result"
      :src="assetUrl(result)"
      :alt="card.title || '生图结果'"
      draggable="false"
    />
    <div
      v-else-if="base && asset"
      class="base-preview"
    >
      <ReferenceCropPreview
        v-if="crop"
        :asset="asset"
        :crop="crop"
        :label="asset.name"
      />
      <img
        v-else
        :src="assetUrl(base.assetId)"
        :alt="asset.name"
      />
    </div>
    <small
      v-if="result && card.runAssetIds.length"
      class="version-badge"
      >v{{ card.runAssetIds.indexOf(result) + 1 }}/{{ card.runAssetIds.length }}</small
    >
    <div
      v-if="!result && !base && layout"
      class="blocking-placeholder"
    >
      <CameraPreview
        v-if="layout.lens"
        :scene="layout"
      />
      <BlockingPreview
        v-else
        :layout="layout"
      />
      <p
        v-if="card.recipe.prompt.trim()"
        :title="card.recipe.prompt"
      >
        {{ card.recipe.prompt }}
      </p>
      <span v-else>双击编辑提示词</span>
    </div>
    <div
      v-else-if="!result && !base && card.recipe.prompt.trim()"
      class="vfive-preview"
    >
      <p>{{ card.recipe.prompt }}</p>
      <span
        v-if="card.kind === 'nai-v5' && card.recipe.subjects.length"
        class="info-pill"
        >{{ card.recipe.subjects.length }} 个角色 · {{ placed ? '已设站位' : '自动站位' }}</span
      >
    </div>
    <p
      v-else-if="!result && !base"
      class="vfive-empty"
    >
      <template v-if="card.kind === 'nai-v5' && card.targetPanel"
        >{{ card.recipe.width }} × {{ card.recipe.height }}<br />双击描述这一格</template
      >
      <template v-else-if="card.kind === 'nai-v5' && card.recipe.seriesPrompt?.trim()"
        >已保留人物与画风<br />双击描述这一格</template
      >
      <template v-else>双击编辑提示词<br />点击左侧箭头选择参考图</template>
    </p>
    <small
      v-if="blockingLabel"
      class="blocking-badge"
      >{{ blockingLabel }}</small
    >
    <span
      v-if="status"
      class="vfive-status"
      :class="{ failed: card.status === 'failed' }"
      :title="status"
      >{{ status }}</span
    >
    <i
      v-if="isGenerating(card)"
      class="vfive-ring"
      aria-hidden="true"
    />
  </div>
</template>
<style scoped lang="less">
.vfive-art {
  position: relative;
  display: grid;
  align-items: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border-radius: inherit;
  background: var(--surface);
}

.vfive-art img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.base-preview {
  position: absolute;
  inset: 0;
  opacity: 0.65;
}

.base-preview svg {
  width: 100%;
  height: 100%;
}

.vfive-preview {
  align-self: start;
  padding: clamp(12px, 8%, 26px);
  max-height: calc(100% - 40px);
  overflow: hidden;
}

.blocking-placeholder .camera-preview {
  max-height: 176px;
}

.vfive-preview p,
.blocking-placeholder p {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 5;
  overflow: hidden;
  overflow-wrap: anywhere;
  color: #d4ced8;
  font-size: 15px;
  line-height: 1.65;
}

.vfive-preview span {
  display: inline-block;
  margin-top: 10px;
}

.vfive-empty {
  color: var(--text-muted);
  text-align: center;
  line-height: 1.8;
}

.blocking-placeholder {
  display: grid;
  align-self: start;
  width: 100%;
  min-width: 0;
  justify-items: center;
  gap: 16px;
  padding: 20px;
  max-height: calc(100% - 42px);
  overflow: hidden;
  color: var(--text-muted);
}

.blocking-placeholder p {
  width: 100%;
  -webkit-line-clamp: 4;
}

.blocking-badge,
.version-badge,
.vfive-status {
  position: absolute;
  max-width: calc(100% - 20px);
  padding: 4px 10px;
  border: 1px solid #ffffff17;
  border-radius: 16px;
  background: #1d1e24ab;
  color: #ded9e1;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.version-badge {
  top: 9px;
  right: 9px;
}

.blocking-badge {
  bottom: 9px;
  left: 9px;
  color: var(--success-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.has-layout {
  container-type: size;
}

@container (width >= 264px) {
  .blocking-badge {
    max-width: 48%;
  }

  .blocking-badge + .vfive-status {
    right: 9px;
    bottom: 9px;
    left: auto;
    max-width: 44%;
    transform: none;
  }
}

@container (width < 264px) {
  .blocking-badge:has(+ .vfive-status) {
    bottom: 40px;
  }

  .blocking-placeholder {
    max-height: calc(100% - 68px);
    padding: 10px;
  }
}

@container (height < 265px) {
  .blocking-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 12px;
  }

  .blocking-placeholder .blocking-preview {
    flex: none;
    width: min(100%, max(80px, calc((100cqh - 105px) * 2.125)));
  }

  .blocking-placeholder p {
    flex: none;
    -webkit-line-clamp: 1;
  }
}

.vfive-status {
  bottom: 10px;
  left: 50%;
  transform: translateX(-50%);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.vfive-status.failed {
  background: #492c35e3;
  color: #f1bcc5;
}

.vfive-ring {
  position: absolute;
  inset: 0;
  padding: 2px;
  border-radius: inherit;
  pointer-events: none;
  contain: layout paint;
  container-type: size;
  mask:
    linear-gradient(#000 0 0) content-box,
    linear-gradient(#000 0 0);
  mask-composite: exclude;
}

.vfive-ring::before {
  content: '';
  position: absolute;
  top: 50%;
  left: 50%;
  translate: -50% -50%;
  width: 145cqmax;
  aspect-ratio: 1;
  background: conic-gradient(
    transparent 12%,
    #e8a5b6 32%,
    transparent 46% 65%,
    #9b9abc 80%,
    transparent 94%
  );
  will-change: transform;
  animation: vfive-spin var(--motion-spin) linear infinite;
}

@keyframes vfive-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .vfive-ring::before {
    will-change: auto;
    animation: none;
  }
}
</style>
