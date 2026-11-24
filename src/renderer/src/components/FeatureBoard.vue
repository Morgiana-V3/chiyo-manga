<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch, shallowReactive } from 'vue'
import { state, execute, error } from '../editor'
import type { Page, DesignProof } from '../../../shared/model'
import {
  featureTargets,
  proofTarget,
  featureIssue,
  type FeatureTarget,
} from '../../../shared/design-features'
import { readingShots } from '../../../shared/continuity'
import { featureShotHash, printHash, renderPrintPage } from '../print-page'
import FindUnbound from './FindUnbound.vue'
const findingUnbound = ref(false)
import PageProof from './PageProof.vue'
import ReferenceCropPreview from './ReferenceCropPreview.vue'
type Row = {
  id: string
  shotId: string
  label: string
  page: Page
  target: FeatureTarget
  proof?: DesignProof
}
type ImageInfo = { thumb: string; hash: string; fault?: string }
type Status = 'pending' | 'revise' | 'match' | 'hidden' | 'loading' | 'fault'
const names: Record<Status, string> = {
  pending: '待核对',
  revise: '待修或复核',
  match: '该处符合',
  hidden: '本格不可见',
  loading: '读取中',
  fault: '读取失败',
}
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const assets = computed(
  () =>
    state.value?.project.assets.filter(
      (a) => a.kind !== 'artwork' && a.referenceViews?.some((v) => v.requirement),
    ) ?? [],
)
const aid = ref(assets.value[0]?.id ?? '')
watch(assets, (items) => {
  if (!items.some((a) => a.id === aid.value)) aid.value = items[0]?.id ?? ''
})
const asset = computed(() => assets.value.find((a) => a.id === aid.value))
const views = computed(() => asset.value?.referenceViews?.filter((v) => v.requirement) ?? [])
const vid = ref(views.value[0]?.id ?? '')
const view = computed(() => views.value.find((v) => v.id === vid.value))
const filter = ref<Status | 'all'>('all')
watch(views, (v) => {
  if (!v.some((t) => t.id === vid.value)) vid.value = v[0]?.id ?? ''
})
const rows = computed(() => {
  const project = state.value?.project
  if (!project || !asset.value || !view.value) return []
  const order = new Map(readingShots(project).map((s, i) => [s.panel.id, { i, label: s.label }]))
  return project.pages.flatMap((page, i) => {
    const targets = featureTargets(page, [asset.value!]).filter((t) => t.view.id === vid.value)
    const linked = new Map<string, DesignProof>()
    for (const proof of page.proofs ?? []) {
      const t = proofTarget(proof, targets)
      if (t) linked.set(t.key, proof)
    }
    return targets
      .sort(
        (a, b) =>
          (order.get(a.panel?.id ?? '')?.i ?? Infinity) -
          (order.get(b.panel?.id ?? '')?.i ?? Infinity),
      )
      .map((t) => ({
        id: page.id + '/' + t.reference.id + '/' + t.key,
        shotId: page.id + '/' + (t.panel?.id ?? 'page'),
        label: order.get(t.panel?.id ?? '')?.label ?? '第 ' + (i + 1) + ' 页 · 页上自由图层',
        page,
        target: t,
        proof: linked.get(t.key),
      }))
  })
})
const images = shallowReactive(new Map<string, ImageInfo>())
const pageKeys = new Map<string, string>()
const selection = ref<Row>()
const note = ref('')
const loading = ref(false)
let serial = 0
async function thumbnail(url: string) {
  const img = new Image()
  img.src = url
  await img.decode()
  const ratio = Math.min(1, 300 / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(img.naturalWidth * ratio))
  c.height = Math.max(1, Math.round(img.naturalHeight * ratio))
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/png')
}
const signature = computed(() => {
  const p = state.value?.project
  return JSON.stringify([
    p?.id,
    aid.value,
    vid.value,
    rows.value.map((r) => r.shotId),
    p?.pages.map((pg) => [pg.id, pg.width, pg.height, pg.printRenderer, pg.layers]),
  ])
})
async function readImages() {
  const token = ++serial
  try {
    loading.value = true
    const project = state.value?.project
    if (!project) return
    for (const pg of project.pages) {
      const key = JSON.stringify([pg.width, pg.height, pg.printRenderer, pg.layers])
      if (pageKeys.get(pg.id) === key) continue
      pageKeys.set(pg.id, key)
      for (const id of images.keys()) if (id.startsWith(pg.id + '/')) images.delete(id)
    }
    for (const row of rows.value) {
      if (token !== serial) return
      if (images.has(row.shotId)) continue
      try {
        const panel = row.target.panel
        const url = await renderPrintPage(row.page, panel, panel ? 'sample-final' : 'final')
        const hash = panel ? await featureShotHash(row.page, panel, url) : await printHash(url)
        const thumb = await thumbnail(url)
        if (token === serial) images.set(row.shotId, { thumb, hash })
      } catch (e) {
        if (token === serial) images.set(row.shotId, { thumb: '', hash: '', fault: String(e) })
      }
    }
  } finally {
    if (token === serial) loading.value = false
  }
}
watch(signature, readImages, { immediate: true })
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  serial++
})
function status(r: Row): Status {
  const info = images.get(r.shotId)
  if (info?.fault) return 'fault'
  if (!info) return 'loading'
  const proof = r.proof
  if (!proof) return 'pending'
  const changed =
    proof.referenceHash !== r.target.reference.sha256 || featureIssue(proof, [r.target], r.page)
  if (changed || (proof.feature?.shotHash ?? proof.pageHash) !== info.hash) return 'revise'
  if (proof.verdict === 'revise') return 'revise'
  return proof.verdict
}
const counts = computed(() => {
  const n = {
    all: rows.value.length,
    pending: 0,
    revise: 0,
    match: 0,
    hidden: 0,
    loading: 0,
    fault: 0,
  }
  for (const r of rows.value) n[status(r)]++
  return n
})
const shown = computed(() =>
  filter.value === 'all' ? rows.value : rows.value.filter((r) => status(r) === filter.value),
)
const filterNames = {
  all: '全部',
  pending: '待核对',
  revise: '待修或复核',
  match: '该处符合',
  hidden: '本格不可见',
} as const
const moving = ref(false)
const visited = new Set<string>()
async function locate(r: Row, continuing = false) {
  if (!continuing) visited.clear()
  if (moving.value) return
  moving.value = true
  try {
    selection.value = undefined
    await nextTick()
    await execute({ type: 'page.select', id: r.page.id, layerId: r.target.panel?.id })
    if (error.value) {
      note.value = error.value
      return
    }
    note.value = ''
    selection.value = r
  } finally {
    moving.value = false
  }
}
async function advance() {
  const i = rows.value.findIndex((r) => r.id === selection.value?.id)
  const rest = [...rows.value.slice(i + 1), ...rows.value.slice(0, i)]
  if (selection.value) visited.add(selection.value.id)
  const next = rest.find((r) => {
    if (visited.has(r.id)) return false
    const result = status(r)
    if (filter.value === 'all') return result === 'pending' || result === 'revise'
    return result === filter.value
  })
  if (next) await locate(next, true)
  else {
    selection.value = undefined
    note.value = '当前筛选中的这一轮巡检已完成。'
  }
}
const framing = ref<'shot' | 'detail'>('shot')
const excerpts = shallowReactive(new Map<string, string>())
const excerptError = ref('')
let detailSerial = 0
const detailPlan = computed(() => {
  if (framing.value !== 'detail') return []
  const pages = new Map<string, { page: Page; rows: Row[] }>()
  for (const r of rows.value) {
    if (!r.proof) continue
    const group = pages.get(r.page.id) ?? { page: r.page, rows: [] }
    group.rows.push(r)
    pages.set(r.page.id, group)
  }
  return [...pages.values()]
})
const detailSignature = computed(() =>
  JSON.stringify(
    detailPlan.value.map((g) => [
      g.page.id,
      g.page.width,
      g.page.height,
      g.page.printRenderer,
      g.page.layers,
      g.rows.map((r) => [r.id, r.proof!.pageFocus, r.proof!.pageSpan]),
    ]),
  ),
)
async function readExcerpts() {
  const token = ++detailSerial
  excerpts.clear()
  excerptError.value = ''
  try {
    for (const group of detailPlan.value) {
      const page = group.page
      const image = new Image()
      image.src = await renderPrintPage(page)
      await image.decode()
      if (token !== detailSerial) return
      for (const r of group.rows) {
        const proof = r.proof!
        const span = proof.pageSpan
        const canvas = document.createElement('canvas')
        canvas.width = canvas.height = Math.min(256, span)
        canvas
          .getContext('2d')!
          .drawImage(
            image,
            proof.pageFocus[0] * page.width - span / 2,
            proof.pageFocus[1] * page.height - span / 2,
            span,
            span,
            0,
            0,
            canvas.width,
            canvas.height,
          )
        excerpts.set(r.id, canvas.toDataURL('image/png'))
      }
    }
  } catch (e) {
    if (token === detailSerial) excerptError.value = String(e)
  }
}
watch(detailSignature, readExcerpts)
onUnmounted(() => {
  detailSerial++
})
function retry() {
  for (const [key, x] of images) if (x.fault) images.delete(key)
  void readImages()
}
</script>
<template>
  <dialog
    ref="dialog"
    class="feature-board"
    aria-label="设计特征巡检"
    @close.self="emit('close')"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>设计特征巡检</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p v-if="!assets.length">
      在素材库的设计稿取景中填写「逐格必核特征」后，可以在这里看到引用该特征的画格。
    </p>
    <template v-else>
      <div class="board-bar">
        <label
          >设计稿<select
            v-model="aid"
            aria-label="巡检设计稿"
          >
            <option
              v-for="a in assets"
              :key="a.id"
              :value="a.id"
            >
              {{ a.name }}
            </option>
          </select></label
        >
        <label
          >必核特征<select
            v-model="vid"
            aria-label="巡检特征"
          >
            <option
              v-for="v in views"
              :key="v.id"
              :value="v.id"
            >
              {{ v.name }}
            </option>
          </select></label
        >
      </div>
      <div class="board-layout">
        <aside v-if="asset && view">
          <ReferenceCropPreview
            :asset="asset"
            :crop="view"
            label="特征原稿"
          />
          <p>{{ view.requirement }}</p>
          <button @click="findingUnbound = true">查找未绑定画格…</button>
          <label
            >筛选<select
              v-model="filter"
              aria-label="巡检状态"
            >
              <option
                v-for="(n, k) in filterNames"
                :key="k"
                :value="k"
              >
                {{ n }}（{{ counts[k] }}）
              </option>
            </select></label
          >
          <label
            >卡片取景<select
              v-model="framing"
              aria-label="卡片取景"
            >
              <option value="shot">整格</option>
              <option value="detail">已记录的局部</option>
            </select></label
          >
          <p
            v-if="excerptError"
            role="alert"
          >
            {{ excerptError }} <button @click="readExcerpts">重读局部</button>
          </p>
          <p
            v-if="loading"
            role="status"
          >
            正在读取画格…
          </p>
          <button
            v-if="counts.fault"
            @click="retry"
          >
            重新读取失败画格
          </button>
          <p
            v-if="note"
            role="status"
          >
            {{ note }}
          </p>
        </aside>
        <div
          class="board-contact"
          aria-label="同一特征的画格"
        >
          <p v-if="!shown.length && !loading">当前筛选下没有画格。</p>
          <button
            v-for="r in shown"
            :key="r.id"
            class="board-shot"
            :disabled="moving || !images.get(r.shotId)?.thumb"
            :aria-label="r.label + ' · ' + names[status(r)]"
            @click="locate(r)"
          >
            <img
              v-if="images.get(r.shotId)?.thumb"
              :src="excerpts.get(r.id) ?? images.get(r.shotId)!.thumb"
              :alt="excerpts.has(r.id) ? '成页核对局部' : '整格预览'"
            /><span v-else>{{ images.get(r.shotId)?.fault ?? '读取中' }}</span>
            <small v-if="framing === 'detail'">{{
              excerpts.has(r.id)
                ? '成页局部 · ' + r.proof?.pageSpan + ' px'
                : r.proof
                  ? '整格 · 局部待读取'
                  : '整格 · 尚无取景'
            }}</small>
            <strong>{{ r.label }}</strong
            ><span :class="'board-state-' + status(r)">{{ names[status(r)] }}</span>
          </button>
        </div>
      </div></template
    >
    <FindUnbound
      v-if="findingUnbound && asset"
      :asset="asset"
      @close="findingUnbound = false"
    />
    <PageProof
      v-if="selection"
      :key="selection.id"
      :initial-reference-id="selection.target.reference.id"
      :initial-proof-id="selection.proof?.id"
      :initial-feature-id="selection.target.view.id"
      :initial-panel-id="selection.target.panel?.id"
      queue-mode
      @advance="advance"
      @close="selection = undefined"
    />
  </dialog>
</template>
<style scoped lang="less">
.feature-board {
  width: min(1020px, 95vw);
  max-height: 92vh;
  overflow: auto;
  padding: 18px;
}

.board-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin-bottom: 12px;
}

.board-bar label,
.board-layout aside label {
  display: grid;
  gap: 4px;
}

.board-layout {
  display: grid;
  grid-template-columns: minmax(125px, 180px) minmax(0, 1fr);
  gap: 18px;
  align-items: start;
}

.board-layout aside {
  position: sticky;
  top: 0;
}

.board-layout aside svg {
  width: 100%;
  height: 140px;
  background: #fff;
}

.board-contact {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(145px, 1fr));
  gap: 9px;
}

.board-shot {
  display: grid;
  align-content: start;
  gap: 4px;
  text-align: left;
  min-width: 0;
  padding: 6px;
}

.board-shot img {
  width: 100%;
  height: 132px;
  object-fit: contain;
  background: #e7e6e3;
}

.board-shot strong {
  font-size: 12px;
}

.board-shot span {
  font-size: 12px;
}

.board-state-revise {
  color: #f79d78;
}

.board-state-match {
  color: #a5d4bc;
}
</style>
