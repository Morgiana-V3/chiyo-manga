<script setup lang="ts">
import { computed, ref, nextTick, watch, useId } from 'vue'
import type { panelPositionGuide } from './panel-shots'
import { Plus, Trash2 } from 'lucide-vue-next'
import type { NaiV5Subject } from '../../../shared/board'
import { blockingSubjects, type BlockingLayout } from '../../../shared/scene-blocking'
import {
  defaultPlane,
  defaultFeet,
  standingProjection,
  standAt,
  type GroundPlane,
} from '../../../shared/standing-guide'
import { stagePair } from './shot-review'
import { subjectCenter } from '../../../shared/subject-captions'
import { assetUrl, state } from '../editor'
import ReferenceCropPreview from '../components/ReferenceCropPreview.vue'
import { subjectColor, subjectPosition } from './nai-v5'

const props = defineProps<{
  width: number
  height: number
  imageId?: string
  viewId?: string
  referenceCount: number
  guide?: ReturnType<typeof panelPositionGuide>
  layout?: BlockingLayout
}>()
const subjects = defineModel<NaiV5Subject[]>({ required: true })
const index = defineModel<number>('index', { required: true })
const selected = ref(index.value)
watch(index, (value) => {
  selected.value = value
})
watch(selected, (value) => {
  index.value = value
})
const plane = defineModel<GroundPlane>('plane')
const manual = ref(false)
const projected = computed(() => {
  if (props.layout && !manual.value) {
    return blockingSubjects({ subjects: subjects.value, plane: plane.value }, props.layout)
  }
  return undefined
})
const displayed = computed(() => projected.value ?? subjects.value)
const role = computed(() => displayed.value[selected.value])
const preview = computed(() => projected.value?.[selected.value])
function numberAt(i: number) {
  return projected.value?.[i]?.slot ?? i + 1
}
watch(
  () => displayed.value.length,
  (length) => {
    selected.value = Math.max(0, Math.min(selected.value, length - 1))
  },
  { immediate: true },
)
const hasFeet = computed(() => !!plane.value && displayed.value.some((s) => s.footing && s.center))
const activeFeet = computed(() => plane.value && role.value?.center && role.value.footing)
const guides = computed(() =>
  displayed.value
    .map((s, i) => {
      if (!plane.value || !s.footing || !s.center) return
      return { i, x: s.center[0], ...standingProjection(plane.value, s.footing) }
    })
    .filter((g) => !!g),
)
const activeGuide = computed(() => guides.value.find((g) => g.i === selected.value))
function place(x: number, y: number) {
  if (plane.value && activeFeet.value) {
    update(standAt(role.value, plane.value, x, { ...activeFeet.value, footY: y }))
  } else update({ center: [x, y] })
}
function point(i: number) {
  const [x, y] = center(i)
  return [x, plane.value ? (displayed.value[i]?.footing?.footY ?? y) : y] as [number, number]
}
function setStanding(on: boolean) {
  if (!role.value) return
  if (!on) {
    update({ footing: undefined })
    if (!subjects.value.some((s, i) => i !== selected.value && s.footing && s.center))
      plane.value = undefined
    return
  }
  const ground = plane.value ?? { ...defaultPlane }
  const [x, y] = center(selected.value)
  const candidate =
    ground.horizon + (y - ground.horizon) / (1 - defaultFeet.heightCm / (2 * ground.eyeCm))
  const footY =
    role.value.center &&
    Number.isFinite(candidate) &&
    candidate > ground.horizon + 0.06 &&
    candidate <= 1
      ? candidate
      : defaultFeet.footY
  plane.value = ground
  update(standAt(role.value, ground, x, { ...defaultFeet, footY }))
}
function adjustGround(patch: Partial<GroundPlane>) {
  if (!plane.value) return
  const ground = { ...plane.value, ...patch }
  plane.value = ground
  subjects.value = subjects.value.map((s) =>
    s.center && s.footing ? standAt(s, ground, s.center[0], s.footing) : s,
  )
}
function measure(field: 'heightCm' | 'eyeCm' | 'footY', event: Event) {
  if (!plane.value || !activeFeet.value) return
  const input = event.target as HTMLInputElement
  const fallback = {
    eyeCm: plane.value.eyeCm,
    footY: Math.round(activeFeet.value.footY * 100),
    heightCm: activeFeet.value.heightCm,
  }[field]
  const v = Number.isFinite(input.valueAsNumber)
    ? Math.max(Number(input.min), Math.min(Number(input.max), Math.round(input.valueAsNumber)))
    : fallback
  input.value = String(v)
  if (field === 'eyeCm') adjustGround({ eyeCm: v })
  else
    update(
      standAt(role.value, plane.value, center(selected.value)[0], {
        ...activeFeet.value,
        [field]: field === 'footY' ? v / 100 : v,
      }),
    )
}
function pair(layout: 'stagger' | 'opposite' | 'reverse') {
  const next = stagePair(subjects.value, layout)
  subjects.value = next.map((s, i) => {
    if (!s.footing || !s.center || !plane.value || layout === 'reverse') return s
    const stagger = i === 0 ? 0.9 : 0.53
    const dist = layout === 'opposite' ? 0.78 : stagger
    return standAt(s, plane.value, s.center[0], {
      ...s.footing,
      footY: rounded(plane.value.horizon + dist * (1 - plane.value.horizon)),
    })
  })
}
const stage = ref<HTMLElement>()
const roster = ref<HTMLElement>()
const description = ref<HTMLTextAreaElement>()
const clipId = 'panel-guide-' + useId()
const showGuide = ref(true)
const visible = ref(true)
const opacity = ref(0.35)
const asset = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === props.imageId),
)
const crop = computed(() => asset.value?.referenceViews?.find((view) => view.id === props.viewId))
const presets = [
  { label: '靠左', x: 0.24 },
  { label: '居中', x: 0.5 },
  { label: '靠右', x: 0.76 },
]
const hasCoords = computed(() => displayed.value.some((actor) => actor.center))
const readout = computed(() => {
  if (!role.value || !hasCoords.value) return '自动构图'
  return (role.value.center ? '' : '均分 · ') + subjectPosition(center(selected.value))
})
const hint = computed(() => {
  if (preview.value) {
    if (props.layout?.lens)
      return '这里显示取景后的人物位置。按编号匹配角色，画外和完全被挡住的角色不送入 V5。'
    return '这里显示发给 V5 的画面坐标。按角色编号匹配，位置和朝向由站位图控制，未匹配的角色沿用原配方。'
  }
  const g = activeGuide.value
  if (g) {
    const tip =
      g.top < 0
        ? '头顶超出画面，试试把脚往上移或提高机位。'
        : '预计占画高 ' + Math.round(g.height * 100) + '%。'
    return tip + '拖动脚底，圆心是发给 V5 的位置。身高和占比以文字引导，实际出图可能偏移。'
  }
  if (!subjects.value.length)
    return props.referenceCount
      ? '人物参考影响外观。填写角色描述，再点图指定大致位置。'
      : '填写角色描述，再点图设置位置。留空时由模型自动构图。'
  if (!hasCoords.value) return '自动构图中。点击或拖动圆点后才会启用角色坐标。'
  if (subjects.value.some((actor) => !actor.center))
    return '实心点为指定位置。其余角色按顺序均分，显示为虚线圆点。'
  return '站位引导构图，实际结果可能偏移。按住 Shift 可吸附到格心。'
})
function update(patch: Partial<NaiV5Subject>) {
  const next = subjects.value.slice()
  next[selected.value] = { ...(role.value ?? { prompt: '', negative: '' }), ...patch }
  subjects.value = next
}
function add() {
  if (subjects.value.length >= 22) return
  const i = subjects.value.length
  subjects.value = [...subjects.value, { prompt: '', negative: '' }]
  selected.value = i
  void nextTick(() => description.value?.focus())
}
function remove() {
  const idx = selected.value
  const rest = subjects.value.filter((_, i) => i !== idx)
  subjects.value = rest
  if (!rest.some((s) => s.footing)) plane.value = undefined
  selected.value = Math.max(0, Math.min(idx, subjects.value.length - 1))
}
function center(i: number) {
  return subjectCenter(displayed.value[i] ?? {}, i, displayed.value.length)
}
function arrange() {
  subjects.value = subjects.value.map((entry, i) => ({
    ...entry,
    center: [
      rounded((i + 1) / (subjects.value.length + 1)),
      entry.footing ? center(i)[1] : 0.5,
    ] as [number, number],
  }))
}
function autoPosition() {
  if (!subjects.value.some((s, i) => i !== selected.value && s.footing)) plane.value = undefined
  update({ center: undefined, footing: undefined })
}
function reset() {
  plane.value = undefined
  subjects.value = subjects.value.map((entry) => ({
    ...entry,
    footing: undefined,
    center: undefined,
  }))
}
watch(
  selected,
  () =>
    roster.value
      ?.querySelector('[aria-pressed="true"]')
      ?.scrollIntoView({ block: 'nearest', inline: 'nearest' }),
  { flush: 'post' },
)
let pointer: number | undefined
function rounded(value: number) {
  return Math.round(100 * Math.max(0, Math.min(1, value))) / 100
}
function move(event: PointerEvent) {
  if (!stage.value || pointer !== event.pointerId) return
  const bounds = stage.value.getBoundingClientRect()
  function axis(value: number) {
    if (event.shiftKey) return (Math.max(0, Math.min(4, Math.floor(value * 5))) + 0.5) / 5
    return rounded(value)
  }
  place(
    axis((event.clientX - bounds.left) / bounds.width),
    axis((event.clientY - bounds.top) / bounds.height),
  )
}
function down(event: PointerEvent) {
  if (!event.isPrimary || event.button !== 0 || !stage.value || projected.value) return
  const dot = (event.target as HTMLElement).closest<HTMLElement>('[data-subject]')
  if (dot) selected.value = Number(dot.dataset.subject)
  stage.value.focus({ preventScroll: true })
  pointer = event.pointerId
  stage.value.setPointerCapture(pointer)
  // Selecting a marker without dragging should never nudge an existing position.
  if (!dot || !role.value?.center) move(event)
}
function key(event: KeyboardEvent) {
  if (projected.value) {
    return
  }
  const directions: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  const delta = directions[event.key]
  if (!delta) return
  event.preventDefault()
  const [x, y] = point(selected.value)
  const step = event.shiftKey ? 0.1 : 0.01
  place(rounded(x + delta[0] * step), rounded(y + delta[1] * step))
}
</script>
<template>
  <div
    class="position-layout"
    :class="{ linked: layout }"
  >
    <section class="stage-wrap">
      <div class="stage-area">
        <div
          ref="stage"
          class="position-stage"
          :class="{ projected }"
          :style="{ '--ratio': width > 0 && height > 0 ? width / height : 1 }"
          tabindex="0"
          role="group"
          aria-label="角色位置舞台"
          :aria-description="
            projected ? '点击圆点查看生成站位。' : '点击或拖动圆点调整站位，方向键微调。'
          "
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
              preserveAspectRatio="xMidYMid slice"
            />
            <img
              v-else
              :src="assetUrl(asset.id)"
              alt="参考底图"
              draggable="false"
            />
          </div>
          <span
            v-for="n in 25"
            :key="n"
            aria-hidden="true"
            class="position-cell"
            >{{ 'ABCDE'[(n - 1) % 5] }}{{ Math.floor((n - 1) / 5) + 1 }}</span
          >
          <svg
            v-if="guide && showGuide"
            aria-hidden="true"
            class="position-guide"
            :viewBox="'0 0 ' + width + ' ' + height"
            preserveAspectRatio="none"
          >
            <defs>
              <clipPath :id="clipId"><polygon :points="guide.outline.join(' ')" /></clipPath>
            </defs>
            <path
              :d="'M0 0H' + width + 'V' + height + 'H0ZM' + guide.outline.join('L') + 'Z'"
              fill="#090a0f"
              fill-opacity=".76"
              fill-rule="evenodd"
            />
            <g :clip-path="'url(#' + clipId + ')'">
              <polygon
                v-for="(line, i) in guide.labels"
                :key="i"
                :points="line.join(' ')"
                fill="#fff"
                fill-opacity=".36"
                stroke="white"
                stroke-dasharray="4,3"
                vector-effect="non-scaling-stroke"
              />
            </g>
            <polygon
              :points="guide.outline.join(' ')"
              stroke="#ffffffab"
              vector-effect="non-scaling-stroke"
              fill="none"
            />
          </svg>
          <svg
            v-if="plane && hasFeet"
            class="position-guide scale-grid"
            :viewBox="'0 0 ' + width + ' ' + height"
            aria-hidden="true"
            preserveAspectRatio="none"
          >
            <g
              stroke="#fff"
              opacity=".19"
            >
              <line
                v-for="n in 9"
                :key="n"
                :x1="width * 0.5"
                :y1="plane.horizon * height"
                :x2="(n - 5) * width * 0.38 + width * 0.5"
                :y2="height"
                vector-effect="non-scaling-stroke"
              />
            </g>
            <line
              x1="0"
              :y1="plane.horizon * height"
              :x2="width"
              :y2="plane.horizon * height"
              stroke="#ffffffbd"
              stroke-dasharray="6 5"
              vector-effect="non-scaling-stroke"
            />
            <g
              v-for="g in guides"
              :key="g.i"
              :transform="`translate(${g.x * width} ${g.top * height}) scale(${(g.height * height) / 100})`"
              :opacity="selected === g.i ? 1 : 0.68"
              :stroke="subjectColor(numberAt(g.i) - 1)"
              :fill="subjectColor(numberAt(g.i) - 1)"
              fill-opacity=".26"
            >
              <ellipse
                cx="0"
                cy="7"
                rx="5.5"
                ry="6.8"
                vector-effect="non-scaling-stroke"
              />
              <path
                d="M-3 14L-12 17L-15 53H-11L-8 29L-8 58L-7 100H-2L0 59L2 100H7L8 58L8 29L11 53H15L12 17L3 14Z"
                vector-effect="non-scaling-stroke"
              />
              <path
                d="M-10 0H10M-17 100H17"
                vector-effect="non-scaling-stroke"
              />
              <circle
                cx="0"
                cy="50"
                r="1.8"
                fill-opacity="1"
                vector-effect="non-scaling-stroke"
              />
            </g>
          </svg>
          <button
            v-for="(subject, i) in displayed"
            :key="i"
            class="subject-dot"
            :class="{ automatic: !subject.center }"
            :data-subject="i"
            :aria-label="
              '角色 ' +
              numberAt(i) +
              '，' +
              (subject.center ? subjectPosition(subject.center) : '自动站位')
            "
            :aria-pressed="selected === i"
            :style="{
              '--role-color': subjectColor(numberAt(i) - 1),
              left: center(i)[0] * 100 + '%',
              top: point(i)[1] * 100 + '%',
            }"
            @focus="selected = i"
            @click="selected = i"
          >
            {{ numberAt(i) }}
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
          />{{ viewId ? '裁切底图' : '对照图' }}</label
        >
        <input
          v-model.number="opacity"
          aria-label="底图透明度"
          type="range"
          min="0"
          max="1"
          step=".05"
          :disabled="!visible"
        />
      </div>
      <div
        v-if="guide"
        class="backing-controls"
      >
        <label
          ><input
            v-model="showGuide"
            type="checkbox"
          />格框与对白占位</label
        >
        <small>仅作对照，不发送</small>
      </div>
      <small class="position-help">{{ hint }}</small>
    </section>
    <section class="role-fields">
      <div
        v-if="layout"
        class="segmented"
        role="group"
        aria-label="站位显示"
      >
        <button
          :aria-pressed="!manual"
          @click="manual = false"
        >
          生成预览
        </button>
        <button
          :aria-pressed="manual"
          @click="manual = true"
        >
          编辑原配方
        </button>
      </div>
      <small
        v-if="layout && manual"
        class="manual-note"
        >可以编辑角色描述。已匹配的角色在移除站位图后才使用这里的坐标。</small
      >
      <div class="role-actions">
        <strong
          >{{ preview ? '生成角色' : '画面角色' }}
          <small>{{ displayed.length }} / 22</small></strong
        >
        <button
          v-if="!projected"
          :disabled="subjects.length >= 22"
          @click="add"
        >
          <Plus :size="13" />添加角色
        </button>
      </div>
      <div
        v-if="displayed.length"
        ref="roster"
        class="roster"
        role="group"
        aria-label="选择角色"
      >
        <button
          v-for="(actor, i) in displayed"
          :key="i"
          :style="{ '--role-color': subjectColor(numberAt(i) - 1) }"
          :aria-label="'选择角色 ' + numberAt(i)"
          :title="actor.prompt || '角色 ' + numberAt(i)"
          :aria-pressed="selected === i"
          @click="selected = i"
        >
          {{ numberAt(i) }}
        </button>
      </div>
      <div
        v-if="preview"
        class="projected-role"
      >
        <div class="role-heading">
          <strong :title="preview.placement?.actor.name">{{
            preview.placement?.actor.name || '角色 ' + preview.slot
          }}</strong>
          <small class="readout">{{ readout }}</small>
        </div>
        <div v-if="preview.placement">
          {{ preview.placement.horizontal }} · {{ preview.placement.layer }} ·
          {{ preview.placement.orientation }}
        </div>
        <div v-else>沿用原配方的站位</div>
        <small>{{
          subjects[preview.slot - 1] ? '原配方的角色描述' : '站位图的角色特征或名称'
        }}</small>
        <p>{{ preview.prompt }}</p>
        <template v-if="preview.action">
          <small>附加的站位提示</small>
          <p>{{ preview.action }}</p>
        </template>
        <template v-if="preview.negative">
          <small>负向描述</small>
          <p>{{ preview.negative }}</p>
        </template>
      </div>
      <template v-else>
        <div class="role-heading">
          <label for="v5-role-prompt">{{
            role ? '角色 ' + (selected + 1) + ' 描述' : '角色描述'
          }}</label>
          <button
            v-if="role"
            class="icon-button"
            :aria-label="'删除角色 ' + (selected + 1)"
            @click="remove"
          >
            <Trash2 :size="14" />
          </button>
        </div>
        <textarea
          id="v5-role-prompt"
          ref="description"
          :value="role?.prompt ?? ''"
          rows="3"
          maxlength="3000"
          spellcheck="false"
          placeholder="例如 girl, black hair, looking left"
          @input="update({ prompt: ($event.target as HTMLTextAreaElement).value })"
        />
        <div class="role-heading">
          <strong>画面位置</strong><small class="readout">{{ readout }}</small>
        </div>
        <div
          class="segmented"
          role="group"
          aria-label="水平站位"
        >
          <button
            :aria-pressed="!role?.center"
            @click="role && autoPosition()"
          >
            自动
          </button>
          <button
            v-for="p in presets"
            :key="p.x"
            :aria-pressed="role?.center?.[0] === p.x"
            @click="update({ center: [p.x, role?.center?.[1] ?? 0.5] })"
          >
            {{ p.label }}
          </button>
        </div>
        <div
          v-if="role"
          class="ground-mode"
        >
          <label class="ground-toggle"
            ><input
              aria-label="使用透视站位"
              type="checkbox"
              :checked="!!activeFeet"
              @change="setStanding(($event.target as HTMLInputElement).checked)"
            />透视站位<small>平地站姿</small></label
          >
          <template v-if="plane && activeFeet">
            <div class="ground-size">
              <label
                >身高 cm<input
                  type="number"
                  min="30"
                  max="260"
                  :value="activeFeet.heightCm"
                  @change="measure('heightCm', $event)"
              /></label>
              <label
                >脚底 %<input
                  type="number"
                  :min="Math.round(plane.horizon * 100) + 2"
                  max="100"
                  :value="Math.round(activeFeet.footY * 100)"
                  @change="measure('footY', $event)"
              /></label>
              <label
                >机高 cm<input
                  type="number"
                  min="40"
                  max="400"
                  :value="plane.eyeCm"
                  @change="measure('eyeCm', $event)"
              /></label>
            </div>
            <label class="ground-horizon"
              >地平线<input
                type="range"
                min="0"
                max="85"
                step="1"
                :value="plane.horizon * 100"
                @input="
                  adjustGround({ horizon: ($event.target as HTMLInputElement).valueAsNumber / 100 })
                "
              /><output>{{ Math.round(plane.horizon * 100) }}%</output></label
            >
            <small>机高和地平线由本格所有站姿角色共用。坐姿或楼梯请用普通坐标。</small>
          </template>
        </div>
        <div
          v-if="subjects.length === 2"
          class="pair-layout"
          role="group"
          aria-label="双人站位"
        >
          <button
            type="button"
            title="分处左右两侧，视线平齐"
            @click="pair('opposite')"
          >
            对置
          </button>
          <button
            type="button"
            title="保持左右关系，1 号在下、2 号在上"
            @click="pair('stagger')"
          >
            上下错位
          </button>
          <button
            type="button"
            title="水平镜像两个坐标，角色顺序不变"
            @click="pair('reverse')"
          >
            镜像站位
          </button>
        </div>
        <label class="negative"
          >负向描述
          <input
            :value="role?.negative ?? ''"
            maxlength="2000"
            spellcheck="false"
            placeholder="可选"
            @input="update({ negative: ($event.target as HTMLInputElement).value })"
          />
        </label>
        <div
          v-if="subjects.length > 1"
          class="role-actions"
        >
          <button @click="arrange">均匀排开</button>
          <button
            :disabled="!hasCoords"
            @click="reset"
          >
            全部恢复自动
          </button>
        </div>
      </template>
    </section>
  </div>
</template>
<style scoped lang="less">
.pair-layout {
  display: flex;
  gap: 5px;
}

.pair-layout button {
  flex: 1;
  white-space: nowrap;
}

.position-layout {
  height: 100%;
  min-height: 375px;
  display: grid;
  grid-template-columns: minmax(0, 1.18fr) minmax(270px, 1fr);
  gap: 18px;
  color: var(--text);
  font-size: 12px;
}

.position-layout.linked {
  height: calc(100% - 56px);
}

small,
.position-help {
  color: var(--text-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.stage-wrap {
  display: flex;
  flex-direction: column;
  background: #18191d;
  border-radius: 10px;
  border: 1px solid var(--line);
}

.stage-area {
  flex: 1;
  display: grid;
  place-items: center;
  container-type: size;
  margin: 20px;
}

.position-stage {
  position: relative;
  display: grid;
  width: min(100cqw, calc(100cqh * var(--ratio)));
  aspect-ratio: var(--ratio);
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-template-rows: repeat(5, minmax(0, 1fr));
  background: #2b2c33;
  box-shadow: 0 0 0 1px #ffffff32;
  touch-action: none;
  user-select: none;
  cursor: crosshair;
}

.position-cell {
  z-index: 1;
  padding: 3px;
  color: #e7e5f35c;
  font: 9px monospace;
  border: 1px solid #ffffff0d;
  overflow: hidden;
}

.position-guide {
  z-index: 1;
}

.position-reference,
.position-guide,
.position-reference img,
.position-reference svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

/* Match the centered crop sent to V5 so character positions follow the visible image. */
.position-reference img {
  object-fit: cover;
}

.subject-dot {
  position: absolute;
  z-index: 2;
  min-height: 0;
  width: 23px;
  height: 23px;
  padding: 0;
  translate: -50% -50%;
  border: 1px solid #0006;
  border-radius: 50%;
  background: var(--role-color);
  color: #17181d;
  font-weight: 600;
  cursor: grab;

  &.automatic {
    background: #1d1d23;
    border: 1.5px dashed var(--role-color);
    color: var(--role-color);
  }
}

.subject-dot[aria-pressed='true'] {
  box-shadow: 0 0 0 2px #fff;
  z-index: 3;
}

.position-help {
  display: block;
  padding: 10px 14px;
  border-top: 1px solid var(--line);
  line-height: 1.6;
  min-height: 56px;
}

.backing-controls,
.backing-controls label,
.role-actions,
.role-heading,
.roster {
  display: flex;
  align-items: center;
  gap: 6px;
}

.backing-controls {
  padding: 0 14px 9px;
  gap: 12px;
}

.backing-controls label {
  flex-direction: row;
  white-space: nowrap;
}

.backing-controls input[type='range'] {
  min-width: 0;
  flex: 1;
}

.role-fields {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 7px;
  overflow: auto;
}

.role-fields button {
  min-height: 27px;
  padding: 4px 8px;
  font-size: 12px;
}

.role-actions,
.role-heading {
  justify-content: space-between;
  min-height: 25px;
}

.role-actions small {
  margin-left: 4px;
  font-weight: 400;
}

.role-fields label,
.backing-controls label {
  margin: 0;
  font-size: 12px;
}

.role-fields .negative {
  margin: 5px 0 4px;
}

.role-fields textarea {
  min-height: 70px;
  resize: none;
  flex: 1;
  max-height: 104px;
}

.role-fields input,
.role-fields textarea {
  font-size: 12px;
  line-height: 1.55;
}

.role-fields .segmented {
  min-height: 32px;
}

.role-fields .segmented button {
  flex: 1;
}

.roster {
  flex-shrink: 0;
  overflow: auto;
  padding-block: 3px;
}

.role-fields .roster button {
  color: var(--role-color);
  min-width: 27px;

  &[aria-pressed='true'] {
    background: var(--role-color);
    color: #18191d;
  }
}

.readout {
  font-size: 12px;
}

.projected {
  cursor: default;

  .subject-dot {
    cursor: pointer;
  }
}

.manual-note,
.projected-role {
  line-height: 1.6;
}

.projected-role {
  overflow: auto;
  overflow-wrap: anywhere;
  user-select: text;

  strong {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .readout {
    flex: none;
  }

  > small {
    display: block;
    margin-top: 12px;
  }

  p {
    margin: 4px 0;
    white-space: pre-wrap;
  }
}

.ground-mode {
  display: grid;
  gap: 7px;
  padding: 9px 10px;
  border-radius: 8px;
  background: var(--surface-inset, #17181b);

  .ground-toggle,
  .ground-horizon {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }

  small {
    line-height: 1.55;
  }

  .ground-toggle small {
    margin-left: auto;
  }

  .ground-toggle input {
    width: auto;
  }

  .ground-size {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 6px;

    input {
      width: 100%;
      min-width: 0;
    }
  }

  .ground-horizon input {
    flex: 1;
    min-width: 0;
  }

  output {
    font-variant-numeric: tabular-nums;
    min-width: 3em;
    text-align: right;
  }
}
</style>
