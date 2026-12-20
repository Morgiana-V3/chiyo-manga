<template>
  <section class="view--reference-view-picker reference-picker content-section">
    <label class="field-label"
      >{{ label }}取景<Dropdown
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
        class="control-btn"
        type="button"
        :disabled="state?.busy"
        @click="edit({ isCopy: true })"
      >
        新建取景</button
      ><button
        v-if="current"
        class="control-btn"
        type="button"
        :disabled="state?.busy"
        @click="edit({ isCopy: false })"
      >
        调整取景</button
      ><button
        v-if="current"
        class="control-btn"
        type="button"
        :disabled="state?.busy"
        @click="
          commandService.execute({ type: 'asset.view.remove', id: asset.id, viewId: current.id })
        "
      >
        移除取景
      </button>
    </div>
    <dialog
      v-if="draft"
      ref="dialog"
      class="dialog-panel"
      aria-label="编辑参考图取景"
      @cancel.prevent="dismiss"
      @input="message = ''"
      @keydown.stop="saveShortcut($event, save)"
    >
      <header class="section-heading-row">
        <h2
          class="section-title"
          :title="asset.name"
        >
          {{ asset.name }} · 参考取景
        </h2>
        <button
          class="control-btn"
          type="button"
          :disabled="isSaving"
          @click="restore"
        >
          复位范围
        </button>
        <button
          class="control-btn"
          type="button"
          :disabled="isSaving"
          @click="dismiss"
        >
          关闭
        </button>
      </header>
      <p class="desc-text">在设计稿上拖出要发送的区域，可按原图像素微调。</p>
      <svg
        class="crop-map vector-img"
        :viewBox="`0 0 ${asset.width} ${asset.height}`"
        aria-label="拖动框选参考图"
        @pointerdown="start"
        @pointermove="draw"
        @pointerup="finish"
        @pointercancel="cancelDraw"
        @lostpointercapture="cancelDraw"
      >
        <image
          :href="assetUrl(asset.id)"
          :width="asset.width"
          :height="asset.height"
        />
        <path
          v-if="shade"
          :d="shade"
          fill-rule="evenodd"
          fill="#0c0d17a1"
          pointer-events="none"
        />
        <rect
          v-if="shade"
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
      <label class="field-label"
        >取景名称<input
          v-model="draft.name"
          class="field-input"
          autofocus
          :disabled="isSaving"
          placeholder="例如：侧脸、发饰、衣领"
          maxlength="100"
      /></label>
      <label
        v-if="asset.kind !== 'artwork'"
        class="field-label"
        >逐格必核特征<input
          v-model="draft.requirement"
          class="field-input"
          :disabled="isSaving"
          maxlength="240"
          placeholder="例如：两束翘发由同一发根向两侧张开"
      /></label>
      <p
        v-if="draft.requirement?.trim()"
        class="desc-text"
      >
        所有引用这份设计稿的正式画格都会列出这项核对。
      </p>
      <div class="crop-fields">
        <label
          v-for="[key, title] in fields"
          :key="key"
          class="field-label"
          >{{ title }}（像素）<input
            v-model.number="draft[key]"
            class="field-input"
            :disabled="isSaving"
            :aria-invalid="invalid(key) || undefined"
            type="number"
            step="1"
            :min="key === 'width' || key === 'height' ? 1 : 0"
        /></label>
      </div>
      <footer class="section-footer">
        <span
          class="item-text"
          :role="message || !shade ? 'alert' : 'status'"
          >{{ message || hint || asset.width + ' × ' + asset.height + ' px 原图' }}</span
        >
        <button
          type="button"
          class="primary control-btn"
          :disabled="!isValid || state?.busy || isSaving || !!origin"
          aria-keyshortcuts="Control+S"
          @click="save"
        >
          {{ isSaving ? '保存中…' : '保存并使用取景' }}
        </button>
      </footer>
    </dialog>
  </section>
</template>

<script lang="ts" setup>
/** 选择参考图的使用范围，支持打开取景编辑器并确认局部裁切。 */
import { computed, nextTick, ref, watch } from 'vue'

import { saveShortcut, useDialogDraft } from '@/renderer/src/hook/dialog-draft'
import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { fitsImage, type Asset, type ReferenceView } from '@/shared/model'
import { assetUrl, state, commandService } from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

import ReferenceCropPreview from './ReferenceCropPreview.vue'

const props = defineProps<{ asset: Asset; label: string }>()
const selectedId = defineModel<string>({ required: true })
const current = computed(() => props.asset.referenceViews?.find((v) => v.id === selectedId.value))
const dialog = ref<HTMLDialogElement>()

const closed = () => {
  draft.value = undefined
  origin.value = undefined
}

const close = useAnimatedDialog(dialog, closed)
const draft = ref<ReferenceView>()
const origin = ref<[number, number]>()
const message = ref('')
const isSaving = ref(false)
const initial = ref<ReferenceView>()
const beforeDrag = ref<ReferenceView>()
const edits = useDialogDraft('参考图取景', () => draft.value, close)
const cancelDraw = () => {
  if (origin.value && beforeDrag.value) {
    draft.value = { ...beforeDrag.value }
  }
  origin.value = undefined
  beforeDrag.value = undefined
}
const dismiss = () => {
  if (isSaving.value) return
  if (origin.value) {
    cancelDraw()
  } else {
    edits.dismiss()
  }
}
const restore = () => {
  if (initial.value && draft.value) {
    const { left, top, width, height } = initial.value
    Object.assign(draft.value, { left, top, width, height })
    message.value = ''
  }
}
watch(
  () => props.asset.referenceViews,
  () => {
    if (selectedId.value && !current.value) {
      selectedId.value = ''
    }
  },
)
const fields = [
  ['left', '左'],
  ['top', '上'],
  ['width', '宽'],
  ['height', '高'],
] as const
type CropKey = (typeof fields)[number][0]
const invalid = (key: CropKey) => {
  const v = draft.value
  if (!v) return false
  const min = key === 'left' || key === 'top' ? 0 : 1
  const max = key === 'left' || key === 'width' ? props.asset.width : props.asset.height
  return !Number.isInteger(v[key]) || v[key] < min || v[key] > max - 1 + min
}
const hint = computed(() => {
  const v = draft.value
  if (!v) return ''
  if (fields.some(([key]) => invalid(key))) return '请填写整数坐标，宽和高至少为 1 像素'
  if (!fitsImage(v, props.asset)) return '取景超出原图，请减小偏移或尺寸'
  if (!v.name.trim()) return '填写取景名称后即可保存'
  return ''
})
const isValid = computed(() => !!draft.value && !hint.value)
const shade = computed(() => {
  const v = draft.value
  if (!v || fields.some(([key]) => invalid(key)) || !fitsImage(v, props.asset)) return ''
  return `M0 0H${props.asset.width}V${props.asset.height}H0Z M${v.left} ${v.top}h${v.width}v${v.height}h-${v.width}Z`
})
const edit = async ({ isCopy }: { isCopy: boolean }) => {
  const source = current.value
  draft.value = {
    left: source?.left ?? 0,
    top: source?.top ?? 0,
    width: source?.width ?? props.asset.width,
    height: source?.height ?? props.asset.height,
    id: isCopy || !source ? crypto.randomUUID() : source.id,
    name: isCopy ? '' : (source?.name ?? ''),
    requirement: isCopy ? undefined : source?.requirement,
  }
  message.value = ''
  initial.value = { ...draft.value }
  edits.markSaved()
  await nextTick()
  dialog.value?.showModal()
}
const position = (event: PointerEvent): [number, number] => {
  const matrix = (event.currentTarget as SVGSVGElement).getScreenCTM()!
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
  return [
    Math.max(0, Math.min(props.asset.width, Math.round(p.x))),
    Math.max(0, Math.min(props.asset.height, Math.round(p.y))),
  ]
}
const start = (event: PointerEvent) => {
  if (event.button !== 0 || !event.isPrimary || !draft.value || isSaving.value) return
  beforeDrag.value = { ...draft.value }
  message.value = ''
  origin.value = position(event)
  ;(event.currentTarget as SVGSVGElement).setPointerCapture(event.pointerId)
}
const draw = (event: PointerEvent) => {
  if (!origin.value || !draft.value) return
  const [x, y] = position(event)
  const [sx, sy] = origin.value
  if (x === sx || y === sy) {
    if (beforeDrag.value) {
      draft.value = { ...beforeDrag.value }
    }
    return
  }
  Object.assign(draft.value, {
    left: Math.min(sx, x),
    top: Math.min(sy, y),
    width: Math.abs(x - sx),
    height: Math.abs(y - sy),
  })
}
const finish = (event: PointerEvent) => {
  draw(event)
  beforeDrag.value = undefined
  origin.value = undefined
}

const save = async () => {
  if (!isValid.value || !draft.value || origin.value || isSaving.value || state.value?.busy) return
  isSaving.value = true
  const id = draft.value.id
  const operationResult = await commandService.execute({
    type: 'asset.view.set',
    id: props.asset.id,
    view: {
      ...draft.value,
      name: draft.value.name.trim(),
      requirement: draft.value.requirement?.trim() || undefined,
    },
  })
  isSaving.value = false
  if (!operationResult.success) {
    message.value = operationResult.message
    return
  }
  selectedId.value = id
  close()
}
</script>

<style lang="less" scoped>
:where(.view--reference-view-picker) {
  &.reference-picker {
    margin: 6px 0 12px;
  }

  .chosen-view {
    display: block;
    width: 100%;
    height: 82px;
    background: #15161a;
  }

  .dialog-panel {
    width: min(650px, 90vw);
    max-height: 90vh;
    padding: 16px;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--surface);
    color: var(--text);
  }

  .dialog-panel::backdrop {
    background: rgb(0 0 0 / 65%);
  }

  .section-heading-row,
  .section-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .section-footer {
    position: sticky;
    bottom: 0;
    padding: 10px 0 0;
    border-top: 1px solid var(--line);
    background: var(--surface);
  }

  .section-footer .item-text {
    font-size: 12px;
    color: var(--text-muted);
    overflow-wrap: anywhere;
  }

  .section-footer [role='alert'] {
    color: var(--danger-text);
  }

  .section-heading-row .control-btn,
  .section-footer .control-btn {
    flex: none;
  }

  .section-title {
    flex: 1;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    font-size: 16px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .crop-map {
    display: block;
    width: 100%;
    height: clamp(116px, 34vh, 410px);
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

  .crop-fields .field-input {
    width: 100%;
  }
}
</style>
