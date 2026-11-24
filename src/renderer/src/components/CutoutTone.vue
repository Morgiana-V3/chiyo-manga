<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { Layer, Page, Asset } from '../../../shared/model'
import { imageViewport, validToneArea } from '../../../shared/regions'
import type { Point } from '../../../shared/panel-geometry'
import { assetUrl, execute, error, page, state } from '../editor'
import { renderPrintPage } from '../print-page'

const props = defineProps<{ layer: Layer; asset: Asset }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const points = ref<Point[]>(props.layer.detailTone?.points.map((p) => [...p]) ?? [])
const amount = ref(props.layer.detailTone?.amount ?? 65)
const view = computed(() => imageViewport(props.layer, props.asset))
const sourceBox = computed(() => {
  const v = view.value
  const pad = Math.max(1, Math.max(v.width, v.height) * 0.04)
  return [v.x - pad, v.y - pad, v.width + 2 * pad, v.height + 2 * pad].join(' ')
})
const valid = computed(() => validToneArea(points.value))
const before = ref('')
const after = ref('')
const span = ref(0)
const message = ref('')
const saving = ref(false)
function polygon(p: Point[]) {
  return p.map(([x, y]) => [x * props.asset.width, y * props.asset.height].join(',')).join(' ')
}
function pick(event: PointerEvent) {
  if (event.button !== 0 || points.value.length >= 64) return
  const pos = new DOMPoint(event.clientX, event.clientY).matrixTransform(
    (event.currentTarget as SVGSVGElement).getScreenCTM()!.inverse(),
  )
  const v = view.value
  if (pos.x < v.x || pos.y < v.y || pos.x > v.x + v.width || pos.y > v.y + v.height) return
  points.value = [...points.value, [pos.x / props.asset.width, pos.y / props.asset.height]]
}
function previewBox() {
  const l = props.layer
  const v = view.value
  const a = props.asset
  const scale = Math.max(l.width / v.width, l.height / v.height)
  const angle = (l.rotation * Math.PI) / 180
  const coords =
    points.value.length >= 3
      ? points.value
      : [
          [v.x / a.width, v.y / a.height],
          [(v.x + v.width) / a.width, (v.y + v.height) / a.height],
        ]
  const corners = coords.map(([x, y]) => {
    const dx = (x * a.width - v.x - v.width / 2) * scale
    const dy = (y * a.height - v.y - v.height / 2) * scale
    return [
      l.x + l.width / 2 + dx * Math.cos(angle) - dy * Math.sin(angle),
      l.y + l.height / 2 + dx * Math.sin(angle) + dy * Math.cos(angle),
    ]
  })
  const xs = corners.map((p) => p[0])
  const ys = corners.map((p) => p[1])
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  const right = Math.max(...xs)
  const bottom = Math.max(...ys)
  const size = Math.round(
    Math.min(256, Math.max(48, 2 * Math.max(right - left, bottom - top) + 20)),
  )
  return {
    x: Math.round((left + right - size) / 2),
    y: Math.round((top + bottom - size) / 2),
    size,
  }
}
async function crop(url: string, box: ReturnType<typeof previewBox>) {
  const image = new Image()
  image.src = url
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = box.size
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, box.size, box.size)
  ctx.drawImage(image, -box.x, -box.y)
  return canvas.toDataURL()
}
function edited(p: Page, tone: Layer['detailTone']): Page {
  return {
    ...p,
    layers: p.layers.map((l) => (l.id === props.layer.id ? { ...l, detailTone: tone } : l)),
  }
}
let originalPage: Page | undefined
let original: Promise<string> | undefined
watch(
  [page, points, amount],
  (_, __, invalidate) => {
    let current = true
    after.value = ''
    message.value = ''
    const timer = window.setTimeout(async () => {
      const p = page.value
      if (!p) return
      try {
        if (originalPage !== p || !original) {
          originalPage = p
          original = renderPrintPage(edited(p, null))
        }
        const box = previewBox()
        const base = await original
        if (!current) return
        const a = await crop(base, box)
        if (!current) return
        before.value = a
        span.value = box.size
        if (!valid.value || !amount.value) {
          after.value = a
          return
        }
        const next = await renderPrintPage(
          edited(p, { points: points.value, amount: amount.value }),
        )
        const result = await crop(next, box)
        if (current) after.value = result
      } catch (e) {
        if (current) {
          original = undefined
          message.value = e instanceof Error ? e.message : String(e)
        }
      }
    }, 140)
    invalidate(() => {
      current = false
      window.clearTimeout(timer)
    })
  },
  { immediate: true },
)
async function save(remove = false) {
  if (saving.value || (!remove && (!valid.value || !after.value))) return
  saving.value = true
  try {
    await execute({
      type: 'layer.update',
      id: props.layer.id,
      patch: { detailTone: remove ? null : { points: points.value, amount: amount.value } },
    })
    if (error.value) message.value = error.value
    else dialog.value?.close()
  } finally {
    saving.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="cutout-tone"
    aria-label="贴片细节明暗"
    @keydown.stop
    @close="emit('close')"
  >
    <header>
      <h2>贴片细节明暗</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p>在设计稿上沿细节边缘依次点击，至少选三点。右侧显示当前页面的实际印刷像素。</p>
    <div class="tone-grid">
      <section>
        <h3>设计稿 · {{ asset.name }}</h3>
        <svg
          :viewBox="sourceBox"
          aria-label="细节轮廓取点"
          @pointerdown="pick"
        >
          <image
            :href="assetUrl(asset.id)"
            :width="asset.width"
            :height="asset.height"
          />
          <polygon
            v-if="points.length"
            :points="polygon(points)"
            fill="none"
            stroke="#de4a67"
            stroke-width="1.3"
            vector-effect="non-scaling-stroke"
          />
          <circle
            v-for="(pt, i) in points"
            :key="i"
            :cx="pt[0] * asset.width"
            :cy="pt[1] * asset.height"
            :r="Math.max(view.width, view.height) / 240"
            fill="#ed567c"
          />
        </svg>
        <div class="tone-actions">
          <button
            :disabled="!points.length"
            @click="points = points.slice(0, -1)"
          >
            撤回一点</button
          ><button
            :disabled="!points.length"
            @click="points = []"
          >
            重画范围</button
          ><span>{{ points.length }} / 64 点</span>
        </div>
      </section>
      <section>
        <h3>成页局部 · {{ span }} × {{ span }} px</h3>
        <div class="tone-pair">
          <figure>
            <figcaption>原始明暗</figcaption>
            <img
              v-if="before"
              :src="before"
              alt="原始明暗放大图"
            />
          </figure>
          <figure>
            <figcaption>调整后</figcaption>
            <img
              v-if="after"
              :src="after"
              alt="调整后放大图"
            />
          </figure>
        </div>
        <div
          v-if="after"
          class="tone-native"
        >
          <span>实际像素</span
          ><img
            :src="after"
            alt="调整后实际像素"
          />
        </div>
      </section>
    </div>
    <label
      >局部明暗 {{ amount }}%<input
        v-model.number="amount"
        aria-label="局部明暗"
        type="range"
        min="-100"
        max="100"
        step="1"
    /></label>
    <p
      v-if="message"
      role="alert"
    >
      {{ message }}
    </p>
    <footer>
      <button
        v-if="layer.detailTone"
        :disabled="saving || state?.busy"
        @click="save(true)"
      >
        移除明暗调整</button
      ><button
        :disabled="!valid || !after || saving || state?.busy"
        @click="save()"
      >
        应用到这个贴片
      </button>
    </footer>
  </dialog>
</template>
<style scoped lang="less">
.cutout-tone {
  width: min(840px, 90vw);
  max-height: 87vh;
  overflow: auto;
  color: #eee;
  background: #25262b;
  border: 1px solid #55515a;
  border-radius: 10px;
  padding: 18px;
}

.cutout-tone::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
footer,
.tone-actions,
.tone-native {
  display: flex;
  gap: 8px;
  align-items: center;
}

header {
  justify-content: space-between;
}

h2,
h3,
figure {
  margin: 0;
}

h3 {
  font-size: 14px;
  margin-bottom: 6px;
}

.tone-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.tone-grid svg {
  width: 100%;
  height: 220px;
  background: #444449;
  cursor: crosshair;
  touch-action: none;
}

.tone-pair {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.tone-pair img {
  width: 100%;
  aspect-ratio: 1;
  image-rendering: pixelated;
}

.tone-native {
  margin: 6px 0;
}

.tone-native img {
  max-width: 100%;
}

label {
  display: flex;
  gap: 10px;
  align-items: center;
  margin: 14px 0;
}

input {
  flex: 1;
}

footer {
  justify-content: flex-end;
}
</style>
