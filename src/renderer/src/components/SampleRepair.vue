<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import type { Asset, Layer } from '../../../shared/model'
import type { ImageMask } from '../../../shared/regions'
import { assetUrl, execute, error, state } from '../editor'
import { inlineAsset } from '../print-page'
import { boundaryTone } from '../sample-tone'
import ImageArtwork from './ImageArtwork.vue'
const props = defineProps<{
  layer: Layer
  region: ImageMask & { id?: string; name?: string }
  asset: Asset
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const dx = ref(props.layer.sample?.dx ?? 0)
const dy = ref(props.layer.sample?.dy ?? 0)
const match = ref(props.layer.sample?.matchTone ?? true)
const message = ref('')
const saving = ref(false)
const image = shallowRef<HTMLImageElement>()
const vertices = computed(() =>
  props.region.points.map(([x, y]) => [x * props.asset.width, y * props.asset.height]),
)
const bounds = computed(() => {
  const xs = vertices.value.map((p) => p[0])
  const ys = vertices.value.map((p) => p[1])
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  }
})
const valid = computed(() => {
  const { left, top, right, bottom } = bounds.value
  return (
    Number.isInteger(dx.value) &&
    Number.isInteger(dy.value) &&
    (dx.value !== 0 || dy.value !== 0) &&
    left + dx.value >= 0 &&
    right + dx.value <= props.asset.width &&
    top + dy.value >= 0 &&
    bottom + dy.value <= props.asset.height
  )
})
const sample = computed<NonNullable<Layer['sample']>>(() => ({
  dx: dx.value,
  dy: dy.value,
  matchTone: match.value,
  tone:
    image.value && valid.value && match.value
      ? boundaryTone(image.value, props.region.points, dx.value, dy.value)
      : [0, 0, 0],
}))
const base = computed<Layer>(() => ({
  ...props.layer,
  width: props.asset.width,
  height: props.asset.height,
  sourceCrop: undefined,
  sample: undefined,
  imageMask: undefined,
}))
const patch = computed<Layer>(() => ({
  ...base.value,
  imageMask: props.region,
  sample: sample.value,
}))
const crop = computed(() => {
  const b = bounds.value
  const s = Math.max(b.right - b.left, b.bottom - b.top, 20) * 1.7
  return [(b.left + b.right - s) / 2, (b.top + b.bottom - s) / 2, s, s].join(' ')
})
function pick(e: PointerEvent) {
  const matrix = (e.currentTarget as SVGSVGElement).getScreenCTM()
  if (!matrix) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
  const b = bounds.value
  dx.value = Math.round(p.x - (b.left + b.right) / 2)
  dy.value = Math.round(p.y - (b.top + b.bottom) / 2)
}
async function apply() {
  if (!valid.value || !image.value || saving.value) return
  saving.value = true
  try {
    if (props.layer.sample) {
      await execute({ type: 'layer.update', id: props.layer.id, patch: { sample: sample.value } })
    } else if (props.region.id)
      await execute({
        type: 'layer.extract',
        id: props.layer.id,
        sourceAssetId: props.asset.id,
        regionId: props.region.id,
        newLayerId: crypto.randomUUID(),
        sample: sample.value,
      })
    if (error.value) message.value = error.value
    else emit('close')
  } finally {
    saving.value = false
  }
}
onMounted(async () => {
  dialog.value?.showModal()
  try {
    const decoded = new Image()
    decoded.src = await inlineAsset(assetUrl(props.asset.id))
    await decoded.decode()
    image.value = decoded
  } catch (e) {
    message.value = e instanceof Error ? e.message : String(e)
  }
})
</script>
<template>
  <dialog
    ref="dialog"
    class="sample-repair"
    aria-label="选区取样修补"
    @close="emit('close')"
    @keydown.stop
  >
    <header>
      <h2>取样修补 · {{ region.name ?? layer.name }}</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p>点击干净纹理的中心取样。实线是待修区，虚线是取样区。</p>
    <svg
      class="source-map"
      aria-label="从原图选取纹理"
      :viewBox="`0 0 ${asset.width} ${asset.height}`"
      @pointerdown="pick"
    >
      <image
        :href="assetUrl(asset.id)"
        :width="asset.width"
        :height="asset.height"
      />
      <polygon
        :points="vertices.map((p) => p.join(',')).join(' ')"
        fill="none"
        stroke="#e76c95"
        stroke-width="2"
        vector-effect="non-scaling-stroke"
      />
      <polygon
        v-if="valid"
        :points="vertices.map(([x, y]) => [x + dx, y + dy].join(',')).join(' ')"
        fill="none"
        stroke="#59daca"
        stroke-width="2"
        stroke-dasharray="4 3"
        vector-effect="non-scaling-stroke"
      />
    </svg>
    <div class="repair-controls">
      <label
        >水平取样偏移（像素）<input
          v-model.number="dx"
          type="number"
          step="1"
      /></label>
      <label
        >垂直取样偏移（像素）<input
          v-model.number="dy"
          type="number"
          step="1"
      /></label>
      <label
        ><input
          v-model="match"
          type="checkbox"
        />匹配边缘色调</label
      >
    </div>
    <div class="repair-pair">
      <figure>
        <svg
          :viewBox="crop"
          aria-label="底稿局部"
        >
          <ImageArtwork :layer="base" />
        </svg>
        <figcaption>底稿局部</figcaption>
      </figure>
      <figure>
        <svg
          :viewBox="crop"
          aria-label="修补预览"
        >
          <ImageArtwork :layer="base" />
          <ImageArtwork
            v-if="valid && image"
            :layer="patch"
          />
        </svg>
        <figcaption>修补预览</figcaption>
      </figure>
    </div>
    <p
      v-if="message"
      role="alert"
    >
      {{ message }}
    </p>
    <p
      v-else-if="!valid"
      role="status"
    >
      {{ dx || dy ? '取样轮廓须在原图以内。' : '请选择取样位置。' }}
    </p>
    <button
      :disabled="!image || !valid || saving || state?.busy"
      @click="apply"
    >
      {{ layer.sample ? '保存取样修改' : '建立取样修补图层' }}
    </button>
  </dialog>
</template>
<style scoped lang="less">
.sample-repair {
  width: min(660px, 92vw);
  max-height: 90vh;
  overflow: auto;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  color: var(--text);
  background: #25262b;
}

.sample-repair::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
.repair-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

h2 {
  margin: 0;
  font-size: 16px;
}

.source-map {
  width: 100%;
  height: 24vh;
  background: #17181c;
  cursor: crosshair;
  touch-action: none;
}

.repair-controls {
  flex-wrap: wrap;
  margin-block: 8px;
}

.repair-controls input[type='number'] {
  width: 85px;
}

.repair-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

figure {
  margin: 0;
}

figure svg {
  width: 100%;
  height: 23vh;
  background: #191a1d;
}

figcaption {
  font-size: 12px;
}
</style>
