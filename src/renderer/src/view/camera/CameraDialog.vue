<template>
  <dialog
    ref="dialog"
    class="view--camera-dialog camera-dialog dialog-panel"
    aria-label="3D 镜头取景器"
    @keydown.stop="keys"
    @cancel.prevent="requestCancel"
  >
    <header class="section-heading-row">
      <Camera :size="17" />
      <h2 class="section-title">{{ card.title || '3D 镜头' }}</h2>
      <button
        class="icon-button control-btn"
        aria-label="撤销镜头调整"
        data-tooltip="撤销镜头调整"
        data-shortcut="Ctrl+Z"
        :disabled="isSaving || !canUndo || !!preview"
        @click="step({ isUndo: true })"
      >
        <Undo2 :size="15" />
      </button>
      <button
        class="icon-button control-btn"
        aria-label="重做镜头调整"
        data-tooltip="重做镜头调整"
        data-shortcut="Ctrl+Y"
        :disabled="isSaving || !canRedo || !!preview"
        @click="step({ isUndo: false })"
      >
        <Redo2 :size="15" />
      </button>
      <button
        v-if="linkedPanels.length"
        class="subtle control-btn"
        :aria-pressed="isPanelRequested"
        title="对照分镜裁切，导出仍使用原镜头画幅"
        @click="isPanelRequested = !isPanelRequested"
      >
        <PanelsTopLeft :size="14" />分镜预览
      </button>
      <button
        class="subtle control-btn"
        :disabled="isSaving"
        @click="reset"
      >
        <RotateCcw :size="14" />重置镜头
      </button>
      <button
        class="icon-button control-btn"
        aria-label="关闭取景器"
        :disabled="isSaving"
        @click="draft.dismiss"
      >
        <X :size="17" />
      </button>
    </header>
    <div
      class="camera-body"
      :inert="isSaving"
      @pointerup="history.endGroup()"
    >
      <main class="primary-content">
        <div class="monitor-bar">
          <strong class="emphasis-text"
            >{{ cameraAngle(scene.lens.pitch) }} · {{ shot.framing }}</strong
          >
          <span class="monitor-data item-text">{{ scene.lens.focalMm }} mm</span>
          <div
            v-if="scene.stage"
            class="treatments"
            role="group"
            aria-label="取景预览与 PNG 导出"
          >
            <button
              v-for="(label, key) in treatments"
              :key="key"
              class="control-btn"
              type="button"
              :aria-pressed="treatment === key"
              :title="key === 'clay' ? '查看场景与站位' : '仅预览和导出建筑背景，不改变生图设置'"
              @click="chooseTreatment(key)"
            >
              {{ label }}
            </button>
          </div>
          <button
            class="subtle control-btn"
            :disabled="!!ink"
            :aria-pressed="!ink && isLabels"
            title="显示人物编号与阻挡物字母"
            @click="isLabels = !isLabels"
          >
            编号
          </button>
          <button
            class="subtle control-btn"
            :aria-pressed="isGrid"
            aria-label="三分线"
            title="三分线"
            @click="isGrid = !isGrid"
          >
            <Grid3X3 :size="15" />
          </button>
          <div class="ratio-select">
            <Dropdown
              :model-value="lens.ratio"
              :options="ratios"
              aria-label="镜头画幅"
              @update:model-value="adjust({ ...lens, ratio: $event })"
            />
          </div>
        </div>
        <div
          class="camera-monitors"
          :class="{ 'is-linked': isPanelVisible }"
        >
          <div class="monitor">
            <div
              class="frame"
              :style="{ '--ratio': cameraRatios[lens.ratio] }"
              :class="{ 'is-thirds': isGrid }"
            >
              <CameraPreview
                large
                :scene="scene"
                :interactive="!isSaving"
                :hide-labels="!isLabels"
                :ink="ink"
                @adjust="preview = $event"
                @cancel="preview = undefined"
                @commit="adjust"
              />
            </div>
          </div>
          <LinkedPanelPreview
            v-if="isPanelVisible"
            :camera-id="card.id"
            :scene="scene"
            :choices="linkedPanels"
          />
        </div>
        <div class="guide">
          <span class="item-text"
            >拖动或方向键{{ lens.fixed ? '转向' : '旋转' }}　滚轮{{
              lens.fixed ? '变焦' : '推拉'
            }}　Shift + 拖动平移</span
          >
          <span class="item-text">{{
            lens.fixed ? '机位已锁定' : Math.round(scene.lens.zoom * 100) + '%'
          }}</span>
        </div>
        <div
          v-if="!ink && !lens.backgroundOnly"
          class="cast"
        >
          <button
            v-for="role in shot.roles"
            :key="role.actor.slot"
            class="control-btn"
            :disabled="!!lens.fixed"
            :aria-pressed="!lens.fixed && lens.focus === role.actor.slot"
            :title="lens.fixed ? '解锁机位后可以自动跟随人物' : '以' + role.actor.name + '为主体'"
            @click="toggleSubject(role.actor.slot)"
          >
            <i
              class="indicator"
              :style="{ background: subjectColor(role.actor.slot - 1) }"
              >{{ role.actor.slot }}</i
            >
            <b class="key-text">{{ role.actor.name }}</b>
            <span
              v-if="!role.visible"
              class="item-text"
              >{{ role.occluded ? '被挡住' : '画外' }}</span
            >
            <span
              v-else
              class="item-text"
              >{{ role.horizontal.replace('画面', '')
              }}<template v-if="shot.visible.length > 1"> · {{ role.layer }}</template>
              <template v-if="role.occluded"> · 部分遮挡</template>
            </span>
          </button>
        </div>
        <small
          v-if="ink"
          class="tip-text"
          >仅导出建筑背景，不含人物、阻挡物和编号。生图仍沿用原镜头设置。</small
        >
        <small
          v-else
          class="tip-text"
          >场地 {{ scene.stage?.span ?? 6 }} 米见方 · 人物高 1.72 米{{
            scene.stage
              ? ' · ' + state?.project.stageModels?.find((m) => m.id === scene.stage?.modelId)?.name
              : ''
          }}</small
        >
      </main>
      <CameraControls
        :scene="scene"
        :setup="setup"
        :blocking="blocking"
        @change="adjust"
        @setup="switchScene({ value: $event })"
        @freeze="freeze"
        @disconnect="disconnect"
      />
    </div>
    <p
      v-if="isDetails"
      class="camera-description desc-text"
    >
      {{ shot.description }}
    </p>
    <footer class="section-footer">
      <button
        class="control-btn"
        @click="copy"
      >
        <Copy :size="14" />复制镜头描述
      </button>
      <button
        :aria-expanded="isDetails"
        class="subtle control-btn"
        @click="isDetails = !isDetails"
      >
        {{ isDetails ? '收起' : '查看' }}
      </button>
      <button
        class="control-btn"
        :disabled="isSaving"
        title="按当前画幅导出 PNG，不含三分线"
        @click="exportPng"
      >
        <Download :size="14" />导出 PNG
      </button>
      <span
        class="item-text"
        role="status"
        >{{ warning }}</span
      >
      <button
        class="control-btn"
        :disabled="isSaving"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary control-btn"
        :disabled="isSaving || isStale || state?.busy"
        aria-keyshortcuts="Control+S"
        title="应用镜头 (Ctrl+S)"
        @click="save"
      >
        <Check :size="14" />应用镜头
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 在镜头草稿中安排场景和机位，对照预览并提供独立撤销与确认。 */
import { computed, onMounted, ref, shallowRef } from 'vue'
import {
  Camera,
  Check,
  Copy,
  Download,
  Grid3X3,
  PanelsTopLeft,
  RotateCcw,
  Undo2,
  Redo2,
  X,
} from 'lucide-vue-next'

import { cameraScene, type CameraCard } from '@/shared/board/element'
import {
  cameraAngle,
  cameraRatios,
  planLens,
  lensSchema,
  type CameraSetup,
  type Lens,
} from '@/shared/camera/camera-stage'
import { cameraComposition } from '@/shared/camera/camera-composition'
import type { BlockingLink } from '@/shared/blocking/scene-blocking'
import type { StageInk } from '@/shared/stage/stage-ink'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { useEditHistory } from '@/renderer/src/lib/edit-history'
import { saveShortcut, useDialogDraft } from '@/renderer/src/hook/workspace'
import { editorFeedback, state, commandService } from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import { defaultBinding } from '@/shared/book/book-spreads'
import type { Layer } from '@/shared/model'
import { readingPanels } from '@/shared/panel/panel-order'
import { drawStudio } from '@/renderer/src/service/camera'
import { subjectColor } from '@/renderer/src/service/agent'
import LinkedPanelPreview from '@/renderer/src/view/storyboard/LinkedPanelPreview.vue'

import CameraPreview from './CameraPreview.vue'
import CameraControls from './CameraControls.vue'

const props = defineProps<{ card: CameraCard; boardId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const source = () => JSON.stringify([props.card.lens, props.card.setup, props.card.blocking])
const original = source()
const isStale = computed(() => props.card.locked || original !== source())
type CameraFrame = { setup: CameraSetup; blocking?: BlockingLink; lens: Lens }
const history = useEditHistory<CameraFrame>({
  setup: props.card.setup,
  blocking: props.card.blocking,
  lens: props.card.lens,
})
const { canUndo, canRedo, value: frame } = history
const setup = computed(() => frame.value.setup)
const blocking = computed(() => frame.value.blocking)
const lens = computed<Lens>(() => frame.value.lens)
const draft = useDialogDraft('镜头', () => frame.value, close)
const preview = shallowRef<Lens>()
const scene = computed(() =>
  cameraScene(state.value!.project, {
    ...props.card,
    setup: setup.value,
    blocking: blocking.value,
    lens: preview.value ?? lens.value,
  }),
)
const shot = computed(() => cameraComposition(scene.value))
const ratios = Object.keys(cameraRatios).map((value) => ({
  value: value as Lens['ratio'],
  label: value,
}))
const isPanelRequested = ref(true)
const linkedPanels = computed(() => {
  const project = state.value!.project
  const direction = (project.binding ?? defaultBinding).direction
  return project.pages.flatMap((page) => {
    const linked = (layer: Layer) => layer.storyboardShot?.cameraId === props.card.id
    if (!page.storyboard || !page.layers.some(linked)) return []
    return readingPanels(page, direction).flatMap((panel, index) =>
      linked(panel)
        ? [
            {
              value: page.id + '/' + panel.id,
              label: page.name + ' · 第 ' + (index + 1) + ' 格',
              page,
              panel,
            },
          ]
        : [],
    )
  })
})
const isPanelVisible = computed(() => isPanelRequested.value && linkedPanels.value.length > 0)
const isGrid = ref(false)
const isLabels = ref(true)
// 本地背景对照只影响查看效果，镜头、生成连线和模型输入保持原样。
const treatments = { clay: '灰模', line: '线稿', tone: '网点' } as const
const treatment = ref<StageInk | 'clay'>('clay')
const ink = computed(() =>
  scene.value.stage && treatment.value !== 'clay' ? treatment.value : undefined,
)
const isSaving = ref(false)
const message = ref('')
const isDetails = ref(false)
const warning = computed(() => {
  if (isStale.value) return '镜头已修改或锁定，请重新打开'
  if (message.value) return message.value
  if (!scene.value.lens.backgroundOnly && !shot.value.visible.length)
    return '没有人物入镜，可重置镜头或调整角度'
  if (shot.value.view.limited) return '已贴近地面，继续仰拍会推近镜头'
  return ''
})
const chooseTreatment = (key: keyof typeof treatments) => {
  treatment.value = key
  message.value = ''
}
const adjust = (value: Lens, group?: string) => {
  message.value = ''
  history.update({ ...frame.value, lens: value }, group)
  preview.value = undefined
}
const step = ({ isUndo }: { isUndo: boolean }) => {
  if (isSaving.value || preview.value) return
  message.value = ''
  history.step({ isUndo: isUndo })
}
const keys = (event: KeyboardEvent) => {
  if (preview.value || isSaving.value || event.defaultPrevented) return
  if (event.target instanceof HTMLInputElement && event.target.type !== 'range') return
  saveShortcut(event, save)
  if (!(event.ctrlKey || event.metaKey) || event.altKey) return
  const key = event.key.toLowerCase()
  if (key !== 'z' && key !== 'y') return
  event.preventDefault()
  step({ isUndo: key === 'z' && !event.shiftKey })
}
const reset = () => {
  adjust({ ...planLens(scene.value), ratio: lens.value.ratio })
}
const switchScene = ({
  value,
  isDisconnectRequested = false,
}: {
  value: CameraSetup
  isDisconnectRequested?: boolean
}) => {
  message.value = ''
  history.update({
    setup: value,
    blocking: isDisconnectRequested ? undefined : blocking.value,
    lens: {
      ...lens.value,
      backgroundOnly: undefined,
      focus: undefined,
      panX: 0,
      panY: 0,
      zoom: 0.8,
    },
  })
}
const freeze = () => {
  const { actors, camera, obstacles, stage } = scene.value
  history.update({ ...frame.value, blocking: { snapshot: { actors, camera, obstacles, stage } } })
}
const disconnect = () => {
  switchScene({ value: setup.value, isDisconnectRequested: true })
}
const copy = async () => {
  try {
    await navigator.clipboard.writeText(shot.value.description)
    message.value = '已复制镜头描述'
  } catch {
    isDetails.value = true
    message.value = '请选中镜头描述复制'
  }
}
const exportPng = async () => {
  if (isSaving.value || state.value?.busy) return
  isSaving.value = true
  try {
    const canvas = document.createElement('canvas')
    drawStudio({
      canvas,
      scene: scene.value,
      edge: 1920,
      mesh: undefined,
      hasLabels: isLabels.value,
      ink: ink.value,
    })
    const path = await window.chiyo.exportPanelPng(
      canvas.toDataURL('image/png'),
      (props.card.title || '3D 镜头') + (ink.value ? ' · ' + treatments[ink.value] : ''),
    )
    if (path) {
      message.value = '已导出取景图'
    }
  } catch {
    message.value = '导出失败，请检查保存路径'
  } finally {
    isSaving.value = false
  }
}
const save = async () => {
  if (isSaving.value || state.value?.busy || isStale.value) return
  if (original === JSON.stringify([lens.value, setup.value, blocking.value])) {
    close()
    return
  }
  isSaving.value = true
  const operationResult = await commandService.execute(
    {
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: {
        setup: setup.value,
        lens: lensSchema.parse(lens.value),
        blocking: blocking.value ?? null,
      },
    },
    state.value?.project.revision,
  )
  if (!operationResult.success) {
    message.value = operationResult.message
    isSaving.value = false
  } else {
    editorFeedback.notify('已应用镜头')
    close()
  }
}
onMounted(() => dialog.value?.showModal())

const requestCancel = createCancelHandler(isSaving, draft.dismiss)

const toggleSubject = (slot: number) => {
  const current = lens.value
  if (current.fixed) return
  adjust({
    ...current,
    focus: current.focus === slot ? undefined : slot,
    panX: 0,
    panY: 0,
    zoom: 1,
  })
}
</script>

<style lang="less" scoped src="./camera-dialog.less"></style>
