<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { Layer } from '../../../shared/model'
import { validScreen, type ScreenPoint, type ScreenPhoto } from '../../../shared/screen-photo'
import { validRegion } from '../../../shared/regions'
import { assetUrl, state, execute, error } from '../editor'
import ScreenPicture from './ScreenPicture.vue'
const props = defineProps<{ layer: Layer }>()
const assets = computed(() => state.value?.project.assets ?? [])
const host = computed(() => assets.value.find((a) => a.id === props.layer.assetId))
const dialog = ref<HTMLDialogElement>()
const svg = ref<SVGSVGElement>()
const photo = ref('')
const points = ref<ScreenPoint[]>([])
const active = ref(0)
const zoom = ref(1)
const focus = ref<ScreenPoint>([0.5, 0.5])
const follow = ref(true)
const whole = ref(false)
const guides = ref(true)
const occluding = ref(false)
const outline = ref<ScreenPoint[]>([])
const invalidOutline = computed(
  () => outline.value.length > 0 && (outline.value.length < 3 || !validRegion(outline.value)),
)
const labels = ['左上', '右上', '右下', '左下']
const spec = computed<ScreenPhoto | undefined>(() =>
  photo.value && validScreen(points.value)
    ? {
        assetId: photo.value,
        corners: points.value as ScreenPhoto['corners'],
        follow: follow.value,
        ...(outline.value.length >= 3 && !invalidOutline.value ? { occlusion: outline.value } : {}),
        ...(whole.value ? { fit: 'contain' as const } : {}),
        focus: focus.value,
        zoom: zoom.value,
      }
    : undefined,
)
const choices = computed(() =>
  assets.value
    .filter((a) => a.id !== host.value?.id)
    .slice()
    .reverse(),
)
async function open() {
  const prev = props.layer.screenPhoto
  points.value = prev ? prev.corners.map(([x, y]) => [x, y]) : []
  photo.value = prev?.assetId ?? ''
  occluding.value = false
  outline.value = prev?.occlusion ? prev.occlusion.map(([x, y]) => [x, y]) : []
  active.value = 0
  guides.value = true
  zoom.value = prev?.zoom ?? 1
  focus.value = prev ? [...prev.focus] : [0.5, 0.5]
  follow.value = prev?.follow ?? true
  whole.value = prev?.fit === 'contain'
  await nextTick()
  dialog.value?.showModal()
}
function point(e: MouseEvent) {
  const transform = svg.value?.getScreenCTM()
  if (!transform || !host.value) return
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse())
  const x = p.x / host.value.width
  const y = p.y / host.value.height
  if (x < 0 || x > 1 || y < 0 || y > 1) return
  if (occluding.value) {
    if (outline.value.length < 128) outline.value.push([x, y])
    return
  }
  points.value[active.value] = [x, y]
  active.value = (active.value + 1) % 4
}
async function save() {
  if (!spec.value || invalidOutline.value) return
  await execute({
    type: 'layer.update',
    id: props.layer.id,
    patch: { screenPhoto: JSON.parse(JSON.stringify(spec.value)) },
  })
  if (!error.value) dialog.value?.close()
}
async function remove() {
  await execute({ type: 'layer.update', id: props.layer.id, patch: { screenPhoto: null } })
  if (!error.value) dialog.value?.close()
}
</script>
<template>
  <div
    v-if="host"
    class="screen-tools"
  >
    <button
      :disabled="state?.busy || layer.locked"
      @click="open"
    >
      {{ layer.screenPhoto ? '编辑屏内照片' : '将照片贴入屏幕' }}
    </button>
    <label v-if="!layer.sourceCrop && !layer.imageMask && !layer.sample"
      ><input
        type="checkbox"
        :checked="!!layer.followArtVersion"
        :disabled="state?.busy || layer.locked"
        @change="
          execute({
            type: 'layer.update',
            id: layer.id,
            patch: { followArtVersion: ($event.target as HTMLInputElement).checked },
          })
        "
      />采用新版本时同步此画稿</label
    >
    <dialog
      ref="dialog"
      aria-label="屏内照片"
      class="screen-dialog"
    >
      <header class="section-heading">
        <h2>屏内照片</h2>
        <button @click="dialog?.close()">关闭</button>
      </header>
      <div class="screen-workspace">
        <svg
          ref="svg"
          aria-label="屏幕四角定位"
          :viewBox="`0 0 ${host.width} ${host.height}`"
          @click="point"
        >
          <image
            :href="assetUrl(host.id)"
            :width="host.width"
            :height="host.height"
          />
          <ScreenPicture
            v-if="spec"
            :spec="spec"
            :width="host.width"
            :height="host.height"
          />
          <g
            v-if="guides"
            fill="none"
            stroke="#e05e35"
            pointer-events="none"
          >
            <polygon
              v-if="outline.length"
              :points="
                outline.map(([x, y]) => [x * host!.width, y * host!.height].join(',')).join(' ')
              "
              stroke="#008b85"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
            <polyline
              :points="
                points.map(([x, y]) => [x * host!.width, y * host!.height].join(',')).join(' ')
              "
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
            <circle
              v-for="([x, y], i) in points"
              :key="i"
              :cx="x * host.width"
              :cy="y * host.height"
              :r="host.width * 0.008"
              :fill="i === active ? '#e05e35' : 'white'"
              stroke-width="2"
              vector-effect="non-scaling-stroke"
            />
          </g>
        </svg>
        <div class="screen-options">
          <label
            >屏内素材<select v-model="photo">
              <option value="">选择照片</option>
              <option
                v-for="a in choices"
                :key="a.id"
                :value="a.id"
              >
                {{ a.name }} · v{{ a.version }}
              </option>
            </select></label
          >
          <label
            ><input
              v-model="occluding"
              type="checkbox"
            />圈出屏前遮挡</label
          >
          <template v-if="occluding"
            ><p>沿手指或物件边缘逐点点击，圈内保留原画。</p>
            <div class="button-row">
              <button
                :disabled="!outline.length"
                @click="outline.pop()"
              >
                撤回一点</button
              ><button
                :disabled="!outline.length"
                @click="outline = []"
              >
                清除遮挡
              </button>
            </div></template
          >
          <p v-else>从左上开始，顺时针点击屏幕内沿的四角。</p>
          <div
            v-if="!occluding"
            class="corner-buttons"
          >
            <button
              v-for="(name, i) in labels"
              :key="name"
              :aria-pressed="active === i"
              :disabled="i > points.length"
              @click="active = i"
            >
              {{ name }}
            </button>
          </div>
          <label
            ><input
              v-model="guides"
              type="checkbox"
            />显示定位点</label
          >
          <label
            ><input
              v-model="whole"
              type="checkbox"
            />完整显示图片（白边）</label
          >
          <label
            >照片倍率 {{ zoom
            }}<input
              v-model.number="zoom"
              :disabled="whole"
              type="range"
              min="1"
              max="5"
              step=".05"
          /></label>
          <label
            >照片横向取景<input
              v-model.number="focus[0]"
              :disabled="whole"
              type="range"
              min="0"
              max="1"
              step=".01"
          /></label>
          <label
            >照片纵向取景<input
              v-model.number="focus[1]"
              :disabled="whole"
              type="range"
              min="0"
              max="1"
              step=".01"
          /></label>
          <label
            ><input
              v-model="follow"
              type="checkbox"
            />采用新版本时同步屏内照片</label
          >
          <p v-if="points.length === 4 && !validScreen(points)">
            四角交叉或太过接近，请重设对应位置。
          </p>
          <button
            :disabled="!spec || invalidOutline || state?.busy"
            @click="save"
          >
            应用屏内照片
          </button>
          <button
            v-if="layer.screenPhoto"
            :disabled="state?.busy"
            @click="remove"
          >
            移除屏内照片
          </button>
        </div>
      </div>
    </dialog>
  </div>
</template>
<style scoped>
.screen-tools {
  display: grid;
  gap: 6px;
}

.screen-dialog {
  width: min(960px, 94vw);
  max-height: 92vh;
  padding: 18px;
}

.screen-workspace {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 205px;
  gap: 16px;
  align-items: start;
}

.screen-workspace svg {
  display: block;
  width: 100%;
  max-height: 66vh;
  background: #d4d5d8;
  cursor: crosshair;
}

.screen-options {
  display: grid;
  gap: 8px;
}

.screen-options select,
.screen-options input[type='range'] {
  width: 100%;
}

.corner-buttons {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 3px;
}

.corner-buttons button[aria-pressed='true'] {
  outline: 2px solid #b64d2b;
}
</style>
