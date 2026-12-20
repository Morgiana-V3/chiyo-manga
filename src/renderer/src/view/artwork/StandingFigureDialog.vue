<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="view--standing-figure-dialog paper-dialog figure-dialog dialog-panel"
      aria-label="人物站位"
      tabindex="-1"
      @keydown.stop
      @cancel.prevent="requestCancel"
    >
      <header class="section-heading-row">
        <ScanLine :size="17" />
        <h2 class="section-title">人物站位</h2>
        <span class="item-text">{{ layer.name }}</span>
        <button
          class="icon-button control-btn"
          type="button"
          aria-label="关闭站位"
          :disabled="isSaving"
          @click="close()"
        >
          <X :size="17" />
        </button>
      </header>
      <div class="order-body">
        <section class="content-section">
          <svg
            class="scene vector-img"
            :class="{ 'is-ready': ink && !isBefore }"
            :viewBox="[panel.x, panel.y, panel.width, panel.height].join(' ')"
            aria-label="画格预览，点选脚底位置"
            @click="place"
          >
            <svg
              class="vector-img"
              :x="panel.x"
              :y="panel.y"
              :width="panel.width"
              :height="panel.height"
              :viewBox="[panel.x, panel.y, panel.width, panel.height].join(' ')"
              overflow="hidden"
            >
              <rect
                :x="panel.x"
                :y="panel.y"
                :width="panel.width"
                :height="panel.height"
                fill="white"
              />
              <ArtworkSurface
                :layers="preview"
                :clip-panels="page.layers.filter((l) => l.kind === 'panel')"
                :export-panel="panel.id"
              />
              <g
                v-if="ink && isGuideVisible && !isBefore && proposed?.patch"
                pointer-events="none"
              >
                <line
                  v-for="color in ['#fff', '#191919']"
                  :key="color"
                  :x1="panel.x"
                  :x2="panel.x + panel.width"
                  :y1="horizon"
                  :y2="horizon"
                  :stroke="color"
                  vector-effect="non-scaling-stroke"
                  :stroke-width="color === '#fff' ? 3 : 1"
                  stroke-dasharray="6 4"
                />
                <circle
                  :cx="foot.x"
                  :cy="foot.y"
                  :r="Math.max(panel.width, panel.height) * 0.01"
                  fill="#fff"
                  stroke="#161616"
                  stroke-width="2"
                  vector-effect="non-scaling-stroke"
                />
              </g>
            </svg>
          </svg>
          <div class="compare">
            <div
              class="segmented"
              role="group"
              aria-label="站位对照"
            >
              <button
                class="control-btn"
                type="button"
                :aria-pressed="isBefore"
                @click="isBefore = true"
              >
                调整前
              </button>
              <button
                class="control-btn"
                type="button"
                :aria-pressed="!isBefore"
                @click="isBefore = false"
              >
                调整后
              </button>
            </div>
            <label class="field-label"
              ><input
                v-model="isGuideVisible"
                class="field-input"
                type="checkbox"
                :disabled="isBefore"
              />辅助线</label
            >
          </div>
          <p class="desc-text">点击画面指定脚底位置。虚线是视平线，白点是双脚的落点。</p>
        </section>
        <aside class="side-content">
          <p class="desc-text">
            适用于站在平地上的完整人物。设好身高后，脚点越靠近视平线，人物越小。
          </p>
          <select
            v-if="choices.length"
            class="choice-input"
            aria-label="使用本格 V5 的站位"
            @change="choose"
          >
            <option class="choice-item">套用本格 V5 站位</option>
            <option
              v-for="(item, index) in choices"
              :key="index"
              class="choice-item"
            >
              {{ item.name }}
            </option>
          </select>
          <div
            v-for="field in fields"
            :key="field.key"
            class="measure"
          >
            <label class="field-label"
              >{{ field.label
              }}<input
                class="field-input"
                type="number"
                :value="field.value"
                :min="field.min"
                :max="field.max"
                @change="update(field, $event)"
              />{{ field.unit }}</label
            >
            <input
              class="field-input"
              type="range"
              :aria-label="'调整' + field.label"
              :value="field.value"
              :min="field.min"
              :max="field.max"
              @input="update(field, $event)"
            />
          </div>
          <label class="field-label"
            ><input
              v-model="isShadow"
              class="field-input"
              type="checkbox"
              @change="isBefore = false"
            />添加脚下阴影</label
          >
          <p
            v-if="siblings.length && !figure"
            class="desc-text"
          >
            已沿用同格人物的视平线与镜头高度。
          </p>
          <p
            v-if="note"
            class="desc-text"
            role="status"
          >
            {{ note }}
          </p>
        </aside>
      </div>
      <footer class="section-footer">
        <button
          class="control-btn"
          type="button"
          :disabled="isSaving || !ink"
          @click="reset"
        >
          重置
        </button>
        <span
          v-if="failure || isStale || proposed?.warning"
          role="alert"
          class="warning item-text"
          >{{ failure || (isStale ? '工程已变化，请重新打开站位' : proposed?.warning) }}</span
        >
        <span
          v-else
          class="item-text"
          >{{
            ink
              ? '人物高度约占画格的 ' + Math.round(projection.height * 100) + '%'
              : '测量人物轮廓…'
          }}</span
        >
        <button
          class="control-btn"
          type="button"
          :disabled="isSaving"
          @click="close()"
        >
          取消
        </button>
        <button
          class="primary control-btn"
          type="button"
          :disabled="isSaving || !proposed?.patch || isStale || state?.busy"
          @click="save"
        >
          应用站位
        </button>
      </footer>
    </dialog>
  </Teleport>
</template>

<script lang="ts" setup>
/** 核对立绘有效范围、脚点与身高比例，预览站位后确认放置。 */
import { computed, onMounted, ref } from 'vue'
import { ScanLine, X } from 'lucide-vue-next'

import { outcome } from '@/shared/outcome'
import type { Asset, Layer, Page } from '@/shared/model'
import { resolvedArtwork } from '@/shared/layer/layers'
import { currentFoot, placementPatch, type StandingInk } from '@/shared/asset/standing-figure'
import {
  defaultPlane,
  defaultFeet,
  groundFoot,
  standingProjection,
  type GroundPlane,
} from '@/shared/asset/standing-guide'
import { outsidePanel } from '@/shared/panel/panel-geometry'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { state, commandService, editorFeedback } from '@/renderer/src/service/editor'
import { panelShotChoices } from '@/renderer/src/service/storyboard'
import { composition } from '@/renderer/src/store/composition-context'
import ArtworkSurface from '@/renderer/src/view/layer/ArtworkSurface.vue'

const props = defineProps<{ page: Page; panel: Layer; layer: Layer; source: Asset }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const session = state.value?.documentSession
const revision = state.value?.project.revision
const { id: layerId } = props.layer
const isStale = computed(
  () =>
    state.value?.documentSession !== session ||
    state.value?.project.revision !== revision ||
    props.layer.id !== layerId,
)
const isSaving = ref(false)
const failure = ref('')
const isBefore = ref(false)
const isGuideVisible = ref(true)
const ink = ref<StandingInk>()
const figure =
  props.layer.standing?.sourceHash === props.source.sha256 ? props.layer.standing : undefined
const siblings = props.page.layers.filter(
  (l) =>
    l.id !== layerId &&
    l.parentId === props.panel.id &&
    l.standing?.sourceHash &&
    state.value?.project.assets.find((a) => a.id === l.assetId)?.sha256 === l.standing.sourceHash,
)
const choices = state.value
  ? panelShotChoices({
      project: state.value.project,
      page: props.page,
      panelId: props.panel.id,
      activeBoardId: composition.boardId,
    }).flatMap(({ card }) => {
      const { plane, subjects } = card.recipe
      if (!plane) return []
      return subjects.flatMap((actor, i) => {
        if (!actor.footing || !actor.center) return []
        return [
          {
            name: card.title + ' · 角色 ' + (i + 1) + ' ' + actor.footing.heightCm + ' cm',
            plane,
            feet: actor.footing,
            x: actor.center[0],
          },
        ]
      })
    })
  : []
const initialPlane =
  figure?.plane ?? siblings[0]?.standing?.plane ?? choices[0]?.plane ?? defaultPlane
const plane = ref<GroundPlane>({ ...initialPlane })
const feet = ref({ heightCm: figure?.heightCm ?? defaultFeet.heightCm, footY: defaultFeet.footY })
const x = ref(0.5)
const isShadow = ref(figure?.shadow ?? true)
const projection = computed(() => standingProjection(plane.value, feet.value))
const proposed = computed(() => {
  if (!ink.value) return
  try {
    return {
      patch: placementPatch({
        frame: props.panel,
        source: props.source,
        ink: ink.value,
        x: x.value,
        feet: feet.value,
        plane: plane.value,
        isShadow: isShadow.value,
      }),
    }
  } catch (cause) {
    return { warning: outcome.fromIssue(cause, '请检查身高与位置').message }
  }
})
const preview = computed(() => {
  const patch = isBefore.value ? undefined : proposed.value?.patch
  const layers = props.page.layers.map((l) => (l.id === layerId && patch ? { ...l, ...patch } : l))
  return resolvedArtwork({ ...props.page, layers }, state.value?.project.assets ?? [], 'visible')
})
const foot = computed(() => ({
  x: props.panel.x + props.panel.width * x.value,
  y: props.panel.y + props.panel.height * projection.value.bottom,
}))
const horizon = computed(() => props.panel.y + props.panel.height * plane.value.horizon)
const note = computed(() => {
  if (!props.layer.breakout && outsidePanel(props.panel, [foot.value.x, foot.value.y]))
    return '脚点在格框外，人物下方会被裁掉。'
  if (!props.layer.breakout && projection.value.top < 0) return '头顶超出格框。可以把脚点往远处移。'
  if (
    siblings.some(
      (l) =>
        l.standing?.plane.horizon !== plane.value.horizon ||
        l.standing?.plane.eyeCm !== plane.value.eyeCm,
    )
  )
    return '与同格其他人物的镜头设置不同，这次只调整选中的人物。'
  return ''
})
const fields = computed(() => [
  { key: 'heightCm', label: '人物身高', value: feet.value.heightCm, unit: 'cm', min: 30, max: 260 },
  { key: 'x', label: '左右位置', value: Math.round(x.value * 100), unit: '%', min: 0, max: 100 },
  {
    key: 'footY',
    label: '脚底位置',
    value: Math.round(projection.value.bottom * 100),
    unit: '%',
    min: Math.round(plane.value.horizon * 100) + 2,
    max: 100,
  },
  {
    key: 'horizon',
    label: '视平线',
    value: Math.round(plane.value.horizon * 100),
    unit: '%',
    min: 0,
    max: 85,
  },
  { key: 'eyeCm', label: '镜头高度', value: plane.value.eyeCm, unit: 'cm', min: 40, max: 400 },
])
const update = (field: (typeof fields.value)[number], event: Event) => {
  const input = event.target as HTMLInputElement
  const n = Number.isFinite(input.valueAsNumber)
    ? Math.max(field.min, Math.min(field.max, Math.round(input.valueAsNumber)))
    : field.value
  input.value = String(n)
  isBefore.value = false
  if (field.key === 'x') {
    x.value = n / 100
  }
  if (field.key === 'footY') {
    feet.value.footY = n / 100
  }
  if (field.key === 'heightCm') {
    feet.value.heightCm = n
  }
  if (field.key === 'eyeCm') {
    plane.value.eyeCm = n
  }
  if (field.key === 'horizon') {
    plane.value.horizon = n / 100
    feet.value.footY = groundFoot(plane.value, feet.value.footY)
  }
}
const reset = () => {
  if (!ink.value) return
  const position = currentFoot({
    frame: props.panel,
    layer: props.layer,
    source: props.source,
    ink: ink.value,
  })
  plane.value = { ...initialPlane }
  x.value = Math.min(1, Math.max(0, position.x))
  const y = position.y > plane.value.horizon && position.y <= 1 ? position.y : defaultFeet.footY
  feet.value = {
    footY: groundFoot(plane.value, y),
    heightCm: figure?.heightCm ?? defaultFeet.heightCm,
  }
  isShadow.value = figure?.shadow ?? true
  isBefore.value = false
}
const choose = (event: Event) => {
  const input = event.target as HTMLSelectElement
  const match = choices[input.selectedIndex - 1]
  if (!match) return
  plane.value = { ...match.plane }
  feet.value = { ...match.feet }
  x.value = match.x
  input.selectedIndex = 0
  isBefore.value = false
}
const place = (event: MouseEvent) => {
  if (isBefore.value || !ink.value) return
  const svg = event.currentTarget as SVGSVGElement
  const m = svg.getScreenCTM()
  if (!m) return
  const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(m.inverse())
  if (outsidePanel(props.panel, [p.x, p.y])) return
  x.value = Math.max(0, Math.min(1, (p.x - props.panel.x) / props.panel.width))
  feet.value.footY = groundFoot(plane.value, (p.y - props.panel.y) / props.panel.height)
}
const save = async () => {
  const patch = proposed.value?.patch
  if (!patch || isStale.value || isSaving.value || state.value?.busy) return
  isSaving.value = true
  const operationResult = await commandService.execute(
    { type: 'layer.update', pageId: props.page.id, id: layerId, patch },
    revision,
  )
  isSaving.value = false
  if (!operationResult.success) {
    failure.value = operationResult.message
    return
  }
  editorFeedback.notifyUndo('已调整人物站位')
  close()
}
onMounted(async () => {
  dialog.value?.showModal()
  try {
    ink.value = await window.chiyo.measureFigure(props.source.id)
    if (!isStale.value) {
      reset()
    }
  } catch (cause) {
    failure.value = outcome.fromIssue(cause, '无法识别透明人物').message
  }
})

const requestCancel = createCancelHandler(isSaving, close)
</script>

<style lang="less" scoped>
@import '@/renderer/src/style/page-layout-dialog.less';

:where(.view--standing-figure-dialog) {
  &.figure-dialog {
    width: min(1020px, 94vw);
    height: min(700px, 90dvh);
  }

  .content-section {
    grid-template-rows: minmax(0, 1fr) auto auto;
  }

  .scene {
    width: 100%;
    min-width: 0;
    height: 100%;
    min-height: 0;
  }

  .scene.is-ready {
    cursor: crosshair;
  }

  .compare,
  .field-label {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0;
    font-size: 12px;
  }

  .compare {
    flex-wrap: wrap;
    justify-content: center;
  }

  .side-content {
    display: flex;
    flex-direction: column;
    gap: 13px;
    overflow-y: auto;
  }

  .measure {
    display: grid;
    gap: 6px;
  }

  .measure .field-label {
    display: grid;
    grid-template-columns: 1fr 75px 22px;
  }

  .measure .field-input {
    width: 100%;
  }

  @media (width < 670px) {
    .order-body {
      grid-template-columns: 1fr;
      grid-template-rows: minmax(180px, 1.2fr) minmax(100px, 1fr);
      overflow-y: auto;
    }

    .content-section {
      gap: 6px;
      padding: 8px;
    }

    .section-footer .item-text {
      white-space: normal;
    }
  }
}
</style>
