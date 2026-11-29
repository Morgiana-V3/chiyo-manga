<script setup lang="ts">
import AppSelect from './AppSelect.vue'
import { computed, ref, watch } from 'vue'
import {
  Send,
  Trash2,
  Eye,
  Download,
  Upload,
  X,
  StopCircle,
  Sparkles,
  Check,
} from 'lucide-vue-next'
import type { AnnotationReference, PageAnnotation } from '../../../shared/annotations'
import type { Asset } from '../../../shared/model'
import {
  assetUrl,
  cancelAnnotationJobs,
  enqueueAnnotations,
  error,
  notice,
  referenceLibrary,
  removeAnnotation,
  reviewAnnotation,
  run,
  state,
  updateAnnotation,
} from '../editor'

const props = defineProps<{ pageId: string; annotation: PageAnnotation }>()
const page = computed(() => state.value?.project.pages.find((p) => p.id === props.pageId))
function patchAnnotation(patch: Partial<PageAnnotation>) {
  return updateAnnotation(props.annotation.id, patch, props.pageId)
}

const promptDraft = ref(props.annotation.prompt)
const preserveDraft = ref(props.annotation.preserve ?? '')
const refTab = ref<'library' | 'panels'>('library')

watch(
  () => props.annotation.id,
  () => {
    promptDraft.value = props.annotation.prompt
    preserveDraft.value = props.annotation.preserve ?? ''
  },
)

watch(
  () => props.annotation.prompt,
  (val) => {
    if (val !== promptDraft.value) {
      promptDraft.value = val
    }
  },
)

const panels = computed(
  () =>
    page.value?.layers
      .filter((layer) => layer.kind === 'panel')
      .sort((a, b) => (a.readingOrder ?? Infinity) - (b.readingOrder ?? Infinity)) ?? [],
)

const boundPanel = computed(() => panels.value.find((p) => p.id === props.annotation.panelId))

const quickPresets = [
  { label: '换角色脸/发型', text: '按参考图修正该处人物的脸型、五官与发型，保持原有动作与景别。' },
  { label: '修手部/道具', text: '修正该处手部结构与手持道具的外观，按参考图保持比例准确。' },
  {
    label: '清字补背景',
    text: '彻底清除该处的乱码文字或残留气泡，按周围画风自然补全背景线条与网点。',
  },
  {
    label: '替换服装细节',
    text: '按参考图修正该处人物服装款式与配饰细节，保留现有褶皱动态与阴影层次。',
  },
]

const adoptedPanelAssets = computed(() => {
  const project = state.value?.project
  if (!project) {
    return []
  }
  const results: { label: string; asset: Asset }[] = []
  const seen = new Set<string>()
  for (const p of project.pages) {
    for (const ann of p.annotations ?? []) {
      if (!ann.adoptedAssetId || ann.id === props.annotation.id || seen.has(ann.adoptedAssetId)) {
        continue
      }
      const asset = project.assets.find((item) => item.id === ann.adoptedAssetId)
      const panel = p.layers.find((layer) => layer.id === ann.panelId)
      if (asset) {
        seen.add(asset.id)
        results.push({
          label: `${p.name} · ${panel?.name ?? '画格'} (#${ann.index} 定稿)`,
          asset,
        })
      }
    }
  }
  return results
})

const isBusyJob = computed(
  () => props.annotation.status === 'queued' || props.annotation.status === 'running',
)

const statusText: Record<PageAnnotation['status'], string> = {
  draft: '待提交',
  queued: '排队中',
  running: 'GPT 修订中…',
  ready: '有候选待审',
  adopted: '已采用',
  failed: '执行失败',
}

async function commitPrompt(): Promise<void> {
  if (promptDraft.value !== props.annotation.prompt) {
    await patchAnnotation({ prompt: promptDraft.value })
  }
}

async function commitPreserve(): Promise<void> {
  const next = preserveDraft.value.trim()
  if (next !== (props.annotation.preserve ?? '')) {
    await patchAnnotation({ preserve: next })
  }
}

function applyPreset(text: string): void {
  promptDraft.value = promptDraft.value.trim() ? `${promptDraft.value.trim()}\n${text}` : text
  void commitPrompt()
}

function changePanel(id: string): void {
  const value = id || null
  const region = props.annotation.region
  const centeredRegion =
    region.shape === 'rect' && region.rect
      ? {
          ...region,
          center: [0.5, 0.5] as [number, number],
          rect: [
            Math.max(0, 0.5 - region.rect[2] / 2),
            Math.max(0, 0.5 - region.rect[3] / 2),
            region.rect[2],
            region.rect[3],
          ] as [number, number, number, number],
        }
      : { ...region, center: [0.5, 0.5] as [number, number] }
  void patchAnnotation({ panelId: value, region: centeredRegion })
}

function setMode(mode: PageAnnotation['mode']): void {
  void patchAnnotation({ mode })
}

function setShape(shape: 'circle' | 'rect'): void {
  const [cx, cy] = props.annotation.region.center
  if (shape === 'circle') {
    void patchAnnotation({
      region: {
        shape: 'circle',
        center: [cx, cy],
        radius: props.annotation.region.radius ?? 0.16,
      },
    })
  } else {
    const w = 0.34
    const h = 0.34
    void patchAnnotation({
      region: {
        shape: 'rect',
        center: [cx, cy],
        rect: [
          Math.min(1 - w, Math.max(0, cx - w / 2)),
          Math.min(1 - h, Math.max(0, cy - h / 2)),
          w,
          h,
        ],
      },
    })
  }
}

function updateRadius(event: Event): void {
  const radius = Number((event.target as HTMLInputElement).value)
  void patchAnnotation({
    region: { ...props.annotation.region, shape: 'circle', radius },
  })
}

function updateRectExtent(axis: 'w' | 'h', event: Event): void {
  const val = Number((event.target as HTMLInputElement).value)
  const rect = props.annotation.region.rect ?? [0.3, 0.3, 0.34, 0.34]
  const [cx, cy] = props.annotation.region.center
  const nextW = axis === 'w' ? val : rect[2]
  const nextH = axis === 'h' ? val : rect[3]
  const nextX = Math.min(1 - nextW, Math.max(0, cx - nextW / 2))
  const nextY = Math.min(1 - nextH, Math.max(0, cy - nextH / 2))
  void patchAnnotation({
    region: {
      ...props.annotation.region,
      shape: 'rect',
      rect: [nextX, nextY, nextW, nextH],
    },
  })
}

function isRefSelected(assetId: string, viewId?: string): boolean {
  return props.annotation.references.some(
    (item) => item.assetId === assetId && (item.viewId ?? '') === (viewId ?? ''),
  )
}

function toggleReference(asset: Asset, role: AnnotationReference['role'], viewId?: string): void {
  const current = props.annotation.references
  const exists = isRefSelected(asset.id, viewId)
  const next = exists
    ? current.filter(
        (item) => !(item.assetId === asset.id && (item.viewId ?? '') === (viewId ?? '')),
      )
    : [...current, { assetId: asset.id, ...(viewId ? { viewId } : {}), role }]
  void patchAnnotation({ references: next.slice(0, 12) })
}

function removeRefAt(index: number): void {
  const next = props.annotation.references.filter((_, i) => i !== index)
  void patchAnnotation({ references: next })
}

function assetById(id: string): Asset | undefined {
  return state.value?.project.assets.find((item) => item.id === id)
}

function refRoleFor(asset: Asset): AnnotationReference['role'] {
  if (asset.kind === 'artwork') {
    return 'panel'
  }
  if (asset.kind === 'outfit') {
    return 'character'
  }
  return asset.kind
}

async function submitThis(): Promise<void> {
  await commitPrompt()
  if (error.value) {
    return
  }
  await commitPreserve()
  if (error.value || !props.annotation.panelId) {
    return
  }
  await enqueueAnnotations([props.annotation.id], props.pageId)
}

async function exportPack(): Promise<void> {
  if (!page.value) {
    return
  }
  await commitPrompt()
  if (error.value) {
    return
  }
  await commitPreserve()
  if (error.value) {
    return
  }
  await run(async () => {
    const filePath = await window.chiyo.annotationExportPack(props.pageId, props.annotation.id)
    if (filePath) {
      notice.value = `批注编辑包已导出：${filePath}`
    }
  })
}

async function importResult(): Promise<void> {
  const {
    pageId,
    annotation: { id: annotationId },
  } = props
  await run(async () => {
    const before = props.annotation.candidateAssetIds.at(-1)
    state.value = await window.chiyo.annotationImportResult(pageId, annotationId)
    const imported = state.value.project.pages
      .find((p) => p.id === pageId)
      ?.annotations?.find((a) => a.id === annotationId)
      ?.candidateAssetIds.at(-1)
    if (imported && imported !== before) {
      notice.value = '已导入返图'
      reviewAnnotation(annotationId, pageId)
    }
  })
}
</script>

<template>
  <section class="inspector annotation-inspector">
    <div class="section-heading">
      <h2>修图批注 #{{ annotation.index }}</h2>
      <span
        class="status-pill"
        :class="`status-${annotation.status}`"
      >
        {{ statusText[annotation.status] }}
      </span>
    </div>

    <div class="meta-bar">
      <span>
        坐标 ({{ Math.round(annotation.region.center[0] * 100) }}%,
        {{ Math.round(annotation.region.center[1] * 100) }}%)
      </span>
      <button
        class="icon-button"
        title="删除批注"
        aria-label="删除批注"
        :disabled="isBusyJob"
        @click="removeAnnotation(annotation.id, pageId)"
      >
        <Trash2 :size="14" />
      </button>
    </div>

    <p
      v-if="annotation.errorMessage"
      class="inline-error"
      role="alert"
    >
      {{ annotation.errorMessage }}
    </p>

    <label>
      归属漫画格
      <AppSelect
        aria-label="归属漫画格"
        :model-value="annotation.panelId ?? ''"
        :disabled="isBusyJob"
        :options="[
          { value: '', label: '未绑定（请先划格并选择）' },
          ...panels.map((p) => ({
            value: p.id,
            label: p.name + ' · ' + Math.round(p.width) + '×' + Math.round(p.height),
          })),
        ]"
        @update:model-value="changePanel"
      />
    </label>

    <div class="segment-row">
      <button
        type="button"
        :class="{ active: annotation.mode === 'local' }"
        :disabled="isBusyJob"
        @click="setMode('local')"
      >
        局部精准修补 (Mask)
      </button>
      <button
        type="button"
        :class="{ active: annotation.mode === 'whole-panel' }"
        :disabled="isBusyJob"
        @click="setMode('whole-panel')"
      >
        整格重绘
      </button>
    </div>

    <div
      v-if="annotation.mode === 'local'"
      class="scope-box"
    >
      <div class="segment-row">
        <button
          type="button"
          :class="{ active: annotation.region.shape === 'circle' }"
          :disabled="isBusyJob"
          @click="setShape('circle')"
        >
          圆形范围
        </button>
        <button
          type="button"
          :class="{ active: annotation.region.shape === 'rect' }"
          :disabled="isBusyJob"
          @click="setShape('rect')"
        >
          矩形范围
        </button>
      </div>
      <label v-if="annotation.region.shape === 'circle'">
        修改半径 · {{ Math.round((annotation.region.radius ?? 0.15) * 100) }}%
        <input
          type="range"
          min="0.04"
          max="0.6"
          step="0.01"
          :disabled="isBusyJob"
          :value="annotation.region.radius ?? 0.15"
          @input="updateRadius"
        />
      </label>
      <div
        v-else-if="annotation.region.shape === 'rect' && annotation.region.rect"
        class="field-grid"
      >
        <label>
          宽度 · {{ Math.round(annotation.region.rect[2] * 100) }}%
          <input
            type="range"
            min="0.08"
            max="0.95"
            step="0.02"
            :disabled="isBusyJob"
            :value="annotation.region.rect[2]"
            @input="updateRectExtent('w', $event)"
          />
        </label>
        <label>
          高度 · {{ Math.round(annotation.region.rect[3] * 100) }}%
          <input
            type="range"
            min="0.08"
            max="0.95"
            step="0.02"
            :disabled="isBusyJob"
            :value="annotation.region.rect[3]"
            @input="updateRectExtent('h', $event)"
          />
        </label>
      </div>
      <small>提示：选区外像素由软件强制锁死，GPT 不会污染画面其他区域。</small>
    </div>

    <label>
      修改提示词
      <textarea
        v-model="promptDraft"
        rows="3"
        :disabled="isBusyJob"
        placeholder="写清楚这一处要怎么改、参考哪张设定图…"
        @blur="commitPrompt"
      />
    </label>

    <div class="preset-chips">
      <button
        v-for="preset in quickPresets"
        :key="preset.label"
        type="button"
        class="chip"
        :disabled="isBusyJob"
        @click="applyPreset(preset.text)"
      >
        <Sparkles :size="11" />{{ preset.label }}
      </button>
    </div>

    <label>
      需保留内容（可选）
      <input
        v-model="preserveDraft"
        :disabled="isBusyJob"
        placeholder="例如：保留原有视线方向、背景网点和线条粗细"
        @blur="commitPreserve"
      />
    </label>

    <div class="section-heading subsection">
      <h3>绑定参考素材（{{ annotation.references.length }}）</h3>
      <div class="mini-tabs">
        <button
          type="button"
          :class="{ active: refTab === 'library' }"
          @click="refTab = 'library'"
        >
          设定库
        </button>
        <button
          type="button"
          :class="{ active: refTab === 'panels' }"
          @click="refTab = 'panels'"
        >
          相邻格
        </button>
      </div>
    </div>

    <div
      v-if="annotation.references.length"
      class="selected-refs"
    >
      <div
        v-for="(refItem, idx) in annotation.references"
        :key="`${refItem.assetId}-${refItem.viewId ?? ''}-${idx}`"
        class="ref-pill"
      >
        <img
          v-if="assetById(refItem.assetId)"
          :src="assetUrl(refItem.assetId)"
          alt=""
        />
        <span class="ref-pill-label">
          {{ assetById(refItem.assetId)?.name ?? '素材' }}
          <small v-if="refItem.viewId">
            ·
            {{
              assetById(refItem.assetId)?.referenceViews?.find((v) => v.id === refItem.viewId)
                ?.name ?? '局部视图'
            }}
          </small>
        </span>
        <button
          type="button"
          class="icon-button"
          :disabled="isBusyJob"
          aria-label="移除参考"
          @click="removeRefAt(idx)"
        >
          <X :size="12" />
        </button>
      </div>
    </div>

    <div
      v-if="refTab === 'library'"
      class="ref-picker-grid"
    >
      <p
        v-if="!referenceLibrary.length"
        class="muted"
      >
        左侧「素材库」导入人物/道具/场景设定图后，即可在此带缩略图一键勾选。
      </p>
      <div
        v-for="asset in referenceLibrary"
        :key="asset.id"
        class="ref-card-wrap"
      >
        <button
          type="button"
          class="ref-card"
          :class="{ active: isRefSelected(asset.id) }"
          :disabled="isBusyJob"
          @click="toggleReference(asset, refRoleFor(asset))"
        >
          <img
            :src="assetUrl(asset.id)"
            :alt="asset.name"
            loading="lazy"
          />
          <span class="ref-card-name">{{ asset.name }}</span>
          <span
            v-if="isRefSelected(asset.id)"
            class="ref-check"
          >
            <Check :size="11" />
          </span>
        </button>
        <div
          v-if="asset.referenceViews?.length"
          class="view-chips"
        >
          <button
            v-for="view in asset.referenceViews"
            :key="view.id"
            type="button"
            class="chip"
            :class="{ active: isRefSelected(asset.id, view.id) }"
            :disabled="isBusyJob"
            :title="`发送「${view.name}」局部特写`"
            @click="toggleReference(asset, refRoleFor(asset), view.id)"
          >
            特写: {{ view.name }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-else
      class="ref-picker-grid"
    >
      <p
        v-if="!adoptedPanelAssets.length"
        class="muted"
      >
        暂无已定稿的相邻格。采用任意批注返图后，可在此勾选以保持跨格连贯。
      </p>
      <button
        v-for="item in adoptedPanelAssets"
        :key="item.asset.id"
        type="button"
        class="ref-card"
        :class="{ active: isRefSelected(item.asset.id) }"
        :disabled="isBusyJob"
        @click="toggleReference(item.asset, 'panel')"
      >
        <img
          :src="assetUrl(item.asset.id)"
          :alt="item.label"
          loading="lazy"
        />
        <span class="ref-card-name">{{ item.label }}</span>
        <span
          v-if="isRefSelected(item.asset.id)"
          class="ref-check"
        >
          <Check :size="11" />
        </span>
      </button>
    </div>

    <label v-if="boundPanel?.draftFrame">
      修图底图来源
      <AppSelect
        aria-label="修图底图来源"
        :model-value="annotation.sourceMode"
        :disabled="isBusyJob"
        :options="
          [
            { value: 'canvas', label: '当前格内墨稿' },
            { value: 'draft', label: '原始 NAI 整页底稿' },
          ] as const
        "
        @update:model-value="patchAnnotation({ sourceMode: $event })"
      />
    </label>

    <div class="action-stack">
      <button
        v-if="isBusyJob"
        type="button"
        class="full-width"
        @click="cancelAnnotationJobs(annotation.id, pageId)"
      >
        <StopCircle :size="14" />取消此任务
      </button>
      <button
        v-else
        type="button"
        class="primary full-width"
        :disabled="!annotation.panelId || !promptDraft.trim()"
        @click="submitThis"
      >
        <Send :size="14" />立即推送 GPT 修订
      </button>

      <button
        v-if="annotation.candidateAssetIds.length"
        type="button"
        class="full-width review-btn"
        @click="reviewAnnotation(annotation.id, pageId)"
      >
        <Eye :size="14" />大图审稿对比与采用（{{ annotation.candidateAssetIds.length }} 版）
      </button>

      <div class="button-row">
        <button
          type="button"
          :disabled="!annotation.panelId || isBusyJob"
          @click="exportPack"
        >
          <Download :size="13" />离线包
        </button>
        <button
          type="button"
          :disabled="!annotation.panelId || isBusyJob"
          @click="importResult"
        >
          <Upload :size="13" />导入返图
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped lang="less">
.annotation-inspector {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.meta-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text-muted);
  font-size: 11px;
}

.status-pill {
  padding: 2px 7px;
  font-size: 10px;
  border-radius: 10px;
  background: #383942;
  color: #d6d7e0;
}

.status-running,
.status-queued {
  background: #223b52;
  color: #8cc9f8;
}

.status-ready {
  background: #1f4434;
  color: #7ee3af;
}

.status-adopted {
  background: #283f31;
  color: #a5e0b9;
}

.status-failed {
  background: #4e2629;
  color: #f3a1a5;
}

.inline-error {
  padding: 8px;
  font-size: 11px;
  color: #f5b4b7;
  background: #3d2226;
  border: 1px solid #6b353b;
  border-radius: 5px;
}

.segment-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}

.scope-box {
  padding: 8px;
  background: #212227;
  border: 1px solid var(--line);
  border-radius: 6px;
}

.preset-chips,
.view-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.chip {
  min-height: 22px;
  padding: 2px 7px;
  font-size: 10px;
  background: #2c2d34;
}

.mini-tabs {
  display: flex;
  gap: 4px;

  button {
    min-height: 22px;
    padding: 2px 7px;
    font-size: 10px;
  }
}

.selected-refs {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ref-pill {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  background: #2f2a30;
  border: 1px solid #59444f;
  border-radius: 5px;

  img {
    width: 24px;
    height: 24px;
    object-fit: cover;
    border-radius: 3px;
  }
}

.ref-pill-label {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ref-picker-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  max-height: 210px;
  padding: 4px;
  overflow-y: auto;
  background: #1f2025;
  border: 1px solid var(--line);
  border-radius: 6px;
}

.ref-card-wrap {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.ref-card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 4px;
  padding: 4px;
  background: #27282e;

  img {
    width: 100%;
    height: 68px;
    object-fit: contain;
    background: #18191d;
    border-radius: 3px;
  }
}

.ref-card-name {
  overflow: hidden;
  font-size: 10px;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ref-check {
  position: absolute;
  top: 6px;
  right: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  color: #18191d;
  background: var(--accent);
  border-radius: 50%;
}

.action-stack {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 6px;
}

.review-btn {
  color: #8ee8ba;
  border-color: #36684f;
  background: #20362b;
}
</style>
