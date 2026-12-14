<script setup lang="ts">
import AppSelect from './AppSelect.vue'
import { computed, ref } from 'vue'
import { assetLabels, type Layer } from '../../../shared/model'
import { assetUrl, page, state } from '../editor'
import ReferenceCropPreview from './ReferenceCropPreview.vue'
const props = defineProps<{ candidateId: string; target?: Layer; label: string }>()
const chosenId = ref('')
const showSheet = ref(false)
const generation = computed(() =>
  state.value?.project.generations.find((r) => r.resultAssetId === props.candidateId),
)
const references = computed(() => {
  const project = state.value?.project
  if (!project) return []
  const frame = page.value?.layers.find((layer) => layer.id === props.target?.parentId)
  const ids = new Set([
    ...(props.target?.referenceIds ?? []),
    ...(frame?.referenceIds ?? []),
    ...(props.target?.regions ?? []).flatMap((region) => region.referenceIds),
    ...(generation.value?.input.referenceIds ?? []),
    ...(generation.value?.input.subjects ?? []).flatMap((subject) =>
      subject.designId ? [subject.designId] : [],
    ),
  ])
  return project.assets.filter((asset) => ids.has(asset.id))
})
const reference = computed(
  () => references.value.find((asset) => asset.id === chosenId.value) ?? references.value[0],
)
const sentCrop = computed(() =>
  generation.value?.input.referenceCrops?.find((c) => c.assetId === reference.value?.id),
)
defineExpose({ available: computed(() => !!reference.value) })
</script>
<template>
  <div
    v-if="reference"
    class="design-comparison"
  >
    <label
      >核对设计稿
      <AppSelect
        aria-label="对照设定图"
        :model-value="reference.id"
        :options="
          references.map((a) => ({
            value: a.id,
            label: assetLabels[a.kind] + ' · ' + a.name + ' · v' + a.version,
          }))
        "
        @update:model-value="chosenId = $event"
      />
    </label>
    <label v-if="sentCrop"
      ><input
        v-model="showSheet"
        type="checkbox"
      />查看完整设计稿</label
    >
    <div class="design-pair">
      <figure>
        <ReferenceCropPreview
          v-if="sentCrop && !showSheet"
          :asset="reference"
          :crop="sentCrop"
          label="生成时采用的参考取景"
        />
        <img
          v-else
          :src="assetUrl(reference.id)"
          :alt="reference.name"
        />
        <figcaption>
          {{ reference.name }} · v{{ reference.version
          }}{{ sentCrop && !showSheet ? ' · ' + sentCrop.name : '' }}
        </figcaption>
      </figure>
      <figure>
        <img
          :src="assetUrl(candidateId)"
          :alt="label"
        />
        <figcaption>{{ label }}</figcaption>
      </figure>
    </div>
    <p v-if="reference.notes">{{ reference.notes }}</p>
  </div>
</template>
<style scoped lang="less">
.design-comparison {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  grid-template-rows: auto minmax(0, 1fr) auto;
  height: 100%;
  gap: 12px;
}

.design-comparison > label {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 10px;
  min-width: 0;
  white-space: nowrap;
}

.design-comparison p {
  margin: 0;
  grid-column: 1 / -1;
  max-height: 15vh;
  white-space: pre-wrap;
  overflow: auto;
  overflow-wrap: anywhere;
  color: var(--text-muted);
}

.design-pair {
  display: grid;
  grid-column: 1 / -1;
  grid-row: 2;
  min-height: 0;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.design-pair figure {
  min-height: 0;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto;
  grid-template-columns: minmax(0, 1fr);
  margin: 0;
}

.design-pair img,
.design-pair svg {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #191a1e;
}

.design-pair figcaption {
  padding: 6px 0;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
