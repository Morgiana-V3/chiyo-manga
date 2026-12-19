<script setup lang="ts">
import { computed } from 'vue'
import { Pin, Unlink, Link2, Lock, LockOpen, Box } from 'lucide-vue-next'
import {
  cameraAngle,
  cameraAngles,
  cameraScales,
  cameraSetups,
  shoulderShot,
  toggleFixedLens,
  wrapYaw,
  type CameraScene,
  type CameraSetup,
  type Lens,
} from '../../../shared/camera-stage'
import type { BlockingLink } from '../../../shared/scene-blocking'
import AppSelect from '../components/AppSelect.vue'

const props = defineProps<{ scene: CameraScene; setup: CameraSetup; blocking?: BlockingLink }>()
const emit = defineEmits<{
  change: [lens: Lens]
  setup: [setup: CameraSetup]
  freeze: []
  disconnect: []
}>()
const lens = computed(() => props.scene.lens)
const coordinates = [
  { key: 'x', label: '左右' },
  { key: 'y', label: '高度' },
  { key: 'z', label: '前后' },
] as const
function moveCamera(axis: 'x' | 'y' | 'z', event: Event) {
  const fixed = lens.value.fixed
  if (!fixed) return
  const input = event.target as HTMLInputElement
  const value = input.valueAsNumber
  const next = Number.isFinite(value)
    ? Math.max(axis === 'y' ? 0.01 : -10000, Math.min(10000, value))
    : fixed[axis]
  input.value = String(next)
  change({ fixed: { ...fixed, [axis]: next } })
}
const live = computed(() => props.blocking && 'sourceCardId' in props.blocking)
const cast = computed(() => [
  { value: '', label: '全体人物' },
  ...props.scene.actors.map((actor) => ({
    value: String(actor.slot),
    label: actor.slot + ' · ' + actor.name,
  })),
])
const focus = computed(
  () => cast.value.find((actor) => actor.value === String(lens.value.focus))?.value ?? '',
)
const controls = [
  { key: 'yaw', label: '环绕', min: -180, max: 180, unit: '°' },
  { key: 'pitch', label: '俯仰', min: -60, max: 90, unit: '°' },
  { key: 'roll', label: '倾斜', min: -45, max: 45, unit: '°' },
  { key: 'focalMm', label: '焦距', min: 16, max: 120, unit: ' mm' },
] as const
function change(patch: Partial<Lens>) {
  emit('change', { ...lens.value, ...patch })
}
function compose(patch: Partial<Lens>) {
  change({ zoom: 1, panX: 0, panY: 0, ...patch })
}
function shoulder(reverse: boolean) {
  const next = shoulderShot(props.scene, reverse)
  if (next) emit('change', next)
}
const canCut = computed(() => !!shoulderShot(props.scene, false))
</script>

<template>
  <aside class="camera-controls">
    <section>
      <div class="line">
        <h3>{{ blocking ? '场景来源' : '人物关系' }}</h3>
        <small v-if="!blocking">可从站位图连入</small>
        <button
          v-else
          class="quiet"
          @click="emit('disconnect')"
        >
          <Unlink :size="13" />{{ live ? '断开连线' : '移除固定站位' }}
        </button>
      </div>
      <div
        v-if="blocking"
        class="line source"
      >
        <span
          ><component
            :is="live ? Link2 : Pin"
            :size="14"
          />{{ live ? '跟随站位图' : '已固定站位' }} · {{ lens.backgroundOnly ? '空镜' : scene.actors.length + ' 人' }}</span
        >
        <button
          v-if="live"
          @click="emit('freeze')"
        >
          <Pin :size="13" />固定
        </button>
      </div>
      <div
        v-else
        class="choice"
        role="group"
        aria-label="人物关系"
      >
        <button
          v-for="(name, key) in cameraSetups"
          :key="key"
          :aria-pressed="setup === key"
          @click="emit('setup', key)"
        >
          {{ name }}
        </button>
      </div>
    </section>
    <section>
      <div class="line">
        <h3>机位</h3>
        <button
          class="lock"
          :aria-pressed="!!lens.fixed"
          title="保留当前相机位置和方向，人物走动时不自动重新取景"
          @click="emit('change', toggleFixedLens(scene))"
        >
          <component
            :is="lens.fixed ? Lock : LockOpen"
            :size="13"
          />{{ lens.fixed ? '已锁定机位' : '锁定机位' }}
        </button>
      </div>
      <div
        v-if="lens.fixed"
        class="camera-coordinates"
      >
        <label
          v-for="axis in coordinates"
          :key="axis.key"
          >{{ axis.label }} (m)
          <input
            type="number"
            :aria-label="'相机' + axis.label"
            :value="Number(lens.fixed[axis.key].toFixed(3))"
            :min="axis.key === 'y' ? 0.01 : -10000"
            max="10000"
            step="0.1"
            @change="moveCamera(axis.key, $event)"
          />
        </label>
      </div>
      <div
        v-if="scene.stage || lens.backgroundOnly"
        class="line"
      >
        <span class="stage-name"><Box :size="13" />场景灰模</span>
        <button
          class="lock"
          :aria-pressed="!!lens.backgroundOnly"
          @click="change({ backgroundOnly: !lens.backgroundOnly || undefined })"
        >
          空镜
        </button>
      </div>
    </section>
    <section>
      <div class="line">
        <h3>拍摄角度</h3>
        <button
          class="quiet"
          :title="lens.fixed ? '相机留在原地，转身 180°' : '绕到对侧，人物左右关系会改变'"
          @click="change({ yaw: wrapYaw(lens.yaw + 180) })"
        >
          {{ lens.fixed ? '原地转身' : '转到对侧' }}
        </button>
      </div>
      <div
        class="choice"
        role="group"
        aria-label="拍摄角度"
      >
        <button
          v-for="angle in cameraAngles"
          :key="angle.label"
          :aria-pressed="cameraAngle(lens.pitch) === angle.label"
          @click="change({ pitch: angle.pitch })"
        >
          {{ angle.label }}
        </button>
      </div>
      <template v-if="!lens.fixed && !lens.backgroundOnly">
        <div class="line">
          <h3>取景主体</h3>
          <div class="focus-select">
            <AppSelect
              :model-value="focus"
              :options="cast"
              aria-label="取景主体"
              @update:model-value="compose({ focus: Number($event) || undefined })"
            />
          </div>
        </div>
        <div
          class="choice"
          role="group"
          aria-label="取景范围"
        >
          <button
            v-for="(label, scale) in cameraScales"
            :key="scale"
            :aria-pressed="lens.scale === scale"
            @click="compose({ scale })"
          >
            {{ label }}
          </button>
        </div>
        <div
          v-if="canCut"
          class="line cuts"
        >
          <button @click="shoulder(false)">过肩看 {{ scene.actors[1].slot }} 号</button>
          <button @click="shoulder(true)">反打看 {{ scene.actors[0].slot }} 号</button>
        </div>
      </template>
    </section>
    <section>
      <label
        v-for="control in controls"
        :key="control.key"
        class="control"
      >
        <span>{{ lens.fixed && control.key === 'yaw' ? '转向' : control.label }}</span>
        <input
          type="range"
          :aria-label="lens.fixed && control.key === 'yaw' ? '转向' : control.label"
          :min="control.min"
          :max="control.max"
          :value="lens[control.key]"
          @input="change({ [control.key]: ($event.target as HTMLInputElement).valueAsNumber })"
        />
        <output>{{ Math.round(lens[control.key]) }}{{ control.unit }}</output>
      </label>
    </section>
  </aside>
</template>

<style scoped lang="less">
.camera-controls {
  display: flex;
  flex-direction: column;
  min-width: 0;
  padding: 0 18px;
  overflow: auto;
  border-left: 1px solid var(--line);
}

section {
  display: grid;
  gap: 11px;
  padding: 16px 0;
}

section + section {
  border-top: 1px solid var(--line);
}

h3 {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}

.line,
.source span,
button {
  display: flex;
  align-items: center;
  gap: 6px;
}

.line {
  justify-content: space-between;
  min-width: 0;
}

.focus-select {
  min-width: 0;
  width: 165px;
}

button {
  justify-content: center;
  min-height: 28px;
  padding: 3px 8px;
  font-size: 12px;
}

small,
.quiet,
output {
  color: var(--text-muted);
}

.quiet {
  min-height: 21px;
  padding: 0;
  border: none;
  background: transparent;
}

.quiet:hover {
  color: var(--text);
}

.source {
  min-height: 28px;
  color: var(--success-text);
}

.choice {
  display: flex;
  padding: 3px;
  gap: 3px;
  background: #1a1b20;
  border-radius: 8px;
}

.choice button,
.cuts button {
  flex: 1;
}

.choice button {
  color: var(--text-muted);
  background: transparent;
  border: 0;
  border-radius: 5px;
}

.choice button:hover {
  color: var(--text);
}

.choice button[aria-pressed='true'] {
  background: #40424c;
  color: var(--text);
}

.lock[aria-pressed='true'] {
  color: var(--accent);
  background: color-mix(in srgb, var(--accent) 10%, transparent);
  border-color: color-mix(in srgb, var(--accent) 30%, transparent);
}

.stage-name {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--text-muted);
}

.camera-coordinates {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 7px;
}

.camera-coordinates label {
  margin: 0;
  gap: 3px;
  color: var(--text-muted);
  font-size: 12px;
}

.camera-coordinates input {
  height: 28px;
  padding: 3px 6px;
  width: 100%;
  min-width: 0;
  font-variant-numeric: tabular-nums;
}

.control {
  display: grid;
  margin: 0;
  grid-template-columns: 34px minmax(0, 1fr) 54px;
  align-items: center;
  gap: 8px;
  min-height: 25px;
  font-size: 12px;
}

input[type='range'] {
  min-width: 0;
  height: 20px;
  padding: 0;
  margin: 0;
  width: 100%;
  accent-color: var(--accent);
  cursor: ew-resize;
}

output {
  text-align: right;
  font-variant-numeric: tabular-nums;
}
</style>
