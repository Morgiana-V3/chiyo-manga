<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Matte } from '../../../shared/foreground'
import type { Asset } from '../../../shared/model'
import { state, notifyUndo, assetUrl } from '../editor'
import { useAnimatedDialog } from '../backdrop-close'
import AppSelect from './AppSelect.vue'

const props = defineProps<{
  source: Asset
  revision: number
  layerId: string
  pageId: string
  partial: boolean
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const projectId = state.value?.project.id
const threshold = ref(242)
const gap = ref(1)
const radius = ref(0.025)
type Mark = Matte['marks'][number]
const mode = ref<Mark['mode']>('protect')
const marks = ref<Mark[]>([])
const history = ref<number[]>([])
const stale = computed(
  () => state.value?.project.id !== projectId || state.value?.project.revision !== props.revision,
)
const recipe = computed<Matte>(() => ({
  sourceId: props.source.id,
  sourceHash: props.source.sha256,
  threshold: threshold.value,
  gap: gap.value,
  marks: marks.value.map((mark) => ({ ...mark })),
}))
const preview = ref('')
const pending = ref(true)
const saving = ref(false)
const failure = ref('')
let timer: ReturnType<typeof setTimeout>
let running = false
let disposed = false
let requested = 0
let painted = 0
async function render() {
  if (running || disposed || stale.value) {
    return
  }
  const version = requested
  running = true
  try {
    const result = await window.chiyo.foreground(recipe.value, props.revision, false)
    if (version === requested && !disposed) {
      if (!result.url) {
        throw new Error('未生成预览，请重试')
      }
      preview.value = result.url
      painted = version
    }
  } catch (cause) {
    if (version === requested && !disposed) {
      failure.value = String(cause)
    }
  } finally {
    running = false
    if (!disposed && version !== requested) {
      clearTimeout(timer)
      timer = setTimeout(render, 60)
    } else {
      pending.value = false
    }
  }
}
function requestPreview() {
  requested++
  pending.value = true
  failure.value = ''
  clearTimeout(timer)
  timer = setTimeout(render, 85)
}
watch(recipe, requestPreview, { immediate: true, flush: 'sync' })
let pointer: number | undefined
function addPoint(event: PointerEvent, first = false) {
  if (
    event.pointerId !== pointer ||
    marks.value.length >= 256 ||
    (!first && mode.value === 'clearArea')
  ) {
    return
  }
  const bounds = (event.currentTarget as HTMLElement).getBoundingClientRect()
  const x = (event.clientX - bounds.left) / bounds.width
  const y = (event.clientY - bounds.top) / bounds.height
  if (x < 0 || x > 1 || y < 0 || y > 1) {
    return
  }
  const last = marks.value.at(-1)
  const spacing = radius.value * Math.min(props.source.width, props.source.height)
  let steps = 1
  if (!first && last) {
    const distance = Math.hypot(
      (x - last.x) * props.source.width,
      (y - last.y) * props.source.height,
    )
    if (distance < spacing / 2) {
      return
    }
    steps = Math.ceil(distance / spacing)
  }
  const count = Math.min(steps, 256 - marks.value.length)
  const points = Array.from({ length: count }, (_, index) => ({
    x: !first && last ? last.x + (x - last.x) * ((index + 1) / steps) : x,
    y: !first && last ? last.y + (y - last.y) * ((index + 1) / steps) : y,
    mode: mode.value,
    radius: radius.value,
  }))
  marks.value.push(...points)
}
function startStroke(event: PointerEvent) {
  if (
    event.button !== 0 ||
    pointer !== undefined ||
    saving.value ||
    stale.value ||
    marks.value.length >= 256
  ) {
    return
  }
  pointer = event.pointerId
  const image = event.currentTarget as HTMLElement
  image.setPointerCapture(pointer)
  history.value.push(marks.value.length)
  addPoint(event, true)
}
function endStroke(event: PointerEvent) {
  if (event.pointerId === pointer) {
    pointer = undefined
  }
}
function undoStroke() {
  const start = history.value.pop()
  if (start !== undefined) {
    marks.value.splice(start)
  }
}
function reset() {
  marks.value = []
  history.value = []
  threshold.value = 242
  gap.value = 1
}
async function save() {
  if (pending.value || saving.value || stale.value || painted !== requested || state.value?.busy) {
    return
  }
  saving.value = true
  try {
    const result = await window.chiyo.extractForeground(
      recipe.value,
      props.revision,
      props.pageId,
      props.layerId,
      props.partial,
    )
    if (!result.assetId) {
      throw new Error('未能写入透明前景')
    }
    notifyUndo('已将透明前景写入图层')
    close()
  } catch (cause) {
    failure.value = String(cause)
  } finally {
    saving.value = false
  }
}
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  disposed = true
  clearTimeout(timer)
})
</script>
<template>
  <dialog
    ref="dialog"
    class="workflow-dialog cutout-dialog"
    aria-label="前景抠图"
    @keydown.stop
    @cancel.prevent="!saving && close()"
  >
    <h2>前景抠图</h2>
    <div class="cutout-stage">
      <img
        :src="preview || assetUrl(source.id)"
        alt="前景抠图预览"
        draggable="false"
        @pointerdown.prevent="startStroke"
        @pointermove="addPoint($event)"
        @pointerup="endStroke"
        @lostpointercapture="endStroke"
      />
    </div>
    <fieldset :disabled="saving || stale">
      <div class="field-grid">
        <label
          >阈值 · {{ threshold
          }}<input
            v-model.number="threshold"
            type="range"
            min="150"
            max="254"
        /></label>
        <label
          >防漏缺口 · {{ gap }} px<input
            v-model.number="gap"
            type="range"
            min="0"
            max="3"
        /></label>
        <label
          >修补工具<AppSelect
            v-model="mode"
            :options="
              [
                { value: 'protect', label: '保留前景' },
                { value: 'erase', label: '擦除背景' },
                { value: 'clearArea', label: '点选去底' },
              ] as const
            "
        /></label>
        <label v-if="mode !== 'clearArea'"
          >笔刷半径 · {{ Math.round(radius * 1000) / 10 }}%<input
            v-model.number="radius"
            type="range"
            min="0.001"
            max="0.08"
            step="0.001"
        /></label>
      </div>
      <div class="button-row">
        <button
          :disabled="!history.length"
          @click="undoStroke"
        >
          撤销笔触</button
        ><button @click="reset">重置</button>
      </div>
    </fieldset>
    <p
      v-if="stale"
      role="alert"
    >
      工程已变化，请重新打开前景抠图。
    </p>
    <p
      v-else-if="failure"
      role="alert"
    >
      {{ failure }} <button @click="requestPreview">重试预览</button>
    </p>
    <p v-else-if="marks.length >= 256">已达修补点上限，可撤销笔触后继续。</p>
    <footer class="button-row">
      <span
        v-if="pending"
        role="status"
        >更新预览中…</span
      ><button
        :disabled="saving"
        @click="close()"
      >
        取消</button
      ><button
        class="primary"
        :disabled="pending || saving || stale || state?.busy || painted !== requested"
        @click="save"
      >
        {{ saving ? '正在写入…' : '应用到图层' }}
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.cutout-dialog {
  width: min(720px, 92vw);
}

.cutout-stage {
  display: grid;
  place-items: center;
  background: var(--surface-raised);
  margin-bottom: 8px;
}

.cutout-stage img {
  display: block;
  max-width: 100%;
  max-height: 45vh;
  touch-action: none;
  cursor: crosshair;
  background: repeating-conic-gradient(#45464b 0% 25%, #38393d 0% 50%) 0 0 / 16px 16px;
}
</style>
