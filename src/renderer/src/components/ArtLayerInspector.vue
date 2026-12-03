<script setup lang="ts">
import { toggleBreakoutTarget } from '../../../shared/breakout'
import { computed, inject, ref } from 'vue'
import { validToneArea } from '../../../shared/regions'
import ForegroundCutoutDialog from './ForegroundCutoutDialog.vue'
import { composition, openCompositionEditor } from '../board/composition-context'
import { defaultSoundCurve, type SoundCurve, validSoundText } from '../../../shared/sound-lettering'
import { defaultMotion } from '../../../shared/motion-lines'
import { makeLayer, type Layer, type Page } from '../../../shared/model'
import { panelVertices, layerPaperPoint } from '../../../shared/panel-geometry'
import { annotationHitPanel } from '../../../shared/annotations'
import {
  execute,
  notice,
  state,
  previewLayer,
  clearLayerPreview,
  commitLayerPreview,
} from '../editor'
import AppSelect from './AppSelect.vue'
const props = defineProps<{ layer: Layer; page: Page; itemId?: string }>()
function patch(patch: Partial<Layer>) {
  void execute({ type: 'layer.update', id: props.layer.id, pageId: props.page.id, patch })
}
function curve(p: Partial<SoundCurve>) {
  patch({ soundCurve: { ...defaultSoundCurve(), ...props.layer.soundCurve, ...p } })
}
function number(e: Event) {
  return (e.target as HTMLInputElement).valueAsNumber
}
function toggleSound() {
  if (props.layer.soundCurve) {
    patch({ soundCurve: null })
    return
  }
  if (!validSoundText(props.layer.text)) {
    notice.value = '拟声字需要 1 至 96 个单行字符'
    return
  }
  curve({})
}
function bleed(side: 'left' | 'right' | 'top' | 'bottom') {
  const l = props.layer
  const horizontal = side === 'left' || side === 'right'
  const start = side === 'left' || side === 'top'
  const axis = horizontal ? 'x' : 'y'
  const dim = horizontal ? 'width' : 'height'
  const restore = { ...l.bleedRestore }
  const polygon = panelVertices(l).map(([x, y]) => layerPaperPoint(l, [x * l.width, y * l.height]))
  const xs = polygon.map((p) => p[0])
  const ys = polygon.map((p) => p[1])
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  const width = Math.max(...xs) - x
  const height = Math.max(...ys) - y
  const min = horizontal ? x : y
  const extent = horizontal ? width : height
  const edge = start ? min : min + extent
  const opposite = start ? min + extent : min
  const next = restore[side] ?? (start ? 0 : props.page[dim])
  if (Math.abs(next - opposite) < 8) {
    notice.value = '格框最短边须保留 8 px'
    return
  }
  if (restore[side] === undefined) restore[side] = edge
  else delete restore[side]
  const rect = l.shape === 'rectangle' && !l.rotation
  patch({
    x,
    y,
    width,
    height,
    [axis]: start ? next : opposite,
    [dim]: Math.abs(opposite - next),
    rotation: 0,
    ...(rect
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
function inset() {
  const l = props.layer
  void execute({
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
function breakout() {
  const l = props.layer
  const parentId =
    l.parentId ?? annotationHitPanel(props.page, l.x + l.width / 2, l.y + l.height / 2)?.panel.id
  if (!parentId) {
    notice.value = '请先将气泡绑定到漫画格'
    return
  }
  patch({
    parentId,
    breakout: !l.breakout,
    ...(l.kind === 'balloon' && !l.breakout ? { fill: '#ffffff' } : {}),
  })
}
const openEditor = inject(openCompositionEditor)
async function editMask(pickTargets = false) {
  if (composition.tool === 'breakout' && composition.pickingBreakoutTargets === pickTargets) {
    composition.tool = 'select'
    return
  }
  if (props.itemId) await openEditor?.(props.itemId)
  composition.pickingBreakoutTargets = pickTargets
  composition.tool = 'breakout'
}
async function editToneMask() {
  if (composition.tool === 'tone-mask') {
    composition.tool = 'select'
    return
  }
  if (props.itemId) {
    await openEditor?.(props.itemId)
  }
  if (composition.pageId === props.page.id) {
    composition.transforming = false
    composition.templatePreview = undefined
    composition.tool = 'tone-mask'
  }
}
function removePolygon(all = false) {
  const mask = props.layer.breakoutMask
  if (!mask) return
  patch({
    breakoutMask:
      all || mask.polygons.length === 1 ? null : { ...mask, polygons: mask.polygons.slice(0, -1) },
  })
}
function toggleTarget(id: string) {
  const mask = props.layer.breakoutMask
  if (!mask) return
  patch({ breakoutMask: toggleBreakoutTarget(props.layer, id) })
}
function toggleEdge(i: number, panel: Layer) {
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
function foreground(partial = false) {
  if (source.value && state.value) {
    cutout.value = {
      partial,
      revision: state.value.project.revision,
      layerId: props.layer.id,
      pageId: props.page.id,
    }
  }
}
const tonePoints = computed(() => {
  if (props.layer.detailTone) {
    return props.layer.detailTone.points
  }
  const mask = props.layer.imageMask
  if (
    props.layer.sourceCrop &&
    mask &&
    !mask.inverted &&
    mask.points.length <= 64 &&
    validToneArea(mask.points)
  ) {
    return mask.points
  }
  return undefined
})
const inkFields = [
  { key: 'inkBlackPoint', label: '黑场', min: 0, max: 220, step: 1 },
  { key: 'inkDensity', label: '墨量', min: 0, max: 1, step: 0.01 },
  { key: 'detailTone', label: '局部明暗', min: -100, max: 100, step: 1 },
] as const
type InkField = (typeof inkFields)[number]['key']
function inkValue(field: InkField) {
  return (field === 'detailTone' ? props.layer.detailTone?.amount : props.layer[field]) ?? 0
}
function adjustInk(field: InkField, event: Event, commit = false) {
  const value = number(event)
  const update: Partial<Layer> =
    field === 'detailTone'
      ? { detailTone: { points: tonePoints.value!, amount: value } }
      : { [field]: value }
  if (commit) {
    void commitLayerPreview(props.page.id, props.layer.id, update)
  } else {
    previewLayer(props.layer.id, update)
  }
}
const soundFields = [
  { id: 'outline', label: '描边宽', min: 0, max: 16, step: 0.5 },
  { id: 'endSize', label: '末端缩放', min: 0.25, max: 2.5, step: 0.05 },
  { id: 'endOpacity', label: '末端不透明度', min: 0.1, max: 1, step: 0.05 },
] as const
</script>
<template>
  <ForegroundCutoutDialog
    v-if="cutout && source && cutout.layerId === layer.id"
    :key="cutout.layerId"
    v-bind="cutout"
    :source="source"
    @close="cutout = undefined"
  />
  <details v-if="layer.kind === 'image'">
    <summary>黑白与墨色精修</summary>
    <label
      ><input
        type="checkbox"
        :checked="layer.grayscale"
        @change="patch({ grayscale: !layer.grayscale })"
      />去色</label
    >
    <label
      v-for="field in inkFields.filter((field) => field.key !== 'detailTone' || tonePoints)"
      :key="field.key"
      >{{ field.label }} · {{ inkValue(field.key) }}
      <input
        type="range"
        :min="field.min"
        :max="field.max"
        :step="field.step"
        :value="inkValue(field.key)"
        :disabled="field.key === 'inkBlackPoint' && !layer.grayscale"
        @input="adjustInk(field.key, $event)"
        @change="adjustInk(field.key, $event, true)"
        @pointercancel="clearLayerPreview"
        @blur="clearLayerPreview"
    /></label>
  </details>
  <div
    v-if="layer.kind === 'panel'"
    class="art-options"
  >
    <div
      class="panel-status"
      role="group"
      aria-label="按格定稿"
    >
      <button
        v-for="(name, k) in { layout: '分镜', art: '画稿', lettering: '嵌字' }"
        :key="k"
        :aria-pressed="!!layer.panelStatus?.[k]"
        @click="patch({ panelStatus: { ...layer.panelStatus, [k]: !layer.panelStatus?.[k] } })"
      >
        {{ name }}{{ layer.panelStatus?.[k] ? '✓' : '' }}
      </button>
    </div>
    <button
      v-for="(label, side) in { top: '上', bottom: '下', left: '左', right: '右' }"
      :key="side"
      :aria-pressed="layer.bleedRestore?.[side] !== undefined"
      @click="bleed(side)"
    >
      {{ label }}出血</button
    ><button
      :aria-pressed="layer.strokeWidth === 0"
      @click="patch({ strokeWidth: layer.strokeWidth ? 0 : 3 })"
    >
      无框情绪格</button
    ><button @click="inset">添加同刻插格</button>
  </div>
  <div
    v-if="(layer.kind === 'image' && layer.parentId) || layer.kind === 'balloon'"
    class="art-options"
  >
    <button
      v-if="!layer.breakoutMask"
      @click="breakout"
    >
      {{ layer.breakout ? '裁切回格' : layer.kind === 'balloon' ? '允许跨格' : '允许出格' }}</button
    ><button
      v-if="layer.kind === 'image' && !layer.breakoutMask"
      @click="foreground()"
    >
      前景抠图…
    </button>
  </div>
  <template v-if="layer.kind === 'image' && layer.parentId">
    <button
      :aria-pressed="composition.tool === 'breakout'"
      @click="editMask()"
    >
      {{
        composition.tool === 'breakout' && !composition.pickingBreakoutTargets
          ? '完成圈选'
          : '局部出格'
      }}
    </button>
    <small v-if="composition.tool === 'breakout' && !composition.pickingBreakoutTargets"
      >逐点圈选，点击起点或双击闭合。可继续圈选下一块。</small
    >
    <template v-if="layer.breakoutMask">
      <div class="art-options">
        <button @click="removePolygon()">撤销上一块</button
        ><button @click="removePolygon(true)">清空</button
        ><button @click="foreground(true)">
          {{ layer.breakoutMask.matteAssetId ? '重新提取透明前景' : '提取透明前景' }}
        </button>
      </div>
      <details>
        <summary>压在相邻格框之上</summary>
        <button @click="editMask(true)">
          {{
            composition.tool === 'breakout' && composition.pickingBreakoutTargets
              ? '完成点选'
              : '在画布点选格框'
          }}
        </button>
        <label
          v-for="p in page.layers.filter((p) => p.kind === 'panel' && p.id !== layer.parentId)"
          :key="p.id"
          ><input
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
      <details>
        <summary>放行边</summary>
        <div
          v-for="p in page.layers.filter((p) => p.id === layer.parentId)"
          :key="p.id"
          class="art-options"
        >
          <button
            v-for="(_, i) in panelVertices(p)"
            :key="i"
            :aria-pressed="!layer.breakoutMask.edges || layer.breakoutMask.edges.includes(i)"
            @click="toggleEdge(i, p)"
          >
            边 {{ i + 1 }}
          </button>
        </div>
      </details>
    </template>
  </template>
  <template v-if="layer.kind === 'text'"
    ><button @click="toggleSound">
      {{ layer.soundCurve ? '转为普通文字' : '转为弧线拟声字' }}
    </button>
    <div
      v-if="layer.soundCurve"
      class="field-grid"
    >
      <label
        >字体<AppSelect
          :model-value="layer.soundCurve.face"
          :options="
            [
              { value: 'hei', label: '黑体' },
              { value: 'song', label: '宋体' },
            ] as const
          "
          @update:model-value="curve({ face: $event })"
      /></label>
      <label
        v-for="f in soundFields"
        :key="f.id"
        >{{ f.label
        }}<input
          type="number"
          :value="layer.soundCurve[f.id]"
          :min="f.min"
          :max="f.max"
          :step="f.step"
          @change="curve({ [f.id]: number($event) })"
      /></label>
      <label
        >描边色<input
          type="color"
          :value="layer.soundCurve.border"
          @change="curve({ border: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        ><input
          type="checkbox"
          :checked="layer.soundCurve.tangent"
          @change="curve({ tangent: !layer.soundCurve.tangent })"
        />沿切线旋转</label
      >
    </div></template
  >
  <template v-if="layer.kind === 'effect'">
    <label
      >效果层<AppSelect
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
      ><div class="art-options">
        <button
          v-for="(v, i) in [16, 10, 6]"
          :key="v"
          @click="patch({ toneSpacing: v, toneRadius: 2, toneDensity: null })"
        >
          {{ ['疏', '中', '密'][i] }}
        </button>
      </div>
      <div class="field-grid">
        <label
          >点径<input
            type="number"
            min=".5"
            max="64"
            step=".25"
            :value="2 * (layer.toneRadius ?? 2)"
            @change="patch({ toneRadius: number($event) / 2, toneDensity: null })" /></label
        ><label
          >间距<input
            type="number"
            min="2"
            max="80"
            :value="layer.toneSpacing ?? 10"
            @change="patch({ toneSpacing: number($event) })"
        /></label>
        <label
          >角度 · °<input
            type="number"
            min="-180"
            max="180"
            :value="layer.toneAngle ?? 0"
            @change="patch({ toneAngle: number($event) })"
        /></label>
        <label
          >密度 · %<input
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
      <div class="art-options">
        <button
          :aria-pressed="composition.tool === 'tone-mask'"
          @click="editToneMask"
        >
          圈选网点范围
        </button>
        <button
          v-if="layer.toneMask"
          @click="patch({ toneMask: { ...layer.toneMask, inverted: !layer.toneMask.inverted } })"
        >
          反选范围
        </button>
        <button
          v-if="layer.toneMask"
          @click="patch({ toneMask: null })"
        >
          清除蒙版
        </button>
      </div>
      <small v-if="composition.tool === 'tone-mask'">在网点层上按住并拖动，圈出保留范围。</small>
    </template>
    <div
      v-if="layer.effect === 'focus'"
      class="field-grid"
    >
      <label
        >中心留白<input
          type="range"
          min="0"
          max=".49"
          step=".01"
          :value="layer.focusRadius ?? 0.22"
          @change="patch({ focusRadius: number($event) })" /></label
      ><label
        v-for="(axis, i) in ['X', 'Y']"
        :key="axis"
        >中心 {{ axis
        }}<input
          type="range"
          min="0"
          max="1"
          step=".01"
          :value="layer.focusCenter?.[i] ?? 0.5"
          @change="
            patch({
              focusCenter: i
                ? [layer.focusCenter?.[0] ?? 0.5, number($event)]
                : [number($event), layer.focusCenter?.[1] ?? 0.5],
            })
          "
      /></label>
    </div>
    <AppSelect
      v-if="layer.effect === 'action'"
      :model-value="layer.motion?.mode ?? 'tap'"
      :options="
        [
          { value: 'tap', label: '接触' },
          { value: 'slide', label: '滑动' },
        ] as const
      "
      @update:model-value="
        patch({ motion: { ...(layer.motion ?? defaultMotion()), mode: $event } })
      "
    />
  </template>
</template>
<style scoped lang="less">
.art-options {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 5px 0;
}

.panel-status {
  display: flex;
  flex-basis: 100%;
  gap: 4px;
}

.panel-status button {
  border-radius: 12px;
  padding: 2px 9px;
}

button[aria-pressed='true'] {
  color: var(--accent);
}
</style>
