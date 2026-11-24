<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Layer } from '../../../shared/model'
import type { Point } from '../../../shared/panel-geometry'
import { sceneWindow, type SceneCamera } from '../../../shared/scene-camera'
import { assetUrl, execute, error, importAssets, page, state } from '../editor'
import { renderPrintPage } from '../print-page'
const props = defineProps<{ panel: Layer }>()
const dialog = ref<HTMLDialogElement>()
const editing = ref(false)
const assetId = ref('')
const focus = ref<Point>([0.5, 0.5])
const zoom = ref(1)
const origin = ref('')
const message = ref('')
const preview = ref('')
const saving = ref(false)
const sources = computed(
  () =>
    state.value?.project.pages.flatMap((p, i) =>
      p.layers
        .filter((l) => l.kind === 'panel' && l.id !== props.panel.id && l.sceneCamera)
        .map((l) => ({
          id: l.id,
          label: `第 ${i + 1} 页 · ${p.name} · ${l.name}`,
          camera: l.sceneCamera!,
        })),
    ) ?? [],
)
const assets = computed(
  () =>
    state.value?.project.assets.filter(
      (a) =>
        a.kind === 'scene' ||
        a.id === props.panel.sceneCamera?.assetId ||
        sources.value.some((s) => s.camera.assetId === a.id),
    ) ?? [],
)
const asset = computed(() => assets.value.find((a) => a.id === assetId.value))
const camera = computed<SceneCamera>(() => ({
  assetId: assetId.value,
  focus: focus.value,
  zoom: zoom.value,
}))
const view = computed(() => asset.value && sceneWindow(asset.value, props.panel, camera.value))
async function open() {
  const c = props.panel.sceneCamera
  assetId.value = c?.assetId ?? assets.value.find((a) => a.adopted)?.id ?? assets.value[0]?.id ?? ''
  focus.value = c ? [...c.focus] : [0.5, 0.5]
  zoom.value = c?.zoom ?? 1
  origin.value = ''
  message.value = ''
  preview.value = ''
  editing.value = true
  await nextTick()
  dialog.value?.showModal()
}
async function add() {
  const prior = new Set(assets.value.map((a) => a.id))
  await importAssets('scene')
  const added = assets.value.find((a) => !prior.has(a.id))
  if (added) {
    assetId.value = added.id
    reset()
  }
  if (error.value) message.value = error.value
}
function reset() {
  focus.value = [0.5, 0.5]
  zoom.value = 1
  origin.value = ''
}
function reuse() {
  const c = sources.value.find((s) => s.id === origin.value)?.camera
  if (!c) return
  assetId.value = c.assetId
  focus.value = [...c.focus]
  zoom.value = c.zoom
}
function center(event: PointerEvent) {
  if (!asset.value || !(event.buttons & 1)) return
  const el = event.currentTarget as SVGSVGElement
  if (event.type === 'pointerdown') el.setPointerCapture(event.pointerId)
  const pt = new DOMPoint(event.clientX, event.clientY).matrixTransform(
    el.getScreenCTM()!.inverse(),
  )
  focus.value = [
    Math.max(0, Math.min(1, pt.x / asset.value.width)),
    Math.max(0, Math.min(1, pt.y / asset.value.height)),
  ]
}
function nudge(event: KeyboardEvent) {
  const step = event.shiftKey ? 0.05 : 0.005
  const delta: Record<string, Point> = {
    ArrowLeft: [-step, 0],
    ArrowRight: [step, 0],
    ArrowUp: [0, -step],
    ArrowDown: [0, step],
  }
  const d = delta[event.key]
  if (!d) return
  event.preventDefault()
  focus.value = [
    Math.max(0, Math.min(1, focus.value[0] + d[0])),
    Math.max(0, Math.min(1, focus.value[1] + d[1])),
  ]
}
watch([editing, camera, page], (_, __, invalidate) => {
  let current = true
  preview.value = ''
  if (!editing.value || !asset.value || !page.value) return
  const timer = window.setTimeout(async () => {
    const p = page.value
    if (!p) return
    const panel = { ...props.panel, sceneCamera: camera.value }
    try {
      const url = await renderPrintPage(
        { ...p, layers: p.layers.map((l) => (l.id === panel.id ? panel : l)) },
        panel,
      )
      if (current) {
        preview.value = url
        message.value = ''
      }
    } catch (e) {
      if (current) message.value = e instanceof Error ? e.message : String(e)
    }
  }, 120)
  invalidate(() => {
    current = false
    window.clearTimeout(timer)
  })
})
async function apply(remove = false) {
  if (saving.value || (!remove && (!asset.value || !preview.value))) return
  saving.value = true
  try {
    await execute({
      type: 'layer.update',
      id: props.panel.id,
      patch: { sceneCamera: remove ? null : camera.value },
    })
    if (error.value) message.value = error.value
    else dialog.value?.close()
  } finally {
    saving.value = false
  }
}
</script>
<template>
  <button
    class="full-width"
    @click="open"
  >
    场景底图与机位
  </button>
  <dialog
    v-if="editing"
    ref="dialog"
    class="scene-editor"
    aria-label="场景底图与机位"
    @keydown.stop
    @close="editing = false"
  >
    <header>
      <h2>场景底图与机位</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div class="scene-inputs">
      <label
        >场景底图<select
          v-model="assetId"
          @change="reset"
        >
          <option value="">选择素材</option>
          <option
            v-for="a in assets"
            :key="a.id"
            :value="a.id"
          >
            {{ a.name }} · v{{ a.version }}
          </option>
        </select></label
      ><button @click="add">导入场景底图</button>
      <label v-if="sources.length"
        >沿用已设机位<select
          v-model="origin"
          @change="reuse"
        >
          <option value="">选择其他画格</option>
          <option
            v-for="s in sources"
            :key="s.id"
            :value="s.id"
          >
            {{ s.label }}
          </option>
        </select></label
      >
    </div>
    <div
      v-if="asset && view"
      class="scene-grid"
    >
      <figure>
        <figcaption>底图取景</figcaption>
        <svg
          :viewBox="`0 0 ${asset.width} ${asset.height}`"
          aria-label="背景取景中心"
          tabindex="0"
          @pointerdown="center"
          @pointermove="center"
          @keydown="nudge"
        >
          <image
            :href="assetUrl(asset.id)"
            :width="asset.width"
            :height="asset.height"
          />
          <rect
            :x="view.left"
            :y="view.top"
            :width="view.width"
            :height="view.height"
            fill="none"
            stroke="#ed5884"
            stroke-width="2"
            vector-effect="non-scaling-stroke"
          />
        </svg>
      </figure>
      <figure>
        <figcaption>当前画格</figcaption>
        <img
          v-if="preview"
          :src="preview"
          alt="当前画格合成预览"
        />
        <p v-else>正在合成…</p>
      </figure>
    </div>
    <label
      v-if="asset"
      class="zoom"
      >取景倍率 {{ zoom.toFixed(2) }}×<input
        v-model.number="zoom"
        type="range"
        aria-label="场景取景倍率"
        min="1"
        max="12"
        step=".05"
    /></label>
    <p
      v-if="asset"
      class="muted"
    >
      在底图上点击或拖动取景框。方向键微调，Shift 加大步幅。
    </p>
    <p
      v-if="message"
      role="alert"
    >
      {{ message }}
    </p>
    <footer>
      <button
        v-if="panel.sceneCamera"
        :disabled="saving"
        @click="apply(true)"
      >
        移除本格底图</button
      ><button
        :disabled="saving || !preview || !asset"
        @click="apply()"
      >
        应用机位
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.scene-editor {
  width: min(880px, 90vw);
  max-height: 87vh;
  overflow: auto;
  padding: 18px;
  background: #25262b;
  color: #eee;
  border: 1px solid #55515a;
  border-radius: 10px;
}

.scene-editor::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
footer,
.scene-inputs,
.zoom {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

header {
  justify-content: space-between;
}

h2,
figure {
  margin: 0;
}

.scene-inputs {
  margin: 14px 0;
  align-items: end;
}

.scene-inputs label {
  flex: 1;
  min-width: 150px;
}

.scene-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

figcaption {
  margin-bottom: 6px;
}

.scene-grid svg,
.scene-grid img {
  display: block;
  width: 100%;
  height: 230px;
  object-fit: contain;
  background: #37373c;
}

.scene-grid svg {
  touch-action: none;
  cursor: crosshair;
}

.zoom {
  margin: 12px 0;
}

.zoom input {
  flex: 1;
}

footer {
  justify-content: flex-end;
}
</style>
