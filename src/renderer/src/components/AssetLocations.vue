<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import type { Asset } from '../../../shared/model'
import { assetUsages, type AssetUsage } from '../../../shared/asset-usage'
import { activeRegionId, error, execute, page, selected, state } from '../editor'
import PageProof from './PageProof.vue'
import CutoutComparison from './CutoutComparison.vue'

const props = defineProps<{ asset: Asset }>()
const expanded = ref(false)
const scope = ref('all')
const proofId = ref('')
const comparing = ref(false)
const locations = computed(() =>
  expanded.value && state.value ? assetUsages(state.value.project, props.asset) : [],
)
const shown = computed(() =>
  locations.value.filter((use) => {
    if (scope.value === 'artwork')
      return (
        !use.draft &&
        !use.hidden &&
        ['屏内照片', '场景底图', '画稿', '设计贴片', '取样修补', '局部取景'].includes(use.kind)
      )
    if (scope.value === 'other') return use.otherVersion
    return true
  }),
)
const cutouts = computed(() =>
  locations.value.filter((u) => u.kind === '设计贴片' && !u.draft && !u.hidden),
)

async function locate(use: AssetUsage) {
  comparing.value = false
  await execute({ type: 'page.select', id: use.pageId, layerId: use.layerId })
  await nextTick()
  if (
    error.value ||
    page.value?.id !== use.pageId ||
    (use.layerId && selected.value?.id !== use.layerId)
  )
    return
  activeRegionId.value = use.regionId
  proofId.value = use.proofId ?? ''
}
</script>
<template>
  <details
    class="asset-locations"
    @toggle="expanded = ($event.currentTarget as HTMLDetailsElement).open"
  >
    <summary>全书使用位置</summary>
    <template v-if="expanded">
      <select
        v-model="scope"
        aria-label="使用位置筛选"
        class="full-width"
      >
        <option value="all">全部用途与版本</option>
        <option value="artwork">正式画面的图像用料</option>
        <option value="other">同一素材的其他版本</option>
      </select>
      <button
        v-if="cutouts.length"
        class="full-width"
        @click="comparing = true"
      >
        并排核对贴片（{{ cutouts.length }}）
      </button>
      <p class="muted">
        {{ shown.length ? shown.length + ' 条使用记录' : '没有符合条件的使用记录' }}
      </p>
      <button
        v-for="use in shown"
        :key="[use.pageId, use.assetId, use.layerId, use.regionId, use.proofId, use.kind].join('/')"
        type="button"
        class="usage-location"
        :title="use.pageName + ' · ' + use.name"
        :disabled="state?.busy"
        @click="locate(use)"
      >
        <strong>第 {{ use.pageNumber }} 页 · {{ use.kind }}</strong>
        <span>{{ use.name }}</span>
        <small
          >v{{ use.version }}{{ use.otherVersion ? ' · 其他版本' : ''
          }}{{ use.draft ? ' · 草稿' : '' }}{{ use.hidden ? ' · 已隐藏' : '' }}</small
        >
      </button>
    </template>
    <PageProof
      v-if="proofId"
      :initial-proof-id="proofId"
      @close="proofId = ''"
    />
    <CutoutComparison
      v-if="comparing"
      :name="asset.name"
      :uses="cutouts"
      @locate="locate"
      @close="comparing = false"
    />
  </details>
</template>
<style scoped lang="less">
.asset-locations {
  margin-block: 10px;

  select {
    margin-top: 8px;
  }
}

.usage-location {
  display: grid;
  gap: 2px;
  width: 100%;
  margin-bottom: 4px;
  text-align: left;
  white-space: normal;
  overflow-wrap: anywhere;

  small {
    opacity: 0.7;
  }
}
</style>
