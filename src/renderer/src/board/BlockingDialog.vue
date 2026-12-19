<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from 'vue'
import {
  ArrowUp,
  Check,
  Copy,
  Columns2,
  MapPin,
  Plus,
  Redo2,
  SquareDashed,
  Trash2,
  Undo2,
  X,
} from 'lucide-vue-next'
import { resolveBlocking, type BlockingCard } from '../../../shared/board'
import { linkedStageCameras } from '../../../shared/stage-shots'
import { cameraComposition } from '../../../shared/camera-composition'
import { planLens } from '../../../shared/camera-stage'
import { bindStage } from '../../../shared/stage-model'
import StageFields from './StageFields.vue'
import CameraPreview from './CameraPreview.vue'
import {
  blockingDescription,
  blockingLayoutSchema,
  blockingPositions,
  cameraEdges,
  changeActor,
  maxActors,
  newActor,
  normalizedPosition,
  removeActor,
  type BlockingActor,
  type BlockingLayout,
} from '../../../shared/scene-blocking'
import { useAnimatedDialog } from '../backdrop-close'
import { error, execute, state } from '../editor'
import AppSelect from '../components/AppSelect.vue'
import BlockingMap from './BlockingMap.vue'
import BlockingPreview from './BlockingPreview.vue'
import BlockingCompare from './BlockingCompare.vue'
import { blockingSequences } from './blocking-sequence'
import ObstacleFields from './ObstacleFields.vue'
import {
  maxObstacles,
  changeObstacle,
  moveObstacle,
  removeObstacle,
  type BlockingObstacle,
} from '../../../shared/scene-obstacles'
import { subjectColor } from './nai-v5'

const props = defineProps<{
  card: BlockingCard
  boardId?: string
  initialSlot?: number
  initialObstacle?: number
}>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const nameInput = ref<HTMLInputElement>()
const roster = ref<HTMLElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const original = JSON.stringify(props.card.layout)
const draft = shallowRef(props.card.layout)
const previous = computed(
  () => state.value && resolveBlocking(state.value.project, props.card.previous),
)
const review = ref(false)
const comparison = ref<InstanceType<typeof BlockingCompare>>()
const sequences = computed(() =>
  state.value
    ? blockingSequences(state.value.project, props.card, draft.value, chosenShot.value)
    : [],
)
const reviewing = computed(() => review.value && sequences.value.length > 0)
const preview = shallowRef<BlockingLayout>()
const current = computed(() => preview.value ?? draft.value)
const stageEditing = ref(false)
const linkedShots = computed(() =>
  state.value ? linkedStageCameras(state.value.project, props.boardId, props.card.id) : [],
)
const chosenShot = ref('')
const activeShot = computed(
  () => linkedShots.value.find((s) => s.id === chosenShot.value) ?? linkedShots.value[0],
)
const shotChoices = computed(() =>
  linkedShots.value.map((s, i) => ({ value: s.id, label: i + 1 + ' · ' + (s.title || '镜头') })),
)
const stageShot = computed(() => {
  const { stage } = current.value
  const project = state.value?.project
  if (!stage || !project || !project.stageModels?.some((m) => m.id === stage.modelId)) return
  const lens = activeShot.value?.lens ?? planLens(current.value)
  return bindStage({ ...current.value, lens }, project)
})
const stageComposition = computed(() => stageShot.value && cameraComposition(stageShot.value))
const slot = ref(props.initialSlot ?? draft.value.actors[0].slot)
const drawing = ref(false)
const obstacleId = ref(props.initialObstacle)
const objects = computed(() => current.value.obstacles ?? [])
const obstacle = computed(() => {
  if (drawing.value) {
    return preview.value?.obstacles?.at(-1)
  }
  return objects.value.find((o) => o.id === obstacleId.value)
})
const cast = computed(() => blockingPositions(current.value))
const selected = computed(
  () => cast.value.find((position) => position.actor.slot === slot.value) ?? cast.value[0],
)
const actor = computed(() => selected.value.actor)
const projection = computed(() => {
  const item = obstacle.value
  if (!item) {
    if (drawing.value) {
      return '拖出矩形后可预览人物遮挡'
    }
    const { horizontal, layer, orientation } = selected.value
    return horizontal + ' · ' + layer + ' · ' + orientation
  }
  const items = cast.value.flatMap(({ actor, covers }) => {
    const cover = covers.find((c) => c.item.id === item.id)
    return cover ? [actor.name + '的' + cover.part] : []
  })
  return items.length ? '预计挡住' + items.join('、') : '当前机位下未遮挡人物'
})
const overlap = computed(() => {
  const item = obstacle.value
  if (item) {
    const actors = cast.value.filter((c) => c.inside?.id === item.id).map((c) => c.actor.name)
    if (actors.length) {
      return actors.join('、') + ' 的落点在阻挡物内'
    }
    const crossing = cast.value.find((c) => c.blocked?.item.id === item.id)
    return crossing
      ? '挡住了' + crossing.actor.name + '与' + crossing.target?.name + '之间的视线'
      : ''
  }
  const { inside, blocked, covers } = selected.value
  if (inside) {
    return '落点在「' + inside.name + '」内，可移到边缘外'
  }
  if (blocked) {
    return '与' + selected.value.target?.name + '之间的视线被' + blocked.item.name + '挡住'
  }
  if (stageComposition.value) {
    if (stageShot.value?.lens.backgroundOnly) return '当前为空镜，人物只在站位图上显示'
    const role = stageComposition.value.roles.find((r) => r.actor.slot === actor.value.slot)
    if (role?.occluded)
      return (
        actor.value.name +
        (role.visible ? '部分' : '完全') +
        '被' +
        (role.blocker ?? '前景') +
        '遮挡'
      )
    if (!role?.visible) return actor.value.name + '在画外'
    return ''
  }
  if (covers.length) {
    return covers[0].part + '被「' + covers[0].item.name + '」挡住'
  }
  const { screenX, depth } = selected.value
  const others = cast.value.filter((other) => other.actor.slot !== actor.value.slot)
  const same = others.find((other) => other.screenX === screenX && other.depth === depth)
  if (same) {
    return '与 ' + same.actor.name + ' 的落点重合'
  }
  const aligned = others.find((other) => Math.abs(other.screenX - screenX) < 0.055)
  return aligned ? '与 ' + aligned.actor.name + ' 在同一视线上，可能互相遮挡' : ''
})
const targets = computed(() => [
  { value: '', label: '自由朝向' },
  ...draft.value.actors
    .filter((other) => other.slot !== actor.value.slot)
    .map((other) => ({
      value: String(other.slot),
      label: '面向 ' + other.name + ' · ' + other.slot,
    })),
])
const angles = ['上', '右上', '右', '右下', '下', '左下', '左', '左上']
const axes = ['x', 'y'] as const
const past = shallowRef<BlockingLayout[]>([])
const future = shallowRef<BlockingLayout[]>([])
const showText = ref(false)
const saving = ref(false)
const copied = ref(false)
const failure = ref('')
const valid = computed(() => blockingLayoutSchema.safeParse(draft.value).success)
const stale = computed(() => props.card.locked || original !== JSON.stringify(props.card.layout))
const warning = computed(() => {
  if (stale.value) {
    return '站位图已被修改或锁定，请关闭后重新打开'
  }
  if (draft.value.actors.some((entry) => !entry.name.trim())) {
    return '请填写角色名称'
  }
  if (draft.value.obstacles?.some((item) => !item.name.trim())) {
    return '请填写阻挡物名称'
  }
  return failure.value
})

function change(layout: BlockingLayout, record = true) {
  if (JSON.stringify(layout) === JSON.stringify(draft.value)) {
    return
  }
  if (record) {
    past.value = [...past.value.slice(-39), draft.value]
  }
  future.value = []
  draft.value = layout
  copied.value = false
  failure.value = ''
}

function history(undo: boolean) {
  const from = undo ? past : future
  const to = undo ? future : past
  const previous = from.value.at(-1)
  if (!previous || preview.value) {
    return
  }
  from.value = from.value.slice(0, -1)
  to.value = [...to.value, draft.value]
  const restored = previous.obstacles?.find(
    (item) => !draft.value.obstacles?.some((o) => o.id === item.id),
  )
  drawing.value = false
  draft.value = previous
  obstacleId.value = restored?.id ?? obstacle.value?.id
  slot.value = actor.value.slot
  copied.value = false
}

function edit(patch: Partial<BlockingActor>, record = true) {
  change(changeActor(draft.value, actor.value.slot, patch), record)
}

let typing = false
watch(
  () => actor.value.slot,
  () => {
    typing = false
    roster.value
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  },
  { flush: 'post' },
)
function describe(field: 'name' | 'appearance', event: Event) {
  const input = event.target as HTMLInputElement
  edit({ [field]: input.value }, !typing)
  typing = true
}

function setCoordinate(axis: 'x' | 'y', event: Event) {
  const input = event.target as HTMLInputElement
  const next = Number.isFinite(input.valueAsNumber)
    ? normalizedPosition(input.valueAsNumber / 100)
    : actor.value[axis]
  input.value = String(Math.round(next * 100))
  if (next !== actor.value[axis]) {
    edit({ [axis]: next })
  }
}

function setTarget(value: string) {
  edit({ face: Number(value) || undefined, heading: selected.value.heading })
}

function chooseActor(id: number) {
  stageEditing.value = false
  drawing.value = false
  obstacleId.value = undefined
  slot.value = id
}
function chooseStage() {
  chooseActor(actor.value.slot)
  stageEditing.value = true
}
function chooseObstacle(id?: number) {
  stageEditing.value = false
  drawing.value = !id
  obstacleId.value = id
}
function editObstacle(item: BlockingObstacle, record = true) {
  change(changeObstacle(draft.value, item), record)
}
function deleteObstacle() {
  if (obstacle.value) {
    change(removeObstacle(draft.value, obstacle.value.id))
    obstacleId.value = draft.value.obstacles?.[0]?.id
  }
}
function toggleDraw() {
  stageEditing.value = false
  drawing.value = !drawing.value
}

async function add() {
  const next = newActor(draft.value.actors, draft.value.obstacles)
  if (!next) {
    return
  }
  const actors = [...draft.value.actors, next].sort((a, b) => a.slot - b.slot)
  change({ ...draft.value, actors })
  chooseActor(next.slot)
  await nextTick()
  nameInput.value?.select()
}

function remove() {
  change(removeActor(draft.value, actor.value.slot))
  slot.value = actor.value.slot
}

function key(event: KeyboardEvent) {
  if (event.isComposing || saving.value || preview.value || event.defaultPrevented) {
    return
  }
  if (reviewing.value) {
    if (event.key === 'Escape') {
      event.preventDefault()
      review.value = false
    } else {
      comparison.value?.key(event)
    }
    return
  }
  if (event.target instanceof HTMLInputElement) {
    if (event.key === 'Enter') {
      event.preventDefault()
      // Commit the field and keep arrow keys, R and undo scoped to this editor.
      dialog.value?.querySelector<SVGSVGElement>('.blocking-map')?.focus({ preventScroll: true })
    }
    return
  }
  if (event.metaKey || event.ctrlKey) {
    const key = event.key.toLowerCase()
    if (key === 'z' || key === 'y') {
      event.preventDefault()
      history(key === 'z' && !event.shiftKey)
    }
    return
  }
  if (event.key === 'Escape' && drawing.value) {
    event.preventDefault()
    drawing.value = false
    return
  }
  if (
    event.key.toLowerCase() === 'r' &&
    !event.repeat &&
    !event.altKey &&
    objects.value.length < maxObstacles
  ) {
    event.preventDefault()
    toggleDraw()
    return
  }
  if (drawing.value) {
    return
  }
  if (obstacle.value && (event.key === 'Delete' || event.key === 'Backspace')) {
    event.preventDefault()
    deleteObstacle()
    return
  }
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const offset = directions[event.key]
  if (offset) {
    event.preventDefault()
    const step = event.shiftKey ? 0.1 : 0.01
    if (obstacle.value) {
      const item = obstacle.value
      editObstacle(moveObstacle(item, item.x + offset[0] * step, item.y + offset[1] * step))
      return
    }
    edit({
      x: normalizedPosition(actor.value.x + offset[0] * step),
      y: normalizedPosition(actor.value.y + offset[1] * step),
    })
  }
}

async function copyDescription() {
  try {
    await navigator.clipboard.writeText(blockingDescription(stageShot.value ?? draft.value))
    copied.value = true
    failure.value = ''
  } catch {
    showText.value = true
    failure.value = '复制失败，请选中站位描述手动复制'
  }
}

async function save() {
  const parsed = blockingLayoutSchema.safeParse(draft.value)
  if (!parsed.success || stale.value || saving.value || state.value?.busy) {
    return
  }
  if (JSON.stringify(parsed.data) === original) {
    closeDialog()
    return
  }
  saving.value = true
  await execute(
    {
      type: 'board.item.update',
      boardId: props.boardId,
      id: props.card.id,
      patch: { layout: parsed.data },
    },
    state.value?.project.revision,
  )
  if (error.value) {
    saving.value = false
    failure.value = error.value
  } else {
    closeDialog()
  }
}
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="blocking-dialog"
    aria-label="编辑站位图"
    spellcheck="false"
    @keydown.stop="key"
    @cancel.prevent="reviewing ? (review = false) : !saving && closeDialog()"
  >
    <header>
      <MapPin :size="17" />
      <h2>{{ reviewing ? comparison?.title : card.title || '站位图' }}</h2>
      <div
        v-if="sequences.length"
        class="segmented"
        role="group"
        aria-label="站位视图"
      >
        <button
          :aria-pressed="!reviewing"
          @click="review = false"
        >
          编辑站位
        </button>
        <button
          :aria-pressed="reviewing"
          :disabled="saving"
          @click="review = true"
        >
          <Columns2 :size="14" />走位对照
        </button>
      </div>
      <button
        v-if="!reviewing"
        class="icon-button"
        aria-label="撤销站位调整"
        title="撤销站位调整"
        :disabled="!past.length"
        @click="history(true)"
      >
        <Undo2 :size="16" />
      </button>
      <button
        v-if="!reviewing"
        class="icon-button"
        aria-label="重做站位调整"
        title="重做站位调整"
        :disabled="!future.length"
        @click="history(false)"
      >
        <Redo2 :size="16" />
      </button>
      <button
        class="icon-button"
        aria-label="关闭"
        :disabled="saving"
        @click="closeDialog()"
      >
        <X :size="16" />
      </button>
    </header>
    <BlockingCompare
      v-if="reviewing"
      ref="comparison"
      :sequences="sequences"
      @back="review = false"
    />
    <div
      v-else
      class="blocking-body"
    >
      <section class="floor">
        <div class="heading">
          <div class="floor-tools">
            <h3>俯视图</h3>
            <button
              class="draw-tool"
              :aria-pressed="drawing"
              aria-label="画阻挡物"
              :disabled="(draft.obstacles?.length ?? 0) >= maxObstacles"
              title="拖出矩形阻挡物 (R)"
              @click="toggleDraw"
            >
              <SquareDashed :size="14" />{{ drawing ? '取消绘制' : '画阻挡物' }}
            </button>
          </div>
          <div
            v-if="stageShot && activeShot && (linkedShots.length > 1 || activeShot.lens.fixed)"
            class="camera"
          >
            <AppSelect
              v-if="linkedShots.length > 1"
              class="shot-choice"
              aria-label="预览已连接的镜头"
              :model-value="activeShot.id"
              :options="shotChoices"
              @update:model-value="chosenShot = $event"
            />
            <span
              >{{ activeShot.lens.fixed ? '机位锁定' : '自动取景' }} ·
              {{ activeShot.lens.focalMm }} mm</span
            >
          </div>
          <div
            v-else
            class="camera"
          >
            机位
            <div
              class="segmented"
              role="group"
              aria-label="机位"
            >
              <button
                v-for="(edge, side) in cameraEdges"
                :key="side"
                :aria-pressed="draft.camera === side"
                @click="change({ ...draft, camera: side })"
              >
                {{ edge.label }}
              </button>
            </div>
          </div>
        </div>
        <div class="floor-map">
          <BlockingMap
            :layout="draft"
            :lens="stageShot?.lens"
            :previous="previous"
            :active="obstacle || drawing ? undefined : actor.slot"
            :active-obstacle="obstacle?.id"
            :drawing="drawing"
            interactive
            place-on-click
            @select="chooseActor"
            @obstacle="chooseObstacle"
            @cancel-draw="drawing = false"
            @preview="preview = $event"
            @change="change"
          />
        </div>
        <p
          v-if="drawing"
          class="map-help draw-hint"
        >
          在网格内按住鼠标拖出矩形，Shift 吸附网格，Esc 取消。
        </p>
        <p
          v-else-if="obstacle"
          class="map-help"
        >
          拖矩形移动，拖四角缩放。方向键微调，Delete 删除阻挡物。
        </p>
        <p
          v-else
          class="map-help"
        >
          点击空地或拖动圆点移位，拖箭头转身。按住 Shift 吸附，方向键微调。
        </p>
      </section>
      <section class="inspector">
        <div class="heading">
          <div
            class="segmented"
            role="group"
            aria-label="编辑对象"
          >
            <button
              :aria-pressed="!stageEditing && !obstacle && !drawing"
              @click="chooseActor(actor.slot)"
            >
              角色 {{ draft.actors.length }}
            </button>
            <button
              :aria-pressed="!!obstacle || drawing"
              @click="chooseObstacle(objects[0]?.id)"
            >
              阻挡物 {{ objects.length }}
            </button>
            <button
              :aria-pressed="stageEditing"
              @click="chooseStage"
            >
              场景
            </button>
          </div>
          <button
            v-if="!stageEditing"
            :disabled="draft.actors.length === maxActors"
            @click="add"
          >
            <Plus :size="14" />添加角色
          </button>
        </div>
        <StageFields
          v-if="stageEditing"
          :stage="draft.stage"
          @change="change({ ...draft, stage: $event })"
        />
        <ObstacleFields
          v-else-if="obstacle"
          :item="obstacle"
          :items="objects"
          @choose="chooseObstacle"
          @edit="editObstacle"
          @remove="deleteObstacle"
        />
        <div
          v-else-if="drawing"
          class="draw-empty"
        >
          <SquareDashed :size="30" />
          <strong>在俯视图里拖出一个矩形</strong>
          <span>松开后可以选矮箱、桌子、柜台或墙，再调整高度。</span>
        </div>
        <template v-else>
          <div
            ref="roster"
            class="cast"
            role="group"
            aria-label="选择角色"
          >
            <button
              v-for="entry in draft.actors"
              :key="entry.slot"
              :style="{ '--actor': subjectColor(entry.slot - 1) }"
              :aria-pressed="entry.slot === actor.slot"
              :title="entry.name"
              @click="chooseActor(entry.slot)"
            >
              <b>{{ entry.slot }}</b
              ><span>{{ entry.name || '未命名' }}</span>
            </button>
          </div>
          <div class="name-row">
            <label
              >名称<input
                :key="actor.slot"
                ref="nameInput"
                aria-label="角色名称"
                maxlength="40"
                :value="actor.name"
                @input="describe('name', $event)"
                @blur="typing = false"
            /></label>
            <button
              class="icon-button"
              aria-label="移除角色"
              title="移除角色"
              :disabled="draft.actors.length === 1"
              @click="remove"
            >
              <Trash2 :size="15" />
            </button>
          </div>
          <div class="name-row">
            <label
              >特征<input
                :key="actor.slot"
                aria-label="角色特征"
                maxlength="300"
                :value="actor.appearance"
                placeholder="可选，例如短发、红围巾"
                @input="describe('appearance', $event)"
                @blur="typing = false"
            /></label>
          </div>
          <div class="coordinates">
            <label
              v-for="axis in axes"
              :key="axis"
            >
              {{ axis.toUpperCase() }}
              <input
                type="number"
                min="0"
                max="100"
                :aria-label="'落点 ' + axis.toUpperCase()"
                :value="Math.round(actor[axis] * 100)"
                @change="setCoordinate(axis, $event)"
              />%
            </label>
            <AppSelect
              :model-value="String(actor.face ?? '')"
              aria-label="面向目标"
              :options="targets"
              @update:model-value="setTarget"
            />
          </div>
          <div
            class="directions"
            role="group"
            aria-label="俯视图朝向"
          >
            <button
              v-for="(angle, index) in angles"
              :key="angle"
              :title="'朝' + angle"
              :aria-label="'朝' + angle"
              :aria-pressed="!actor.face && Math.round(selected.heading / 45) % 8 === index"
              @click="edit({ heading: index * 45, face: undefined })"
            >
              <ArrowUp
                :size="16"
                :style="{ transform: 'rotate(' + index * 45 + 'deg)' }"
              />
            </button>
          </div>
        </template>
        <p
          v-if="overlap && (!drawing || obstacle)"
          class="overlap"
          role="status"
          :title="overlap"
        >
          {{ overlap }}
        </p>
        <div class="readout">
          <div class="segmented">
            <button
              :aria-pressed="!showText"
              @click="showText = false"
            >
              镜头预览
            </button>
            <button
              :aria-pressed="showText"
              @click="showText = true"
            >
              站位描述
            </button>
          </div>
          <p
            class="projection"
            aria-live="polite"
          >
            {{
              stageShot
                ? activeShot
                  ? '跟随 · ' + (activeShot.title || '3D 镜头')
                  : '场景试拍 · 连接 3D 镜头可调整机位'
                : projection
            }}
          </p>
          <p
            v-if="showText"
            class="description"
          >
            {{ blockingDescription(stageShot ?? current) }}
          </p>
          <div
            v-else-if="stageShot"
            class="stage-preview"
          >
            <CameraPreview :scene="stageShot" />
          </div>
          <BlockingPreview
            v-else
            :layout="current"
            :active="obstacle || drawing ? undefined : actor.slot"
            :active-obstacle="obstacle?.id"
          />
        </div>
      </section>
    </div>
    <footer v-if="!reviewing">
      <button
        :disabled="!valid"
        @click="copyDescription"
      >
        <Check
          v-if="copied"
          :size="14"
        /><Copy
          v-else
          :size="14"
        />{{ copied ? '已复制' : '复制站位描述' }}
      </button>
      <span role="alert">{{ saving ? '' : warning }}</span>
      <button
        :disabled="saving"
        @click="closeDialog()"
      >
        取消
      </button>
      <button
        class="primary"
        :disabled="saving || stale || state?.busy || !valid"
        @click="save"
      >
        保存站位
      </button>
    </footer>
  </dialog>
</template>

<style scoped lang="less" src="./blocking-dialog.less"></style>
