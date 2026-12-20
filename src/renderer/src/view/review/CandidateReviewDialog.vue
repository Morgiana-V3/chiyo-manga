<template>
  <dialog
    ref="dialog"
    class="view--candidate-review-dialog candidate-dialog paper-dialog dialog-panel"
    tabindex="-1"
    aria-labelledby="comparison-title"
    @cancel.prevent="requestCancel"
    @keydown.stop
  >
    <header class="section-heading-row">
      <History
        v-if="historyVersion"
        :size="18"
      />
      <Images
        v-else
        :size="18"
      />
      <h2
        id="comparison-title"
        class="section-title"
      >
        {{ historyVersion ? '比较画稿历史版本' : '比较画稿候选' }}
      </h2>
      <span class="item-text"
        ><template v-if="candidate && !isMismatched"
          >{{ candidate.width }} × {{ candidate.height }} px</template
        ></span
      >
      <div
        v-if="canSlide || design?.available"
        class="segmented"
        role="group"
        aria-label="比较方式"
      >
        <button
          class="control-btn"
          :aria-pressed="screen === 'pair'"
          @click="mode = 'pair'"
        >
          <Columns2 :size="14" />{{ pictures.length > 1 ? '并排' : '画稿' }}
        </button>
        <button
          v-if="canSlide"
          class="control-btn"
          :aria-pressed="screen === 'slider'"
          @click="mode = 'slider'"
        >
          <FoldHorizontal :size="14" />滑动
        </button>
        <button
          v-if="regions.length"
          class="control-btn"
          :aria-pressed="screen === 'patch'"
          :disabled="!selectedRegion"
          :title="selectedRegion ? '查看局部贴回后的效果' : '请先在下方选择选区'"
          @click="mode = 'patch'"
        >
          <Scissors :size="14" />选区效果
        </button>
        <button
          v-if="design?.available"
          class="control-btn"
          :aria-pressed="screen === 'design'"
          @click="mode = 'design'"
        >
          设定对照
        </button>
      </div>
      <button
        aria-label="关闭"
        class="icon-button control-btn"
        :disabled="isBusy"
        @click="close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div
      v-if="screen === 'pair'"
      class="candidate-images"
    >
      <figure
        v-for="item in pictures"
        :key="item.label"
        class="media-frame"
      >
        <img
          class="media-img"
          :width="item.asset.width"
          :height="item.asset.height"
          :src="assetUrl(item.asset.id)"
          :alt="item.label"
          draggable="false"
        />
        <figcaption class="media-caption">
          <strong class="emphasis-text">{{ item.label }}</strong>
          <span
            class="item-text"
            :title="item.asset.name"
            >{{ item.asset.name }}</span
          >
          <span
            v-if="isMismatched || item.asset === composition"
            class="item-text"
            >{{ item.asset.width }} × {{ item.asset.height }}</span
          >
        </figcaption>
      </figure>
    </div>
    <div
      v-else-if="source && candidate && screen !== 'design'"
      class="review-proof"
    >
      <div class="review-area">
        <div
          v-if="screen === 'slider'"
          role="slider"
          class="candidate-overlay"
          tabindex="0"
          aria-label="当前画稿覆盖比例"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-valuenow="position"
          :aria-valuetext="position + '%'"
          :style="{ '--ratio': source.width / source.height, '--position': position + '%' }"
          @pointerdown.prevent="begin"
          @pointermove="move"
          @pointerup="move"
          @dblclick="position = 50"
          @keydown="adjust"
        >
          <img
            :width="source.width"
            :height="source.height"
            :src="assetUrl(source.id)"
            alt="当前画稿"
            class="overlay-left media-img"
          />
          <img
            :width="candidate.width"
            :height="candidate.height"
            :src="assetUrl(candidate.id)"
            :alt="label"
            class="overlay-right media-img"
          />
          <i
            class="indicator"
            aria-hidden="true"
            ><FoldHorizontal :size="16"
          /></i>
        </div>
        <svg
          v-else
          class="vector-img"
          role="img"
          aria-label="选区贴回预览"
          :viewBox="[0, 0, source.width, source.height].join(' ')"
        >
          <clipPath :id="maskId">
            <path
              :d="patchPath"
              clip-rule="evenodd"
            />
          </clipPath>
          <image
            :href="assetUrl(source.id)"
            :width="source.width"
            :height="source.height"
          />
          <image
            :href="assetUrl(candidate.id)"
            :width="source.width"
            :height="source.height"
            :clip-path="'url(#' + maskId + ')'"
          />
        </svg>
      </div>
      <p
        v-if="screen === 'slider'"
        class="desc-text"
      >
        <strong class="emphasis-text">当前画稿 {{ position }}%</strong>
        拖动分界线或按 ← → 调整，双击居中
        <strong class="emphasis-text">{{ label }} {{ 100 - position }}%</strong>
      </p>
      <p
        v-else
        class="desc-text"
      >
        预览选区内的{{ label }}，贴回后会新建独立图层，当前画稿保持原样。
      </p>
    </div>
    <div
      v-show="screen === 'design'"
      class="design-proof"
    >
      <DesignComparison
        ref="design"
        :candidate-id="assetId"
        :target="target"
        :label="label"
      />
    </div>
    <footer class="section-footer">
      <p
        v-if="problem"
        class="warning desc-text"
        role="alert"
      >
        {{ problem }}
      </p>
      <template v-else-if="regions.length">
        <div class="region-select">
          <Dropdown
            v-model="regionId"
            aria-label="局部修稿"
            :disabled="isBusy"
            :options="[
              { value: '', label: '选择需要贴回的选区' },
              ...regions.map((r) => ({ value: r.id, label: r.name })),
            ]"
          />
        </div>
        <button
          v-if="screen !== 'patch'"
          class="control-btn"
          :disabled="isDisabled || !selectedRegion"
          @click="applyPatch"
        >
          仅贴回此选区
        </button>
      </template>
      <p
        v-else-if="source"
        class="desc-text"
      >
        替换后保留图层位置和裁切，可从画稿历史版本恢复。
      </p>
      <span class="item-text"></span>
      <button
        class="control-btn"
        :disabled="isBusy"
        @click="close()"
      >
        保留原稿
      </button>
      <button
        v-if="screen === 'patch'"
        class="primary control-btn"
        :disabled="isDisabled"
        @click="applyPatch"
      >
        仅贴回此选区
      </button>
      <button
        v-else
        class="primary control-btn"
        :disabled="isDisabled"
        @click="adopt"
      >
        <template v-if="historyVersion">恢复此版本</template>
        <template v-else>{{ target?.kind === 'panel' ? '放入目标格' : '采用此候选' }}</template>
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 并排查看候选图和原稿，保留作者的比较位置和采用选择。 */
import { computed, onMounted, ref, useId } from 'vue'
import { Columns2, FoldHorizontal, History, Images, Scissors, X } from 'lucide-vue-next'

import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { isLayerLocked } from '@/shared/layer/layers'
import { regionShape } from '@/renderer/src/service/artwork'
import {
  state,
  assetUrl,
  page,
  activeRegionId,
  commandService,
  assetService,
} from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import DesignComparison from '@/renderer/src/view/asset/DesignComparison.vue'

const props = defineProps<{ assetId: string; targetLayerId?: string; sourceAssetId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const position = ref(50)
const mode = ref<'pair' | 'slider' | 'patch' | 'design'>('pair')
const design = ref<InstanceType<typeof DesignComparison>>()
const maskId = 'patch-' + useId().replaceAll(':', '')
const generation = state.value?.project.generations.find(
  (record) =>
    record.resultAssetId === props.assetId && record.input.targetLayerId === props.targetLayerId,
)
const target = computed(() => page.value?.layers.find((layer) => layer.id === props.targetLayerId))
const regionId = ref(
  target.value?.regions?.find((r) => r.id === (generation?.input.regionId ?? activeRegionId.value))
    ?.id ?? '',
)
const historyVersion = computed(() => target.value?.imageVersions?.includes(props.assetId))
const label = computed(() => (historyVersion.value ? '历史版本' : '候选画稿'))
const sourceId = props.sourceAssetId ?? target.value?.assetId
const candidate = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === props.assetId),
)
const source = computed(() => state.value?.project.assets.find((asset) => asset.id === sourceId))
const composition = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === generation?.input.compositionAssetId),
)
const isStale = computed(
  () => !!props.targetLayerId && (!target.value || target.value.assetId !== sourceId),
)
const isMismatched = computed(
  () =>
    !!source.value &&
    !!candidate.value &&
    (source.value.width !== candidate.value.width ||
      source.value.height !== candidate.value.height),
)
const problem = computed(() => {
  if (!candidate.value || (sourceId && !source.value)) return '图片已移除，请重新选择。'
  if (isStale.value) return '目标画稿已变化或不在当前页，请重新比较。'
  if (isMismatched.value) return '像素尺寸不同，无法直接替换。可从素材库作为新图层放入。'
  if (page.value && target.value && isLayerLocked(page.value.layers, target.value))
    return '目标图层或上级已锁定，解锁后才能修改。'
  return ''
})
const canSlide = computed(() => !!(source.value && candidate.value && !isMismatched.value))
const regions = computed(() =>
  canSlide.value && !target.value?.imageMask && !isStale.value ? (target.value?.regions ?? []) : [],
)
const selectedRegion = computed(() => regions.value.find((r) => r.id === regionId.value))
const screen = computed(() => {
  if (mode.value === 'design' && design.value?.available) return 'design'
  if (mode.value === 'patch' && selectedRegion.value) return 'patch'
  if (mode.value === 'slider' && canSlide.value) return 'slider'
  return 'pair'
})
const patchPath = computed(() => {
  const current = selectedRegion.value
  const asset = source.value
  if (!current || !asset) return ''
  return regionShape({ points: current.points, holes: current.holes, isInverted: current.inverted })
    .flatMap((poly) =>
      poly.map(
        (ring) => 'M' + ring.map(([x, y]) => [x * asset.width, y * asset.height]).join(' ') + 'Z',
      ),
    )
    .join(' ')
})
const pictures = computed(() => [
  ...(composition.value ? [{ asset: composition.value, label: '构图草稿' }] : []),
  ...(source.value ? [{ asset: source.value, label: '当前画稿' }] : []),
  ...(candidate.value ? [{ asset: candidate.value, label: label.value }] : []),
])
const isBusy = ref(false)
const isDisabled = computed(() => isBusy.value || !!state.value?.busy || !!problem.value)

const move = (event: PointerEvent) => {
  const control = event.currentTarget as HTMLElement
  if (!control.hasPointerCapture(event.pointerId)) return
  const { left, width } = control.getBoundingClientRect()
  position.value = Math.max(0, Math.min(100, Math.round(((event.clientX - left) * 100) / width)))
}
const begin = (event: PointerEvent) => {
  if (event.button || !event.isPrimary) return
  const control = event.currentTarget as HTMLElement
  control.focus({ preventScroll: true })
  control.setPointerCapture(event.pointerId)
  move(event)
}
const adjust = (event: KeyboardEvent) => {
  const step = event.shiftKey ? 10 : 1
  const values: Record<string, number> = {
    ArrowLeft: position.value - step,
    ArrowDown: position.value - step,
    ArrowRight: position.value + step,
    ArrowUp: position.value + step,
    Home: 0,
    End: 100,
    Enter: 50,
  }
  const value = values[event.key]
  if (value === undefined) return
  event.preventDefault()
  position.value = Math.max(0, Math.min(100, value))
}

const applyPatch = async (): Promise<void> => {
  if (isDisabled.value || !target.value || !sourceId || !selectedRegion.value) return
  isBusy.value = true
  const newLayerId = crypto.randomUUID()
  try {
    await commandService.execute({
      type: 'image.patch',
      id: target.value.id,
      sourceAssetId: sourceId,
      assetId: props.assetId,
      regionId: regionId.value,
      newLayerId,
    })
    if (page.value?.layers.some((layer) => layer.id === newLayerId)) {
      close()
    }
  } finally {
    isBusy.value = false
  }
}
const adopt = async (): Promise<void> => {
  if (isDisabled.value || screen.value === 'patch') return
  isBusy.value = true
  try {
    if (target.value?.kind === 'image' && sourceId) {
      await commandService.execute({
        type: 'image.replace',
        id: target.value.id,
        sourceAssetId: sourceId,
        assetId: props.assetId,
      })
      if (target.value.assetId !== props.assetId) return
    } else if (
      candidate.value &&
      !(await assetService.placeAsset({ asset: candidate.value, destination: target.value }))
    )
      return
    close()
  } finally {
    isBusy.value = false
  }
}
onMounted(() => dialog.value?.showModal())

const requestCancel = createCancelHandler(isBusy, close)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--candidate-review-dialog) {
  &.candidate-dialog {
    grid-template-columns: minmax(0, 1fr);
    width: min(1130px, 94vw);
    height: min(970px, 91vh);
  }

  .segmented .control-btn[aria-pressed='true'] {
    background: var(--surface-raised);
    box-shadow: none;
    color: var(--text);
  }

  .candidate-images,
  .review-proof,
  .design-proof {
    display: grid;
    gap: 14px;
    min-height: 0;
    padding: 18px;
    background: #141518;
  }

  .candidate-images {
    grid-template-rows: minmax(0, 1fr);
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
  }

  .review-proof,
  .media-frame {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
  }

  .design-proof {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
  }

  .media-frame {
    display: grid;
    gap: 12px;
    margin: 0;
  }

  .media-caption,
  .review-proof .desc-text {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    color: var(--text-muted);
  }

  .emphasis-text {
    flex-shrink: 0;
    font-weight: 500;
    color: var(--text);
    font-variant-numeric: tabular-nums;
  }

  .media-caption .item-text {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .review-area {
    display: grid;
    place-items: center;
    container-type: size;
  }

  .media-frame .media-img,
  .review-area > :where(.vector-img, .lucide),
  .candidate-overlay .media-img {
    width: 100%;
    height: 100%;
    min-height: 0;
    object-fit: contain;
    pointer-events: none;
  }

  .candidate-overlay {
    position: relative;
    width: min(100cqw, calc(100cqh * var(--ratio)));
    aspect-ratio: var(--ratio);
    cursor: ew-resize;
    user-select: none;
    touch-action: none;
  }

  .candidate-overlay .media-img {
    position: absolute;
    inset: 0;
  }

  .overlay-left {
    clip-path: inset(0 calc(100% - var(--position)) 0 0);
  }

  .overlay-right {
    clip-path: inset(0 0 0 var(--position));
  }

  .candidate-overlay .indicator {
    position: absolute;
    inset-block: 0;
    left: var(--position);
    display: grid;
    place-content: center;
    width: 2px;
    background: #fff;
    box-shadow: 0 0 3px #0009;
    transform: translateX(-50%);
  }

  .candidate-overlay .indicator :where(.vector-img, .lucide) {
    box-sizing: content-box;
    padding: 6px;
    border-radius: 50%;
    background: #fff;
    box-shadow: 0 1px 6px #0006;
    color: #222327;
  }

  .candidate-overlay:focus-visible {
    outline: none;
  }

  .candidate-overlay:focus-visible .indicator :where(.vector-img, .lucide) {
    box-shadow:
      0 0 0 2px #17181d,
      0 0 0 4px #ddd;
  }

  .section-footer {
    flex-wrap: wrap;
  }

  .region-select {
    width: clamp(155px, 22vw, 255px);
  }

  @media (width <= 820px) {
    .section-heading-row {
      flex-wrap: wrap;
    }

    .section-heading-row .segmented {
      order: 1;
      width: 100%;
    }
  }
}
</style>
