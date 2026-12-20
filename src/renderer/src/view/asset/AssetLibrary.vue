<template>
  <section
    class="view--asset-library asset-library content-section"
    :class="{ 'is-workspace': workspace }"
    @contextmenu.stop="blankMenu"
  >
    <div
      v-if="!workspace"
      class="section-heading"
    >
      <h2 class="section-title">{{ scope === 'reference' ? '参考素材' : '工作图' }}</h2>
      <button
        class="icon-button control-btn"
        :title="scope === 'reference' ? '导入人物/道具/场景设定' : '导入工作画稿'"
        :aria-label="scope === 'reference' ? '导入参考素材' : '导入工作画稿'"
        :disabled="state?.busy"
        @click="importSelected"
      >
        <Plus :size="16" />
      </button>
    </div>

    <div class="asset-controls">
      <div
        class="scope-switch"
        role="group"
        aria-label="素材来源"
        @keydown="navigateChoices({ event: $event })"
      >
        <button
          class="toggle-option control-btn"
          type="button"
          :aria-pressed="scope === 'work'"
          :class="{ 'is-active': scope === 'work' }"
          @click="scope = 'work'"
        >
          {{ workspace ? '本画布' : '工作图' }}
        </button>
        <button
          class="toggle-option control-btn"
          type="button"
          :aria-pressed="scope === 'reference'"
          :class="{ 'is-active': scope === 'reference' }"
          @click="scope = 'reference'"
        >
          {{ workspace ? '全局素材' : '参考设定' }}
        </button>
        <button
          v-if="workspace && !placementSelection"
          class="toggle-option control-btn"
          type="button"
          :aria-pressed="scope === 'stage'"
          :class="{ 'is-active': scope === 'stage' }"
          @click="scope = 'stage'"
        >
          3D 场景
        </button>
      </div>

      <div
        v-if="scope !== 'stage'"
        class="search-field"
      >
        <Search :size="14" />
        <input
          v-model="query"
          class="field-input"
          type="search"
          :placeholder="workspace ? '搜索素材' : '搜索素材名称或设定'"
          aria-label="搜索素材"
        />
      </div>

      <div
        v-if="scope !== 'stage'"
        class="asset-category"
      >
        <Dropdown
          v-model="filter"
          aria-label="素材分类"
          :options="[{ value: 'all' as const, label: '全部分类' }, ...categories]"
        />
      </div>
      <button
        v-if="workspace && scope !== 'stage'"
        type="button"
        class="icon-button control-btn"
        aria-label="导入图片"
        title="导入图片"
        :disabled="state?.busy"
        @click="importSelected"
      >
        <ImagePlus :size="16" />
      </button>
    </div>

    <StageLibrary v-if="scope === 'stage'" />
    <div
      v-else
      class="asset-results"
    >
      <div
        v-if="!assets.length"
        class="empty-state"
      >
        <ImagePlus :size="26" />
        <p class="desc-text">{{ emptyLabel }}</p>
        <button
          v-if="query.trim() || filter !== 'all'"
          class="control-btn"
          @click="clearFilters"
        >
          清除筛选
        </button>
        <button
          v-else
          class="control-btn"
          :disabled="state?.busy"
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
            class="asset-tile toggle-option control-btn"
            :class="{
              'is-active': inspectedId === asset.id && (!workspace || !!peekAnchor),
              'is-draggable-asset': workspace,
            }"
            :title="asset.name"
            :aria-label="asset.name"
            :aria-pressed="inspectedId === asset.id && (!workspace || !!peekAnchor)"
            :aria-haspopup="workspace && !placementSelection ? 'dialog' : undefined"
            @click="inspectAsset(asset, $event)"
            @keydown.tab="focusPreview"
            @keydown.left.prevent.stop="browseAsset($event, asset, -1)"
            @keydown.right.prevent.stop="browseAsset($event, asset, 1)"
            @gotpointercapture="closePreview"
            @dblclick="activateAsset(asset)"
            @pointerdown="beginAssetDrag($event, asset)"
            @contextmenu.stop="menu($event, asset)"
          >
            <img
              class="media-img"
              :width="asset.width"
              :height="asset.height"
              :src="assetUrl(asset.id)"
              alt=""
              draggable="false"
              loading="lazy"
            />
            <span
              v-if="!workspace"
              class="asset-name item-text"
              >{{ asset.name }}</span
            >
            <span
              v-if="!workspace"
              class="asset-version item-text"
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
            class="asset-insert control-btn"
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

    <Teleport to="body">
      <Transition name="asset-preview">
        <AssetQuickPreview
          v-if="workspace && open && inspected && peekAnchor"
          ref="quickPreview"
          class="view--asset-library"
          :asset="inspected"
          :global="scope === 'reference'"
          :view-id="viewId"
          :anchor="peekAnchor"
          @insert="sendToBoard(inspected)"
          @close="closePreview"
        >
          <div
            :key="inspected.id"
            class="view--asset-library asset-edit-fields"
          >
            <label class="field-label"
              >名称<input
                class="field-input"
                :value="inspected.name"
                maxlength="200"
                @keydown.enter.prevent.stop="($event.target as HTMLInputElement).blur()"
                @change="updateAsset('name', $event)"
            /></label>
            <label class="field-label"
              >分类
              <Dropdown
                aria-label="素材类别"
                :model-value="inspected.kind"
                :options="categories"
                @update:model-value="changeAssetKind"
              />
            </label>
            <label class="field-label"
              >辨识特征<textarea
                class="memo-input"
                :value="inspected.notes"
                maxlength="10000"
                rows="2"
                @change="updateAsset('notes', $event)"
              />
            </label>
            <details class="disclosure">
              <summary class="disclosure-title">局部特写视图</summary>
              <ReferenceViewPicker
                v-model="viewId"
                :asset="inspected"
                label="设定图"
              />
            </details>
            <button
              class="control-btn"
              type="button"
              :disabled="state?.busy"
              @click="moveAsset"
            >
              {{ scope === 'work' ? '加入全局素材' : '移至本画布' }}
            </button>
          </div>
        </AssetQuickPreview>
      </Transition>
    </Teleport>

    <div
      v-if="!workspace && inspected"
      class="asset-details"
    >
      <div class="section-heading">
        <h3 class="subsection-title">素材详情</h3>
        <button
          class="icon-button control-btn"
          aria-label="关闭素材详情"
          @click="inspectedId = undefined"
        >
          <X :size="14" />
        </button>
      </div>
      <img
        :width="inspected.width"
        :height="inspected.height"
        class="asset-preview media-img"
        :src="assetUrl(inspected.id)"
        :alt="inspected.name"
      />
      <label class="field-label">
        名称
        <input
          class="field-input"
          :value="inspected.name"
          maxlength="200"
          @change="updateAsset('name', $event)"
        />
      </label>
      <label class="field-label">
        分类
        <Dropdown
          aria-label="素材类别"
          :model-value="inspected.kind"
          :options="categories"
          @update:model-value="changeAssetKind"
        />
      </label>
      <label class="field-label">
        辨识特征说明（发送给 GPT）
        <textarea
          class="memo-input"
          :value="inspected.notes"
          maxlength="10000"
          rows="3"
          placeholder="例如：齐肩直发、左耳月牙耳饰、黑框眼镜"
          @change="updateAsset('notes', $event)"
        />
      </label>
      <details class="disclosure">
        <summary class="disclosure-title">局部特写视图（发给 GPT 更精准）</summary>
        <ReferenceViewPicker
          :key="inspected.id"
          v-model="viewId"
          :asset="inspected"
          label="设定图"
        />
        <template v-if="inspected.referenceViews?.some((v) => v.id === viewId)">
          <label class="field-label">
            <input
              v-model="isGrayscale"
              class="field-input"
              type="checkbox"
            />
            转为黑白画稿
          </label>
          <button
            class="control-btn"
            :disabled="state?.busy || selected?.kind !== 'panel'"
            @click="placeInspectedAsset"
          >
            铺入所选格
          </button>
        </template>
      </details>
      <div class="button-row">
        <button
          class="control-btn"
          :disabled="state?.busy"
          @click="sendToBoard(inspected)"
        >
          <LayoutDashboard :size="13" />放入画布
        </button>
        <button
          class="control-btn"
          title="在独立标签页查看原图细节，不影响漫画页"
          @click="workspaceService.openAssetTab(inspected.id)"
        >
          <Maximize2 :size="13" />大图标签
        </button>
        <button
          class="control-btn"
          title="悬浮在画布一角随时对照"
          @click="workspaceService.pinReference(inspected.id, viewId || undefined)"
        >
          <Pin :size="13" />钉住对照
        </button>
      </div>
      <div class="button-row">
        <button
          class="control-btn"
          @click="assetService.placeAsset({ asset: inspected })"
        >
          <ImagePlus :size="14" />放入漫画页
        </button>
        <button
          v-if="scope === 'reference'"
          class="control-btn"
          @click="assetService.bindReference(inspected, viewId || undefined)"
        >
          <Link :size="14" />{{ selectedAnnotation ? '绑给批注' : '绑定参考' }}
        </button>
      </div>
      <div class="button-row">
        <button
          v-if="!inspected.adopted"
          class="control-btn"
          @click="adopt"
        >
          设为采用版
        </button>
        <button
          class="control-btn"
          @click="moveAsset"
        >
          {{ scope === 'work' ? '收录为设定' : '移入返图区' }}
        </button>
      </div>
    </div>
  </section>
</template>

<script lang="ts" setup>
/** 分类展示工程素材，支持检索、导入、预览和向画布放置选中素材。 */
import { computed, inject, ref, shallowRef, watch } from 'vue'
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
} from 'lucide-vue-next'

import { navigateChoices } from '@/renderer/src/tool/choice-keys'
import { composition } from '@/renderer/src/store/composition-context'
import { isLayerLocked } from '@/shared/layer/layers'
import { assetKinds, assetLabels, type Asset } from '@/shared/model'
import { boardAssetIds } from '@/shared/board/element'
import { isReference } from '@/shared/script/draft-studio'
import {
  editorReview,
  editorFeedback,
  assetUrl,
  page,
  selected,
  selectedAnnotation,
  state,
  assetService,
  commandService,
} from '@/renderer/src/service/editor'
import { inlineAsset } from '@/renderer/src/lib/inline-asset'
import { workspaceService } from '@/renderer/src/store/workspace'
import GptBlossom from '@/renderer/src/component/GptBlossom.vue'
import NovelAiQuill from '@/renderer/src/component/NovelAiQuill.vue'
import { type MenuItem, menuService } from '@/renderer/src/store/context-menu'
import Dropdown from '@/renderer/src/component/Dropdown.vue'
import StageLibrary from '@/renderer/src/view/camera/StageLibrary.vue'

import AssetQuickPreview from './AssetQuickPreview.vue'
import ReferenceViewPicker from './ReferenceViewPicker.vue'

const props = defineProps<{
  boardId?: string
  workspace?: boolean
  open?: boolean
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
const scope = ref<'reference' | 'work' | 'stage'>(props.workspace ? 'work' : 'reference')
watch(
  () => props.placementSelection,
  (picking) => {
    if (picking && scope.value === 'stage') {
      scope.value = 'work'
    }
  },
)
const filter = ref<Asset['kind'] | 'all'>('all')
const query = ref('')
const inspectedId = ref<string>()
const peekAnchor = shallowRef<HTMLElement>()
const quickPreview = ref<InstanceType<typeof AssetQuickPreview>>()
const focusPreview = (event: KeyboardEvent) => {
  if (event.shiftKey || !quickPreview.value || event.currentTarget !== peekAnchor.value) return
  event.preventDefault()
  event.stopPropagation()
  quickPreview.value.focus()
}
const viewId = ref('')
const isGrayscale = ref(true)
watch(scope, () => {
  if (props.workspace) {
    inspectedId.value = undefined
    filter.value = 'all'
  }
})

watch(inspectedId, () => {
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
        `${asset.name} ${asset.notes}`.toLowerCase().includes(query.value.trim().toLowerCase()),
    ) ?? [],
)

const closePreview = () => {
  peekAnchor.value = undefined
  inspectedId.value = undefined
}
watch(
  [() => props.boardId, () => props.open, scope, filter, query, () => props.placementSelection],
  () => {
    if (props.workspace) {
      closePreview()
    }
  },
)
watch(assets, (list) => {
  if (props.workspace && peekAnchor.value && !list.some((a) => a.id === inspectedId.value)) {
    closePreview()
  }
})
const emptyLabel = computed(() => {
  if (query.value.trim() || filter.value !== 'all') {
    return '没有匹配的素材'
  }
  return scope.value === 'reference' ? '还没有全局素材' : '这张画布还没有工作图'
})

const sendToBoard = async (asset: Asset): Promise<void> => {
  if (props.workspace) {
    emit('insert', asset.id)
    return
  }
  const existing = state.value?.project.board?.items ?? []
  const maxZ = Math.max(0, ...existing.map((item) => item.z))
  const offset = (existing.length % 6) * 32
  await commandService.execute({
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
  workspaceService.openBoardTab()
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
const reviewAsset = (asset: Asset) => {
  const target = props.workspace ? editingLayer.value : selected.value
  if (target?.kind === 'image' && target.assetId) {
    editorReview.setCandidate({
      assetId: asset.id,
      targetLayerId: target.id,
      sourceAssetId: target.assetId,
    })
  }
}
const menu = (event: MouseEvent, asset: Asset): void => {
  const tile = event.currentTarget as HTMLElement
  peekAnchor.value = undefined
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
      run: () => workspaceService.openAssetTab(asset.id),
    },
    {
      label: '钉住对照',
      run: () => workspaceService.pinReference(asset.id),
    },
  ]
  if (props.workspace) {
    items.unshift({
      label: '预览素材',
      run: () => {
        if (tile.isConnected && props.open) {
          peekAnchor.value = tile
        }
      },
    })
    items.splice(2, 0, {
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
        run: () =>
          commandService.execute({ type: 'asset.update', id: asset.id, patch: { adopted: true } }),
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
            assetService.bindReference(asset)
          }
        },
      },
      {
        label: '黑白铺入当前格',
        disabled: !panel || state.value?.busy,
        run: () => {
          if (panel && editingLayer.value?.id === panel.id) {
            return assetService.placeAsset({
              asset,
              destination: panel,
              view: asset.referenceViews?.find((view) => view.id === viewId.value),
              isGrayscale: true,
            })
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
      items.push(assetService.getCleanupItem())
    }
    menuService.open(event, items)
    return
  }
  menuService.open(event, [
    ...items,
    {
      label: selectedAnnotation.value ? '绑定给当前批注' : '绑定为参考素材',
      disabled: scope.value !== 'reference' || (!selected.value && !selectedAnnotation.value),
      run: () => assetService.bindReference(asset),
    },
    {
      label: '放入当前漫画页',
      disabled: state.value?.busy,
      run: () => assetService.placeAsset({ asset }),
    },
    {
      label: '与当前画稿比较',
      disabled: selected.value?.kind !== 'image' || state.value?.busy,
      run: () => reviewAsset(asset),
    },
    {
      label: '设为采用版',
      disabled: asset.adopted || state.value?.busy,
      run: () =>
        commandService.execute({ type: 'asset.update', id: asset.id, patch: { adopted: true } }),
    },
  ])
}

const exportAsset = async (asset: Asset) => {
  await commandService.run(async () => {
    const png = await inlineAsset(assetUrl(asset.id))
    await window.chiyo.exportPanelPng(png, asset.name)
  })
}
const blankMenu = (event: MouseEvent) => {
  if (scope.value === 'stage') {
    event.preventDefault()
    return
  }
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
  entries.push(assetService.getCleanupItem())
  if (props.workspace) {
    entries.push({ label: '收起左侧栏', run: () => emit('close') })
  }
  menuService.open(event, entries)
}
const beginAssetDrag = (event: PointerEvent, asset: Asset): void => {
  if (props.workspace) {
    emit('assetPointer', event, asset.id)
  }
}

const inspectAsset = (asset: Asset, event: MouseEvent): void => {
  if (props.placementSelection) {
    emit('insert', asset.id)
    return
  }
  if (props.workspace) {
    if (inspectedId.value === asset.id && peekAnchor.value) {
      closePreview()
      return
    }
    peekAnchor.value = event.currentTarget as HTMLElement
  }
  inspectedId.value = asset.id
}

const browseAsset = (event: KeyboardEvent, asset: Asset, delta: number) => {
  if (!props.workspace || props.placementSelection) return
  const grid = (event.currentTarget as HTMLElement).closest('.asset-grid')
  const index = assets.value.indexOf(asset) + delta
  const next = assets.value[index]
  const target = grid?.querySelectorAll<HTMLButtonElement>('.asset-tile')[index]
  if (!target || !next) return
  target.focus({ preventScroll: true })
  target.scrollIntoView({ block: 'nearest' })
  inspectedId.value = next.id
  peekAnchor.value = target
}
const activateAsset = (asset: Asset): void => {
  if (props.workspace) {
    emit('insert', asset.id)
  } else {
    workspaceService.openAssetTab(asset.id)
  }
}

const updateAsset = (key: 'name' | 'notes', event: Event): void => {
  if (!inspected.value) {
    return
  }
  const field = event.target as HTMLInputElement
  const value = key === 'name' ? field.value.trim() : field.value
  if (key === 'name' && !value) {
    field.value = inspected.value.name
    editorFeedback.notify('素材名称不能为空，已恢复原名')
    return
  }
  field.value = value
  if (inspected.value[key] === value) return
  void commandService.execute({
    type: 'asset.update',
    id: inspected.value.id,
    patch: { [key]: value },
  })
}

const adopt = (): void => {
  if (inspected.value) {
    void commandService.execute({
      type: 'asset.update',
      id: inspected.value.id,
      patch: { adopted: true },
    })
  }
}

const moveAsset = async (): Promise<void> => {
  if (!inspected.value) {
    return
  }
  await commandService.execute({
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

const clearFilters = () => {
  filter.value = 'all'
  query.value = ''
}

const importSelected = (): void => {
  query.value = ''
  if (scope.value === 'work') {
    filter.value = 'artwork'
    const origin = props.workspace ? (props.boardId ?? 'default') : undefined
    void assetService.importAssets({
      kind: 'artwork',
      familyId: undefined,
      role: 'work',
      originBoardId: origin,
    })
  } else {
    const defaultKind = props.workspace ? 'artwork' : 'character'
    void assetService.importAssets({
      kind: filter.value === 'all' ? defaultKind : filter.value,
      familyId: undefined,
      role: 'reference',
    })
  }
}

const changeAssetKind = (kind: Asset['kind']) => {
  const asset = inspected.value
  if (!asset || asset.kind === kind) return
  return commandService.execute({ type: 'asset.update', id: asset.id, patch: { kind } })
}
const placeInspectedAsset = () => {
  const asset = inspected.value
  const destination = selected.value
  if (!asset || destination?.kind !== 'panel') return
  const view = asset.referenceViews?.find((item) => item.id === viewId.value)
  return assetService.placeAsset({ asset, destination, view, isGrayscale: isGrayscale.value })
}
</script>

<style lang="less" scoped>
:where(.view--asset-library) {
  :where(.asset-tile).is-draggable-asset {
    user-select: none;
    touch-action: pan-y;
    -webkit-user-drag: none;
  }

  .scope-switch {
    display: grid;
    gap: 6px;
    grid-template-columns: 1fr 1fr;
    margin-top: 8px;
  }

  .asset-controls,
  .asset-results {
    display: contents;
  }

  .asset-tile {
    width: 100%;
  }

  &.asset-library.is-workspace {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
    padding: 0;
  }

  &.asset-preview-enter-active,
  &.asset-preview-leave-active {
    transition:
      opacity var(--motion-fast) var(--ease-out),
      transform var(--motion-fast) var(--ease-out);
  }

  &.asset-preview-enter-from,
  &.asset-preview-leave-to {
    opacity: 0;
    transform: translateX(-4px);
    pointer-events: none;
  }

  @media (prefers-reduced-motion: reduce) {
    &.asset-preview-enter-active,
    &.asset-preview-leave-active {
      transition: none;
    }
  }

  &.asset-edit-fields {
    min-width: 0;
    margin-top: 4px;
    border-top: 1px solid var(--line);
  }

  &.asset-edit-fields .field-label {
    display: grid;
    gap: 3px;
    margin: 5px 0;
  }

  &.asset-edit-fields .field-input,
  &.asset-edit-fields .memo-input {
    width: 100%;
  }

  &.is-workspace .asset-controls {
    display: grid;
    align-items: center;
    gap: 8px;
    grid-template-columns: minmax(0, 1fr) auto;
    padding: 10px 12px 0;
  }

  &.is-workspace .scope-switch {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    grid-area: 1 / 1 / 2 / -1;
    padding-right: 30px;
    margin: 0;
  }

  &.is-workspace .scope-switch .control-btn {
    min-height: 26px;
    padding: 2px 5px;
    border: 0;
    background: transparent;
    color: var(--text-muted);
    white-space: nowrap;
  }

  &.is-workspace .scope-switch .control-btn.is-active {
    background: var(--surface-raised);
    color: var(--text);
  }

  &.is-workspace .asset-category {
    grid-area: 2 / 2;
    width: 88px;
    min-width: 0;
    padding: 0;
    background: transparent;
  }

  &.is-workspace .asset-controls > .icon-button {
    grid-area: 1 / 2;
    justify-self: end;
  }

  &.is-workspace .search-field {
    grid-area: 2 / 1;
    min-width: 0;
    margin: 0;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--surface-sunken);
  }

  &.is-workspace .search-field .field-input {
    min-width: 0;
  }

  &.is-workspace .asset-results {
    display: block;
    flex: 1;
    min-height: 0;
    padding: 8px 10px 10px;
    overflow: auto;
    overscroll-behavior: contain;
  }

  &.is-workspace .asset-grid {
    gap: 6px;
    grid-template-columns: repeat(auto-fill, minmax(78px, 1fr));
    margin: 0;
  }

  .asset-entry {
    contain-intrinsic-size: auto 80px;
    content-visibility: auto;
  }

  &.is-workspace .asset-entry {
    position: relative;
    min-width: 0;
  }

  &.is-workspace .asset-tile {
    gap: 3px;
    width: 100%;
    padding: 1px;
    border-radius: 6px;
    background: transparent;
  }

  &.is-workspace .asset-tile:hover {
    filter: brightness(1.1);
  }

  &.is-workspace .asset-tile .media-img {
    height: auto;
    aspect-ratio: 4 / 3;
    object-fit: cover;
    border-radius: 6px;
  }

  &.is-workspace .asset-name {
    padding-inline: 2px;
  }

  .asset-insert {
    position: absolute;
    right: 7px;
    bottom: 5px;
    width: 24px;
    min-height: 24px;
    padding: 0;
    border: 1px solid #ffffff26;
    border-radius: 6px;
    background: #262229e8;
    color: var(--text);
    opacity: 0;
  }

  .asset-entry:hover .asset-insert,
  .asset-entry:focus-within .asset-insert,
  .asset-tile.is-active + .asset-insert {
    opacity: 1;
  }
}
</style>
