<template>
  <section class="view--v5-references-panel recipe-group content-section">
    <div class="section-heading">
      <h3 class="subsection-title">图生图底图</h3>
      <button
        v-if="base"
        class="control-btn"
        @click="base = undefined"
      >
        移除底图
      </button>
    </div>
    <Dropdown
      :model-value="baseChoice?.key ?? ''"
      :disabled="!baseChoices.length"
      :options="[
        { value: '', label: baseChoices.length ? '选择项目素材' : '暂无底图，请先导入项目素材' },
        ...baseChoices.map((choice) => ({ value: choice.key, label: choice.name })),
      ]"
      aria-label="选择图生图底图"
      @update:model-value="chooseBase"
    />
    <div
      v-if="base && baseChoice"
      class="reference-row"
    >
      <div class="reference-thumb">
        <ReferenceCropPreview
          v-if="baseChoice.view"
          :asset="baseChoice.asset"
          :crop="baseChoice.view"
          :label="baseChoice.name"
        /><img
          v-else
          class="media-img"
          :width="thumbnailSize(base.assetId)?.width"
          :height="thumbnailSize(base.assetId)?.height"
          :src="assetUrl(base.assetId)"
          :alt="baseChoice.name"
        />
      </div>
      <Img2imgOptions
        :base="base"
        @change="base = { ...base, ...$event }"
      />
    </div>
    <div
      v-if="cropNotice"
      class="ref-position"
    >
      <span class="item-text">{{ cropNotice }}</span>
      <button
        class="control-btn"
        @click="emit('positions')"
      >
        查看取景
      </button>
    </div>
  </section>
  <section class="view--v5-references-panel recipe-group content-section">
    <div class="section-heading">
      <h3 class="subsection-title">精确参考</h3>
      <span class="info-pill item-text">{{ references.length }} / 6 · 附加 +{{ cost }} Anlas</span>
    </div>
    <p
      v-if="!references.length"
      class="muted desc-text"
    >
      从下方设定库选择参考图，或在画布中连接图片。
    </p>
    <div
      v-if="references.some((r) => r.role === 'character')"
      class="ref-position"
    >
      <span class="item-text">人物参考影响外观，角色站位引导构图。</span>
      <button
        class="control-btn"
        @click="emit('positions')"
      >
        {{ recipe.subjects.some((s) => s.center) ? '调整站位' : '设置站位' }}
      </button>
    </div>
    <div
      v-for="({ reference, image }, index) in selected"
      :key="reference.assetId + '/' + reference.viewId"
      class="reference-row"
    >
      <div class="reference-thumb">
        <ReferenceCropPreview
          v-if="image?.view"
          :asset="image.asset"
          :crop="image.view"
          :label="image.name"
        /><img
          v-else
          class="media-img"
          :width="thumbnailSize(reference.assetId)?.width"
          :height="thumbnailSize(reference.assetId)?.height"
          :src="assetUrl(reference.assetId)"
          alt=""
        />
      </div>
      <div class="reference-body">
        <div class="section-heading">
          <strong class="emphasis-text">{{ image?.name ?? '参考图' }}</strong
          ><button
            class="icon-button control-btn"
            aria-label="移除参考图"
            @click="remove(index)"
          >
            <X :size="14" />
          </button>
        </div>
        <BoardReferenceOptions
          :reference="reference"
          @change="Object.assign(reference, $event)"
        />
      </div>
    </div>
  </section>
  <section class="view--v5-references-panel recipe-group content-section">
    <h3 class="subsection-title">项目参考库</h3>
    <p
      v-if="!choices.length"
      class="muted desc-text"
    >
      设定库暂无图片，可先导入人物、服装或画风参考。
    </p>
    <div
      v-else
      class="reference-grid"
    >
      <button
        v-for="choice in choices"
        :key="choice.key"
        class="control-btn"
        :title="choice.name"
        :aria-pressed="selectedIndex(choice.asset.id, choice.view?.id) >= 0"
        :disabled="references.length >= 6 && selectedIndex(choice.asset.id, choice.view?.id) < 0"
        @click="toggle(choice.asset, choice.view?.id)"
      >
        <ReferenceCropPreview
          v-if="choice.view"
          :asset="choice.asset"
          :crop="choice.view"
          :label="choice.name"
        /><img
          v-else
          class="media-img"
          :width="choice.asset.width"
          :height="choice.asset.height"
          :src="assetUrl(choice.asset.id)"
          alt=""
          loading="lazy"
        /><span class="item-text">{{ choice.name }}</span>
      </button>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 整理 V5 配方中的角色、画风和画面参考，编辑各项引用的范围及权重。 */
import { computed } from 'vue'
import { X } from 'lucide-vue-next'

import { thumbnailSize, assetUrl, referenceLibrary, state } from '@/renderer/src/service/editor'
import { type NaiV5Recipe, estimateNaiV5Anlas } from '@/shared/board/element'
import type { Asset } from '@/shared/model'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import { defaultReference } from '@/renderer/src/service/agent'
import ReferenceCropPreview from '@/renderer/src/view/asset/ReferenceCropPreview.vue'
import BoardReferenceOptions from '@/renderer/src/view/card/BoardReferenceOptions.vue'

import Img2imgOptions from './Img2imgOptions.vue'

const emit = defineEmits<{ positions: [] }>()
const base = defineModel<NaiV5Recipe['img2img']>('base')
const references = defineModel<NaiV5Recipe['references']>({ required: true })
const props = defineProps<{ recipe: NaiV5Recipe }>()
const cost = computed(() => estimateNaiV5Anlas(props.recipe).referenceCost)
const entry = (asset: Asset, view?: NonNullable<Asset['referenceViews']>[number]) => {
  return {
    asset,
    view,
    key: asset.id + '/' + (view?.id ?? ''),
    name: view ? asset.name + ' · ' + view.name : asset.name,
  }
}
const choices = computed(() =>
  referenceLibrary.value.flatMap((asset) => [
    entry(asset),
    ...(asset.referenceViews ?? []).map((view) => entry(asset, view)),
  ]),
)
const baseChoices = computed(() =>
  (state.value?.project.assets ?? []).flatMap((asset) => [
    entry(asset),
    ...(asset.referenceViews ?? []).map((view) => entry(asset, view)),
  ]),
)
const baseChoice = computed(() =>
  baseChoices.value.find(
    (choice) => choice.asset.id === base.value?.assetId && choice.view?.id === base.value?.viewId,
  ),
)
const cropNotice = computed(() => {
  const source = baseChoice.value?.view ?? baseChoice.value?.asset
  const { width, height } = props.recipe
  if (!source || !(width > 0 && height > 0)) return ''
  const ratio = (source.width * height) / (source.height * width)
  const retained = Math.round(Math.min(ratio, 1 / ratio) * 100)
  if (retained >= 99) return ''
  return ratio > 1
    ? `底图左右居中裁切，保留约 ${retained}% 宽度`
    : `底图上下居中裁切，保留约 ${retained}% 高度`
})
const chooseBase = (key: string) => {
  const choice = baseChoices.value.find((item) => item.key === key)
  if (choice) {
    base.value = {
      assetId: choice.asset.id,
      viewId: choice.view?.id,
      strength: base.value?.strength ?? 0.7,
      noise: base.value?.noise ?? 0,
    }
  }
}
const selected = computed(() =>
  references.value.map((reference) => {
    const asset = state.value?.project.assets.find((item) => item.id === reference.assetId)
    const view = asset?.referenceViews?.find((item) => item.id === reference.viewId)
    return { reference, image: asset && entry(asset, view) }
  }),
)
const selectedIndex = (assetId: string, viewId?: string) => {
  return references.value.findIndex(
    (reference) => reference.assetId === assetId && reference.viewId === viewId,
  )
}
const remove = (index: number) => {
  references.value = references.value.filter((_, position) => position !== index)
}
const toggle = (asset: Asset, viewId?: string) => {
  const index = selectedIndex(asset.id, viewId)
  if (index >= 0) {
    remove(index)
  } else if (references.value.length < 6) {
    references.value = [...references.value, defaultReference(asset, viewId)]
  }
}
</script>

<style lang="less" scoped>
:where(.view--v5-references-panel) {
  .reference-row {
    display: grid;
    gap: 13px;
    grid-template-columns: 70px minmax(0, 1fr);
    padding: 0;
  }

  .reference-row + .reference-row {
    padding-top: 12px;
    margin-top: 2px;
    border-top: 1px solid var(--line);
  }

  .reference-thumb .media-img,
  .reference-thumb :where(.vector-img, .lucide) {
    width: 70px;
    height: 84px;
    object-fit: cover;
    border-radius: 6px;
    background: #1a1b20;
  }

  .ref-position {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    font-size: 12px;
    color: var(--text-muted);
  }

  .reference-body .section-heading {
    margin-bottom: 7px;
  }

  .reference-body .emphasis-text {
    overflow-wrap: anywhere;
  }

  .reference-grid {
    display: grid;
    gap: 8px;
    grid-template-columns: repeat(auto-fill, minmax(108px, 1fr));
  }

  .reference-grid .control-btn {
    display: grid;
    justify-content: stretch;
    gap: 5px;
    min-width: 0;
    padding: 4px;
    text-align: left;
  }

  .reference-grid [aria-pressed='true'] {
    border-color: var(--accent);
    background: #382d35;
  }

  .reference-grid .media-img,
  .reference-grid :where(.vector-img, .lucide) {
    width: 100%;
    height: 74px;
    object-fit: contain;
    border-radius: 4px;
    background: #191a1d;
  }

  .reference-grid .item-text {
    padding: 0 3px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
