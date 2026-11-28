<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import {
  Plus,
  Search,
  Check,
  ImagePlus,
  Link,
  X,
  Pin,
  Maximize2,
  LayoutDashboard,
  ChevronDown,
} from 'lucide-vue-next'
import ReferenceViewPicker from './ReferenceViewPicker.vue'
import { assetKinds, assetLabels, type Asset } from '../../../shared/model'
import { isReference } from '../../../shared/draft-studio'
import {
  assetUrl,
  bindReference,
  candidateReview,
  execute,
  importAssets,
  placeAsset,
  selected,
  selectedAnnotation,
  state,
} from '../editor'
import { openAssetTab, openBoardTab, pinReference } from '../session'
import { openMenu } from '../context-menu'

const props = defineProps<{ workspace?: boolean; placementSelection?: boolean }>()
const emit = defineEmits<{
  insert: [assetId: string]
  assetPointer: [event: PointerEvent, assetId: string]
}>()
const scope = ref<'reference' | 'work'>('reference')
const filter = ref<Asset['kind'] | 'all'>('all')
const query = ref('')
const inspectedId = ref<string>()
const detailsOpen = ref(false)
const viewId = ref('')
const grayscale = ref(true)
watch(scope, () => {
  if (props.workspace) {
    inspectedId.value = undefined
    filter.value = 'all'
  }
})

watch(inspectedId, () => {
  detailsOpen.value = false
  viewId.value = ''
})

const inspected = computed(() =>
  state.value?.project.assets.find((asset) => asset.id === inspectedId.value),
)

const assets = computed(
  () =>
    state.value?.project.assets.filter(
      (asset) =>
        isReference(state.value!.project, asset) === (scope.value === 'reference') &&
        (filter.value === 'all' || asset.kind === filter.value) &&
        `${asset.name} ${asset.notes}`.toLowerCase().includes(query.value.toLowerCase()),
    ) ?? [],
)

const emptyLabel = computed(() => {
  if (query.value) {
    return '没有匹配的素材'
  }
  return scope.value === 'reference' ? '暂无设定图' : '暂无工作图'
})

async function sendToBoard(asset: Asset): Promise<void> {
  if (props.workspace) {
    emit('insert', asset.id)
    return
  }
  const existing = state.value?.project.board?.items ?? []
  const maxZ = Math.max(0, ...existing.map((item) => item.z))
  const offset = (existing.length % 6) * 32
  await execute({
    type: 'board.item.add',
    item: {
      id: crypto.randomUUID(),
      kind: 'image',
      assetId: asset.id,
      title: asset.name,
      x: 120 + offset,
      y: 90 + offset,
      width: 340,
      height: 460,
      z: maxZ + 1,
    },
  })
  openBoardTab()
}

function menu(event: MouseEvent, asset: Asset): void {
  inspectedId.value = asset.id
  const items = [
    {
      label: '放入画布',
      disabled: state.value?.busy,
      run: () => void sendToBoard(asset),
    },
    {
      label: '在新标签页大图查看',
      run: () => openAssetTab(asset.id),
    },
    {
      label: '钉住对照',
      run: () => pinReference(asset.id),
    },
  ]
  if (props.workspace) {
    openMenu(event, items)
    return
  }
  openMenu(event, [
    ...items,
    {
      label: selectedAnnotation.value ? '绑定给当前批注' : '绑定为参考素材',
      disabled: scope.value !== 'reference' || (!selected.value && !selectedAnnotation.value),
      run: () => bindReference(asset),
    },
    { label: '放入当前漫画页', disabled: state.value?.busy, run: () => placeAsset(asset) },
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
    {
      label: '设为采用版',
      disabled: asset.adopted || state.value?.busy,
      run: () => execute({ type: 'asset.update', id: asset.id, patch: { adopted: true } }),
    },
  ])
}

function beginAssetDrag(event: PointerEvent, asset: Asset): void {
  if (props.workspace) {
    emit('assetPointer', event, asset.id)
  }
}

function inspectAsset(asset: Asset): void {
  if (props.placementSelection) {
    emit('insert', asset.id)
  } else {
    inspectedId.value = props.workspace && inspectedId.value === asset.id ? undefined : asset.id
  }
}

function activateAsset(asset: Asset): void {
  if (props.workspace) {
    emit('insert', asset.id)
  } else {
    openAssetTab(asset.id)
  }
}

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

async function moveAsset(): Promise<void> {
  if (!inspected.value) {
    return
  }
  await execute({
    type: 'asset.update',
    id: inspected.value.id,
    patch: { libraryRole: scope.value === 'work' ? 'reference' : 'work' },
  })
  if (!state.value?.busy) {
    inspectedId.value = undefined
  }
}

function importSelected(): void {
  if (scope.value === 'work') {
    filter.value = 'artwork'
    void importAssets('artwork', undefined, 'work')
  } else {
    const defaultKind = props.workspace ? 'artwork' : 'character'
    void importAssets(filter.value === 'all' ? defaultKind : filter.value, undefined, 'reference')
  }
}
</script>

<template>
  <section
    class="asset-library"
    :class="{ 'is-workspace': workspace }"
  >
    <div
      v-if="!workspace"
      class="section-heading"
    >
      <h2>{{ scope === 'reference' ? '参考素材' : '工作图' }}</h2>
      <button
        class="icon-button"
        :title="scope === 'reference' ? '导入人物/道具/场景设定' : '导入工作画稿'"
        :aria-label="scope === 'reference' ? '导入参考素材' : '导入工作画稿'"
        :disabled="state?.busy"
        @click="importSelected"
      >
        <Plus :size="16" />
      </button>
    </div>

    <div class="asset-controls">
      <div class="scope-switch">
        <button
          type="button"
          :class="{ active: scope === 'reference' }"
          @click="scope = 'reference'"
        >
          参考设定
        </button>
        <button
          type="button"
          :class="{ active: scope === 'work' }"
          @click="scope = 'work'"
        >
          工作图
        </button>
      </div>

      <div class="search-field">
        <Search :size="14" />
        <input
          v-model="query"
          placeholder="搜索素材名称或设定"
          aria-label="搜索素材"
        />
      </div>

      <select
        v-model="filter"
        aria-label="素材分类"
        class="full-width"
      >
        <option value="all">全部分类</option>
        <option
          v-for="kind in assetKinds"
          :key="kind"
          :value="kind"
        >
          {{ assetLabels[kind] }}
        </option>
      </select>
      <button
        v-if="workspace"
        type="button"
        class="icon-button"
        aria-label="导入图片"
        title="导入图片"
        :disabled="state?.busy"
        @click="importSelected"
      >
        <ImagePlus :size="16" />
      </button>
    </div>

    <div class="asset-results">
      <div
        v-if="!assets.length"
        class="empty-state"
      >
        <ImagePlus :size="26" />
        <p>{{ emptyLabel }}</p>
        <button
          v-if="!query"
          @click="importSelected"
        >
          导入图片
        </button>
      </div>

      <div
        v-else
        class="asset-grid"
      >
        <div
          v-for="asset in assets"
          :key="asset.id"
          class="asset-entry"
        >
          <button
            type="button"
            class="asset-tile"
            :class="{ active: inspectedId === asset.id, 'asset-drag-source': workspace }"
            :title="asset.name"
            :aria-label="asset.name"
            :aria-pressed="inspectedId === asset.id"
            @click="inspectAsset(asset)"
            @dblclick="activateAsset(asset)"
            @pointerdown="beginAssetDrag($event, asset)"
            @contextmenu="menu($event, asset)"
          >
            <img
              :src="assetUrl(asset.id)"
              alt=""
              draggable="false"
              loading="lazy"
            />
            <span
              v-if="!workspace"
              class="asset-name"
              >{{ asset.name }}</span
            >
            <span
              v-if="!workspace"
              class="asset-version"
            >
              <Check
                v-if="asset.adopted"
                :size="11"
              />
              v{{ asset.version }} · {{ assetLabels[asset.kind] }}
            </span>
          </button>
          <button
            v-if="workspace"
            type="button"
            class="asset-insert"
            :aria-label="'放入画布 · ' + asset.name"
            title="放入画布"
            :disabled="state?.busy"
            @click="sendToBoard(asset)"
          >
            <Plus :size="15" />
          </button>
        </div>
      </div>
    </div>

    <footer
      v-if="workspace && inspected"
      :key="inspected.id"
      class="workspace-asset-details"
    >
      <div class="workspace-asset-name">
        <img
          :src="assetUrl(inspected.id)"
          alt=""
        />
        <strong :title="inspected.name">{{ inspected.name }}</strong>
        <button
          type="button"
          :disabled="state?.busy"
          @click="sendToBoard(inspected)"
        >
          放入画布
        </button>
        <button
          type="button"
          class="icon-button"
          title="大图查看"
          aria-label="大图查看"
          @click="openAssetTab(inspected.id)"
        >
          <Maximize2 :size="14" />
        </button>
        <button
          type="button"
          class="icon-button"
          title="钉住对照"
          aria-label="钉住对照"
          @click="pinReference(inspected.id, viewId || undefined)"
        >
          <Pin :size="14" />
        </button>
        <button
          type="button"
          class="icon-button"
          aria-label="素材详情"
          title="素材详情"
          :aria-expanded="detailsOpen"
          @click="detailsOpen = !detailsOpen"
        >
          <ChevronDown :size="14" />
        </button>
      </div>
      <div
        v-if="detailsOpen"
        class="asset-edit-fields"
      >
        <label
          >名称<input
            :value="inspected.name"
            maxlength="200"
            @change="updateAsset('name', $event)"
        /></label>
        <label
          >分类
          <select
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
          </select>
        </label>
        <label
          >辨识特征<textarea
            :value="inspected.notes"
            rows="2"
            @change="updateAsset('notes', $event)"
          />
        </label>
        <details>
          <summary>局部特写视图</summary>
          <ReferenceViewPicker
            v-model="viewId"
            :asset="inspected"
            label="设定图"
          />
        </details>
        <button
          type="button"
          :disabled="state?.busy"
          @click="moveAsset"
        >
          {{ scope === 'work' ? '收录为设定' : '移入工作图' }}
        </button>
      </div>
    </footer>

    <div
      v-if="!workspace && inspected"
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
      <img
        class="asset-preview"
        :src="assetUrl(inspected.id)"
        :alt="inspected.name"
      />
      <label>
        名称
        <input
          :value="inspected.name"
          maxlength="200"
          @change="updateAsset('name', $event)"
        />
      </label>
      <label>
        分类
        <select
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
        </select>
      </label>
      <label>
        辨识特征说明（发送给 GPT）
        <textarea
          :value="inspected.notes"
          rows="3"
          placeholder="例如：齐肩直发、左耳月牙耳饰、黑框眼镜"
          @change="updateAsset('notes', $event)"
        />
      </label>
      <details>
        <summary>局部特写视图（发给 GPT 更精准）</summary>
        <ReferenceViewPicker
          :key="inspected.id"
          v-model="viewId"
          :asset="inspected"
          label="设定图"
        />
        <template v-if="inspected.referenceViews?.some((v) => v.id === viewId)">
          <label>
            <input
              v-model="grayscale"
              type="checkbox"
            />
            转为黑白画稿
          </label>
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
            铺入所选格
          </button>
        </template>
      </details>
      <div class="button-row">
        <button
          :disabled="state?.busy"
          @click="sendToBoard(inspected)"
        >
          <LayoutDashboard :size="13" />放入画布
        </button>
        <button
          title="在独立标签页查看原图细节，不影响漫画页"
          @click="openAssetTab(inspected.id)"
        >
          <Maximize2 :size="13" />大图标签
        </button>
        <button
          title="悬浮在画布一角随时对照"
          @click="pinReference(inspected.id, viewId || undefined)"
        >
          <Pin :size="13" />钉住对照
        </button>
      </div>
      <div class="button-row">
        <button @click="placeAsset(inspected)"><ImagePlus :size="14" />放入漫画页</button>
        <button
          v-if="scope === 'reference'"
          @click="bindReference(inspected, viewId || undefined)"
        >
          <Link :size="14" />{{ selectedAnnotation ? '绑给批注' : '绑定参考' }}
        </button>
      </div>
      <div class="button-row">
        <button
          v-if="!inspected.adopted"
          @click="adopt"
        >
          设为采用版
        </button>
        <button @click="moveAsset">
          {{ scope === 'work' ? '收录为设定' : '移入返图区' }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped lang="less">
.asset-drag-source {
  touch-action: pan-y;
  user-select: none;
  -webkit-user-drag: none;
}

.scope-switch {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  margin-top: 8px;
}

.asset-controls,
.asset-results {
  display: contents;
}

.asset-tile {
  width: 100%;
}

.asset-library.is-workspace {
  display: flex;
  min-height: 0;
  flex: 1;
  flex-direction: column;
  padding: 0;
}

.workspace-asset-details {
  max-height: 42%;
  padding: 7px 9px;
  overflow: auto;
  border-top: 1px solid var(--line);
}

.workspace-asset-name {
  display: flex;
  align-items: center;
  gap: 3px;
}

.workspace-asset-name img {
  width: 25px;
  height: 25px;
  object-fit: cover;
  border-radius: 4px;
}

.workspace-asset-name strong {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
}

.workspace-asset-name button {
  min-height: 25px;
  padding: 2px 4px;
  white-space: nowrap;
}

.workspace-asset-name .icon-button {
  width: 24px;
}

.asset-edit-fields label {
  display: grid;
  gap: 3px;
  margin: 5px 0;
}

.asset-edit-fields input,
.asset-edit-fields textarea {
  width: 100%;
}

.is-workspace .asset-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 5px;
  padding: 8px 9px 0;
}

.is-workspace .scope-switch {
  grid-area: 1 / 1;
  display: flex;
  gap: 2px;
  margin: 0;
}

.is-workspace .scope-switch button {
  padding: 2px 5px;
  min-height: 26px;
  border: 0;
  background: transparent;
  color: var(--text-muted);
  white-space: nowrap;
}

.is-workspace .scope-switch button.active {
  color: var(--text);
  background: var(--surface-raised);
}

.is-workspace .asset-controls select {
  grid-area: 1 / 2;
  width: 76px;
  min-width: 0;
  padding: 3px;
  background: transparent;
}

.is-workspace .asset-controls > button {
  grid-area: 1 / 3;
}

.is-workspace .search-field {
  grid-column: 1 / -1;
  margin: 0;
  background: var(--surface-raised);
  border: 0;
  border-radius: 6px;
}

.is-workspace .search-field input {
  min-width: 0;
}

.is-workspace .asset-results {
  display: block;
  min-height: 0;
  flex: 1;
  padding: 8px 10px 10px;
  overflow: auto;
  overscroll-behavior: contain;
}

.is-workspace .asset-grid {
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin: 0;
}

.is-workspace .asset-entry {
  position: relative;
  min-width: 0;
}

.is-workspace .asset-tile {
  gap: 3px;
  padding: 1px;
  background: transparent;
  border-radius: 6px;
}

.is-workspace .asset-tile:hover {
  filter: brightness(1.1);
}

.is-workspace .asset-tile img {
  height: auto;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  border-radius: 6px;
}

.is-workspace .asset-name {
  padding-inline: 2px;
}

.asset-insert {
  position: absolute;
  right: 7px;
  bottom: 5px;
  width: 24px;
  min-height: 24px;
  padding: 0;
  color: var(--text);
  background: #262229e8;
  border: 1px solid #ffffff26;
  border-radius: 6px;
  opacity: 0;
}

.asset-entry:hover .asset-insert,
.asset-entry:focus-within .asset-insert,
.asset-tile.active + .asset-insert {
  opacity: 1;
}
</style>
