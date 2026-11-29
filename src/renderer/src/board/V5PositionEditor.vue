<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { computed, ref, onMounted } from 'vue'
import { RotateCcw } from 'lucide-vue-next'
import type { NaiV5Subject } from '../../../shared/board'
import { assetUrl, state } from '../editor'
import ReferenceCropPreview from '../components/ReferenceCropPreview.vue'
import { subjectColor, subjectPosition } from './nai-v5'
const props = defineProps<{
  subjects: NaiV5Subject[]
  width: number
  height: number
  start: number
  imageId?: string
  viewId?: string
}>()
const emit = defineEmits<{ close: []; position: [index: number, center?: [number, number]] }>()
const selected = ref(props.start)
const stage = ref<HTMLElement>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const visible = ref(true)
const opacity = ref(0.35)
const asset = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === props.imageId),
)
const crop = computed(() => asset.value?.referenceViews?.find((view) => view.id === props.viewId))
let pointer: number | undefined
function rounded(value: number) {
  return Math.round(100 * Math.max(0, Math.min(1, value))) / 100
}
function automatic(index: number): [number, number] {
  return [rounded((index + 1) / (props.subjects.length + 1)), 0.5]
}
function move(event: PointerEvent) {
  if (!stage.value || pointer !== event.pointerId) {
    return
  }
  const bounds = stage.value.getBoundingClientRect()
  function axis(value: number) {
    if (event.shiftKey) {
      return (Math.max(0, Math.min(4, Math.floor(value * 5))) + 0.5) / 5
    }
    return rounded(value)
  }
  emit('position', selected.value, [
    axis((event.clientX - bounds.left) / bounds.width),
    axis((event.clientY - bounds.top) / bounds.height),
  ])
}
function selectSubject(index: number) {
  selected.value = index
  stage.value?.focus()
}
function down(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !stage.value) {
    return
  }
  const dot = (event.target as HTMLElement).closest<HTMLElement>('[data-subject]')
  if (dot) {
    selected.value = Number(dot.dataset.subject)
  }
  stage.value.focus()
  pointer = event.pointerId
  stage.value.setPointerCapture(pointer)
  move(event)
}
function key(event: KeyboardEvent) {
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const delta = directions[event.key]
  if (!delta) {
    return
  }
  event.preventDefault()
  const center = props.subjects[selected.value].center ?? automatic(selected.value)
  const step = event.shiftKey ? 0.1 : 0.01
  emit('position', selected.value, [
    rounded(center[0] + delta[0] * step),
    rounded(center[1] + delta[1] * step),
  ])
}
function arrange() {
  props.subjects.forEach((_, i) => emit('position', i, automatic(i)))
}
function reset() {
  props.subjects.forEach((_, i) => emit('position', i))
}
onMounted(() => {
  dialog.value?.showModal()
  stage.value?.focus()
})
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="编辑角色位置"
    class="position-dialog"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <header>
      <h2>编辑角色位置</h2>
      <span>{{ width }} × {{ height }}</span>
    </header>
    <div class="position-layout">
      <div class="stage-area">
        <div
          ref="stage"
          class="position-stage"
          :style="{ '--ratio': width / height || 1 }"
          tabindex="0"
          aria-label="角色位置舞台"
          @pointerdown.prevent="down"
          @pointermove="move"
          @lostpointercapture="pointer = undefined"
          @keydown="key"
        >
          <div
            v-if="visible && asset"
            class="position-reference"
            :style="{ opacity }"
          >
            <ReferenceCropPreview
              v-if="crop"
              :asset="asset"
              :crop="crop"
              :label="asset.name"
            /><img
              v-else
              :src="assetUrl(asset.id)"
              alt="参考底图"
            />
          </div>
          <span
            v-for="n in 25"
            :key="n"
            class="position-cell"
            >{{ 'ABCDE'[(n - 1) % 5] }}{{ Math.floor((n - 1) / 5) + 1 }}</span
          >
          <button
            v-for="(subject, i) in subjects"
            :key="i"
            class="subject-dot"
            :data-subject="i"
            :aria-label="'角色 ' + (i + 1)"
            :aria-pressed="selected === i"
            :style="{
              background: subjectColor(i),
              left: (subject.center ?? automatic(i))[0] * 100 + '%',
              top: (subject.center ?? automatic(i))[1] * 100 + '%',
            }"
            @focus="selected = i"
          >
            {{ i + 1 }}
          </button>
        </div>
      </div>
      <div class="position-side">
        <div class="position-rows">
          <div
            v-for="(subject, i) in subjects"
            :key="i"
            class="position-row"
            :class="{ active: selected === i }"
          >
            <button @click="selectSubject(i)">
              <b :style="{ color: subjectColor(i) }">{{ i + 1 }}</b
              ><span
                >{{ subject.prompt || '角色 ' + (i + 1)
                }}<small>{{ subjectPosition(subject.center) }}</small></span
              ></button
            ><button
              class="icon-button"
              :aria-label="'清除角色 ' + (i + 1) + ' 位置'"
              @click="emit('position', i)"
            >
              <RotateCcw :size="13" />
            </button>
          </div>
        </div>
        <div
          v-if="asset"
          class="backing-controls"
        >
          <label
            ><input
              v-model="visible"
              type="checkbox"
            />参考底图</label
          ><input
            v-model.number="opacity"
            aria-label="底图透明度"
            type="range"
            min="0"
            max="1"
            step=".05"
            :disabled="!visible"
          />
        </div>
      </div>
    </div>
    <footer>
      <button @click="arrange">均匀排开</button><button @click="reset">全部重置为自动</button
      ><button
        class="primary"
        @click="closeDialog()"
      >
        完成
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.position-dialog {
  width: min(800px, 94vw);
  padding: 0;
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 12px;
}

header,
footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 13px 18px;
}

h2 {
  font-size: 15px;
}

header span,
small {
  color: var(--text-muted);
  font-variant-numeric: tabular-nums;
}

.position-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(160px, 31%);
  height: min(52vh, 480px);
  border-block: 1px solid var(--line);
}

.stage-area {
  display: grid;
  place-items: center;
  container-type: size;
  margin: 16px;
}

.position-stage {
  position: relative;
  display: grid;
  width: min(100cqw, calc(100cqh * var(--ratio)));
  aspect-ratio: var(--ratio);
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-template-rows: repeat(5, minmax(0, 1fr));
  background: #191b20;
  box-shadow: 0 0 0 1px var(--line);
  touch-action: none;
  user-select: none;
}

.position-cell {
  z-index: 1;
  padding: 3px;
  color: #aaa7b27a;
  font: 9px monospace;
  border: 1px solid #ffffff0d;
  overflow: hidden;
}

.position-reference,
.position-reference img,
.position-reference svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: fill;
}

.subject-dot {
  position: absolute;
  z-index: 2;
  min-height: 0;
  width: 22px;
  height: 22px;
  padding: 0;
  translate: -50% -50%;
  border: 1px solid #0006;
  border-radius: 50%;
  color: #17181d;
  font-weight: 600;
  cursor: grab;
}

.subject-dot[aria-pressed='true'] {
  box-shadow: 0 0 0 2px #fff;
  z-index: 3;
}

.position-side {
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 8px;
  border-left: 1px solid var(--line);
}

.position-rows {
  overflow: auto;
  flex: 1;
}

.position-row {
  display: flex;
  border-radius: 5px;
}

.position-row.active {
  background: var(--surface-raised);
}

.position-row button {
  background: transparent;
  border: 0;
  text-align: left;
}

.position-row button:first-child {
  flex: 1;
  justify-content: flex-start;
  min-width: 0;
}

.position-row span {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.position-row small {
  display: block;
}

.backing-controls label {
  display: flex;
  flex-direction: row;
  align-items: center;
}

footer .primary {
  margin-left: auto;
}
</style>
