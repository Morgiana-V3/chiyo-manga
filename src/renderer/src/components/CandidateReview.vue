<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import AppSelect from './AppSelect.vue'
import DesignComparison from './DesignComparison.vue'
import { computed, onMounted, ref, useId } from 'vue'
import { Columns2, FoldHorizontal, History, Images, Scissors, X } from 'lucide-vue-next'
import { isLayerLocked } from '../../../shared/layers'
import { regionShape } from '../board/art-region'
import { state, assetUrl, execute, page, placeAsset, activeRegionId } from '../editor'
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
const stale = computed(
  () => !!props.targetLayerId && (!target.value || target.value.assetId !== sourceId),
)
const mismatched = computed(
  () =>
    !!source.value &&
    !!candidate.value &&
    (source.value.width !== candidate.value.width ||
      source.value.height !== candidate.value.height),
)
const problem = computed(() => {
  if (!candidate.value || (sourceId && !source.value)) return '图片已移除，请重新选择。'
  if (stale.value) return '目标画稿已变化或不在当前页，请重新比较。'
  if (mismatched.value) return '像素尺寸不同，无法直接替换。可从素材库作为新图层放入。'
  if (page.value && target.value && isLayerLocked(page.value.layers, target.value))
    return '目标图层或上级已锁定，解锁后才能修改。'
  return ''
})
const canSlide = computed(() => !!(source.value && candidate.value && !mismatched.value))
const regions = computed(() =>
  canSlide.value && !target.value?.imageMask && !stale.value ? (target.value?.regions ?? []) : [],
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
  return regionShape(current.points, current.holes, current.inverted)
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
const busy = ref(false)
const disabled = computed(() => busy.value || !!state.value?.busy || !!problem.value)

function move(event: PointerEvent) {
  const control = event.currentTarget as HTMLElement
  if (!control.hasPointerCapture(event.pointerId)) return
  const { left, width } = control.getBoundingClientRect()
  position.value = Math.max(0, Math.min(100, Math.round(((event.clientX - left) * 100) / width)))
}
function begin(event: PointerEvent) {
  if (event.button || !event.isPrimary) return
  const control = event.currentTarget as HTMLElement
  control.focus({ preventScroll: true })
  control.setPointerCapture(event.pointerId)
  move(event)
}
function adjust(event: KeyboardEvent) {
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

async function applyPatch(): Promise<void> {
  if (disabled.value || !target.value || !sourceId || !selectedRegion.value) return
  busy.value = true
  const newLayerId = crypto.randomUUID()
  try {
    await execute({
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
    busy.value = false
  }
}
async function adopt(): Promise<void> {
  if (disabled.value || screen.value === 'patch') return
  busy.value = true
  try {
    if (target.value?.kind === 'image' && sourceId) {
      await execute({
        type: 'image.replace',
        id: target.value.id,
        sourceAssetId: sourceId,
        assetId: props.assetId,
      })
      if (target.value.assetId !== props.assetId) return
    } else if (candidate.value && !(await placeAsset(candidate.value, target.value))) return
    close()
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="candidate-dialog paper-dialog"
    tabindex="-1"
    aria-labelledby="comparison-title"
    @cancel.prevent="!busy && close()"
    @keydown.stop
  >
    <header>
      <History
        v-if="historyVersion"
        :size="18"
      />
      <Images
        v-else
        :size="18"
      />
      <h2 id="comparison-title">{{ historyVersion ? '比较画稿历史版本' : '比较画稿候选' }}</h2>
      <span
        ><template v-if="candidate && !mismatched"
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
          :aria-pressed="screen === 'pair'"
          @click="mode = 'pair'"
        >
          <Columns2 :size="14" />{{ pictures.length > 1 ? '并排' : '画稿' }}
        </button>
        <button
          v-if="canSlide"
          :aria-pressed="screen === 'slider'"
          @click="mode = 'slider'"
        >
          <FoldHorizontal :size="14" />滑动
        </button>
        <button
          v-if="regions.length"
          :aria-pressed="screen === 'patch'"
          :disabled="!selectedRegion"
          :title="selectedRegion ? '查看局部贴回后的效果' : '请先在下方选择选区'"
          @click="mode = 'patch'"
        >
          <Scissors :size="14" />选区效果
        </button>
        <button
          v-if="design?.available"
          :aria-pressed="screen === 'design'"
          @click="mode = 'design'"
        >
          设定对照
        </button>
      </div>
      <button
        aria-label="关闭"
        class="icon-button"
        :disabled="busy"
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
      >
        <img
          :src="assetUrl(item.asset.id)"
          :alt="item.label"
          draggable="false"
        />
        <figcaption>
          <strong>{{ item.label }}</strong>
          <span :title="item.asset.name">{{ item.asset.name }}</span>
          <span v-if="mismatched || item.asset === composition"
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
            :src="assetUrl(source.id)"
            alt="当前画稿"
            class="overlay-left"
          />
          <img
            :src="assetUrl(candidate.id)"
            :alt="label"
            class="overlay-right"
          />
          <i aria-hidden="true"><FoldHorizontal :size="16" /></i>
        </div>
        <svg
          v-else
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
      <p v-if="screen === 'slider'">
        <strong>当前画稿 {{ position }}%</strong>
        拖动分界线或按 ← → 调整，双击居中
        <strong>{{ label }} {{ 100 - position }}%</strong>
      </p>
      <p v-else>预览选区内的{{ label }}，贴回后会新建独立图层，当前画稿保持原样。</p>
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
    <footer>
      <p
        v-if="problem"
        class="warning"
        role="alert"
      >
        {{ problem }}
      </p>
      <template v-else-if="regions.length">
        <div class="region-select">
          <AppSelect
            v-model="regionId"
            aria-label="局部修稿"
            :disabled="busy"
            :options="[
              { value: '', label: '选择需要贴回的选区' },
              ...regions.map((r) => ({ value: r.id, label: r.name })),
            ]"
          />
        </div>
        <button
          v-if="screen !== 'patch'"
          :disabled="disabled || !selectedRegion"
          @click="applyPatch"
        >
          仅贴回此选区
        </button>
      </template>
      <p v-else-if="source">替换后保留图层位置和裁切，可从画稿历史版本恢复。</p>
      <span></span>
      <button
        :disabled="busy"
        @click="close()"
      >
        保留原稿
      </button>
      <button
        v-if="screen === 'patch'"
        class="primary"
        :disabled="disabled"
        @click="applyPatch"
      >
        仅贴回此选区
      </button>
      <button
        v-else
        class="primary"
        :disabled="disabled"
        @click="adopt"
      >
        <template v-if="historyVersion">恢复此版本</template>
        <template v-else>{{ target?.kind === 'panel' ? '放入目标格' : '采用此候选' }}</template>
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
@import url('../board/page-layout-dialog.less');

.candidate-dialog {
  width: min(1130px, 94vw);
  height: min(970px, 91vh);
  grid-template-columns: minmax(0, 1fr);
}

.segmented button[aria-pressed='true'] {
  color: var(--text);
  background: var(--surface-raised);
  box-shadow: none;
}

.candidate-images,
.review-proof,
.design-proof {
  padding: 18px;
  display: grid;
  min-height: 0;
  gap: 14px;
  background: #141518;
}

.candidate-images {
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

.review-proof,
figure {
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
}

.design-proof {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

figure {
  display: grid;
  gap: 12px;
  margin: 0;
}

figcaption,
.review-proof p {
  display: flex;
  align-items: center;
  gap: 12px;
  justify-content: center;
  color: var(--text-muted);
}

strong {
  flex-shrink: 0;
  color: var(--text);
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

figcaption span {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.review-area {
  display: grid;
  place-items: center;
  container-type: size;
}

figure img,
.review-area > svg,
.candidate-overlay img {
  min-height: 0;
  width: 100%;
  height: 100%;
  object-fit: contain;
  pointer-events: none;
}

.candidate-overlay {
  position: relative;
  width: min(100cqw, calc(100cqh * var(--ratio)));
  aspect-ratio: var(--ratio);
  cursor: ew-resize;
  touch-action: none;
  user-select: none;
}

.candidate-overlay img {
  position: absolute;
  inset: 0;
}

.overlay-left {
  clip-path: inset(0 calc(100% - var(--position)) 0 0);
}

.overlay-right {
  clip-path: inset(0 0 0 var(--position));
}

.candidate-overlay i {
  position: absolute;
  inset-block: 0;
  left: var(--position);
  width: 2px;
  transform: translateX(-50%);
  display: grid;
  place-content: center;
  background: #fff;
  box-shadow: 0 0 3px #0009;
}

.candidate-overlay i svg {
  box-sizing: content-box;
  padding: 6px;
  background: #fff;
  color: #222327;
  border-radius: 50%;
  box-shadow: 0 1px 6px #0006;
}

.candidate-overlay:focus-visible {
  outline: none;
}

.candidate-overlay:focus-visible i svg {
  box-shadow:
    0 0 0 2px #17181d,
    0 0 0 4px #ddd;
}

footer {
  flex-wrap: wrap;
}

.region-select {
  width: clamp(155px, 22vw, 255px);
}

@media (width <= 820px) {
  header {
    flex-wrap: wrap;
  }

  header .segmented {
    order: 1;
    width: 100%;
  }
}
</style>
