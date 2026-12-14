<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Clock3, Lasso, X } from 'lucide-vue-next'
import { defaultBinding } from '../../../shared/book-spreads'
import type { Layer, Page } from '../../../shared/model'
import { readingPanels } from '../../../shared/panel-order'
import { applyImageAction } from '../../../shared/region-actions'
import { composition } from '../board/composition-context'
import {
  availableRegionPanels,
  patchRegion,
  regionBusy,
  regionLayer,
  regionMode,
  regionReady,
  startRegion,
} from '../board/use-art-region'
import { activeRegion, assetUrl, candidateReview, referenceLibrary, state } from '../editor'
import AppSelect from './AppSelect.vue'
import PanelMap from './PanelMap.vue'

const props = defineProps<{ page: Page; layer: Layer }>()
const kinds = [
  { value: 'character', label: '人物' },
  { value: 'prop', label: '道具' },
  { value: 'background', label: '背景' },
  { value: 'other', label: '其他' },
] as const
const panel = ref('')
const picking = ref(false)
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
  if (!project || !picking.value || !r || !solid.value || !target.value || !props.layer.assetId)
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
function name(e: Event) {
  const field = e.target as HTMLInputElement
  const text = field.value.trim()
  if (!text || text === activeRegion.value?.name) {
    field.value = activeRegion.value?.name ?? ''
    return
  }
  void patchRegion({ name: text })
}
function toggleReference(id: string) {
  const refs = activeRegion.value?.referenceIds
  if (!refs || !id) return
  void patchRegion({
    referenceIds: refs.includes(id) ? refs.filter((entry) => entry !== id) : [...refs, id],
  })
}
function compare(assetId: string) {
  candidateReview.value = {
    assetId,
    targetLayerId: props.layer.id,
    sourceAssetId: props.layer.assetId,
  }
}
function toggle() {
  if (regionMode.value) composition.tool = 'select'
  else startRegion()
}
watch([() => activeRegion.value?.id, solid, regionMode], () => {
  panel.value = ''
  picking.value = false
})
</script>

<template>
  <template v-if="!layer.imageMask">
    <button
      :aria-pressed="regionMode"
      :disabled="!regionReady || regionBusy"
      aria-keyshortcuts="l"
      :title="regionReady ? '在画稿上圈选或框选' : '请选择可见且未锁定的画稿'"
      @click="toggle"
    >
      <Lasso :size="15" />{{ regionMode ? '完成圈选' : '圈选修稿'
      }}<span v-if="!regionMode && layer.regions?.length">· {{ layer.regions.length }}</span
      ><kbd>L</kbd>
    </button>
    <section
      v-if="regionMode"
      class="mark-options"
      aria-label="画稿选区属性"
    >
      <p v-if="!activeRegion">在画稿上拖动圈出轮廓。按住 Shift 拖出矩形。松手保存，可撤销。</p>
      <template v-else>
        <div class="mark-fields">
          <label
            >选区名称<input
              :key="activeRegion.id"
              maxlength="200"
              :value="activeRegion.name"
              @change="name"
          /></label>
          <label
            >对象<AppSelect
              :options="kinds"
              :model-value="activeRegion.kind"
              aria-label="选区对象"
              @update:model-value="patchRegion({ kind: $event })"
          /></label>
        </div>
        <p v-if="activeRegion.inverted">已反选，导出蒙版会选中整张源图中轮廓以外的部分。</p>
        <div
          v-else-if="activeRegion.holes?.length"
          class="holes"
        >
          已挖空 {{ activeRegion.holes.length }} 处
          <button @click="patchRegion({ holes: activeRegion.holes.slice(0, -1) })">
            撤回上一处
          </button>
        </div>
        <p v-else>按 Alt 拖动可保护局部。按 Enter 预览 AI 修稿设置。</p>
        <template v-if="availableRegionPanels.length && solid">
          <button
            class="wide"
            :aria-expanded="picking"
            @click="picking = !picking"
          >
            {{ picking ? '收起特写预览' : '放入其他格作为特写' }}
          </button>
          <div
            v-if="picking && state"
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
            <p>点选目标格，按选区外接矩形填满格框。原有画稿保留在下方。</p>
            <button
              class="wide"
              :disabled="!target || regionBusy"
              @click="target && regionLayer({ panel: target })"
            >
              {{ target ? '放入第 ' + (sequence.indexOf(target.id) + 1) + ' 格' : '请选择目标格' }}
            </button>
          </div>
        </template>
        <details>
          <summary>对象状态与参考</summary>
          <label
            >服装与当前状态<input
              :value="activeRegion.state"
              placeholder="如校服、未戴眼镜"
              maxlength="1000"
              @change="patchRegion({ state: ($event.target as HTMLInputElement).value })"
          /></label>
          <label
            >修改与保留要求<textarea
              :value="activeRegion.notes"
              rows="2"
              maxlength="5000"
              @change="patchRegion({ notes: ($event.target as HTMLTextAreaElement).value })"
            />
          </label>
          <AppSelect
            v-if="references.length && activeRegion.referenceIds.length < 30"
            :options="references"
            model-value=""
            aria-label="添加选区参考"
            @update:model-value="toggleReference"
            >绑定参考素材</AppSelect
          >
          <div
            v-for="id in activeRegion.referenceIds"
            :key="id"
            class="reference"
          >
            <img
              :src="assetUrl(id)"
              alt=""
            /><span>{{ assets.get(id)?.name }} · v{{ assets.get(id)?.version }}</span>
            <button
              class="icon-button"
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
    class="versions"
  >
    <summary>画稿历史版本 · {{ versions.length }}</summary>
    <p>点选版本进行比较，确认后再恢复。</p>
    <button
      v-for="asset in versions"
      :key="asset.id"
      class="version"
      @click="compare(asset.id)"
    >
      <img
        :src="assetUrl(asset.id)"
        alt=""
      /><span>{{ asset.name }} · v{{ asset.version }}</span
      ><Clock3 :size="14" />
    </button>
  </details>
</template>

<style scoped lang="less">
.mark-options {
  display: grid;
  gap: 9px;
  padding: 10px 0;
  margin: 4px 0 8px;
  border-bottom: 1px solid var(--line);
}

.mark-options p,
.versions p {
  color: var(--text-muted);
  line-height: 1.6;
  font-size: 12px;
}

.mark-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(76px, 34%);
  gap: 8px;
}

.mark-fields label {
  min-width: 0;
  margin: 0;
}

.mark-fields input {
  min-width: 0;
  width: 100%;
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

.reference img,
.version img {
  width: 32px;
  height: 34px;
  object-fit: cover;
}

.reference span,
.version span {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
</style>
