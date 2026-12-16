<script setup lang="ts">
import { computed, ref } from 'vue'
import { MoveRight, MoveLeft, RotateCcw, ScanEye } from 'lucide-vue-next'
import type { NaiV5Recipe } from '../../../shared/board'
import type { BlockingLayout } from '../../../shared/scene-blocking'
import { cameraComposition } from '../../../shared/camera-composition'
import type { Page, Layer } from '../../../shared/model'
import {
  actionBeats,
  cameraInstruction,
  continueAction,
  screenTravel,
  cameraName,
  cameraViews,
  shotScales,
  type ShotCamera,
} from '../../../shared/shot-camera'
import { continuityNote, shotLines, shotNeighbors, shotFraming, shotInFrame } from './shot-review'
import { assetUrl, state } from '../editor'
import ManuscriptThumbnail from '../components/ManuscriptThumbnail.vue'
import ReaderFrame from '../components/ReaderFrame.vue'

const camera = defineModel<ShotCamera>()
const props = defineProps<{
  recipe: NaiV5Recipe
  scene?: BlockingLayout
  target?: { page: Page; panel: Layer }
  boardId?: string
  imageId?: string
}>()
const emit = defineEmits<{ positions: []; size: [size: { width: number; height: number }] }>()
const context = computed(
  () =>
    props.target &&
    state.value &&
    shotNeighbors(state.value.project, props.target.page, props.target.panel, props.boardId),
)
const prior = computed(() => context.value?.previous?.recipe)
const slots = computed(() => {
  const value = context.value
  const project = state.value?.project
  if (!value || !project) return []
  return [value.previous, value.current, value.next].map(
    (entry) =>
      entry && {
        ...entry,
        lines: shotLines(entry.page, entry.panel, entry.pending ? [] : project.assets),
        page: entry.panel
          ? shotInFrame(project, entry.page, entry.panel, entry.pending)
          : entry.page,
      },
  )
})
const viewed = ref<number>()
const original = ref(false)
const hasImage = computed(() => slots.value.some((entry) => entry?.source))
const crop = computed(
  () => props.target && shotFraming(props.target.panel, props.recipe.width, props.recipe.height),
)
const note = computed(() => continuityNote(prior.value, props.recipe, context.value?.next?.recipe))
const continuation = computed(() => continueAction(prior.value?.camera))
const actionOpen = ref(Boolean(camera.value?.beat || camera.value?.travel || continuation.value))
const shot = computed(
  () => props.scene?.lens && cameraComposition({ ...props.scene, lens: props.scene.lens }),
)
const instruction = computed(() => {
  if (!shot.value) return cameraInstruction(camera.value)
  const action = cameraInstruction({ beat: camera.value?.beat, travel: camera.value?.travel })
  return [shot.value.instruction, action].filter(Boolean).join(', ')
})
function copyPrior() {
  const c = prior.value?.camera
  if (!c) return
  camera.value = { ...c }
  if (c.beat || c.travel) actionOpen.value = true
}
function choose(change: ShotCamera) {
  const update = { ...camera.value, ...change }
  if (shot.value) {
    update.view = camera.value?.view
    update.framing = camera.value?.framing
  }
  camera.value = Object.values(update).some(Boolean) ? update : undefined
  if (camera.value?.beat || camera.value?.travel) actionOpen.value = true
}
</script>
<template>
  <div class="camera-plan">
    <div class="strip-title">
      <span v-if="context"
        ><component
          :is="context.direction === 'rtl' ? MoveLeft : MoveRight"
          :size="16"
        />按读序对照</span
      >
      <span v-else>本格镜头</span>
      <small v-if="context">{{ viewed === undefined ? '点画格放大' : '再点一次收起' }}</small>
      <div
        v-if="hasImage"
        class="compare-art"
        role="group"
        aria-label="分镜预览方式"
      >
        <button
          type="button"
          :aria-pressed="!original"
          @click="original = false"
        >
          入格
        </button>
        <button
          type="button"
          :aria-pressed="original"
          @click="original = true"
        >
          原图
        </button>
      </div>
      <button
        v-if="!shot && prior?.camera && cameraName(prior.camera)"
        type="button"
        @click="copyPrior"
      >
        沿用上格镜头
      </button>
    </div>
    <div
      v-if="context && state"
      class="shot-strip"
      :class="{ reverse: context.direction === 'rtl', expanded: viewed !== undefined }"
    >
      <template
        v-for="(entry, i) in slots"
        :key="i"
      >
        <button
          v-if="viewed === undefined || viewed === i"
          type="button"
          :class="{ current: i === 1 }"
          :disabled="!entry"
          :aria-pressed="viewed === i"
          :aria-label="
            ['上一格', '当前格', '下一格'][i] +
            (entry ? ' · ' + entry.position + ' ' + (entry.panel?.name ?? entry.page.name) : '')
          "
          @click="viewed = viewed === i ? undefined : i"
        >
          <template v-if="entry">
            <div class="strip-art">
              <img
                v-if="original && entry.source"
                :src="assetUrl(entry.source)"
                :alt="entry.pending ? '候选原图' : '画稿原图'"
              />
              <ReaderFrame
                v-else-if="entry.panel"
                :page="entry.page"
                :frame="entry.panel"
                :assets="state.project.assets"
                :fit-width="false"
              />
              <ManuscriptThumbnail
                v-else
                :page="entry.page"
                :assets="state.project.assets"
                eager
              />
            </div>
            <div class="shot-caption">
              <strong>{{ ['上格', '本格', '下格'][i] }}</strong>
              <span>{{ entry.position }}</span>
              <small>{{
                entry.pending
                  ? '候选'
                  : cameraName(i === 1 ? camera : entry.recipe?.camera) ||
                    (entry.panel?.name ?? entry.page.name)
              }}</small>
            </div>
          </template>
          <span v-else>{{ i === 0 ? '已到开头' : '已到结尾' }}</span>
        </button>
      </template>
    </div>
    <div
      v-else-if="imageId"
      class="solo-art"
    >
      <img
        :src="assetUrl(imageId)"
        alt="当前画稿"
      />
    </div>
    <div
      v-if="crop"
      class="crop-note"
    >
      <p>按当前尺寸生成并铺满画格，{{ crop.edges }}合计约裁去 {{ crop.lost }}%。</p>
      <button
        v-if="crop.size"
        type="button"
        title="仅修改下次生成的尺寸"
        @click="emit('size', crop.size)"
      >
        适配画格 · {{ crop.size.width }} × {{ crop.size.height }}
      </button>
    </div>
    <details
      v-if="slots.some((s) => s?.lines.length)"
      class="shot-script"
    >
      <summary>连读前后格对白</summary>
      <div
        v-for="(slot, i) of slots"
        :key="i"
      >
        <template v-if="slot">
          <strong>{{ ['上格', '本格', '下格'][i] }}</strong>
          <div>
            <p v-if="!slot.lines.length">无对白</p>
            <p
              v-for="line of slot.lines"
              :key="line.id"
            >
              <b v-if="line.name">{{ line.name }}</b
              >{{ line.text }}
            </p>
          </div>
        </template>
      </div>
    </details>
    <p
      v-if="shot"
      class="camera-note"
    >
      景别与机位跟随 3D 镜头。断开连线后恢复原来的镜头设置。
    </p>
    <div
      v-else
      class="shot-line"
      role="group"
      aria-label="景别"
    >
      <b>景别</b>
      <button
        type="button"
        :aria-pressed="!camera?.framing"
        @click="choose({ framing: undefined })"
      >
        自动
      </button>
      <button
        v-for="([name, tip], key) in shotScales"
        :key="key"
        type="button"
        :title="tip"
        :aria-pressed="camera?.framing === key"
        @click="choose({ framing: key })"
      >
        {{ name }}
      </button>
    </div>
    <div
      v-if="!shot"
      class="shot-line"
      role="group"
      aria-label="机位"
    >
      <b>机位</b>
      <button
        type="button"
        :aria-pressed="!camera?.view"
        @click="choose({ view: undefined })"
      >
        自动
      </button>
      <button
        v-for="([name, tip], key) in cameraViews"
        :key="key"
        type="button"
        :title="tip"
        :aria-pressed="camera?.view === key"
        @click="choose({ view: key })"
      >
        {{ name }}
      </button>
    </div>
    <div class="action-sequence">
      <div class="strip-title">
        <button
          type="button"
          class="toggle-action"
          :aria-expanded="actionOpen"
          @click="actionOpen = !actionOpen"
        >
          <span>连续动作</span>
          <small v-if="camera?.beat || camera?.travel">{{
            cameraName({ beat: camera.beat, travel: camera.travel })
          }}</small>
          <small v-else>可选</small>
        </button>
        <button
          v-if="continuation"
          type="button"
          :title="cameraInstruction(continuation)"
          @click="choose(continuation)"
        >
          接上格 · {{ cameraName(continuation) }}
        </button>
      </div>
      <template v-if="actionOpen">
        <div
          class="shot-line"
          role="group"
          aria-label="动作阶段"
        >
          <b>动作</b>
          <button
            type="button"
            :aria-pressed="!camera?.beat"
            @click="choose({ beat: undefined })"
          >
            无
          </button>
          <button
            v-for="([name, tip], key) in actionBeats"
            :key="key"
            type="button"
            :title="tip"
            :aria-pressed="camera?.beat === key"
            @click="choose({ beat: key })"
          >
            {{ name }}
          </button>
        </div>
        <div
          class="shot-line"
          role="group"
          aria-label="画面运动方向"
        >
          <b>方向</b>
          <button
            type="button"
            :aria-pressed="!camera?.travel"
            @click="choose({ travel: undefined })"
          >
            无
          </button>
          <button
            v-for="([name, tip], key) in screenTravel"
            :key="key"
            type="button"
            :title="tip"
            :aria-pressed="camera?.travel === key"
            @click="choose({ travel: key })"
          >
            {{ name }}
          </button>
        </div>
        <p>方向按读者看到的画面选。双人动作难画时，试着只拍接触的手，再切到结果。</p>
      </template>
    </div>
    <div class="send-preview">
      <p>{{ instruction || '沿用提示词中的构图。选好镜头后，可在这里核对附加的英文描述。' }}</p>
      <button
        v-if="instruction && !shot"
        type="button"
        title="清除本格的镜头与动作设置"
        aria-label="清除镜头设置"
        @click="camera = undefined"
      >
        <RotateCcw :size="14" />
      </button>
    </div>
    <div class="camera-note">
      <p aria-live="polite">
        {{
          note ||
          (instruction
            ? '镜头描述会放在本格提示词之前。请检查原文是否有相反的机位要求。'
            : '先看角色和场景的位置。要表现动作的结果，可以切到手、道具或对方的反应。')
        }}
      </p>
      <button
        type="button"
        @click="emit('positions')"
      >
        <ScanEye :size="14" />调整站位
      </button>
    </div>
  </div>
</template>
<style scoped lang="less">
p {
  flex: 1;
  line-height: 1.6;
  margin: 0;
}

.action-sequence {
  display: grid;
  gap: 10px;
  border-top: 1px solid var(--line);
  padding-top: 9px;

  p {
    color: var(--text-muted);
  }
}

.camera-plan .strip-title .toggle-action {
  margin-left: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding-left: 0;
  border: 0;
  background: none;

  &::after {
    content: '▸';
    color: var(--text-muted);
  }

  &[aria-expanded='true']::after {
    transform: rotate(90deg);
  }
}

.camera-plan {
  display: grid;
  gap: 13px;
  font-size: 12px;
}

.crop-note,
.compare-art,
.strip-title,
.shot-line,
.shot-caption,
.camera-note,
.send-preview,
.strip-title span {
  display: flex;
  align-items: center;
  gap: 7px;
}

.strip-title small,
.camera-note p,
.shot-caption small {
  color: var(--text-muted);
  font-size: 12px;
}

.strip-title span {
  font-weight: 600;
}

.camera-plan button {
  font-size: 12px;
  white-space: nowrap;
  min-height: 28px;
  padding: 4px 9px;
}

.strip-title > button,
.compare-art,
.camera-note button {
  margin-left: auto;
}

.compare-art {
  gap: 0;
  padding: 2px;
  background: var(--surface-inset, #151619);
  border-radius: 7px;
}

.compare-art button {
  background: transparent;
  border: none;
  min-height: 24px;
  padding: 2px 10px;
  color: var(--text-muted);
}

.compare-art [aria-pressed='true'] {
  color: var(--text);
  background: #36363e;
  box-shadow: 0 1px 4px #0002;
}

.strip-title {
  flex-wrap: wrap;
}

.crop-note {
  color: var(--text-muted);
  gap: 12px;
}

.shot-script {
  font-size: 13px;
  line-height: 1.6;
  background: var(--surface-inset);
  padding: 6px 10px;
  border-radius: 8px;
}

.shot-script summary {
  cursor: pointer;
}

.shot-script > div {
  display: flex;
  gap: 12px;
}

.shot-script strong {
  flex: none;
  padding-top: 6px;
}

.shot-script b {
  margin-right: 8px;
  font-weight: 400;
  color: var(--text-muted);
}

.shot-script p {
  margin: 6px 0;
  overflow-wrap: anywhere;
}

.shot-strip {
  display: flex;
  gap: 9px;
}

.shot-strip.reverse {
  flex-direction: row-reverse;
}

.shot-strip button {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  border-color: var(--line);
  background: var(--surface-inset, #151619);
  padding: 4px;
  border-radius: 8px;
  color: var(--text-muted);
  overflow: hidden;
}

.shot-strip button:where(.current) {
  border-color: var(--accent);
  color: var(--accent);
}

.shot-strip button:where(:enabled:hover) {
  background: #303038;
}

.strip-art,
.solo-art {
  display: grid;
  place-items: center;
  width: 100%;
  height: 116px;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
}

.shot-strip.expanded .strip-art {
  height: clamp(166px, 34vh, 310px);
}

.strip-art .reader-frame {
  cursor: zoom-in;
}

.expanded .strip-art .reader-frame {
  cursor: zoom-out;
}

.strip-art img,
.solo-art img {
  max-width: 100%;
  max-height: 100%;
}

.shot-caption {
  font-size: 11px;
  width: 100%;
  padding: 3px 4px;
}

.shot-caption small {
  flex: 1;
  font-size: 11px;
  text-align: right;
  overflow: hidden;
  text-overflow: ellipsis;
}

.shot-line {
  gap: 3px;
  flex-wrap: wrap;
}

.shot-line b {
  width: 42px;
}

.shot-line button {
  flex: 1;
  background: transparent;
  color: var(--text-muted);
  border-color: transparent;
}

.shot-line button:where(:hover) {
  background: #ffffff0d;
}

.shot-line button:where([aria-pressed='true']) {
  color: var(--accent);
  background: var(--accent-soft);
}

.send-preview {
  background: #16171b;
  border-radius: 7px;
  padding: 10px 12px;
  color: #dcdbe1;
  min-height: 48px;
}

.camera-note {
  gap: 18px;
}
</style>
