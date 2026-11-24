<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import SampleRepair from './SampleRepair.vue'
import CutoutTone from './CutoutTone.vue'
import { isLayerLocked } from '../../../shared/layers'
import type { Region } from '../../../shared/regions'
import {
  state,
  page,
  selected,
  activeRegion,
  activeRegionId,
  execute,
  regionGenerationRequest,
  assetUrl,
  run,
  notice,
} from '../editor'
const targetPanelId = ref('')
const sampling = ref(false)
const toning = ref(false)
const source = computed(() =>
  state.value?.project.assets.find((a) => a.id === selected.value?.assetId),
)
watch([() => selected.value?.id, () => activeRegion.value?.id, () => source.value?.id], () => {
  sampling.value = false
  toning.value = false
})
const panels = computed(() => {
  const layers = page.value?.layers ?? []
  return layers.filter((layer) => layer.kind === 'panel' && !isLayerLocked(layers, layer))
})
function placeDetail() {
  if (
    !selected.value?.assetId ||
    !activeRegion.value ||
    !panels.value.some((panel) => panel.id === targetPanelId.value)
  )
    return
  void execute({
    type: 'region.to-panel',
    id: selected.value.id,
    sourceAssetId: selected.value.assetId,
    regionId: activeRegion.value.id,
    panelId: targetPanelId.value,
    newLayerId: crypto.randomUUID(),
  })
}
const references = computed(
  () =>
    state.value?.project.assets.filter((asset) =>
      ['character', 'outfit', 'prop', 'scene', 'style'].includes(asset.kind),
    ) ?? [],
)
function setTool(tool: 'region' | 'region-erase'): void {
  window.chiyoSetView({ tool })
}
function update(patch: Partial<Region>): void {
  if (selected.value && activeRegion.value)
    void execute({
      type: 'region.set',
      id: selected.value.id,
      region: { ...activeRegion.value, ...patch },
    })
}
function bind(event: Event): void {
  const value = (event.target as HTMLSelectElement).value
  if (value && activeRegion.value)
    update({ referenceIds: [...new Set([...activeRegion.value.referenceIds, value])] })
}
async function exportMask(): Promise<void> {
  if (!selected.value || !activeRegion.value) return
  const layerId = selected.value.id
  const regionId = activeRegion.value.id
  await run(async () => {
    const path = await window.chiyo.exportMask(layerId, regionId)
    if (path) notice.value = `蒙版已导出：${path}`
  })
}
const inkDensity = ref(0.64)
function extract(density?: number): void {
  if (selected.value && activeRegion.value)
    void execute({
      type: 'layer.extract',
      inkDensity: density,
      id: selected.value.id,
      regionId: activeRegion.value.id,
      newLayerId: crypto.randomUUID(),
    })
}
function generate(): void {
  regionGenerationRequest.value += 1
  window.chiyoSetView({ rightTab: 'generation', tool: 'select' })
}
function remove(): void {
  if (selected.value && activeRegion.value)
    void execute({ type: 'region.remove', id: selected.value.id, regionId: activeRegion.value.id })
}
function restore(assetId: string): void {
  if (selected.value?.assetId)
    void execute({
      type: 'image.replace',
      id: selected.value.id,
      sourceAssetId: selected.value.assetId,
      assetId,
    })
}
</script>
<template>
  <div
    v-if="selected?.kind === 'image'"
    class="region-inspector"
  >
    <div class="section-heading subsection">
      <h3>画稿选区</h3>
      <span class="muted">{{ selected.regions?.length ?? 0 }} / 32</span>
    </div>
    <button
      class="full-width"
      @click="setTool('region')"
    >
      圈选人物或物体 · R
    </button>
    <p class="muted">拖动圈出轮廓，松手保存。选区跟随画稿，不会自动识别或补画遮挡部分。</p>
    <label
      >当前选区<select v-model="activeRegionId">
        <option :value="undefined">选择要编辑的选区</option>
        <option
          v-for="region in selected.regions ?? []"
          :key="region.id"
          :value="region.id"
        >
          {{ region.name }}
        </option>
      </select></label
    >
    <template v-if="activeRegion">
      <label
        >选区名称<input
          :value="activeRegion.name"
          @change="update({ name: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        >对象类型<select
          :value="activeRegion.kind"
          @change="update({ kind: ($event.target as HTMLSelectElement).value as Region['kind'] })"
        >
          <option value="character">人物</option>
          <option value="prop">道具</option>
          <option value="background">背景</option>
          <option value="other">其他</option>
        </select></label
      >
      <label
        >服装与当前状态<input
          :value="activeRegion.state"
          placeholder="例如：睡衣版 / 未戴眼镜"
          @change="update({ state: ($event.target as HTMLInputElement).value })"
      /></label>
      <label
        >修改与保留要求<textarea
          :value="activeRegion.notes"
          rows="2"
          placeholder="例如：只修改衣服，保留姿势和脸"
          @change="update({ notes: ($event.target as HTMLTextAreaElement).value })"
        />
      </label>
      <label
        >绑定具体参考<select
          :value="''"
          @change="bind"
        >
          <option value="">选择素材版本</option>
          <option
            v-for="asset in references"
            :key="asset.id"
            :value="asset.id"
          >
            {{ asset.name }} · v{{ asset.version }}
          </option>
        </select></label
      >
      <div
        v-for="id in activeRegion.referenceIds"
        :key="id"
        class="reference-row"
      >
        <img
          :src="assetUrl(id)"
          alt="选区参考素材"
        /><span>{{ references.find((asset) => asset.id === id)?.name ?? id }}</span
        ><button
          @click="
            update({ referenceIds: activeRegion.referenceIds.filter((entry) => entry !== id) })
          "
        >
          解除
        </button>
      </div>
      <div class="button-row">
        <button @click="setTool('region-erase')">圈去多余部分</button
        ><button @click="update({ inverted: !activeRegion.inverted })">
          {{ activeRegion.inverted ? '恢复正选' : '反选' }}</button
        ><button @click="update({ holes: [] })">清除挖空</button>
      </div>
      <p
        v-if="activeRegion.inverted"
        class="muted"
      >
        已反选：将修改或提取轮廓外的部分。
      </p>
      <div class="button-row">
        <button @click="extract()">提取为独立图层</button
        ><button @click="exportMask">导出蒙版 PNG</button
        ><button @click="generate">准备局部修改</button><button @click="remove">删除选区</button>
      </div>
      <template v-if="source && !selected.imageMask && !activeRegion.inverted">
        <button @click="sampling = true">从邻近纹理修补选区</button>
        <SampleRepair
          v-if="sampling"
          :layer="selected"
          :region="activeRegion"
          :asset="source"
          @close="sampling = false"
        />
      </template>
      <template v-if="!selected.imageMask && !activeRegion.inverted && !activeRegion.holes?.length">
        <label
          >特写目标格<select v-model="targetPanelId">
            <option value="">选择同页漫画格</option>
            <option
              v-for="panel in panels"
              :key="panel.id"
              :value="panel.id"
            >
              {{ panel.name }}
            </option>
          </select></label
        >
        <button
          :disabled="!panels.some((panel) => panel.id === targetPanelId)"
          @click="placeDetail"
        >
          用选区外接矩形填满目标格
        </button>
      </template>
      <label v-if="!selected.imageMask"
        >选区压暗 {{ Math.round(inkDensity * 100) }}%<input
          v-model.number="inkDensity"
          type="range"
          min=".05"
          max="1"
          step=".01"
      /></label>
      <button
        v-if="!selected.imageMask"
        @click="extract(inkDensity)"
      >
        建立局部压暗图层
      </button>
    </template>
    <template v-if="source && selected.sample && selected.imageMask">
      <button @click="sampling = true">调整取样修补</button>
      <SampleRepair
        v-if="sampling"
        :layer="selected"
        :region="selected.imageMask"
        :asset="source"
        @close="sampling = false"
      />
    </template>
    <template
      v-if="
        source &&
        source.kind !== 'artwork' &&
        selected.imageMask &&
        selected.sourceCrop &&
        !selected.sample
      "
    >
      <button @click="toning = true">调整贴片细节明暗</button>
      <CutoutTone
        v-if="toning"
        :key="selected.id"
        :asset="source"
        :layer="selected"
        @close="toning = false"
      />
    </template>
    <label>
      <input
        type="checkbox"
        :checked="selected.grayscale"
        @change="
          execute({
            type: 'layer.update',
            id: selected.id,
            patch: { grayscale: ($event.target as HTMLInputElement).checked },
          })
        "
      />{{ selected.imageMask ? '黑白贴片' : '黑白画稿' }}
    </label>
    <label v-if="selected.inkDensity !== undefined"
      >图层压暗 {{ Math.round(selected.inkDensity * 100) }}%<input
        type="range"
        min="0"
        max="1"
        step=".01"
        :value="selected.inkDensity"
        @change="
          execute({
            type: 'layer.update',
            id: selected.id,
            patch: { inkDensity: Number(($event.target as HTMLInputElement).value) },
          })
        "
    /></label>
    <template v-if="selected.imageVersions?.length"
      ><div class="section-heading subsection"><h3>画稿历史版本</h3></div>
      <button
        v-for="id in [...selected.imageVersions].reverse()"
        :key="id"
        class="full-width"
        @click="restore(id)"
      >
        恢复 {{ state?.project.assets.find((asset) => asset.id === id)?.name }}
      </button></template
    >
  </div>
</template>
<style scoped lang="less">
.region-inspector {
  display: grid;
  gap: 10px;
  padding-bottom: 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--line);
}

.reference-row {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
}

.reference-row img {
  width: 48px;
  height: 48px;
  object-fit: contain;
}

.reference-row span {
  overflow-wrap: anywhere;
}
</style>
