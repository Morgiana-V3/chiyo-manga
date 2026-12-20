<template>
  <section class="view--annotation-inspector inspector annotation-inspector content-section">
    <div class="section-heading">
      <h2 class="section-title">修图批注 #{{ annotation.index }}</h2>
      <span
        class="status-pill item-text"
        :class="{
          'is-status-running': annotation.status === 'running',
          'is-status-queued': annotation.status === 'queued',
          'is-status-ready': annotation.status === 'ready',
          'is-status-adopted': annotation.status === 'adopted',
          'is-status-failed': annotation.status === 'failed',
        }"
      >
        {{ statusText[annotation.status] }}
      </span>
    </div>

    <div class="meta-bar">
      <span class="item-text">
        坐标 ({{ Math.round(annotation.region.center[0] * 100) }}%,
        {{ Math.round(annotation.region.center[1] * 100) }}%)
      </span>
      <button
        class="icon-button control-btn"
        title="删除批注"
        aria-label="删除批注"
        @click="annotationService.removeAnnotation(annotation.id, pageId)"
      >
        <Trash2 :size="14" />
      </button>
    </div>

    <p
      v-if="annotation.errorMessage"
      class="inline-error desc-text"
      role="alert"
    >
      {{ annotation.errorMessage }}
    </p>

    <label class="field-label">
      归属漫画格
      <Dropdown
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
        class="toggle-option control-btn"
        type="button"
        :class="{ 'is-active': annotation.mode === 'local' }"
        :disabled="isBusyJob"
        @click="setMode('local')"
      >
        局部精准修补 (Mask)
      </button>
      <button
        class="toggle-option control-btn"
        type="button"
        :class="{ 'is-active': annotation.mode === 'whole-panel' }"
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
          class="toggle-option control-btn"
          type="button"
          :class="{ 'is-active': annotation.region.shape === 'circle' }"
          :disabled="isBusyJob"
          @click="setShape('circle')"
        >
          圆形范围
        </button>
        <button
          class="toggle-option control-btn"
          type="button"
          :class="{ 'is-active': annotation.region.shape === 'rect' }"
          :disabled="isBusyJob"
          @click="setShape('rect')"
        >
          矩形范围
        </button>
      </div>
      <label
        v-if="annotation.region.shape === 'circle'"
        class="field-label"
      >
        修改半径 · {{ Math.round((annotation.region.radius ?? 0.15) * 100) }}%
        <input
          class="field-input"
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
        <label class="field-label">
          宽度 · {{ Math.round(annotation.region.rect[2] * 100) }}%
          <input
            class="field-input"
            type="range"
            min="0.08"
            max="0.95"
            step="0.02"
            :disabled="isBusyJob"
            :value="annotation.region.rect[2]"
            @input="updateRectExtent('w', $event)"
          />
        </label>
        <label class="field-label">
          高度 · {{ Math.round(annotation.region.rect[3] * 100) }}%
          <input
            class="field-input"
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
      <small class="tip-text">提示：选区外像素由软件强制锁死，GPT 不会污染画面其他区域。</small>
    </div>

    <label class="field-label">
      修改提示词
      <textarea
        v-model="promptDraft"
        class="memo-input"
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
        class="chip control-btn"
        :disabled="isBusyJob"
        @click="applyPreset(preset.text)"
      >
        <Sparkles :size="11" />{{ preset.label }}
      </button>
    </div>

    <label class="field-label">
      需保留内容（可选）
      <input
        v-model="preserveDraft"
        class="field-input"
        :disabled="isBusyJob"
        placeholder="例如：保留原有视线方向、背景网点和线条粗细"
        @blur="commitPreserve"
      />
    </label>

    <div class="section-heading subsection">
      <h3 class="subsection-title">绑定参考素材（{{ annotation.references.length }}）</h3>
      <div class="mini-tabs">
        <button
          class="toggle-option control-btn"
          type="button"
          :class="{ 'is-active': refTab === 'library' }"
          @click="refTab = 'library'"
        >
          设定库
        </button>
        <button
          class="toggle-option control-btn"
          type="button"
          :class="{ 'is-active': refTab === 'panels' }"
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
          class="media-img"
          :width="thumbnailSize(refItem.assetId)?.width"
          :height="thumbnailSize(refItem.assetId)?.height"
          :src="assetUrl(refItem.assetId)"
          alt=""
        />
        <span class="ref-pill-label item-text">
          {{ assetById(refItem.assetId)?.name ?? '素材' }}
          <small
            v-if="refItem.viewId"
            class="tip-text"
          >
            ·
            {{
              assetById(refItem.assetId)?.referenceViews?.find((v) => v.id === refItem.viewId)
                ?.name ?? '局部视图'
            }}
          </small>
        </span>
        <button
          type="button"
          class="icon-button control-btn"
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
        class="muted desc-text"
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
          class="ref-card toggle-option control-btn"
          :class="{ 'is-active': isRefSelected(asset.id) }"
          :disabled="isBusyJob"
          @click="toggleReference(asset, refRoleFor(asset))"
        >
          <img
            class="media-img"
            :width="asset.width"
            :height="asset.height"
            :src="assetUrl(asset.id)"
            :alt="asset.name"
            loading="lazy"
          />
          <span class="ref-card-name item-text">{{ asset.name }}</span>
          <span
            v-if="isRefSelected(asset.id)"
            class="ref-check item-text"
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
            class="chip toggle-option control-btn"
            :class="{ 'is-active': isRefSelected(asset.id, view.id) }"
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
        class="muted desc-text"
      >
        暂无已定稿的相邻格。采用任意批注返图后，可在此勾选以保持跨格连贯。
      </p>
      <button
        v-for="item in adoptedPanelAssets"
        :key="item.asset.id"
        type="button"
        class="ref-card toggle-option control-btn"
        :class="{ 'is-active': isRefSelected(item.asset.id) }"
        :disabled="isBusyJob"
        @click="toggleReference(item.asset, 'panel')"
      >
        <img
          class="media-img"
          :width="item.asset.width"
          :height="item.asset.height"
          :src="assetUrl(item.asset.id)"
          :alt="item.label"
          loading="lazy"
        />
        <span class="ref-card-name item-text">{{ item.label }}</span>
        <span
          v-if="isRefSelected(item.asset.id)"
          class="ref-check item-text"
        >
          <Check :size="11" />
        </span>
      </button>
    </div>

    <label
      v-if="boundPanel?.draftFrame"
      class="field-label"
    >
      修图底图来源
      <Dropdown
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
        class="full-width control-btn"
        @click="annotationService.cancelAnnotationJobs(annotation.id, pageId)"
      >
        <StopCircle :size="14" />取消此任务
      </button>
      <button
        v-else
        type="button"
        class="primary full-width control-btn"
        :disabled="!annotation.panelId || !promptDraft.trim()"
        @click="submitThis"
      >
        <Send :size="14" />立即推送 GPT 修订
      </button>

      <button
        v-if="annotation.candidateAssetIds.length"
        type="button"
        class="full-width review-btn control-btn"
        @click="editorReview.reviewAnnotation(annotation.id, pageId)"
      >
        <Eye :size="14" />大图审稿对比与采用（{{ annotation.candidateAssetIds.length }} 版）
      </button>

      <div class="button-row">
        <button
          class="control-btn"
          type="button"
          :disabled="!annotation.panelId || isBusyJob"
          @click="exportPack"
        >
          <Download :size="13" />离线包
        </button>
        <button
          class="control-btn"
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

<script lang="ts" setup>
/** 编辑选中批注的指令、参考和作用范围，按任务状态开放可用操作。 */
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

import {
  thumbnailSize,
  editorFeedback,
  editorSession,
  assetUrl,
  referenceLibrary,
  state,
  annotationService,
  editorReview,
  commandService,
} from '@/renderer/src/service/editor'
import type { AnnotationReference, PageAnnotation } from '@/shared/review/annotations'
import type { Asset } from '@/shared/model'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{ pageId: string; annotation: PageAnnotation }>()
const page = computed(() => state.value?.project.pages.find((p) => p.id === props.pageId))
const patchAnnotation = (patch: Partial<PageAnnotation>) => {
  return annotationService.updateAnnotation(props.annotation.id, patch, props.pageId)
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

const commitPrompt = async () => {
  if (promptDraft.value === props.annotation.prompt) return true
  return (await patchAnnotation({ prompt: promptDraft.value })).success
}

const commitPreserve = async () => {
  const next = preserveDraft.value.trim()
  if (next === (props.annotation.preserve ?? '')) return true
  return (await patchAnnotation({ preserve: next })).success
}

const applyPreset = (text: string): void => {
  promptDraft.value = promptDraft.value.trim() ? `${promptDraft.value.trim()}\n${text}` : text
  void commitPrompt()
}

const changePanel = (id: string): void => {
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

const setMode = (mode: PageAnnotation['mode']): void => {
  void patchAnnotation({ mode })
}

const setShape = (shape: 'circle' | 'rect'): void => {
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

const updateRadius = (event: Event): void => {
  const radius = Number((event.target as HTMLInputElement).value)
  void patchAnnotation({
    region: { ...props.annotation.region, shape: 'circle', radius },
  })
}

const updateRectExtent = (axis: 'w' | 'h', event: Event): void => {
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

const isRefSelected = (assetId: string, viewId?: string): boolean => {
  return props.annotation.references.some(
    (item) => item.assetId === assetId && (item.viewId ?? '') === (viewId ?? ''),
  )
}

const toggleReference = (
  asset: Asset,
  role: AnnotationReference['role'],
  viewId?: string,
): void => {
  const current = props.annotation.references
  const hasEntry = isRefSelected(asset.id, viewId)
  const next = hasEntry
    ? current.filter(
        (item) => !(item.assetId === asset.id && (item.viewId ?? '') === (viewId ?? '')),
      )
    : [...current, { assetId: asset.id, ...(viewId ? { viewId } : {}), role }]
  void patchAnnotation({ references: next.slice(0, 12) })
}

const removeRefAt = (index: number): void => {
  const next = props.annotation.references.filter((_, i) => i !== index)
  void patchAnnotation({ references: next })
}

const assetById = (id: string): Asset | undefined => {
  return state.value?.project.assets.find((item) => item.id === id)
}

const refRoleFor = (asset: Asset): AnnotationReference['role'] => {
  if (asset.kind === 'artwork') {
    return 'panel'
  }
  if (asset.kind === 'outfit') {
    return 'character'
  }
  return asset.kind
}

const submitThis = async (): Promise<void> => {
  if (!(await commitPrompt())) return
  if (!(await commitPreserve()) || !props.annotation.panelId) {
    return
  }
  await annotationService.enqueueAnnotations([props.annotation.id], props.pageId)
}

const exportPack = async (): Promise<void> => {
  if (!page.value) {
    return
  }
  if (!(await commitPrompt())) return
  if (!(await commitPreserve())) {
    return
  }
  await commandService.run(async () => {
    const filePath = await window.chiyo.annotationExportPack(props.pageId, props.annotation.id)
    if (filePath) {
      editorFeedback.notify(`批注编辑包已导出：${filePath}`)
    }
  })
}

const importResult = async (): Promise<void> => {
  const {
    pageId,
    annotation: { id: annotationId },
  } = props
  await commandService.run(async () => {
    const before = props.annotation.candidateAssetIds.at(-1)
    editorSession.applyReply(await window.chiyo.annotationImportResult(pageId, annotationId))
    const imported = state.value?.project.pages
      .find((p) => p.id === pageId)
      ?.annotations?.find((a) => a.id === annotationId)
      ?.candidateAssetIds.at(-1)
    if (imported && imported !== before) {
      editorFeedback.notify('已导入返图')
      editorReview.reviewAnnotation(annotationId, pageId)
    }
  })
}
</script>

<style lang="less" scoped>
:where(.view--annotation-inspector) {
  &.annotation-inspector {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .meta-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 11px;
    color: var(--text-muted);
  }

  .status-pill {
    padding: 2px 7px;
    border-radius: 10px;
    background: #383942;
    font-size: 10px;
    color: #d6d7e0;
  }

  :where(.status-pill).is-status-running,
  :where(.status-pill).is-status-queued {
    background: #223b52;
    color: #8cc9f8;
  }

  :where(.status-pill).is-status-ready {
    background: #1f4434;
    color: #7ee3af;
  }

  :where(.status-pill).is-status-adopted {
    background: #283f31;
    color: #a5e0b9;
  }

  :where(.status-pill).is-status-failed {
    background: #4e2629;
    color: #f3a1a5;
  }

  .inline-error {
    padding: 8px;
    border: 1px solid #6b353b;
    border-radius: 5px;
    background: #3d2226;
    font-size: 11px;
    color: #f5b4b7;
  }

  .segment-row {
    display: grid;
    gap: 6px;
    grid-template-columns: 1fr 1fr;
  }

  .scope-box {
    padding: 8px;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #212227;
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
    background: #2c2d34;
    font-size: 10px;
  }

  .mini-tabs {
    display: flex;
    gap: 4px;

    .control-btn {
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
    border: 1px solid #59444f;
    border-radius: 5px;
    background: #2f2a30;

    .media-img {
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
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .ref-picker-grid {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    max-height: 210px;
    padding: 4px;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: #1f2025;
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

    .media-img {
      width: 100%;
      height: 68px;
      object-fit: contain;
      border-radius: 3px;
      background: #18191d;
    }
  }

  .ref-card-name {
    overflow: hidden;
    font-size: 10px;
    text-align: left;
    white-space: nowrap;
    text-overflow: ellipsis;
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
    border-radius: 50%;
    background: var(--accent);
    color: #18191d;
  }

  .action-stack {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 6px;
  }

  .review-btn {
    border-color: #36684f;
    background: #20362b;
    color: #8ee8ba;
  }
}
</style>
