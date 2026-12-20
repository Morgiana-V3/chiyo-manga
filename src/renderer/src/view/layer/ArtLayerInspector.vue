<template>
  <SurfaceTextDialog
    v-if="layer.kind === 'image' && surfaceId === layer.id && source"
    :key="surfaceId"
    :page="page"
    :layer="layer"
    :source="source"
    @close="surfaceId = ''"
  />
  <StandingFigureDialog
    v-if="standingPanel && stageId === layer.id && source"
    :key="stageId"
    :layer="layer"
    :page="page"
    :panel="standingPanel"
    :source="source"
    @close="stageId = ''"
  />
  <ForegroundCutoutDialog
    v-if="cutout && source && cutout.layerId === layer.id"
    :key="cutout.layerId"
    v-bind="cutout"
    :source="source"
    :can-repair="canDrawRegion(page, layer)"
    @repair="repairInstead"
    @close="cutout = undefined"
  />
  <button
    v-if="layer.kind === 'image' && layer.parentId && composition.pageId === page.id"
    class="view--art-layer-inspector frame-image control-btn"
    :disabled="
      !source || state?.busy || composition.transforming || !isLayerVisible(page.layers, layer)
    "
    aria-keyshortcuts="c"
    title="双击格内画稿或按 C 调整取景"
    @click="compositionService.frameLayer(layer.id)"
  >
    <Crop :size="15" />{{ patchBase ? '连同原稿取景' : '调整取景' }}
    <kbd class="shortcut-key">C</kbd>
  </button>
  <button
    v-if="patchBase"
    class="view--art-layer-inspector control-btn"
    :disabled="state?.busy"
    type="button"
    @click="commandService.execute({ type: 'selection.set', id: patchBase.id })"
  >
    选中原稿
  </button>
  <button
    v-if="
      layer.kind === 'image' &&
      source &&
      !layer.screenPhoto &&
      !layer.patchSourceId &&
      (!source.matte || layer.surfaceText)
    "
    class="view--art-layer-inspector control-btn"
    type="button"
    :disabled="state?.busy || isLayerLocked(page.layers, layer)"
    title="在空白屏幕或纸上透视排字，保留原画"
    @click="surfaceId = layer.id"
  >
    {{ layer.surfaceText ? '编辑画内嵌字…' : '画内嵌字…' }}
  </button>
  <RegionInspector
    v-if="layer.kind === 'image' && source && composition.pageId === page.id"
    :page="page"
    :layer="layer"
  />
  <label
    v-if="layer.kind === 'image' && !layer.imageMask"
    class="view--art-layer-inspector field-label"
  >
    <input
      class="field-input"
      type="checkbox"
      :checked="layer.grayscale"
      @change="patch({ grayscale: !layer.grayscale })"
    />灰度显示</label
  >
  <div
    v-if="layer.kind === 'panel'"
    class="view--art-layer-inspector art-options"
  >
    <div
      class="panel-status"
      role="group"
      aria-label="按格定稿"
    >
      <button
        v-for="(name, k) in reviewParts"
        :key="k"
        class="control-btn"
        :aria-pressed="!!layer.panelStatus?.[k]"
        :class="{ 'is-pending': pending.includes(k) }"
        :aria-label="pending.includes(k) ? '重新确认' + name : name + '定稿'"
        :title="pending.includes(k) ? '已修改，核对后重新确认' + name : name + '定稿'"
        @click="patch({ panelStatus: nextPanelStatus(layer, k) })"
      >
        <RotateCcw
          v-if="pending.includes(k)"
          :size="12"
        />
        <Check
          v-else-if="layer.panelStatus?.[k]"
          :size="13"
        />
        {{ name }}
      </button>
    </div>
    <p
      v-if="pending.length"
      class="review-hint desc-text"
      role="status"
    >
      {{ pending.map((k) => reviewParts[k]).join('、') }}有改动，核对后点击对应项重新确认。
    </p>
    <button
      v-for="(label, side) in { top: '上', bottom: '下', left: '左', right: '右' }"
      :key="side"
      class="control-btn"
      :aria-pressed="layer.bleedRestore?.[side] !== undefined"
      @click="bleed(side)"
    >
      {{ label }}出血</button
    ><button
      class="control-btn"
      :aria-pressed="layer.strokeWidth === 0"
      @click="toggleBorder"
    >
      无框情绪格</button
    ><button
      class="control-btn"
      @click="inset"
    >
      添加同刻插格
    </button>
  </div>
  <div
    v-if="(layer.kind === 'image' && layer.parentId) || layer.kind === 'balloon'"
    class="view--art-layer-inspector art-options"
  >
    <button
      v-if="!layer.breakoutMask"
      class="control-btn"
      @click="breakout"
    >
      {{ breakoutLabel }}</button
    ><button
      v-if="layer.kind === 'image' && !layer.breakoutMask && canCutout"
      class="control-btn"
      :disabled="state?.busy"
      @click="foreground()"
    >
      自动去白底…
    </button>
    <button
      v-if="standingPanel"
      class="control-btn"
      :disabled="
        state?.busy ||
        isLayerLocked(page.layers, layer) ||
        isLayerLocked(page.layers, standingPanel) ||
        !isLayerVisible(page.layers, layer)
      "
      @click="stageId = layer.id"
    >
      人物站位…
    </button>
  </div>
  <template v-if="layer.kind === 'image' && layer.parentId">
    <button
      class="view--art-layer-inspector control-btn"
      :aria-pressed="composition.tool === 'breakout'"
      @click="editMask()"
    >
      {{
        composition.tool === 'breakout' && !composition.pickingBreakoutTargets
          ? '完成圈选'
          : '局部出格'
      }}
    </button>
    <small
      v-if="composition.tool === 'breakout' && !composition.pickingBreakoutTargets"
      class="view--art-layer-inspector tip-text"
      >逐点圈选，点击起点或双击闭合。可继续圈选下一块。</small
    >
    <template v-if="layer.breakoutMask">
      <div class="view--art-layer-inspector art-options">
        <button
          class="control-btn"
          @click="removePolygon()"
        >
          撤销上一块</button
        ><button
          class="control-btn"
          @click="removePolygon({ isAll: true })"
        >
          清空</button
        ><button
          v-if="canCutout"
          class="control-btn"
          :disabled="state?.busy"
          @click="foreground({ isPartial: true })"
        >
          {{ layer.breakoutMask.matteAssetId ? '重新去白底…' : '自动去白底…' }}
        </button>
      </div>
      <details class="view--art-layer-inspector disclosure">
        <summary class="disclosure-title">压在相邻格框之上</summary>
        <button
          class="control-btn"
          @click="editMask({ isTargetPickerOpen: true })"
        >
          {{
            composition.tool === 'breakout' && composition.pickingBreakoutTargets
              ? '完成点选'
              : '在画布点选格框'
          }}
        </button>
        <label
          v-for="p in page.layers.filter((p) => p.kind === 'panel' && p.id !== layer.parentId)"
          :key="p.id"
          class="field-label"
          ><input
            class="field-input"
            type="checkbox"
            :disabled="
              (layer.breakoutMask.abovePanelIds?.length ?? 0) >= 16 &&
              !layer.breakoutMask.abovePanelIds?.includes(p.id)
            "
            :checked="layer.breakoutMask.abovePanelIds?.includes(p.id)"
            @change="toggleTarget(p.id)"
          />{{ p.name }}</label
        >
      </details>
      <details class="view--art-layer-inspector disclosure">
        <summary class="disclosure-title">放行边</summary>
        <div
          v-for="p in page.layers.filter((p) => p.id === layer.parentId)"
          :key="p.id"
          class="art-options"
        >
          <button
            v-for="(_, i) in panelVertices(p)"
            :key="i"
            class="control-btn"
            :aria-pressed="!layer.breakoutMask.edges || layer.breakoutMask.edges.includes(i)"
            @click="toggleEdge(i, p)"
          >
            边 {{ i + 1 }}
          </button>
        </div>
      </details>
    </template>
  </template>
  <template v-if="layer.kind === 'text'">
    <LetteringInk
      v-if="!layer.soundCurve"
      :layer="layer"
      @patch="patch"
    />
    <SoundInspector
      v-else
      :layer="layer"
      :page-id="page.id"
      :curve="layer.soundCurve"
      @patch="patch"
    />
    <button
      class="view--art-layer-inspector control-btn"
      @click="toggleSound"
    >
      {{ layer.soundCurve ? '转为普通文字' : '转为拟声字' }}
    </button>
  </template>
  <template v-if="layer.kind === 'effect'">
    <label class="view--art-layer-inspector field-label"
      >效果层<Dropdown
        :model-value="layer.effect"
        :options="
          [
            { value: 'tone', label: '网点' },
            { value: 'speed', label: '速度线' },
            { value: 'focus', label: '集中线' },
            { value: 'action', label: '动作线' },
          ] as const
        "
        @update:model-value="patch({ effect: $event })"
    /></label>
    <template v-if="layer.effect === 'tone'"
      ><div class="view--art-layer-inspector art-options">
        <button
          v-for="(v, i) in [16, 10, 6]"
          :key="v"
          class="control-btn"
          @click="patch({ toneSpacing: v, toneRadius: 2, toneDensity: null })"
        >
          {{ ['疏', '中', '密'][i] }}
        </button>
      </div>
      <div class="view--art-layer-inspector field-grid">
        <label class="field-label"
          >点径<input
            class="field-input"
            type="number"
            min=".5"
            max="64"
            step=".25"
            :value="2 * (layer.toneRadius ?? 2)"
            @change="patch({ toneRadius: number($event) / 2, toneDensity: null })" /></label
        ><label class="field-label"
          >间距<input
            class="field-input"
            type="number"
            min="2"
            max="80"
            :value="layer.toneSpacing ?? 10"
            @change="patch({ toneSpacing: number($event) })"
        /></label>
        <label class="field-label"
          >角度 · °<input
            class="field-input"
            type="number"
            min="-180"
            max="180"
            :value="layer.toneAngle ?? 0"
            @change="patch({ toneAngle: number($event) })"
        /></label>
        <label class="field-label"
          >密度 · %<input
            class="field-input"
            type="number"
            min="0"
            max="78"
            :value="
              Math.round(
                100 *
                  (layer.toneDensity ??
                    Math.min(
                      0.78,
                      Math.PI * ((layer.toneRadius ?? 2) / (layer.toneSpacing ?? 10)) ** 2,
                    )),
              )
            "
            @change="patch({ toneDensity: number($event) / 100 })"
        /></label>
      </div>
      <div class="view--art-layer-inspector art-options">
        <button
          class="control-btn"
          :aria-pressed="composition.tool === 'tone-mask'"
          @click="editToneMask"
        >
          圈选网点范围
        </button>
        <button
          v-if="layer.toneMask"
          class="control-btn"
          @click="patch({ toneMask: { ...layer.toneMask, inverted: !layer.toneMask.inverted } })"
        >
          反选范围
        </button>
        <button
          v-if="layer.toneMask"
          class="control-btn"
          @click="patch({ toneMask: null })"
        >
          清除蒙版
        </button>
      </div>
      <small
        v-if="composition.tool === 'tone-mask'"
        class="view--art-layer-inspector tip-text"
        >在网点层上按住并拖动，圈出保留范围。</small
      >
    </template>
    <div
      v-if="layer.effect === 'focus'"
      class="view--art-layer-inspector field-grid"
    >
      <label class="field-label"
        >中心留白<input
          class="field-input"
          type="range"
          min="0"
          max=".49"
          step=".01"
          :value="layer.focusRadius ?? 0.22"
          @change="patch({ focusRadius: number($event) })" /></label
      ><label
        v-for="(axis, i) in ['X', 'Y']"
        :key="axis"
        class="field-label"
        >中心 {{ axis
        }}<input
          class="field-input"
          type="range"
          min="0"
          max="1"
          step=".01"
          :value="layer.focusCenter?.[i] ?? 0.5"
          @change="changeFocusCenter(i, $event)"
      /></label>
    </div>
    <Dropdown
      v-if="layer.effect === 'action'"
      aria-label="动作效果"
      :model-value="layer.motion?.mode ?? 'tap'"
      :options="
        [
          { value: 'tap', label: '接触' },
          { value: 'slide', label: '滑动' },
        ] as const
      "
      @update:model-value="changeMotionMode"
    />
  </template>
</template>

<script lang="ts" setup>
/** 编辑画稿图层的图像来源、取景与显示选项，依据锁定状态限制修改。 */
import { computed, inject, ref } from 'vue'
import { Crop, Check, RotateCcw } from 'lucide-vue-next'

import {
  compositionService,
  composition,
  openCompositionEditor,
} from '@/renderer/src/store/composition-context'
import { toggleBreakoutTarget } from '@/shared/artwork/breakout'
import { reviewParts, nextPanelStatus, pendingReview } from '@/shared/review/panel-review'
import { supportsStanding } from '@/shared/asset/standing-figure'
import { isLayerLocked, isLayerVisible, linkedOriginal } from '@/shared/layer/layers'
import { validSoundText } from '@/shared/lettering/sound-lettering'
import { soundEdit, soundType, suggestSound } from '@/shared/lettering/sound-presets'
import { defaultMotion } from '@/shared/layer/motion-lines'
import { makeLayer, type Layer, type Page } from '@/shared/model'
import { panelVertices, layerPaperPoint } from '@/shared/panel/panel-geometry'
import { annotationHitPanel } from '@/shared/review/annotations'
import { editorFeedback, selected, state, commandService } from '@/renderer/src/service/editor'
import { canDrawRegion } from '@/renderer/src/service/artwork'
import { isRegionBusy, isRegionReady, regionService } from '@/renderer/src/hook/artwork'
import { letteringHalo } from '@/shared/lettering/manga-fonts'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import SurfaceTextDialog from '@/renderer/src/view/artwork/SurfaceTextDialog.vue'
import StandingFigureDialog from '@/renderer/src/view/artwork/StandingFigureDialog.vue'
import ForegroundCutoutDialog from '@/renderer/src/view/artwork/ForegroundCutoutDialog.vue'
import RegionInspector from '@/renderer/src/view/artwork/RegionInspector.vue'
import SoundInspector from '@/renderer/src/view/lettering/SoundInspector.vue'
import LetteringInk from '@/renderer/src/view/lettering/LetteringInk.vue'

const props = defineProps<{ layer: Layer; page: Page; itemId?: string }>()
const pending = computed(() => pendingReview(props.layer))
const patchBase = computed(() => linkedOriginal(props.page.layers, props.layer))
const patch = (patch: Partial<Layer>) => {
  void commandService.execute({
    type: 'layer.update',
    id: props.layer.id,
    pageId: props.page.id,
    patch,
  })
}
const number = (e: Event) => {
  return (e.target as HTMLInputElement).valueAsNumber
}
const toggleSound = () => {
  if (props.layer.soundCurve) {
    patch({ soundCurve: null })
    return
  }
  if (!validSoundText(props.layer.text)) {
    editorFeedback.notify('拟声字需要 1 至 96 个单行字符')
    return
  }
  const style = soundType(suggestSound(props.layer.text))
  patch(
    soundEdit(props.layer, {
      ...style,
      soundCurve: {
        ...style.soundCurve,
        border: letteringHalo(props.layer.stroke) ?? '#ffffff',
      },
    }),
  )
}
const bleed = (side: 'left' | 'right' | 'top' | 'bottom') => {
  const l = props.layer
  const isHorizontal = side === 'left' || side === 'right'
  const isStart = side === 'left' || side === 'top'
  const axis = isHorizontal ? 'x' : 'y'
  const dim = isHorizontal ? 'width' : 'height'
  const restore = { ...l.bleedRestore }
  const polygon = panelVertices(l).map(([x, y]) => layerPaperPoint(l, [x * l.width, y * l.height]))
  const xs = polygon.map((p) => p[0])
  const ys = polygon.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const width = Math.max(...xs) - x
  const height = Math.max(...ys) - y
  const min = isHorizontal ? x : y
  const extent = isHorizontal ? width : height
  const edge = isStart ? min : min + extent
  const opposite = isStart ? min + extent : min
  const next = restore[side] ?? (isStart ? 0 : props.page[dim])
  if (Math.abs(next - opposite) < 8) {
    editorFeedback.notify('格框最短边须保留 8 px')
    return
  }
  if (restore[side] === undefined) {
    restore[side] = edge
  } else {
    delete restore[side]
  }
  const isRectangle = l.shape === 'rectangle' && !l.rotation
  patch({
    x,
    y,
    width,
    height,
    [axis]: isStart ? next : opposite,
    [dim]: Math.abs(opposite - next),
    rotation: 0,
    ...(isRectangle
      ? {}
      : {
          shape: 'polygon',
          vertices: polygon.map(
            ([px, py]) => [(px - x) / width, (py - y) / height] as [number, number],
          ),
        }),
    bleedRestore: restore,
  })
}
const inset = () => {
  const l = props.layer
  void commandService.execute({
    type: 'layer.add',
    pageId: props.page.id,
    layer: makeLayer('panel', {
      name: '同刻插格',
      x: l.x + l.width * 0.62,
      y: l.y + l.height * 0.04,
      width: Math.max(8, l.width * 0.34),
      height: Math.max(8, l.height * 0.32),
      strokeWidth: 2,
      fill: '#ffffff',
      folderId: l.folderId,
    }),
  })
}
const breakout = () => {
  const l = props.layer
  const parentId =
    l.parentId ??
    annotationHitPanel({ page: props.page, pageX: l.x + l.width / 2, pageY: l.y + l.height / 2 })
      ?.panel.id
  if (!parentId) {
    editorFeedback.notify('请先将气泡绑定到漫画格')
    return
  }
  patch({
    parentId,
    breakout: !l.breakout,
    ...(l.kind === 'balloon' && !l.breakout ? { fill: '#ffffff' } : {}),
  })
}
const openEditor = inject(openCompositionEditor)
const editMask = async ({ isTargetPickerOpen = false }: { isTargetPickerOpen?: boolean } = {}) => {
  if (
    composition.tool === 'breakout' &&
    composition.pickingBreakoutTargets === isTargetPickerOpen
  ) {
    compositionService.selectTool('select')
    return
  }
  if (props.itemId) {
    await openEditor?.(props.itemId)
  }
  compositionService.pickBreakoutTargets({ isOpen: isTargetPickerOpen })
  compositionService.selectTool('breakout')
}
const editToneMask = async () => {
  if (composition.tool === 'tone-mask') {
    compositionService.selectTool('select')
    return
  }
  if (props.itemId) {
    await openEditor?.(props.itemId)
  }
  if (composition.pageId === props.page.id) {
    compositionService.finishTransform()
    compositionService.selectTool('tone-mask')
  }
}
const removePolygon = ({ isAll = false }: { isAll?: boolean } = {}) => {
  const mask = props.layer.breakoutMask
  if (!mask) return
  patch({
    breakoutMask:
      isAll || mask.polygons.length === 1
        ? null
        : { ...mask, polygons: mask.polygons.slice(0, -1) },
  })
}
const toggleTarget = (id: string) => {
  const mask = props.layer.breakoutMask
  if (!mask) return
  patch({ breakoutMask: toggleBreakoutTarget(props.layer, id) })
}
const toggleEdge = (i: number, panel: Layer) => {
  const mask = props.layer.breakoutMask
  if (!mask) return
  const edges = mask.edges ?? panelVertices(panel).map((_, j) => j)
  patch({
    breakoutMask: {
      ...mask,
      edges: edges.includes(i) ? edges.filter((v) => v !== i) : [...edges, i],
    },
  })
}
const cutout = ref<{ partial: boolean; revision: number; layerId: string; pageId: string }>()
const source = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === props.layer.assetId),
)
const surfaceId = ref('')
const stageId = ref('')
const standingPanel = computed(() => {
  if (!source.value?.matte) return undefined
  const panel = props.page.layers.find((l) => l.id === props.layer.parentId)
  return panel && supportsStanding(props.layer, panel) ? panel : undefined
})
const canCutout = computed(() => !!source.value && !source.value.matte && !props.layer.imageMask)
const repairInstead = async () => {
  const target = cutout.value
  cutout.value = undefined
  if (!target || target.revision !== state.value?.project.revision) return
  if (props.itemId) {
    await openEditor?.(props.itemId)
  }
  if (selected.value?.id !== target.layerId || !isRegionReady.value || isRegionBusy.value) {
    editorFeedback.notify('请打开漫画页，选中原画稿后按 L 圈选修改范围。')
    return
  }
  regionService.startRegion()
}
const foreground = ({ isPartial = false }: { isPartial?: boolean } = {}) => {
  if (canCutout.value && state.value && !state.value.busy) {
    cutout.value = {
      partial: isPartial,
      revision: state.value.project.revision,
      layerId: props.layer.id,
      pageId: props.page.id,
    }
  }
}

const breakoutLabel = computed(() => {
  if (props.layer.breakout) return '裁切回格'
  return props.layer.kind === 'balloon' ? '允许跨格' : '允许出格'
})

const changeFocusCenter = (axis: number, event: Event) => {
  const [x, y] = props.layer.focusCenter ?? [0.5, 0.5]
  const next = number(event)
  patch({ focusCenter: axis === 0 ? [next, y] : [x, next] })
}

const changeMotionMode = (mode: NonNullable<Layer['motion']>['mode']) => {
  patch({ motion: { ...(props.layer.motion ?? defaultMotion()), mode } })
}

const toggleBorder = () => patch({ strokeWidth: props.layer.strokeWidth ? 0 : 3 })
</script>

<style lang="less" scoped>
:where(.view--art-layer-inspector) {
  &.frame-image {
    margin-right: 6px;
  }

  &.art-options,
  .art-options {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin: 5px 0;
  }

  .panel-status {
    display: flex;
    gap: 4px;
    flex-basis: 100%;
  }

  .panel-status .control-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    flex: 1;
    padding: 3px 6px;
    border-radius: 6px;
  }

  &.control-btn[aria-pressed='true'],
  .control-btn[aria-pressed='true'] {
    color: var(--accent);
  }

  .panel-status .control-btn[aria-pressed='true'] {
    color: var(--success-text);
  }

  .review-hint,
  .panel-status :where(.control-btn).is-pending {
    color: #ebc896;
  }

  .review-hint {
    margin: 0 0 4px;
    font-size: 12px;
    line-height: 1.5;
  }
}
</style>
