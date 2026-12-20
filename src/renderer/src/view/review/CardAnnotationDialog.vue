<template>
  <dialog
    ref="dialog"
    class="view--card-annotation-dialog card-annotation paper-dialog dialog-panel"
    aria-label="卡片批注修图"
    :aria-busy="isSaving"
    @cancel.prevent="requestCancel"
    @keydown.stop="keys"
  >
    <header class="section-heading-row">
      <h2 class="section-title">{{ existing ? '编辑批注' : '批注修图' }}</h2>
      <span
        class="item-text"
        :title="asset.name"
        >{{ asset.name }}{{ existing ? ' · #' + existing.index : '' }}</span
      >
      <button
        type="button"
        class="icon-button control-btn"
        aria-label="关闭批注"
        :disabled="isSaving"
        @click="edits.dismiss()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="order-body">
      <section class="content-section">
        <svg
          ref="svg"
          class="vector-img"
          role="img"
          aria-label="修改区域预览"
          :class="{ 'is-whole': isWhole }"
          :viewBox="`0 0 ${frame.width} ${frame.height}`"
          @pointerdown="down"
          @pointermove="move"
          @pointerup="move"
        >
          <svg
            class="vector-img"
            :width="frame.width"
            :height="frame.height"
            overflow="hidden"
          >
            <image
              :x="-frame.left"
              :y="-frame.top"
              :width="asset.width"
              :height="asset.height"
              :href="assetUrl(asset.id)"
            />
          </svg>
          <g
            fill="#e87ca045"
            stroke="#e87ca0"
            :stroke-width="Math.min(frame.width, frame.height) * 0.005"
          >
            <rect
              v-if="region?.rect"
              :x="region.rect[0] * frame.width"
              :y="region.rect[1] * frame.height"
              :width="region.rect[2] * frame.width"
              :height="region.rect[3] * frame.height"
            />
            <circle
              v-else-if="shape === 'circle' && pin"
              :cx="pin[0] * frame.width"
              :cy="pin[1] * frame.height"
              :r="radius * Math.min(frame.width, frame.height)"
            />
            <polygon
              v-else-if="shape === 'polygon'"
              :points="
                points.map((p) => [p[0] * frame.width, p[1] * frame.height].join(',')).join(' ')
              "
            />
            <template v-if="shape === 'polygon' && !isWhole">
              <circle
                v-for="([x, y], i) in points"
                :key="i"
                :cx="x * frame.width"
                :cy="y * frame.height"
                :r="Math.min(frame.width, frame.height) * 0.011"
                fill="white"
                stroke="#c94874"
              />
            </template>
          </g>
        </svg>
        <div class="annotation-help">
          <p
            class="desc-text"
            role="status"
          >
            {{ hint }}
          </p>
          <button
            v-if="!isWhole && shape === 'polygon'"
            class="control-btn"
            type="button"
            :disabled="!points.length || isSaving"
            data-tooltip="撤回顶点"
            data-shortcut="Ctrl+Z"
            @click="points.pop()"
          >
            <Undo2 :size="14" />撤回顶点
          </button>
        </div>
      </section>
      <aside class="side-content">
        <div
          class="annotation-tools"
          role="group"
          aria-label="选区形状"
          @keydown="navigateChoices({ event: $event })"
        >
          <button
            v-for="(label, key) in { circle: '圆形 Pin', rect: '矩形框', polygon: '多边形' }"
            :key="key"
            class="control-btn"
            type="button"
            :disabled="isSaving"
            :aria-pressed="!isWhole && shape === key"
            @click="selectShape(key)"
          >
            {{ label }}
          </button>
          <button
            class="control-btn"
            type="button"
            :aria-pressed="isWhole"
            :disabled="isSaving"
            @click="isWhole = true"
          >
            整图
          </button>
        </div>
        <label
          v-if="!isWhole && shape === 'circle'"
          class="field-label"
        >
          <span class="item-text"
            >Pin 半径 <small class="tip-text">{{ Math.round(radius * 100) }}%</small></span
          >
          <input
            v-model.number="radius"
            class="field-input"
            type="range"
            :disabled="isSaving"
            min=".01"
            max=".5"
            step=".01"
          />
        </label>
        <label class="field-label">
          <span class="item-text"
            >修改指令 <small class="tip-text">{{ prompt.length }} / 4000</small></span
          >
          <textarea
            v-model="prompt"
            class="memo-input"
            rows="5"
            :readonly="isSaving"
            maxlength="4000"
            placeholder="例如，保留人物姿势，修正右手手指。"
          />
        </label>
        <label class="field-label"
          >参考图<Dropdown
            v-model="reference"
            aria-label="批注参考图"
            :options="options"
            :disabled="isSaving"
        /></label>
        <p
          v-if="failed"
          class="warning desc-text"
          role="alert"
        >
          {{ failed }}
        </p>
      </aside>
    </div>
    <footer class="section-footer">
      <span
        class="item-text"
        :class="{ 'is-missing': !!reason }"
        role="status"
        >{{ reason || '保存后可继续编辑。提交修图将使用服务额度。' }}</span
      >
      <button
        class="control-btn"
        type="button"
        :disabled="isSaving || !!reason"
        data-tooltip="保存批注，稍后提交"
        data-shortcut="Ctrl+S"
        aria-keyshortcuts="Control+S"
        @click="submit({ isPush: false })"
      >
        保存批注
      </button>
      <button
        type="button"
        class="primary control-btn"
        :disabled="isSaving || !!reason"
        data-tooltip="将图片和修改指令发送给修图服务"
        @click="submit({ isPush: true })"
      >
        提交修图
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 在卡片原图上创建和编辑局部批注，绑定修改说明与参考图片。 */
import { computed, onMounted, ref } from 'vue'
import { X, Undo2 } from 'lucide-vue-next'

import { cardImageId, isAnnotationCard, allBoardItems } from '@/shared/board/element'
import type { AnnotationRegion, PageAnnotation } from '@/shared/review/annotations'
import { type Point, area } from '@/shared/panel/panel-geometry'
import {
  assetUrl,
  state,
  commandService,
  annotationService,
  editorFeedback,
} from '@/renderer/src/service/editor'
import { saveShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{ cardId: string; draftId?: string }>()
const emit = defineEmits<{ close: [] }>()
const project = state.value!.project
const card = allBoardItems(project).find((i) => i.id === props.cardId)!
const existing = isAnnotationCard(card)
  ? card.annotations?.find((a) => a.id === props.draftId)
  : undefined
const source = existing?.cardSource
const asset = project.assets.find((a) => a.id === (source?.assetId ?? cardImageId(card)))!
const selectedView =
  card.kind === 'image' ? asset.referenceViews?.find((v) => v.id === card.viewId) : undefined
const view = source ? source.view : selectedView
const frame = view ?? { left: 0, top: 0, width: asset.width, height: asset.height }
const dialog = ref<HTMLDialogElement>()
const svg = ref<SVGSVGElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const initial = existing?.region
const rect = initial?.rect
const shape = ref<AnnotationRegion['shape']>(initial?.shape ?? 'circle')
const isWhole = ref(existing?.mode === 'whole-panel')
const prompt = ref(existing?.prompt ?? '')
const defaultReference = existing?.references.find((r) => r.role === 'style')
const reference = ref(defaultReference?.assetId ?? '')
const pin = ref<Point | undefined>(initial?.shape === 'circle' ? initial.center : undefined)
const start = ref<Point | undefined>(rect ? [rect[0], rect[1]] : undefined)
const cursor = ref<Point | undefined>(rect ? [rect[0] + rect[2], rect[1] + rect[3]] : undefined)
const points = ref<Point[]>((initial?.points ?? []).map(([x, y]) => [x, y]))
const radius = ref(initial?.radius ?? 0.1)
const isSaving = ref(false)
const failed = ref('')
const edits = useDialogDraft(
  '图片批注',
  () => [
    shape.value,
    isWhole.value,
    prompt.value,
    reference.value,
    pin.value,
    start.value,
    cursor.value,
    points.value,
    radius.value,
  ],
  close,
)
const options = computed(() => [
  { label: '无参考图', value: '' },
  ...(state.value?.project.assets ?? []).map((a) => ({ label: a.name, value: a.id })),
])
const region = computed((): AnnotationRegion | undefined => {
  const a = start.value
  const b = cursor.value
  if (isWhole.value) return { shape: 'rect', center: [0.5, 0.5], rect: [0, 0, 1, 1] }
  if (shape.value === 'polygon') {
    const ring = points.value
    if (ring.length < 3 || area(ring) < 0.00001) return
    return {
      shape: 'polygon',
      points: ring,
      center: [
        ring.reduce((n, p) => n + p[0], 0) / ring.length,
        ring.reduce((n, p) => n + p[1], 0) / ring.length,
      ],
    }
  }
  if (shape.value === 'circle')
    return pin.value ? { shape: 'circle', center: pin.value, radius: radius.value } : undefined
  if (!a || !b) return
  const w = Math.abs(a[0] - b[0])
  const h = Math.abs(a[1] - b[1])
  if (w < 0.01 || h < 0.01) return
  return {
    shape: 'rect',
    center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
    rect: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), w, h],
  }
})
const selectShape = (next: AnnotationRegion['shape']) => {
  isWhole.value = false
  shape.value = next
}
const hint = computed(() => {
  if (isWhole.value) return '已选择整张图片'
  if (shape.value === 'circle') return pin.value ? '再次点击可移动圆心' : '点击画面标记修改位置'
  if (shape.value === 'rect') return region.value ? '拖动可重新框选' : '按住鼠标拖出矩形选区'
  const count = points.value.length
  if (count === 128) return '已达 128 个顶点，可撤回重选'
  if (count < 3) return '点击画面添加顶点，至少 3 个 · 已选 ' + count + ' 个'
  return region.value ? '已选 ' + count + ' 个顶点' : '顶点未围出有效区域，请调整选区'
})
const reason = computed(() => {
  if (!region.value) return '请先在图片上选择修改区域'
  return !prompt.value.trim() ? '请填写修改指令' : ''
})
const keys = (e: KeyboardEvent) => {
  saveShortcut(e, () => submit({ isPush: false }))
  if (
    isSaving.value ||
    e.isComposing ||
    !e.ctrlKey ||
    e.shiftKey ||
    e.key.toLowerCase() !== 'z' ||
    (e.target as HTMLElement).matches('input,textarea,[contenteditable]') ||
    isWhole.value ||
    shape.value !== 'polygon' ||
    !points.value.length
  )
    return
  e.preventDefault()
  points.value.pop()
}
const position = (event: PointerEvent): Point => {
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(
    svg.value!.getScreenCTM()!.inverse(),
  )
  return [p.x / frame.width, p.y / frame.height]
}
const down = (e: PointerEvent) => {
  if (e.button || isWhole.value || isSaving.value || !e.isPrimary) return
  const p = position(e)
  if (p.some((v) => v < 0 || v > 1)) return
  if (shape.value === 'circle') {
    pin.value = p
    return
  }
  if (shape.value === 'polygon') {
    if (points.value.length < 128) {
      points.value.push(p)
    }
    return
  }
  start.value = p
  cursor.value = p
  svg.value?.setPointerCapture(e.pointerId)
}
const move = (e: PointerEvent) => {
  if (svg.value?.hasPointerCapture(e.pointerId)) {
    const [x, y] = position(e)
    cursor.value = [Math.max(0, Math.min(1, x)), Math.max(0, Math.min(1, y))]
  }
}
const submit = async ({ isPush }: { isPush: boolean }) => {
  if (!region.value || !prompt.value.trim() || isSaving.value || !isAnnotationCard(card)) return
  if (props.draftId && !existing) return
  isSaving.value = true
  failed.value = ''
  try {
    const now = new Date().toISOString()
    const annotation: PageAnnotation = {
      id: existing?.id ?? crypto.randomUUID(),
      index: 1 + Math.max(0, ...(card.annotations ?? []).map((a) => a.index)),
      cardSource: { assetId: asset.id, view },
      panelId: null,
      region: region.value,
      mode: isWhole.value ? 'whole-panel' : 'local',
      sourceMode: 'canvas',
      status: 'draft',
      prompt: prompt.value.trim(),
      references: [
        ...(existing?.references ?? []).filter((r) => r !== defaultReference),
        ...(reference.value
          ? [
              reference.value === defaultReference?.assetId
                ? defaultReference
                : { assetId: reference.value, role: 'style' as const },
            ]
          : []),
      ],
      createdAt: now,
      updatedAt: now,
      candidateAssetIds: [],
    }
    let operationResult: Awaited<ReturnType<typeof commandService.execute>>
    if (existing) {
      const { mode, prompt, region, references } = annotation
      operationResult = await commandService.execute({
        type: 'board.annotation.edit-draft',
        cardId: card.id,
        annotationId: existing.id,
        patch: { mode, prompt, region, references },
      })
    } else {
      operationResult = await commandService.execute({
        type: 'board.annotation.add',
        cardId: card.id,
        annotation,
      })
    }
    if (!operationResult.success) {
      failed.value = operationResult.message
      return
    }
    edits.markSaved()
    close()
    if (isPush) {
      await annotationService.enqueueAnnotations([annotation.id], card.id)
    } else {
      editorFeedback.notifyUndo(
        existing ? '已更新待提交批注' : '已保存批注，可在待提交列表中继续编辑',
      )
    }
  } finally {
    isSaving.value = false
  }
}
onMounted(() => dialog.value?.showModal())

const requestCancel = createCancelHandler(isSaving, edits.dismiss)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--card-annotation-dialog) {
  &.card-annotation {
    width: min(942px, 95vw);
    height: min(720px, 92vh);
  }

  .content-section > :where(.vector-img, .lucide) {
    width: 100%;
    height: 100%;
    min-height: 0;
    cursor: crosshair;
    touch-action: none;

    &.is-whole {
      cursor: default;
    }
  }

  .annotation-help {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    min-height: 32px;
  }

  .side-content {
    display: flex;
    flex-direction: column;
    gap: 14px;
    overflow: auto;
    overscroll-behavior: contain;
  }

  .annotation-tools {
    display: grid;
    gap: 5px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .control-btn[aria-pressed='true'] {
    border-color: var(--accent);
    background: var(--accent-soft);
    color: var(--accent);
  }

  .field-label {
    display: grid;
    gap: 6px;
    margin: 0;
  }

  .field-label > .item-text {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
  }

  .tip-text {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .memo-input {
    width: 100%;
    min-height: 66px;
    max-height: 42vh;
    resize: vertical;
  }

  .section-footer > .item-text {
    line-height: 1.45;
    white-space: normal;
  }

  :where(.item-text).is-missing {
    color: var(--warn);
  }

  @media (height < 560px) {
    .section-heading-row,
    .section-footer {
      padding-block: 8px;
    }

    .side-content,
    .content-section {
      gap: 8px;
      padding: 10px;
    }

    .memo-input {
      height: 80px;
    }
  }
}
</style>
