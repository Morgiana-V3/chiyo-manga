<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { alignShots, readingShots, type Markers, type Shot } from '../../../shared/continuity'
import type { SampleView } from '../../../shared/model'
import { page, selected, state, execute, error } from '../editor'
import { printHash, renderPrintPage } from '../print-page'
import { comparisonPixels } from '../continuity-pixels'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const shots = computed(() => (state.value ? readingShots(state.value.project) : []))
const current = ref('')
const reference = ref('')
const target = computed(() => shots.value.find((s) => s.panel.id === current.value))
const source = computed(() => shots.value.find((s) => s.panel.id === reference.value))
const view = ref<SampleView>('sample-art')
const mark = ref<0 | 1>(0)
const opacity = ref(50)
const note = ref('')
const blank = (): Markers => [
  [0.35, 0.35],
  [0.65, 0.65],
]
const from = ref<Markers>(blank())
const to = ref<Markers>(blank())
const mode = ref<'pair' | 'overlay'>('pair')
const info = ref('')
const saving = ref(false)
const record = computed(() => target.value?.panel.continuityReview)
const copied = (p: Markers): Markers => [[...p[0]], [...p[1]]]
function choose(id: string) {
  current.value = id
  const index = shots.value.findIndex((s) => s.panel.id === id)
  const review = shots.value[index]?.panel.continuityReview
  reference.value =
    review?.sourceId ?? (shots.value[index - 1] ?? shots.value[index + 1])?.panel.id ?? ''
  from.value = review ? copied(review.sourcePoints) : blank()
  to.value = review ? copied(review.targetPoints) : blank()
  view.value = review?.view ?? 'sample-art'
  note.value = review?.note ?? ''
  info.value = ''
}
function changeSource(id: string) {
  reference.value = id
  from.value = blank()
  to.value = blank()
  info.value = ''
}
const adjacent = (delta: number) =>
  shots.value[shots.value.findIndex((s) => s.panel.id === current.value) + delta]
function navigate(delta: number) {
  const shot = adjacent(delta)
  if (shot) choose(shot.panel.id)
}
onMounted(() => {
  choose(
    shots.value.find(
      (s) => s.panel.id === selected.value?.id || s.panel.id === selected.value?.parentId,
    )?.panel.id ??
      shots.value.find((s) => s.page.id === page.value?.id)?.panel.id ??
      shots.value[0]?.panel.id ??
      '',
  )
  dialog.value?.showModal()
})
const frames = ref<{ source: string; target: string; sourceHash: string; targetHash: string }>()
const failed = ref('')
// Notes, review hashes, and selection do not alter a printed frame.
function signature(s?: Shot) {
  return (
    s &&
    JSON.stringify([
      s.page.id,
      s.panel.id,
      s.page.width,
      s.page.height,
      s.page.printRenderer,
      s.page.layers.map(({ continuityReview, ...visual }) => {
        void continuityReview
        return visual
      }),
    ])
  )
}
let serial = 0
let metricSerial = 0
watch(
  () => [signature(source.value), signature(target.value), view.value],
  async () => {
    const seq = ++serial
    frames.value = undefined
    failed.value = ''
    const a = source.value
    const b = target.value
    const which = view.value
    if (!a || !b || a.panel.id === b.panel.id) return
    try {
      // Render sequentially to limit the memory needed for full-resolution art.
      const src = await renderPrintPage(a.page, a.panel, which)
      if (seq !== serial) return
      const dst = await renderPrintPage(b.page, b.panel, which)
      if (seq !== serial) return
      const [sourceHash, targetHash] = await Promise.all([printHash(src), printHash(dst)])
      if (seq === serial) frames.value = { source: src, target: dst, sourceHash, targetHash }
    } catch (e) {
      if (seq === serial) failed.value = e instanceof Error ? e.message : String(e)
    }
  },
  { immediate: true },
)
onUnmounted(() => {
  serial++
  metricSerial++
})
const size = (shot: Shot) => ({
  width: Math.round(shot.panel.width),
  height: Math.round(shot.panel.height),
})
const matrix = computed(
  () =>
    source.value &&
    target.value &&
    alignShots(from.value, to.value, size(source.value), size(target.value)),
)
function pick(e: MouseEvent, side: 'source' | 'target') {
  const el = e.currentTarget as SVGSVGElement
  const shot = side === 'source' ? source.value : target.value
  if (!shot) return
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(el.getScreenCTM()!.inverse())
  const box = size(shot)
  const x = pt.x / box.width
  const y = pt.y / box.height
  if (x < 0 || x > 1 || y < 0 || y > 1) return
  const arr = side === 'source' ? from : to
  arr.value[mark.value] = [x, y]
  info.value = ''
}
function coordinate(side: 'source' | 'target', axis: 0 | 1, value?: Event) {
  const shot = side === 'source' ? source.value : target.value
  if (!shot) return 0
  const extent = axis === 0 ? size(shot).width : size(shot).height
  const markers = side === 'source' ? from : to
  const position = markers.value[mark.value]
  if (value) {
    const el = value.target as HTMLInputElement
    if (!el.reportValidity() || !Number.isFinite(el.valueAsNumber)) return
    const next: [number, number] = [...position]
    next[axis] = el.valueAsNumber / extent
    markers.value[mark.value] = next
    info.value = ''
  }
  return Math.round(markers.value[mark.value][axis] * extent * 100) / 100
}
const metric = ref<Awaited<ReturnType<typeof comparisonPixels>>>()
watch(
  () => [frames.value, matrix.value, to.value[0], to.value[1]],
  async () => {
    const seq = ++metricSerial
    const f = frames.value
    const m = matrix.value
    metric.value = undefined
    if (!f || !m) return
    try {
      const result = await comparisonPixels(f.source, f.target, m, copied(to.value))
      if (seq === metricSerial) metric.value = result
    } catch (e) {
      if (seq === metricSerial) failed.value = e instanceof Error ? e.message : String(e)
    }
  },
)
const status = computed(() => {
  const r = record.value
  const f = frames.value
  if (!r) return ''
  if (!shots.value.some((s) => s.panel.id === r.sourceId)) return '原参考格已移除或隐藏'
  if (reference.value !== r.sourceId || view.value !== r.view) return '当前对照设置已更改'
  if (!f) return ''
  if (r.sourceHash !== f.sourceHash || r.targetHash !== f.targetHash) return '画面已变，需复核'
  if (
    JSON.stringify([from.value, to.value, note.value.trim()]) !==
    JSON.stringify([r.sourcePoints, r.targetPoints, r.note])
  )
    return '落点或核对说明已修改'
  return '与保存时两格画面一致'
})
async function save(remove = false) {
  const t = target.value
  const s = source.value
  const f = frames.value
  if (!t || (!remove && (!s || !f || !matrix.value || !note.value.trim()))) return
  saving.value = true
  try {
    await execute({
      type: 'continuity.set',
      pageId: t.page.id,
      id: t.panel.id,
      review: remove
        ? null
        : {
            sourcePageId: s!.page.id,
            sourceId: s!.panel.id,
            sourcePoints: copied(from.value),
            targetPoints: copied(to.value),
            sourceHash: f!.sourceHash,
            targetHash: f!.targetHash,
            view: view.value,
            note: note.value.trim(),
          },
    })
    info.value = error.value || (remove ? '核对记录已移除' : '核对记录已保存')
  } finally {
    saving.value = false
  }
}
async function locate() {
  if (!target.value) return
  await execute({ type: 'page.select', id: target.value.page.id, layerId: target.value.panel.id })
  if (!error.value) dialog.value?.close()
}
const sides = ['source', 'target'] as const
const pair = computed(() => ({ source: source.value, target: target.value }))
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="跨格接戏对照"
    class="continuity-desk"
    @keydown.stop
    @close="emit('close')"
  >
    <header>
      <h2>跨格接戏对照</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div
      v-if="target"
      class="shot-selectors"
    >
      <label
        >参考画格<select
          :value="reference"
          @change="changeSource(($event.target as HTMLSelectElement).value)"
        >
          <option
            v-if="reference && !source"
            :value="reference"
          >
            原参考格已移除或隐藏
          </option>
          <option
            v-for="s in shots.filter((s) => s.panel.id !== current)"
            :key="s.panel.id"
            :value="s.panel.id"
          >
            {{ s.label }}
          </option>
        </select></label
      >
      <label
        >当前画格<select
          :value="current"
          @change="choose(($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="s in shots"
            :key="s.panel.id"
            :value="s.panel.id"
          >
            {{ s.label }}
          </option>
        </select></label
      >
    </div>
    <nav v-if="target">
      <button
        :disabled="!adjacent(-1)"
        @click="navigate(-1)"
      >
        上一格</button
      ><button
        :disabled="!adjacent(1)"
        @click="navigate(1)"
      >
        下一格
      </button>
      <label
        >取样图层<select v-model="view">
          <option value="sample-art">仅画面</option>
          <option value="sample-final">含对白和拟声字</option>
        </select></label
      >
      <button
        :aria-pressed="mode === 'pair'"
        @click="mode = 'pair'"
      >
        并排定点</button
      ><button
        :aria-pressed="mode === 'overlay'"
        @click="mode = 'overlay'"
      >
        叠图对照
      </button>
    </nav>
    <p
      v-if="failed"
      role="alert"
    >
      {{ failed }}
    </p>
    <p v-if="!target || !source">请选择两个已排入正稿的画格。</p>
    <p
      v-else-if="!frames"
      role="status"
    >
      正在读取两格成稿…
    </p>
    <template v-else>
      <template v-if="mode === 'pair'">
        <p>在两格分别点同一物体的两个位置，例如杯沿左端和杯底右端。</p>
        <div class="point-pick">
          <button
            v-for="i in [0, 1] as const"
            :key="i"
            :aria-pressed="mark === i"
            @click="mark = i"
          >
            对齐点 {{ i + 1 }}
          </button>
        </div>
        <button @click="to = copied(from)">相同构图沿用参考两点</button>
        <div class="paired-shots">
          <figure
            v-for="side in sides"
            :key="side"
          >
            <figcaption>{{ pair[side]?.label }}</figcaption>
            <svg
              v-if="pair[side]"
              :viewBox="`0 0 ${size(pair[side]!).width} ${size(pair[side]!).height}`"
              :aria-label="side === 'source' ? '参考格取点' : '当前格取点'"
              @click="pick($event, side)"
            >
              <image
                :href="frames[side]"
                width="100%"
                height="100%"
              />
              <g
                v-for="(p, i) in side === 'source' ? from : to"
                :key="i"
                :transform="`translate(${p[0] * size(pair[side]!).width} ${p[1] * size(pair[side]!).height})`"
              >
                <circle
                  :r="Math.max(5, size(pair[side]!).width / 70)"
                  :fill="i ? '#1f6389' : '#943b4b'"
                  stroke="white"
                  stroke-width="1.5"
                  vector-effect="non-scaling-stroke"
                />
                <text
                  fill="white"
                  text-anchor="middle"
                  dy=".33em"
                  :font-size="Math.max(7, size(pair[side]!).width / 52)"
                >
                  {{ i + 1 }}
                </text>
              </g>
            </svg>
            <div
              v-if="pair[side]"
              class="point-coordinate"
            >
              <label
                v-for="axis in [0, 1] as const"
                :key="axis"
                >{{ axis === 0 ? 'X' : 'Y' }}
                <input
                  type="number"
                  step="any"
                  min="0"
                  :max="axis === 0 ? size(pair[side]!).width : size(pair[side]!).height"
                  :aria-label="
                    (side === 'source' ? '参考格' : '当前格') +
                    '点' +
                    (mark + 1) +
                    (axis === 0 ? ' X' : ' Y')
                  "
                  :value="coordinate(side, axis)"
                  @change="coordinate(side, axis, $event)"
                />
              </label>
            </div>
          </figure></div
      ></template>
      <template v-else
        ><p v-if="!matrix">请把两处对齐点分开至少两个像素。</p>
        <svg
          v-else
          class="superposed"
          :viewBox="`0 0 ${size(target).width} ${size(target).height}`"
          aria-label="按两点对齐的叠图"
        >
          <image
            :href="frames.target"
            :width="size(target).width"
            :height="size(target).height"
          />
          <image
            :href="frames.source"
            :width="size(source).width"
            :height="size(source).height"
            :transform="`matrix(${matrix.join(' ')})`"
            :opacity="opacity / 100"
          />
        </svg>
        <label
          >参考格不透明度 {{ opacity }}%<input
            v-model.number="opacity"
            aria-label="参考格不透明度"
            type="range"
            min="0"
            max="100" /></label
      ></template>
      <p
        v-if="metric"
        role="status"
      >
        两点框内{{ metric.sampled ? '抽样' : '逐像素' }}比较 · 重叠
        {{ metric.count.toLocaleString() }} 像素 · 有差异 {{ metric.changed.toLocaleString() }} ·
        最大通道差 {{ metric.peak }}
      </p>
    </template>
    <footer v-if="target">
      <label
        >接戏核对说明<input
          v-model="note"
          maxlength="1000"
          placeholder="例如：水位和杯沿一致，换成另一只手入画"
      /></label>
      <button
        :disabled="!frames || !matrix || !note.trim() || saving"
        @click="save()"
      >
        保存本格核对
      </button>
      <button
        v-if="record"
        :disabled="saving"
        @click="save(true)"
      >
        移除记录
      </button>
      <button
        v-if="record"
        @click="choose(current)"
      >
        恢复已存设置
      </button>
      <button @click="locate">定位当前画格</button>
    </footer>
    <p v-if="status || info">{{ [status, info].filter(Boolean).join(' · ') }}</p>
  </dialog>
</template>
<style scoped>
.continuity-desk {
  width: min(1040px, 94vw);
  max-width: 95vw;
  max-height: 93vh;
  padding: 16px;
}

header,
nav,
.point-pick,
footer {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin: 8px 0;
}

header h2 {
  margin: 0 auto 0 0;
}

.shot-selectors,
.paired-shots {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}

.shot-selectors select,
footer input {
  display: block;
  width: 100%;
}

footer label {
  flex: 1;
  min-width: 180px;
}

figure {
  margin: 0;
}

figure svg,
.superposed {
  width: 100%;
  height: 38vh;
  background: #353336;
  display: block;
}

figure svg {
  cursor: crosshair;
}

button[aria-pressed='true'] {
  border-color: #d594ae;
  background: #55434b;
}

.point-coordinate {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

.point-coordinate input {
  width: 78px;
}
</style>
