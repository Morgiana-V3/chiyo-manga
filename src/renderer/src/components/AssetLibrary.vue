<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import ForegroundDialog from './ForegroundDialog.vue'
import ReferenceViewPicker from './ReferenceViewPicker.vue'
import { Plus, Search, Check, ImagePlus, Link, X } from 'lucide-vue-next'
import { assetKinds, assetLabels, type Asset } from '../../../shared/model'
import PanelSample from './PanelSample.vue'
import AssetLocations from './AssetLocations.vue'
import {
  state,
  selected,
  importAssets,
  assetUrl,
  placeAsset,
  bindReference,
  candidateReview,
  execute,
} from '../editor'
import { isReference } from '../../../shared/draft-studio'
const props = defineProps<{ work?: boolean }>()
import { openMenu } from '../context-menu'
function menu(event: MouseEvent, asset: Asset): void {
  inspectedId.value = asset.id
  openMenu(event, [
    {
      label: '与当前画稿比较',
      disabled: selected.value?.kind !== 'image' || state.value?.busy,
      run: () => {
        candidateReview.value = {
          assetId: asset.id,
          targetLayerId: selected.value?.id,
          sourceAssetId: selected.value?.assetId,
        }
      },
    },
    { label: '放入当前页面', disabled: state.value?.busy, run: () => placeAsset(asset) },
    {
      label: '绑定为参考素材',
      disabled: props.work || !selected.value || state.value?.busy,
      run: () => bindReference(asset),
    },
    {
      label: '采用这个版本',
      disabled: asset.adopted || state.value?.busy,
      run: () => execute({ type: 'asset.update', id: asset.id, patch: { adopted: true } }),
    },
  ])
}
const matteAsset = ref<Asset>()
const filter = ref<Asset['kind'] | 'all'>('all')
const query = ref('')
const inspectedId = ref<string>()
const viewId = ref('')
const grayscale = ref(true)
watch(inspectedId, () => {
  viewId.value = ''
})
const inspected = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === inspectedId.value),
)
const assets = computed(
  () =>
    state.value?.project.assets.filter(
      (asset) =>
        isReference(state.value!.project, asset) !== !!props.work &&
        (filter.value === 'all' || asset.kind === filter.value) &&
        `${asset.name} ${asset.notes}`.toLowerCase().includes(query.value.toLowerCase()),
    ) ?? [],
)
function updateAsset(key: 'name' | 'notes' | 'kind', event: Event): void {
  if (!inspected.value) {
    return
  }
  const value = (event.target as HTMLInputElement).value
  void execute({ type: 'asset.update', id: inspected.value.id, patch: { [key]: value } })
}
function adopt(): void {
  if (inspected.value) {
    void execute({ type: 'asset.update', id: inspected.value.id, patch: { adopted: true } })
  }
}
async function moveAsset() {
  if (!inspected.value) return
  await execute({
    type: 'asset.update',
    id: inspected.value.id,
    patch: { libraryRole: props.work ? 'reference' : 'work' },
  })
  if (!state.value?.busy) inspectedId.value = undefined
}
function importSelected(): void {
  if (props.work) {
    filter.value = 'artwork'
    void importAssets('artwork', undefined, 'work')
  } else {
    void importAssets(filter.value === 'all' ? 'character' : filter.value)
  }
}
</script>

<template>
  <section class="asset-library">
    <div class="section-heading">
      <h2>{{ work ? '制作记录' : '素材库' }}</h2>
      <button
        class="icon-button"
        :title="work ? '导入工作画稿' : '导入参考素材'"
        :aria-label="work ? '导入工作画稿' : '导入参考素材'"
        :disabled="state?.busy"
        @click="importSelected"
      >
        <Plus :size="16" />
      </button>
    </div>
    <div class="search-field">
      <Search :size="14" /><input
        v-model="query"
        placeholder="搜索素材"
        aria-label="搜索素材"
      />
    </div>
    <select
      v-model="filter"
      aria-label="素材分类"
      class="full-width"
    >
      <option value="all">全部素材</option>
      <option
        v-for="kind in assetKinds"
        :key="kind"
        :value="kind"
      >
        {{ assetLabels[kind] }}
      </option>
    </select>
    <div
      v-if="!assets.length"
      class="empty-state"
    >
      <ImagePlus :size="28" />
      <p>{{ query ? '没有匹配的素材' : work ? '暂无工作图' : '暂无参考素材' }}</p>
      <button
        v-if="!query && !work"
        @click="importSelected"
      >
        导入图片
      </button>
    </div>
    <details v-if="work && state?.project.generations.length">
      <summary>生成任务（{{ state.project.generations.length }}）</summary>
      <p
        v-for="g in [...state.project.generations].reverse()"
        :key="g.id"
      >
        {{ g.input.purpose === 'page-draft' ? '整页草稿' : g.input.provider }} · {{ g.status }} ·
        {{ g.message }}
      </p>
    </details>
    <div class="asset-grid">
      <button
        v-for="asset in assets"
        :key="asset.id"
        class="asset-tile"
        :class="{ active: inspectedId === asset.id }"
        :title="`${asset.name} · v${asset.version}`"
        @click="inspectedId = asset.id"
        @dblclick="placeAsset(asset)"
        @contextmenu="menu($event, asset)"
      >
        <img
          :src="assetUrl(asset.id)"
          :alt="asset.name"
          loading="lazy"
        />
        <span class="asset-name">{{ asset.name }}</span
        ><span class="asset-version"
          ><Check
            v-if="asset.adopted"
            :size="11"
          />v{{ asset.version }} · {{ assetLabels[asset.kind] }}</span
        >
      </button>
    </div>
    <div
      v-if="inspected"
      class="asset-details"
    >
      <div class="section-heading">
        <h3>素材详情</h3>
        <button
          class="icon-button"
          aria-label="关闭素材详情"
          @click="inspectedId = undefined"
        >
          <X :size="14" />
        </button>
      </div>
      <button @click="moveAsset">{{ work ? '由作者收录为参考素材' : '移入工作图区' }}</button>
      <img
        class="asset-preview"
        :src="assetUrl(inspected.id)"
        :alt="inspected.name"
      />
      <label
        >名称<input
          :value="inspected.name"
          maxlength="200"
          @change="updateAsset('name', $event)"
      /></label>
      <label
        >分类<select
          :value="inspected.kind"
          @change="updateAsset('kind', $event)"
        >
          <option
            v-for="kind in assetKinds"
            :key="kind"
            :value="kind"
          >
            {{ assetLabels[kind] }}
          </option>
        </select></label
      >
      <label
        >设定与辨识特征<textarea
          :value="inspected.notes"
          rows="3"
          placeholder="例如：左侧矩形发夹、齐肩直发"
          @change="updateAsset('notes', $event)"
        />
      </label>
      <p class="muted">
        {{ inspected.width }} × {{ inspected.height }} · v{{ inspected.version }} ·
        {{ inspected.adopted ? '采用版' : '候选版' }}
      </p>
      <button
        :disabled="state?.busy"
        @click="matteAsset = inspected"
      >
        {{ inspected.matte ? '重调白底提取' : '提取白底前景' }}
      </button>
      <button
        v-if="
          inspected.matte &&
          selected?.kind === 'image' &&
          !selected.sourceCrop &&
          !selected.sample &&
          !selected.detailTone &&
          selected.assetId !== inspected.id &&
          (selected.assetId === inspected.matte.sourceId ||
            state?.project.assets.find((a) => a.id === selected?.assetId)?.matte?.sourceId ===
              inspected.matte.sourceId)
        "
        :disabled="state?.busy"
        @click="
          execute({
            type: 'image.replace',
            id: selected.id,
            sourceAssetId: selected.assetId!,
            assetId: inspected.id,
            useMatteOutline: true,
          })
        "
      >
        按透明轮廓替换所选画稿
      </button>
      <PanelSample
        v-if="inspected.panelSample"
        :key="'sample-' + inspected.id"
        :asset="inspected"
      />
      <AssetLocations
        :key="inspected.id"
        :asset="inspected"
      />
      <details>
        <summary>设计稿取景</summary>
        <ReferenceViewPicker
          :key="inspected.id"
          v-model="viewId"
          :asset="inspected"
          label="设计稿"
        />
        <template v-if="inspected.referenceViews?.some((v) => v.id === viewId)">
          <label
            ><input
              v-model="grayscale"
              type="checkbox"
            />转为黑白画稿</label
          >
          <button
            :disabled="state?.busy || selected?.kind !== 'panel'"
            @click="
              placeAsset(
                inspected,
                selected,
                inspected.referenceViews?.find((v) => v.id === viewId),
                grayscale,
              )
            "
          >
            用此取景铺入所选格
          </button>
        </template>
      </details>
      <div class="button-row">
        <button @click="placeAsset(inspected)"><ImagePlus :size="14" />放入画布</button
        ><button
          v-if="!work"
          @click="bindReference(inspected)"
        >
          <Link :size="14" />绑定参考
        </button>
      </div>
      <button
        v-if="!inspected.adopted"
        class="full-width"
        @click="adopt"
      >
        设为采用版
      </button>
      <details>
        <summary>版本与来源</summary>
        <button
          class="full-width"
          :disabled="state?.busy"
          @click="importAssets(inspected.kind, inspected.id)"
        >
          导入新版本
        </button>
        <p class="source-text">{{ inspected.provenance }}</p>
        <p class="muted">{{ inspected.sourceName }}</p>
      </details>
    </div>
    <ForegroundDialog
      v-if="matteAsset"
      :asset="matteAsset"
      @close="matteAsset = undefined"
      @saved="
        (id) => {
          inspectedId = id
          query = ''
          filter = 'all'
          matteAsset = undefined
        }
      "
    />
  </section>
</template>
