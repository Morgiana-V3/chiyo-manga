<template>
  <template v-if="!layer.imageMask">
    <button
      class="view--region-inspector control-btn"
      :aria-pressed="isRegionMode"
      :disabled="!isRegionReady || isRegionBusy"
      aria-keyshortcuts="l"
      :title="isRegionReady ? '在画稿上圈选或框选' : '请选择可见且未锁定的画稿'"
      @click="toggle"
    >
      <Lasso :size="15" />{{ isRegionMode ? '完成圈选' : '圈选修稿'
      }}<span
        v-if="!isRegionMode && layer.regions?.length"
        class="item-text"
        >· {{ layer.regions.length }}</span
      ><kbd class="shortcut-key">L</kbd>
    </button>
    <section
      v-if="isRegionMode"
      class="view--region-inspector mark-options content-section"
      aria-label="画稿选区属性"
    >
      <p
        v-if="!activeRegion"
        class="desc-text"
      >
        在画稿上拖动圈出轮廓。按住 Shift 拖出矩形。松手保存，可撤销。
      </p>
      <template v-else>
        <div class="mark-fields">
          <label class="field-label"
            >选区名称<input
              :key="activeRegion.id"
              class="field-input"
              maxlength="200"
              :value="activeRegion.name"
              @change="name"
          /></label>
          <label class="field-label"
            >对象<Dropdown
              :options="kinds"
              :model-value="activeRegion.kind"
              aria-label="选区对象"
              @update:model-value="regionService.patchRegion({ kind: $event })"
          /></label>
        </div>
        <p
          v-if="activeRegion.inverted"
          class="desc-text"
        >
          已反选，导出蒙版会选中整张源图中轮廓以外的部分。
        </p>
        <div
          v-else-if="activeRegion.holes?.length"
          class="holes"
        >
          已挖空 {{ activeRegion.holes.length }} 处
          <button
            class="control-btn"
            @click="regionService.patchRegion({ holes: activeRegion.holes.slice(0, -1) })"
          >
            撤回上一处
          </button>
        </div>
        <p
          v-else
          class="desc-text"
        >
          按 Alt 拖动可保护局部。按 Enter 预览 AI 修稿设置。
        </p>
        <template v-if="availableRegionPanels.length && solid">
          <button
            class="wide control-btn"
            :aria-expanded="isPicking"
            @click="isPicking = !isPicking"
          >
            {{ isPicking ? '收起特写预览' : '放入其他格作为特写' }}
          </button>
          <div
            v-if="isPicking && state"
            class="detail"
          >
            <div class="map">
              <PanelMap
                :page="preview"
                :assets="state.project.assets"
                :panels="availableRegionPanels"
                :sequence="sequence"
                :active="target?.id"
                @choose="panel = $event.id"
              />
            </div>
            <p class="desc-text">点选目标格，按选区外接矩形填满格框。原有画稿保留在下方。</p>
            <button
              class="wide control-btn"
              :disabled="!target || isRegionBusy"
              @click="addRegion"
            >
              {{ target ? '放入第 ' + (sequence.indexOf(target.id) + 1) + ' 格' : '请选择目标格' }}
            </button>
          </div>
        </template>
        <details class="disclosure">
          <summary class="disclosure-title">对象状态与参考</summary>
          <label class="field-label"
            >服装与当前状态<input
              class="field-input"
              :value="activeRegion.state"
              placeholder="如校服、未戴眼镜"
              maxlength="1000"
              @change="
                regionService.patchRegion({ state: ($event.target as HTMLInputElement).value })
              "
          /></label>
          <label class="field-label"
            >修改与保留要求<textarea
              class="memo-input"
              :value="activeRegion.notes"
              rows="2"
              maxlength="5000"
              @change="
                regionService.patchRegion({ notes: ($event.target as HTMLTextAreaElement).value })
              "
            />
          </label>
          <Dropdown
            v-if="references.length && activeRegion.referenceIds.length < 30"
            :options="references"
            model-value=""
            aria-label="添加选区参考"
            @update:model-value="toggleReference"
            >绑定参考素材</Dropdown
          >
          <div
            v-for="id in activeRegion.referenceIds"
            :key="id"
            class="reference"
          >
            <img
              class="media-img"
              :width="thumbnailSize(id)?.width"
              :height="thumbnailSize(id)?.height"
              :src="assetUrl(id)"
              alt=""
            /><span class="item-text"
              >{{ assets.get(id)?.name }} · v{{ assets.get(id)?.version }}</span
            >
            <button
              class="icon-button control-btn"
              :aria-label="'解除参考 ' + assets.get(id)?.name"
              @click="toggleReference(id)"
            >
              <X :size="14" />
            </button>
          </div>
        </details>
      </template>
    </section>
  </template>
  <details
    v-if="versions.length"
    class="view--region-inspector versions disclosure"
  >
    <summary class="disclosure-title">画稿历史版本 · {{ versions.length }}</summary>
    <p class="desc-text">点选版本进行比较，确认后再恢复。</p>
    <button
      v-for="asset in versions"
      :key="asset.id"
      class="version control-btn"
      @click="compare(asset.id)"
    >
      <img
        class="media-img"
        :width="asset.width"
        :height="asset.height"
        :src="assetUrl(asset.id)"
        alt=""
      /><span class="item-text">{{ asset.name }} · v{{ asset.version }}</span
      ><Clock3 :size="14" />
    </button>
  </details>
</template>

<script lang="ts" setup>
/** 编辑选区的轮廓与使用方式，提供蒙版、裁切和局部操作入口。 */
import { computed, ref, watch } from 'vue'
import { Clock3, Lasso, X } from 'lucide-vue-next'

import { compositionService } from '@/renderer/src/store/composition-context'
import {
  thumbnailSize,
  editorReview,
  activeRegion,
  assetUrl,
  referenceLibrary,
  state,
} from '@/renderer/src/service/editor'
import { defaultBinding } from '@/shared/book/book-spreads'
import type { Layer, Page } from '@/shared/model'
import { readingPanels } from '@/shared/panel/panel-order'
import { applyImageAction } from '@/shared/artwork/region-actions'
import {
  availableRegionPanels,
  isRegionBusy,
  isRegionMode,
  isRegionReady,
  regionService,
} from '@/renderer/src/hook/artwork'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import PanelMap from '@/renderer/src/view/storyboard/PanelMap.vue'

const props = defineProps<{ page: Page; layer: Layer }>()
const kinds = [
  { value: 'character', label: '人物' },
  { value: 'prop', label: '道具' },
  { value: 'background', label: '背景' },
  { value: 'other', label: '其他' },
] as const
const panel = ref('')
const isPicking = ref(false)
const sequence = computed(() =>
  readingPanels(props.page, (state.value?.project.binding ?? defaultBinding).direction).map(
    (p) => p.id,
  ),
)
const target = computed(() => availableRegionPanels.value.find((p) => p.id === panel.value))
const assets = computed(() => new Map(state.value?.project.assets.map((a) => [a.id, a])))
const versions = computed(() =>
  [...(props.layer.imageVersions ?? [])].reverse().flatMap((id) => assets.value.get(id) ?? []),
)
const references = computed(() =>
  referenceLibrary.value
    .filter((a) => !activeRegion.value?.referenceIds.includes(a.id))
    .map((a) => ({ value: a.id, label: a.name + ' · v' + a.version })),
)
const solid = computed(
  () => activeRegion.value && !activeRegion.value.inverted && !activeRegion.value.holes?.length,
)
const previewId = crypto.randomUUID()
const preview = computed(() => {
  const project = state.value?.project
  const r = activeRegion.value
  if (!project || !isPicking.value || !r || !solid.value || !target.value || !props.layer.assetId)
    return props.page
  const paper = { ...props.page, layers: [...props.page.layers] }
  applyImageAction(project, paper, {
    type: 'region.to-panel',
    id: props.layer.id,
    regionId: r.id,
    sourceAssetId: props.layer.assetId,
    panelId: target.value.id,
    newLayerId: previewId,
  })
  return paper
})
const name = (e: Event) => {
  const field = e.target as HTMLInputElement
  const text = field.value.trim()
  if (!text || text === activeRegion.value?.name) {
    field.value = activeRegion.value?.name ?? ''
    return
  }
  void regionService.patchRegion({ name: text })
}
const toggleReference = (id: string) => {
  const refs = activeRegion.value?.referenceIds
  if (!refs || !id) return
  void regionService.patchRegion({
    referenceIds: refs.includes(id) ? refs.filter((entry) => entry !== id) : [...refs, id],
  })
}
const compare = (assetId: string) => {
  editorReview.setCandidate({
    assetId,
    targetLayerId: props.layer.id,
    sourceAssetId: props.layer.assetId,
  })
}
const toggle = () => {
  if (isRegionMode.value) {
    compositionService.selectTool('select')
  } else {
    regionService.startRegion()
  }
}
watch([() => activeRegion.value?.id, solid, isRegionMode], () => {
  panel.value = ''
  isPicking.value = false
})

const addRegion = () => {
  if (target.value) {
    regionService.createRegionLayer({ panel: target.value })
  }
}
</script>

<style lang="less" scoped>
:where(.view--region-inspector) {
  &.mark-options {
    display: grid;
    gap: 9px;
    padding: 10px 0;
    margin: 4px 0 8px;
    border-bottom: 1px solid var(--line);
  }

  &.mark-options .desc-text,
  &.versions .desc-text {
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.6;
  }

  .mark-fields {
    display: grid;
    gap: 8px;
    grid-template-columns: minmax(0, 1fr) minmax(76px, 34%);
  }

  .mark-fields .field-label {
    min-width: 0;
    margin: 0;
  }

  .mark-fields .field-input {
    width: 100%;
    min-width: 0;
  }

  .holes {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .wide,
  .version {
    width: 100%;
  }

  .detail {
    display: grid;
    gap: 8px;
  }

  .map {
    height: 205px;
  }

  .reference,
  .version {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
    text-align: left;
  }

  .reference .media-img,
  .version .media-img {
    width: 32px;
    height: 34px;
    object-fit: cover;
  }

  .reference .item-text,
  .version .item-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
