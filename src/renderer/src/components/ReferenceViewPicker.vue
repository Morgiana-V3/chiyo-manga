<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import AppSelect from './AppSelect.vue'
import { computed, nextTick, ref, watch } from 'vue'
import { fitsImage, type Asset, type ReferenceView } from '../../../shared/model'
import { assetUrl, error, execute, state } from '../editor'
import ReferenceCropPreview from './ReferenceCropPreview.vue'
const props = defineProps<{ asset: Asset; label: string }>()
const selectedId = defineModel<string>({ required: true })
const current = computed(() => props.asset.referenceViews?.find((v) => v.id === selectedId.value))
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, closed)
const draft = ref<ReferenceView>()
const origin = ref<[number, number]>()
const message = ref('')
watch(
  () => props.asset.referenceViews,
  () => {
    if (selectedId.value && !current.value) selectedId.value = ''
  },
)
const fields = [
  ['left', '左'],
  ['top', '上'],
  ['width', '宽'],
  ['height', '高'],
] as const
const valid = computed(() => {
  const v = draft.value
  return (
    !!v &&
    v.name.trim().length > 0 &&
    fields.every(([key]) => Number.isInteger(v[key]) && v[key] >= 0) &&
    v.width > 0 &&
    v.height > 0 &&
    fitsImage(v, props.asset)
  )
})
async function edit(copy: boolean) {
  const source = current.value
  draft.value = {
    left: source?.left ?? 0,
    top: source?.top ?? 0,
    width: source?.width ?? props.asset.width,
    height: source?.height ?? props.asset.height,
    id: copy || !source ? crypto.randomUUID() : source.id,
    name: copy ? '' : (source?.name ?? ''),
    requirement: copy ? undefined : source?.requirement,
  }
  message.value = ''
  await nextTick()
  dialog.value?.showModal()
}
function position(event: PointerEvent): [number, number] {
  const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM()!
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return [
    Math.max(0, Math.min(props.asset.width, Math.round(p.x))),
    Math.max(0, Math.min(props.asset.height, Math.round(p.y))),
  ]
}
function start(event: PointerEvent) {
  if (event.button !== 0 || !draft.value) return
  origin.value = position(event)
  ;(event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId)
}
function draw(event: PointerEvent) {
  if (!origin.value || !draft.value) return
  const [x, y] = position(event)
  const [sx, sy] = origin.value
  Object.assign(draft.value, {
    left: Math.min(sx, x),
    top: Math.min(sy, y),
    width: Math.abs(x - sx),
    height: Math.abs(y - sy),
  })
}
function finish(event: PointerEvent) {
  draw(event)
  origin.value = undefined
}
function closed() {
  draft.value = undefined
  origin.value = undefined
}
async function save() {
  if (!valid.value || !draft.value) return
  const id = draft.value.id
  await execute({
    type: 'asset.view.set',
    id: props.asset.id,
    view: { ...draft.value, requirement: draft.value.requirement?.trim() || undefined },
  })
  if (error.value) {
    message.value = error.value
    return
  }
  selectedId.value = id
  close()
}
</script>
<template>
  <section class="reference-picker">
    <label
      >{{ label }}取景<AppSelect
        v-model="selectedId"
        :aria-label="label + '取景'"
        :options="[
          { value: '', label: '整张素材' },
          ...(asset.referenceViews ?? []).map((v) => ({
            value: v.id,
            label: v.name + ' · ' + v.width + ' × ' + v.height,
          })),
        ]"
    /></label>
    <ReferenceCropPreview
      v-if="current"
      class="chosen-view"
      :asset="asset"
      :crop="current"
      :label="label + '取景预览'"
    />
    <div class="button-row">
      <button
        type="button"
        :disabled="state?.busy"
        @click="edit(true)"
      >
        新建取景</button
      ><button
        v-if="current"
        type="button"
        :disabled="state?.busy"
        @click="edit(false)"
      >
        调整取景</button
      ><button
        v-if="current"
        type="button"
        :disabled="state?.busy"
        @click="execute({ type: 'asset.view.remove', id: asset.id, viewId: current.id })"
      >
        移除取景
      </button>
    </div>
    <dialog
      v-if="draft"
      ref="dialog"
      aria-label="编辑参考图取景"
      @cancel.prevent="close()"
      @keydown.stop
    >
      <header>
        <h2>{{ asset.name }} · 参考取景</h2>
        <button @click="close()">关闭</button>
      </header>
      <p>在设计稿上拖出要发送的区域，可按原图像素微调。</p>
      <svg
        class="crop-map"
        :viewBox="`0 0 ${asset.width} ${asset.height}`"
        aria-label="拖动框选参考图"
        @pointerdown="start"
        @pointermove="draw"
        @pointerup="finish"
        @pointercancel="origin = undefined"
      >
        <image
          :href="assetUrl(asset.id)"
          :width="asset.width"
          :height="asset.height"
        />
        <rect
          :x="draft.left"
          :y="draft.top"
          :width="draft.width"
          :height="draft.height"
          fill="none"
          stroke="#e65b92"
          stroke-width="2"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <label
        >取景名称<input
          v-model="draft.name"
          maxlength="100"
      /></label>
      <label v-if="asset.kind !== 'artwork'"
        >逐格必核特征<input
          v-model="draft.requirement"
          maxlength="240"
          placeholder="例如：两束翘发由同一发根向两侧张开"
      /></label>
      <p v-if="draft.requirement?.trim()">所有引用这份设计稿的正式画格都会列出这项核对。</p>
      <div class="crop-fields">
        <label
          v-for="[key, title] in fields"
          :key="key"
          >{{ title }}（像素）<input
            v-model.number="draft[key]"
            type="number"
            step="1"
            :min="key === 'width' || key === 'height' ? 1 : 0"
        /></label>
      </div>
      <p
        v-if="message"
        role="alert"
      >
        {{ message }}
      </p>
      <button
        :disabled="!valid || state?.busy"
        @click="save"
      >
        保存并使用取景
      </button>
    </dialog>
  </section>
</template>
<style scoped lang="less">
.reference-picker {
  margin: 6px 0 12px;
}

.chosen-view {
  display: block;
  width: 100%;
  height: 82px;
  background: #15161a;
}

dialog {
  width: min(650px, 90vw);
  max-height: 90vh;
  overflow: auto;
  padding: 16px;
  border: 1px solid var(--line);
  border-radius: 8px;
  color: var(--text);
  background: #25262b;
}

dialog::backdrop {
  background: rgb(0 0 0 / 65%);
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

h2 {
  margin: 0;
  font-size: 16px;
}

.crop-map {
  display: block;
  width: 100%;
  height: 40vh;
  background: #16171a;
  cursor: crosshair;
  touch-action: none;
}

.crop-fields {
  display: grid;
  gap: 8px;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  margin: 10px 0;
}

.crop-fields input {
  width: 100%;
}
</style>
