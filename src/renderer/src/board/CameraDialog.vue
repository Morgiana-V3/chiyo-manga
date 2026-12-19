<script setup lang="ts">
import { computed, onMounted, ref, shallowRef } from 'vue'
import {
  Camera,
  Check,
  Copy,
  Download,
  Grid3X3,
  PanelsTopLeft,
  RotateCcw,
  X,
} from 'lucide-vue-next'
import { cameraScene, type CameraCard } from '../../../shared/board'
import {
  cameraAngle,
  cameraRatios,
  planLens,
  lensSchema,
  type CameraSetup,
  type Lens,
} from '../../../shared/camera-stage'
import { cameraComposition } from '../../../shared/camera-composition'
import type { BlockingLink } from '../../../shared/scene-blocking'
import type { StageInk } from '../../../shared/stage-ink'
import { useAnimatedDialog } from '../backdrop-close'
import { error, execute, state } from '../editor'
import AppSelect from '../components/AppSelect.vue'
import CameraPreview from './CameraPreview.vue'
import LinkedPanelPreview from './LinkedPanelPreview.vue'
import { defaultBinding } from '../../../shared/book-spreads'
import type { Layer } from '../../../shared/model'
import { readingPanels } from '../../../shared/panel-order'
import CameraControls from './CameraControls.vue'
import { drawStudio } from './camera-render'
import { subjectColor } from './nai-v5'

const props = defineProps<{ card: CameraCard; boardId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const source = () => JSON.stringify([props.card.lens, props.card.setup, props.card.blocking])
const original = source()
const stale = computed(() => props.card.locked || original !== source())
const setup = ref(props.card.setup)
const blocking = shallowRef<BlockingLink | undefined>(props.card.blocking)
const lens = shallowRef(props.card.lens)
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
const showPanel = ref(true)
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
const panelVisible = computed(() => showPanel.value && linkedPanels.value.length > 0)
const grid = ref(false)
const labels = ref(true)
// Local background studies never change the lens, generation wires or AI inputs.
const treatments = { clay: '灰模', line: '线稿', tone: '网点' } as const
const treatment = ref<StageInk | 'clay'>('clay')
const ink = computed(() =>
  scene.value.stage && treatment.value !== 'clay' ? treatment.value : undefined,
)
const saving = ref(false)
const message = ref('')
const details = ref(false)
const warning = computed(() => {
  if (stale.value) return '镜头已修改或锁定，请重新打开'
  if (message.value) return message.value
  if (!scene.value.lens.backgroundOnly && !shot.value.visible.length)
    return '没有人物入镜，可重置镜头或调整角度'
  if (shot.value.view.limited) return '已贴近地面，继续仰拍会推近镜头'
  return ''
})
function chooseTreatment(key: keyof typeof treatments) {
  treatment.value = key
  message.value = ''
}
function adjust(value: Lens) {
  message.value = ''
  lens.value = value
  preview.value = undefined
}
function reset() {
  adjust({ ...planLens(scene.value), ratio: lens.value.ratio })
}
function switchScene(value: CameraSetup) {
  setup.value = value
  adjust({
    ...lens.value,
    backgroundOnly: undefined,
    focus: undefined,
    panX: 0,
    panY: 0,
    zoom: 0.8,
  })
}
function freeze() {
  const { actors, camera, obstacles, stage } = scene.value
  blocking.value = { snapshot: { actors, camera, obstacles, stage } }
}
function disconnect() {
  blocking.value = undefined
  switchScene(setup.value)
}
async function copy() {
  try {
    await navigator.clipboard.writeText(shot.value.description)
    message.value = '已复制镜头描述'
  } catch {
    details.value = true
    message.value = '请选中镜头描述复制'
  }
}
async function exportPng() {
  if (saving.value || state.value?.busy) return
  saving.value = true
  try {
    const canvas = document.createElement('canvas')
    drawStudio(canvas, scene.value, 1920, undefined, labels.value, ink.value)
    const path = await window.chiyo.exportPanelPng(
      canvas.toDataURL('image/png'),
      (props.card.title || '3D 镜头') + (ink.value ? ' · ' + treatments[ink.value] : ''),
    )
    if (path) message.value = '已导出取景图'
  } catch {
    message.value = '导出失败，请检查保存路径'
  } finally {
    saving.value = false
  }
}
async function save() {
  if (saving.value || state.value?.busy || stale.value) return
  if (original === JSON.stringify([lens.value, setup.value, blocking.value])) {
    close()
    return
  }
  saving.value = true
  await execute(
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
  if (error.value) {
    message.value = error.value
    saving.value = false
  } else {
    close()
  }
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="camera-dialog"
    aria-label="3D 镜头取景器"
    @keydown.stop
    @cancel.prevent="!saving && close()"
  >
    <header>
      <Camera :size="17" />
      <h2>{{ card.title || '3D 镜头' }}</h2>
      <button
        v-if="linkedPanels.length"
        class="subtle"
        :aria-pressed="showPanel"
        title="对照分镜裁切，导出仍使用原镜头画幅"
        @click="showPanel = !showPanel"
      >
        <PanelsTopLeft :size="14" />分镜预览
      </button>
      <button
        class="subtle"
        :disabled="saving"
        @click="reset"
      >
        <RotateCcw :size="14" />重置镜头
      </button>
      <button
        class="icon-button"
        aria-label="关闭取景器"
        :disabled="saving"
        @click="close()"
      >
        <X :size="17" />
      </button>
    </header>
    <div class="camera-body">
      <main>
        <div class="monitor-bar">
          <strong>{{ cameraAngle(scene.lens.pitch) }} · {{ shot.framing }}</strong>
          <span class="monitor-data">{{ scene.lens.focalMm }} mm</span>
          <div
            v-if="scene.stage"
            class="treatments"
            role="group"
            aria-label="取景预览与 PNG 导出"
          >
            <button
              v-for="(label, key) in treatments"
              :key="key"
              type="button"
              :aria-pressed="treatment === key"
              :title="key === 'clay' ? '查看场景与站位' : '仅预览和导出建筑背景，不改变生图设置'"
              @click="chooseTreatment(key)"
            >
              {{ label }}
            </button>
          </div>
          <button
            class="subtle"
            :disabled="!!ink"
            :aria-pressed="!ink && labels"
            title="显示人物编号与阻挡物字母"
            @click="labels = !labels"
          >
            编号
          </button>
          <button
            class="subtle"
            :aria-pressed="grid"
            aria-label="三分线"
            title="三分线"
            @click="grid = !grid"
          >
            <Grid3X3 :size="15" />
          </button>
          <div class="ratio-select">
            <AppSelect
              :model-value="lens.ratio"
              :options="ratios"
              aria-label="镜头画幅"
              @update:model-value="adjust({ ...lens, ratio: $event })"
            />
          </div>
        </div>
        <div
          class="camera-monitors"
          :class="{ linked: panelVisible }"
        >
          <div class="monitor">
            <div
              class="frame"
              :style="{ '--ratio': cameraRatios[lens.ratio] }"
              :class="{ thirds: grid }"
            >
              <CameraPreview
                large
                :scene="scene"
                :interactive="!saving"
                :hide-labels="!labels"
                :ink="ink"
                @adjust="preview = $event"
                @cancel="preview = undefined"
                @commit="adjust"
              />
            </div>
          </div>
          <LinkedPanelPreview
            v-if="panelVisible"
            :camera-id="card.id"
            :scene="scene"
            :choices="linkedPanels"
          />
        </div>
        <div class="guide">
          <span
            >拖动{{ lens.fixed ? '转向' : '旋转' }}　滚轮{{ lens.fixed ? '变焦' : '推拉' }}　Shift +
            拖动平移</span
          >
          <span>{{ lens.fixed ? '机位已锁定' : Math.round(scene.lens.zoom * 100) + '%' }}</span>
        </div>
        <div
          v-if="!ink && !lens.backgroundOnly"
          class="cast"
        >
          <button
            v-for="role in shot.roles"
            :key="role.actor.slot"
            :disabled="!!lens.fixed"
            :aria-pressed="!lens.fixed && lens.focus === role.actor.slot"
            :title="lens.fixed ? '解锁机位后可以自动跟随人物' : '以' + role.actor.name + '为主体'"
            @click="
              adjust({
                ...lens,
                focus: lens.focus === role.actor.slot ? undefined : role.actor.slot,
                panX: 0,
                panY: 0,
                zoom: 1,
              })
            "
          >
            <i :style="{ background: subjectColor(role.actor.slot - 1) }">{{ role.actor.slot }}</i>
            <b>{{ role.actor.name }}</b>
            <span v-if="!role.visible">{{ role.occluded ? '被挡住' : '画外' }}</span>
            <span v-else
              >{{ role.horizontal.replace('画面', '')
              }}<template v-if="shot.visible.length > 1"> · {{ role.layer }}</template>
              <template v-if="role.occluded"> · 部分遮挡</template>
            </span>
          </button>
        </div>
        <small v-if="ink">仅导出建筑背景，不含人物、阻挡物和编号。生图仍沿用原镜头设置。</small>
        <small v-else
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
        @setup="switchScene"
        @freeze="freeze"
        @disconnect="disconnect"
      />
    </div>
    <p
      v-if="details"
      class="camera-description"
    >
      {{ shot.description }}
    </p>
    <footer>
      <button @click="copy"><Copy :size="14" />复制镜头描述</button>
      <button
        :aria-expanded="details"
        class="subtle"
        @click="details = !details"
      >
        {{ details ? '收起' : '查看' }}
      </button>
      <button
        :disabled="saving"
        title="按当前画幅导出 PNG，不含三分线"
        @click="exportPng"
      >
        <Download :size="14" />导出 PNG
      </button>
      <span role="status">{{ warning }}</span>
      <button
        :disabled="saving"
        @click="close()"
      >
        取消
      </button>
      <button
        class="primary"
        :disabled="saving || stale || state?.busy"
        @click="save"
      >
        <Check :size="14" />应用镜头
      </button>
    </footer>
  </dialog>
</template>

<style scoped lang="less" src="./camera-dialog.less"></style>

<style scoped lang="less">
.camera-monitors {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  min-height: 0;
  gap: 8px;
}

.camera-monitors.linked {
  grid-template-columns: minmax(0, 1fr) 35%;
}

header button[aria-pressed='true'] {
  background: #3c3f4d;
  color: var(--text);
}
</style>
