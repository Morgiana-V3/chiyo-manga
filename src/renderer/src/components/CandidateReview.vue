<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import AppSelect from './AppSelect.vue'
import DesignComparison from './DesignComparison.vue'
import { computed, onMounted, ref } from 'vue'
import { state, assetUrl, execute, page, placeAsset } from '../editor'
const props = defineProps<{ assetId: string; targetLayerId?: string; sourceAssetId?: string }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const position = ref(50)
const generation = state.value?.project.generations.find(
  (record) =>
    record.resultAssetId === props.assetId && record.input.targetLayerId === props.targetLayerId,
)
const regionId = ref(generation?.input.regionId ?? '')
const target = computed(() => page.value?.layers.find((layer) => layer.id === props.targetLayerId))
const sourceId = props.sourceAssetId ?? target.value?.assetId
const candidate = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === props.assetId),
)
const source = computed(() => state.value?.project.assets.find((asset) => asset.id === sourceId))
const composition = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === generation?.input.compositionAssetId),
)
const stale = computed(
  () => !!props.targetLayerId && (!target.value || target.value.assetId !== sourceId),
)
const mismatched = computed(
  () =>
    !!source.value &&
    !!candidate.value &&
    (source.value.width !== candidate.value.width ||
      source.value.height !== candidate.value.height),
)
async function applyPatch(): Promise<void> {
  if (!target.value || !sourceId || !regionId.value) return
  const newLayerId = crypto.randomUUID()
  await execute({
    type: 'image.patch',
    id: target.value.id,
    sourceAssetId: sourceId,
    assetId: props.assetId,
    regionId: regionId.value,
    newLayerId,
  })
  if (page.value?.layers.some((layer) => layer.id === newLayerId)) {
    close()
  }
}
async function adopt(): Promise<void> {
  if (target.value?.kind === 'image' && sourceId) {
    await execute({
      type: 'image.replace',
      id: target.value.id,
      sourceAssetId: sourceId,
      assetId: props.assetId,
    })
    if (target.value.assetId !== props.assetId) return
  } else if (candidate.value && !(await placeAsset(candidate.value, target.value))) return
  close()
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="candidate-dialog"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <div class="section-heading">
      <h2>比较画稿候选</h2>
      <button @click="close()">关闭</button>
    </div>
    <div class="candidate-images">
      <figure v-if="composition">
        <img
          :src="assetUrl(composition.id)"
          alt="构图草稿"
        />
        <figcaption>构图草稿 · {{ composition.name }}</figcaption>
      </figure>
      <figure v-if="source">
        <img
          :src="assetUrl(source.id)"
          alt="修改前原图"
        />
        <figcaption>原图 · {{ source.name }}</figcaption>
      </figure>
      <figure v-if="candidate">
        <img
          :src="assetUrl(candidate.id)"
          alt="修改后候选"
        />
        <figcaption>候选 · {{ candidate.name }}</figcaption>
      </figure>
    </div>
    <DesignComparison
      :candidate-id="assetId"
      :target="target"
    />
    <template v-if="source && candidate && !mismatched">
      <label
        >叠加比较 · 候选覆盖 {{ position }}%<input
          v-model.number="position"
          type="range"
          min="0"
          max="100"
      /></label>
      <div
        class="candidate-overlay"
        :style="{ aspectRatio: `${source.width} / ${source.height}` }"
      >
        <img
          :src="assetUrl(source.id)"
          alt="原图对照"
        /><img
          :src="assetUrl(candidate.id)"
          alt="滑动显示候选"
          :style="{ clipPath: `inset(0 ${100 - position}% 0 0)` }"
        />
      </div>
    </template>
    <p
      v-if="stale"
      role="alert"
    >
      目标画稿已变化或不在当前页。请切回目标页并重新比较，避免覆盖其他编辑。
    </p>
    <p
      v-if="mismatched"
      role="alert"
    >
      图片尺寸不同，不能保留选区直接替换。请从素材库作为新图层放入。
    </p>
    <div
      v-if="target?.regions?.length && !target.imageMask && source && !mismatched"
      class="button-row"
    >
      <label
        >局部修稿<AppSelect
          v-model="regionId"
          aria-label="局部修稿"
          :options="[
            { value: '', label: '选择需要贴回的选区' },
            ...(target.regions ?? []).map((r) => ({ value: r.id, label: r.name })),
          ]"
      /></label>
      <button
        :disabled="!regionId || stale || state?.busy"
        @click="applyPatch"
      >
        仅贴回此选区
      </button>
    </div>
    <p class="muted">采用时保留图层位置、格框裁切和选区；原版本可在属性中恢复。</p>
    <div class="button-row">
      <button
        class="primary"
        :disabled="state?.busy || stale || mismatched"
        @click="adopt"
      >
        {{ target?.kind === 'panel' ? '放入目标格' : '采用此候选' }}</button
      ><button @click="close()">保留原稿</button>
    </div>
  </dialog>
</template>
<style scoped lang="less">
.candidate-dialog {
  width: min(1000px, 88vw);
  max-height: 88vh;
  overflow: auto;
  scrollbar-gutter: stable;
  padding: 20px;
  border: 1px solid #55515a;
  border-radius: 10px;
  color: #e7e3e7;
  background: #25262b;
}

.candidate-dialog::backdrop {
  background: rgb(0 0 0 / 65%);
}

.candidate-images {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}

.candidate-images figure {
  margin: 0;
}

.candidate-images img {
  width: 100%;
  height: 240px;
  object-fit: contain;
  background: #191a1e;
}

.candidate-images figcaption {
  padding: 8px 0;
}

.candidate-overlay {
  position: relative;
  width: min(100%, 520px);
  margin: 12px auto;
}

.candidate-overlay img {
  position: absolute;
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
