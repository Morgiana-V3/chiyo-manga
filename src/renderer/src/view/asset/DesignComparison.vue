<template>
  <div
    v-if="reference"
    class="view--design-comparison design-comparison"
  >
    <label class="field-label"
      >核对设计稿
      <Dropdown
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
    <label
      v-if="sentCrop"
      class="field-label"
      ><input
        v-model="isSheetVisible"
        class="field-input"
        type="checkbox"
      />查看完整设计稿</label
    >
    <div class="design-pair">
      <figure class="media-frame">
        <ReferenceCropPreview
          v-if="sentCrop && !isSheetVisible"
          :asset="reference"
          :crop="sentCrop"
          label="生成时采用的参考取景"
        />
        <img
          v-else
          class="media-img"
          :width="reference.width"
          :height="reference.height"
          :src="assetUrl(reference.id)"
          :alt="reference.name"
        />
        <figcaption class="media-caption">
          {{ reference.name }} · v{{ reference.version
          }}{{ sentCrop && !isSheetVisible ? ' · ' + sentCrop.name : '' }}
        </figcaption>
      </figure>
      <figure class="media-frame">
        <img
          class="media-img"
          :width="thumbnailSize(candidateId)?.width"
          :height="thumbnailSize(candidateId)?.height"
          :src="assetUrl(candidateId)"
          :alt="label"
        />
        <figcaption class="media-caption">{{ label }}</figcaption>
      </figure>
    </div>
    <p
      v-if="reference.notes"
      class="desc-text"
    >
      {{ reference.notes }}
    </p>
  </div>
</template>

<script lang="ts" setup>
/** 对照角色或物件的设计参考与画稿细节，标示需要复核的差异。 */
import { computed, ref } from 'vue'

import { thumbnailSize, assetUrl, page, state } from '@/renderer/src/service/editor'
import { assetLabels, type Layer } from '@/shared/model'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

import ReferenceCropPreview from './ReferenceCropPreview.vue'

const props = defineProps<{ candidateId: string; target?: Layer; label: string }>()
const chosenId = ref('')
const isSheetVisible = ref(false)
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

<style lang="less" scoped>
:where(.view--design-comparison) {
  &.design-comparison {
    display: grid;
    gap: 12px;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-rows: auto minmax(0, 1fr) auto;
    height: 100%;
  }

  &.design-comparison > .field-label {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 10px;
    min-width: 0;
    white-space: nowrap;
  }

  &.design-comparison .desc-text {
    grid-column: 1 / -1;
    max-height: 15vh;
    margin: 0;
    overflow: auto;
    color: var(--text-muted);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .design-pair {
    display: grid;
    gap: 16px;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-column: 1 / -1;
    grid-row: 2;
    min-height: 0;
  }

  .design-pair .media-frame {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
    min-height: 0;
    margin: 0;
  }

  .design-pair .media-img,
  .design-pair :where(.vector-img, .lucide) {
    width: 100%;
    height: 100%;
    object-fit: contain;
    background: #191a1e;
  }

  .design-pair .media-caption {
    padding: 6px 0;
    overflow: hidden;
    text-align: center;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
