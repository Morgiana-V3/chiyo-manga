<script setup lang="ts">
import { computed, inject, ref, watch } from 'vue'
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
import { composition } from '../board/composition-context'
import { isLayerLocked } from '../../../shared/layers'
import ReferenceViewPicker from './ReferenceViewPicker.vue'
import { assetKinds, assetLabels, type Asset } from '../../../shared/model'
import AppSelect from './AppSelect.vue'
import { boardAssetIds } from '../../../shared/board'
import { isReference } from '../../../shared/draft-studio'
import {
  workAssetCleanupItem,
  run,
  assetUrl,
  bindReference,
  candidateReview,
  execute,
  importAssets,
  page,
  placeAsset,
  selected,
  selectedAnnotation,
  state,
} from '../editor'
import { inlineAsset } from '../print-page'
import { openAssetTab, openBoardTab, pinReference } from '../session'
import GptBlossom from '../board/GptBlossom.vue'
import NovelAiQuill from '../board/NovelAiQuill.vue'
import { openMenu, type MenuItem } from '../context-menu'

const props = defineProps<{
  boardId?: string
  workspace?: boolean
  editingPageId?: string
  placementSelection?: boolean
}>()
const emit = defineEmits<{
  close: []
  generate: [id: string]
  insert: [assetId: string]
  assetPointer: [event: PointerEvent, assetId: string]
}>()
const createGpt = inject<(assetId: string) => void>('board-create-gpt')
const scope = ref<'reference' | 'work'>(props.workspace ? 'work' : 'reference')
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

const localIds = computed(() => state.value && boardAssetIds(state.value.project, props.boardId))
const categories = assetKinds.map((kind) => ({ value: kind, label: assetLabels[kind] }))
const assets = computed(
  () =>
    state.value?.project.assets.filter(
      (asset) =>
        isReference(state.value!.project, asset) === (scope.value === 'reference') &&
        (!props.workspace ||
          scope.value === 'reference' ||
          asset.originBoardId === (props.boardId ?? 'default') ||
          localIds.value?.has(asset.id)) &&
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

const editingLayer = computed(() => {
  const current = page.value
  const layer = selected.value
  if (
    !current ||
    !layer ||
    composition.pageId !== current.id ||
    props.editingPageId !== current.id ||
    composition.boardId !== (props.boardId ?? 'default') ||
    isLayerLocked(current.layers, layer) ||
    selectedAnnotation.value
  ) {
    return undefined
  }
  return layer
})
function reviewAsset(asset: Asset) {
  const target = props.workspace ? editingLayer.value : selected.value
  if (target?.kind === 'image' && target.assetId) {
    candidateReview.value = {
      assetId: asset.id,
      targetLayerId: target.id,
      sourceAssetId: target.assetId,
    }
  }
}
function menu(event: MouseEvent, asset: Asset): void {
  inspectedId.value = asset.id
  const items: MenuItem[] = [
    {
      label: '放入画布',
      disabled: state.value?.busy,
      run: () => void sendToBoard(asset),
    },
    {
      label: '大图查看',
      dividerBefore: true,
      run: () => openAssetTab(asset.id),
    },
    {
      label: '钉住对照',
      run: () => pinReference(asset.id),
    },
  ]
  if (props.workspace) {
    items.splice(1, 0, {
      label: '用此图生图',
      disabled: state.value?.busy,
      children: [
        { label: 'V5 生图', icon: NovelAiQuill, run: () => emit('generate', asset.id) },
        {
          label: 'GPT 生图',
          icon: GptBlossom,
          disabled: !createGpt,
          run: () => createGpt?.(asset.id),
        },
      ],
    })
    const panel = editingLayer.value?.kind === 'panel' ? editingLayer.value : undefined
    items.push(
      {
        label: '设为采用版',
        disabled: asset.adopted || state.value?.busy,
        run: () => execute({ type: 'asset.update', id: asset.id, patch: { adopted: true } }),
      },
      {
        label: '绑定为当前格参考',
        disabled:
          !panel ||
          scope.value !== 'reference' ||
          state.value?.busy ||
          panel.referenceIds.includes(asset.id),
        run: () => {
          if (panel && editingLayer.value?.id === panel.id) {
            bindReference(asset)
          }
        },
      },
      {
        label: '黑白铺入当前格',
        disabled: !panel || state.value?.busy,
        run: () => {
          if (panel && editingLayer.value?.id === panel.id) {
            return placeAsset(
              asset,
              panel,
              asset.referenceViews?.find((view) => view.id === viewId.value),
              true,
            )
          }
        },
      },
      {
        label: '与当前画稿对比审图',
        disabled:
          editingLayer.value?.kind !== 'image' ||
          state.value?.busy ||
          editingLayer.value.assetId === asset.id,
        run: () => reviewAsset(asset),
      },
      {
        label: scope.value === 'work' ? '加入全局素材' : '移至本画布',
        disabled: state.value?.busy,
        run: moveAsset,
      },
      { label: '导出 PNG', run: () => exportAsset(asset) },
    )
    if (scope.value === 'work') {
      items.push(workAssetCleanupItem())
    }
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
      run: () => reviewAsset(asset),
    },
    {
      label: '设为采用版',
      disabled: asset.adopted || state.value?.busy,
      run: () => execute({ type: 'asset.update', id: asset.id, patch: { adopted: true } }),
    },
  ])
}

async function exportAsset(asset: Asset) {
  await run(async () => {
    const png = await inlineAsset(assetUrl(asset.id))
    await window.chiyo.exportPanelPng(png, asset.name)
  })
}
function blankMenu(event: MouseEvent) {
  const isWork = scope.value === 'work'
  const entries: MenuItem[] = [
    {
      label: isWork ? '导入工作图' : '导入全局素材',
      disabled: state.value?.busy,
      run: importSelected,
    },
    {
      label: isWork ? '切换到全局素材' : '切换到工作图',
      run: () => {
        scope.value = isWork ? 'reference' : 'work'
      },
    },
  ]
  entries.push(workAssetCleanupItem())
  if (props.workspace) {
    entries.push({ label: '收起左侧栏', run: () => emit('close') })
  }
  openMenu(event, entries)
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

function updateAsset(key: 'name' | 'notes', event: Event): void {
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
    patch: {
      libraryRole: scope.value === 'work' ? 'reference' : 'work',
      ...(props.workspace && scope.value === 'reference'
        ? { originBoardId: props.boardId ?? 'default' }
        : {}),
    },
  })
  if (!state.value?.busy) {
    inspectedId.value = undefined
  }
}

function importSelected(): void {
  if (scope.value === 'work') {
    filter.value = 'artwork'
    const origin = props.workspace ? (props.boardId ?? 'default') : undefined
    void importAssets('artwork', undefined, 'work', origin)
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
    @contextmenu.stop="blankMenu"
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
          :class="{ active: scope === 'work' }"
          @click="scope = 'work'"
        >
          {{ workspace ? '本画布' : '工作图' }}
        </button>
        <button
          type="button"
          :class="{ active: scope === 'reference' }"
          @click="scope = 'reference'"
        >
          {{ workspace ? '全局素材' : '参考设定' }}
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

      <div class="asset-category">
        <AppSelect
          v-model="filter"
          aria-label="素材分类"
          :options="[{ value: 'all' as const, label: '全部分类' }, ...categories]"
        />
      </div>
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
            @contextmenu.stop="menu($event, asset)"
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
          <AppSelect
            aria-label="素材类别"
            :model-value="inspected.kind"
            :options="categories"
            @update:model-value="
              execute({ type: 'asset.update', id: inspected.id, patch: { kind: $event } })
            "
          />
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
          {{ scope === 'work' ? '加入全局素材' : '移至本画布' }}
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
        <AppSelect
          aria-label="素材类别"
          :model-value="inspected.kind"
          :options="categories"
          @update:model-value="
            execute({ type: 'asset.update', id: inspected.id, patch: { kind: $event } })
          "
        />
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
  grid-template-columns: minmax(0, 1fr) auto;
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

.is-workspace .asset-category {
  grid-area: 2 / 2;
  width: 96px;
  min-width: 0;
  padding: 0;
  background: transparent;
}

.is-workspace .asset-controls > .icon-button {
  grid-area: 1 / 2;
  justify-self: end;
}

.is-workspace .search-field {
  grid-area: 2 / 1;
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

.asset-entry {
  content-visibility: auto;
  contain-intrinsic-size: auto 80px;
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
