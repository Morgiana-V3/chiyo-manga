<template>
  <div class="view--shot-camera-panel camera-plan content-wrap">
    <div class="strip-title content-wrap">
      <span
        v-if="context"
        class="item-text"
        ><component
          :is="context.direction === 'rtl' ? MoveLeft : MoveRight"
          :size="16"
        />按读序对照</span
      >
      <span
        v-else
        class="item-text"
        >本格镜头</span
      >
      <small
        v-if="context"
        class="tip-text"
        >{{ viewed === undefined ? '点画格放大' : '再点一次收起' }}</small
      >
      <div
        v-if="hasImage"
        class="compare-art content-wrap"
        role="group"
        aria-label="分镜预览方式"
      >
        <button
          class="control-btn"
          type="button"
          :aria-pressed="!isOriginal"
          @click="isOriginal = false"
        >
          入格
        </button>
        <button
          class="control-btn"
          type="button"
          :aria-pressed="isOriginal"
          @click="isOriginal = true"
        >
          原图
        </button>
      </div>
      <button
        v-if="!shot && prior?.camera && cameraName(prior.camera)"
        class="control-btn"
        type="button"
        @click="copyPrior"
      >
        沿用上格镜头
      </button>
    </div>
    <div
      v-if="context && state"
      class="shot-strip content-wrap"
      :class="{ 'is-reverse': context.direction === 'rtl', 'is-expanded': viewed !== undefined }"
    >
      <template
        v-for="(entry, i) in slots"
        :key="i"
      >
        <button
          v-if="viewed === undefined || viewed === i"
          class="control-btn"
          type="button"
          :class="{ 'is-current': i === 1 }"
          :disabled="!entry"
          :aria-pressed="viewed === i"
          :aria-label="
            ['上一格', '当前格', '下一格'][i] +
            (entry ? ' · ' + entry.position + ' ' + (entry.panel?.name ?? entry.page.name) : '')
          "
          @click="toggleCamera(i)"
        >
          <template v-if="entry">
            <div class="strip-art content-wrap">
              <img
                v-if="isOriginal && entry.source"
                class="media-img"
                :width="thumbnailSize(entry.source)?.width"
                :height="thumbnailSize(entry.source)?.height"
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
            <div class="shot-caption content-wrap">
              <strong class="emphasis-text">{{ ['上格', '本格', '下格'][i] }}</strong>
              <span class="item-text">{{ entry.position }}</span>
              <small class="tip-text">{{ shotCaption(entry, i) }}</small>
            </div>
          </template>
          <span
            v-else
            class="item-text"
            >{{ i === 0 ? '已到开头' : '已到结尾' }}</span
          >
        </button>
      </template>
    </div>
    <div
      v-else-if="imageId"
      class="solo-art content-wrap"
    >
      <img
        class="media-img"
        :width="thumbnailSize(imageId)?.width"
        :height="thumbnailSize(imageId)?.height"
        :src="assetUrl(imageId)"
        alt="当前画稿"
      />
    </div>
    <div
      v-if="crop"
      class="crop-note content-wrap"
    >
      <p class="desc-text">
        按当前尺寸生成并铺满画格，{{ crop.edges }}合计约裁去 {{ crop.lost }}%。
      </p>
      <button
        v-if="crop.size"
        class="control-btn"
        type="button"
        title="仅修改下次生成的尺寸"
        @click="emit('size', crop.size)"
      >
        适配画格 · {{ crop.size.width }} × {{ crop.size.height }}
      </button>
    </div>
    <details
      v-if="slots.some((s) => s?.lines.length)"
      class="shot-script disclosure"
    >
      <summary class="disclosure-title">连读前后格对白</summary>
      <div
        v-for="(slot, i) of slots"
        :key="i"
        class="content-wrap"
      >
        <template v-if="slot">
          <strong class="emphasis-text">{{ ['上格', '本格', '下格'][i] }}</strong>
          <div class="content-wrap">
            <p
              v-if="!slot.lines.length"
              class="desc-text"
            >
              无对白
            </p>
            <p
              v-for="line of slot.lines"
              :key="line.id"
              class="desc-text"
            >
              <b
                v-if="line.name"
                class="key-text"
                >{{ line.name }}</b
              >{{ line.text }}
            </p>
          </div>
        </template>
      </div>
    </details>
    <p
      v-if="shot"
      class="camera-note desc-text"
    >
      景别与机位跟随 3D 镜头。断开连线后恢复原来的镜头设置。
    </p>
    <div
      v-else
      class="shot-line content-wrap"
      role="group"
      aria-label="景别"
    >
      <b class="key-text">景别</b>
      <button
        class="control-btn"
        type="button"
        :aria-pressed="!camera?.framing"
        @click="choose({ framing: undefined })"
      >
        自动
      </button>
      <button
        v-for="([name, tip], key) in shotScales"
        :key="key"
        class="control-btn"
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
      class="shot-line content-wrap"
      role="group"
      aria-label="机位"
    >
      <b class="key-text">机位</b>
      <button
        class="control-btn"
        type="button"
        :aria-pressed="!camera?.view"
        @click="choose({ view: undefined })"
      >
        自动
      </button>
      <button
        v-for="([name, tip], key) in cameraViews"
        :key="key"
        class="control-btn"
        type="button"
        :title="tip"
        :aria-pressed="camera?.view === key"
        @click="choose({ view: key })"
      >
        {{ name }}
      </button>
    </div>
    <div class="action-sequence content-wrap">
      <div class="strip-title content-wrap">
        <button
          type="button"
          class="toggle-action control-btn"
          :aria-expanded="isActionOpen"
          @click="isActionOpen = !isActionOpen"
        >
          <span class="item-text">连续动作</span>
          <small
            v-if="camera?.beat || camera?.travel"
            class="tip-text"
            >{{ cameraName({ beat: camera.beat, travel: camera.travel }) }}</small
          >
          <small
            v-else
            class="tip-text"
            >可选</small
          >
        </button>
        <button
          v-if="continuation"
          class="control-btn"
          type="button"
          :title="cameraInstruction(continuation)"
          @click="choose(continuation)"
        >
          接上格 · {{ cameraName(continuation) }}
        </button>
      </div>
      <template v-if="isActionOpen">
        <div
          class="shot-line content-wrap"
          role="group"
          aria-label="动作阶段"
        >
          <b class="key-text">动作</b>
          <button
            class="control-btn"
            type="button"
            :aria-pressed="!camera?.beat"
            @click="choose({ beat: undefined })"
          >
            无
          </button>
          <button
            v-for="([name, tip], key) in actionBeats"
            :key="key"
            class="control-btn"
            type="button"
            :title="tip"
            :aria-pressed="camera?.beat === key"
            @click="choose({ beat: key })"
          >
            {{ name }}
          </button>
        </div>
        <div
          class="shot-line content-wrap"
          role="group"
          aria-label="画面运动方向"
        >
          <b class="key-text">方向</b>
          <button
            class="control-btn"
            type="button"
            :aria-pressed="!camera?.travel"
            @click="choose({ travel: undefined })"
          >
            无
          </button>
          <button
            v-for="([name, tip], key) in screenTravel"
            :key="key"
            class="control-btn"
            type="button"
            :title="tip"
            :aria-pressed="camera?.travel === key"
            @click="choose({ travel: key })"
          >
            {{ name }}
          </button>
        </div>
        <p class="desc-text">
          方向按读者看到的画面选。双人动作难画时，试着只拍接触的手，再切到结果。
        </p>
      </template>
    </div>
    <div class="send-preview content-wrap">
      <p class="desc-text">
        {{ instruction || '沿用提示词中的构图。选好镜头后，可在这里核对附加的英文描述。' }}
      </p>
      <button
        v-if="instruction && !shot"
        class="control-btn"
        type="button"
        title="清除本格的镜头与动作设置"
        aria-label="清除镜头设置"
        @click="camera = undefined"
      >
        <RotateCcw :size="14" />
      </button>
    </div>
    <div class="camera-note content-wrap">
      <p
        class="desc-text"
        aria-live="polite"
      >
        {{
          note ||
          (instruction
            ? '镜头描述会放在本格提示词之前。请检查原文是否有相反的机位要求。'
            : '先看角色和场景的位置。要表现动作的结果，可以切到手、道具或对方的反应。')
        }}
      </p>
      <button
        class="control-btn"
        type="button"
        @click="emit('positions')"
      >
        <ScanEye :size="14" />调整站位
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 编辑当前镜头的取景与拍摄选项，展示与画格及场景的对应关系。 */
import { computed, ref } from 'vue'
import { MoveRight, MoveLeft, RotateCcw, ScanEye } from 'lucide-vue-next'

import { thumbnailSize, assetUrl, state } from '@/renderer/src/service/editor'
import type { NaiV5Recipe } from '@/shared/board/element'
import type { BlockingLayout } from '@/shared/blocking/scene-blocking'
import { cameraComposition } from '@/shared/camera/camera-composition'
import type { Page, Layer } from '@/shared/model'
import {
  actionBeats,
  cameraInstruction,
  continueAction,
  screenTravel,
  cameraName,
  cameraViews,
  shotScales,
  type ShotCamera,
} from '@/shared/camera/shot-camera'
import {
  continuityNote,
  shotLines,
  shotNeighbors,
  shotFraming,
  shotInFrame,
} from '@/renderer/src/service/camera'
import ManuscriptThumbnail from '@/renderer/src/view/book/ManuscriptThumbnail.vue'
import ReaderFrame from '@/renderer/src/view/book/ReaderFrame.vue'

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
    shotNeighbors({
      project: state.value.project,
      page: props.target.page,
      panel: props.target.panel,
      boardId: props.boardId,
    }),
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
          ? shotInFrame({ project, page: entry.page, panel: entry.panel, candidate: entry.pending })
          : entry.page,
      },
  )
})
const viewed = ref<number>()
const isOriginal = ref(false)
const hasImage = computed(() => slots.value.some((entry) => entry?.source))
const crop = computed(
  () => props.target && shotFraming(props.target.panel, props.recipe.width, props.recipe.height),
)
const note = computed(() => continuityNote(prior.value, props.recipe, context.value?.next?.recipe))
const continuation = computed(() => continueAction(prior.value?.camera))
const isActionOpen = ref(Boolean(camera.value?.beat || camera.value?.travel || continuation.value))
const shot = computed(
  () => props.scene?.lens && cameraComposition({ ...props.scene, lens: props.scene.lens }),
)
const instruction = computed(() => {
  if (!shot.value) return cameraInstruction(camera.value)
  const action = cameraInstruction({ beat: camera.value?.beat, travel: camera.value?.travel })
  return [shot.value.instruction, action].filter(Boolean).join(', ')
})
const copyPrior = () => {
  const c = prior.value?.camera
  if (!c) return
  camera.value = { ...c }
  if (c.beat || c.travel) {
    isActionOpen.value = true
  }
}
const choose = (change: ShotCamera) => {
  const update = { ...camera.value, ...change }
  if (shot.value) {
    update.view = camera.value?.view
    update.framing = camera.value?.framing
  }
  camera.value = Object.values(update).some(Boolean) ? update : undefined
  if (camera.value?.beat || camera.value?.travel) {
    isActionOpen.value = true
  }
}

const shotCaption = (entry: NonNullable<(typeof slots.value)[number]>, index: number) => {
  if (entry.pending) return '候选'
  const position = index === 1 ? camera.value : entry.recipe?.camera
  return cameraName(position) || entry.panel?.name || entry.page.name
}

const toggleCamera = (index: number) => {
  viewed.value = viewed.value === index ? undefined : index
}
</script>

<style lang="less" scoped>
:where(.view--shot-camera-panel) {
  .desc-text {
    flex: 1;
    margin: 0;
    line-height: 1.6;
  }

  .action-sequence {
    display: grid;
    gap: 10px;
    padding-top: 9px;
    border-top: 1px solid var(--line);

    .desc-text {
      color: var(--text-muted);
    }
  }

  &.camera-plan .strip-title .toggle-action {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-left: 0;
    margin-left: 0;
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

  &.camera-plan {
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
  .strip-title .item-text {
    display: flex;
    align-items: center;
    gap: 7px;
  }

  .strip-title .tip-text,
  .camera-note .desc-text,
  .shot-caption .tip-text {
    font-size: 12px;
    color: var(--text-muted);
  }

  .strip-title .item-text {
    font-weight: 600;
  }

  &.camera-plan .control-btn {
    min-height: 28px;
    padding: 4px 9px;
    font-size: 12px;
    white-space: nowrap;
  }

  .strip-title > .control-btn,
  .compare-art,
  .camera-note .control-btn {
    margin-left: auto;
  }

  .compare-art {
    gap: 0;
    padding: 2px;
    border-radius: 7px;
    background: var(--surface-sunken);
  }

  .compare-art .control-btn {
    min-height: 24px;
    padding: 2px 10px;
    border: none;
    background: transparent;
    color: var(--text-muted);
  }

  .compare-art [aria-pressed='true'] {
    background: #36363e;
    box-shadow: 0 1px 4px #0002;
    color: var(--text);
  }

  .strip-title {
    flex-wrap: wrap;
  }

  .crop-note {
    gap: 12px;
    color: var(--text-muted);
  }

  .shot-script {
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--surface-sunken);
    font-size: 13px;
    line-height: 1.6;
  }

  .shot-script .disclosure-title {
    cursor: pointer;
  }

  .shot-script > .content-wrap {
    display: flex;
    gap: 12px;
  }

  .shot-script .emphasis-text {
    flex: none;
    padding-top: 6px;
  }

  .shot-script .key-text {
    margin-right: 8px;
    font-weight: 400;
    color: var(--text-muted);
  }

  .shot-script .desc-text {
    margin: 6px 0;
    overflow-wrap: anywhere;
  }

  .shot-strip {
    display: flex;
    gap: 9px;
  }

  .shot-strip.is-reverse {
    flex-direction: row-reverse;
  }

  .shot-strip .control-btn {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    padding: 4px;
    overflow: hidden;
    border-color: var(--line);
    border-radius: 8px;
    background: var(--surface-sunken);
    color: var(--text-muted);
  }

  .shot-strip .control-btn:where(.is-current) {
    border-color: var(--accent);
    color: var(--accent);
  }

  .shot-strip .control-btn:where(:enabled:hover) {
    background: #303038;
  }

  .strip-art,
  .solo-art {
    display: grid;
    grid-template: minmax(0, 1fr) / minmax(0, 1fr);
    place-items: center;
    width: 100%;
    height: 116px;
  }

  .shot-strip.is-expanded .strip-art {
    height: clamp(166px, 34vh, 310px);
  }

  .strip-art .reader-frame {
    cursor: zoom-in;
  }

  :where(.shot-strip).is-expanded .strip-art .reader-frame {
    cursor: zoom-out;
  }

  .strip-art .media-img,
  .solo-art .media-img {
    max-width: 100%;
    max-height: 100%;
  }

  .shot-caption {
    width: 100%;
    padding: 3px 4px;
    font-size: 11px;
  }

  .shot-caption .tip-text {
    flex: 1;
    overflow: hidden;
    font-size: 11px;
    text-align: right;
    text-overflow: ellipsis;
  }

  .shot-line {
    flex-wrap: wrap;
    gap: 3px;
  }

  .shot-line .key-text {
    width: 42px;
  }

  .shot-line .control-btn {
    flex: 1;
    border-color: transparent;
    background: transparent;
    color: var(--text-muted);
  }

  .shot-line .control-btn:where(:hover) {
    background: #ffffff0d;
  }

  .shot-line .control-btn:where([aria-pressed='true']) {
    background: var(--accent-soft);
    color: var(--accent);
  }

  .send-preview {
    min-height: 48px;
    padding: 10px 12px;
    border-radius: 7px;
    background: #16171b;
    color: #dcdbe1;
  }

  .camera-note {
    gap: 18px;
  }
}
</style>
