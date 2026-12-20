<template>
  <section
    ref="preview"
    class="view--asset-quick-preview asset-preview content-section"
    role="dialog"
    aria-label="素材预览"
    :style="position"
    @contextmenu.stop
    @keydown="keys"
  >
    <button
      type="button"
      class="preview-image control-btn"
      aria-label="大图查看"
      data-tooltip="大图查看"
      @click="view"
    >
      <img
        class="media-img"
        :width="asset.width"
        :height="asset.height"
        :src="assetUrl(asset.id)"
        :alt="asset.name"
        :class="{ 'is-portrait': asset.height > asset.width }"
        draggable="false"
      />
      <Maximize2 :size="15" />
    </button>
    <div class="preview-name">
      <strong
        class="emphasis-text"
        :title="asset.name"
        >{{ asset.name }}</strong
      >
      <button
        class="icon-button control-btn"
        aria-label="关闭素材预览"
        @click="close({ isRestoreRequested: true })"
      >
        <X :size="14" />
      </button>
    </div>
    <div class="preview-meta">
      <span class="item-text"
        >{{ global ? '全局素材' : '工作图' }} · {{ assetLabels[asset.kind] }}</span
      >
      <span class="item-text">{{ asset.width }} × {{ asset.height }} px</span>
      <span class="item-text">{{ count }} 处页内引用</span>
    </div>
    <footer class="section-footer">
      <button
        class="primary control-btn"
        :disabled="state?.busy"
        @click="insert"
      >
        放入画布
      </button>
      <button
        class="control-btn"
        :aria-expanded="isDetails"
        aria-label="素材详情"
        @click="isDetails = !isDetails"
      >
        详情<ChevronDown :size="13" />
      </button>
      <button
        class="icon-button control-btn"
        aria-label="钉住对照"
        data-tooltip="钉住对照"
        @click="pin"
      >
        <Pin :size="15" />
      </button>
    </footer>
    <slot v-if="isDetails" />
  </section>
</template>

<script lang="ts" setup>
/** 在素材列表旁显示临时大图，避开菜单和拖动操作并在离开时收起。 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, Maximize2, Pin, X } from 'lucide-vue-next'

import { assetUsages } from '@/shared/asset/asset-usage'
import { assetLabels, type Asset } from '@/shared/model'
import { assetUrl, state } from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'

const props = defineProps<{ asset: Asset; anchor: HTMLElement; viewId?: string; global: boolean }>()
const emit = defineEmits<{ close: []; insert: [] }>()
const preview = ref<HTMLElement>()
const position = ref<{ left: string; top: string }>()
const isDetails = ref(false)
const focus = () => {
  preview.value?.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true })
}
const keys = (event: KeyboardEvent) => {
  if (event.key !== 'Tab' || !preview.value) return
  const buttons = Array.from(
    preview.value.querySelectorAll<HTMLElement>(
      'button:enabled, input:enabled, textarea:enabled, summary,select:enabled,[tabindex="0"]',
    ),
  ).filter((el) => el.getClientRects().length)
  if (event.target === (event.shiftKey ? buttons[0] : buttons.at(-1))) {
    event.preventDefault()
    close({ isRestoreRequested: true })
  }
}
defineExpose({ focus })
const count = computed(() =>
  state.value
    ? assetUsages(state.value.project, props.asset).filter((u) => !u.otherVersion).length
    : 0,
)
const close = ({ isRestoreRequested = false }: { isRestoreRequested?: boolean } = {}) => {
  if (isRestoreRequested && props.anchor.isConnected) {
    props.anchor.focus({ preventScroll: true })
  }
  emit('close')
}
const insert = () => {
  emit('insert')
  close()
}
const pin = () => {
  workspaceService.pinReference(props.asset.id, props.viewId || undefined)
  close()
}
const view = () => {
  workspaceService.openAssetTab(props.asset.id)
  close()
}

let observer: ResizeObserver | undefined
const place = () => {
  const { anchor } = props
  const sidebar = anchor.closest('.workspace-left-dock')
  const list = anchor.closest('.asset-results')?.getBoundingClientRect()
  if (!sidebar || !anchor.isConnected || !preview.value) return
  const bounds = anchor.getBoundingClientRect()
  if (list && (bounds.bottom <= list.top || bounds.top >= list.bottom)) {
    close()
    return
  }
  const right = sidebar.getBoundingClientRect().right
  position.value = {
    left: Math.max(8, Math.min(right + 10, innerWidth - preview.value.offsetWidth - 8)) + 'px',
    top: Math.max(8, Math.min(bounds.top, innerHeight - preview.value.offsetHeight - 8)) + 'px',
  }
}
const outside = (event: PointerEvent) => {
  const target = event.target
  if (!(target instanceof Element) || preview.value?.contains(target)) return
  if (target.closest('.asset-tile, .dock-resizer, dialog, [role="listbox"], [role="menu"]')) return
  close()
}
const escape = (event: KeyboardEvent) => {
  if (document.querySelector('[role="menu"]')) return
  if (event.key !== 'Escape' || event.isComposing || document.querySelector('dialog[open]')) return
  if (preview.value?.querySelector('[role="combobox"][aria-expanded="true"]')) return
  event.preventDefault()
  event.stopPropagation()
  close({ isRestoreRequested: true })
}
watch([() => props.anchor, () => props.asset.id], () => {
  isDetails.value = false
  if (preview.value) {
    preview.value.scrollTop = 0
  }
  void nextTick(place)
})
onMounted(() => {
  const sidebar = props.anchor.closest('.workspace-left-dock')
  const list = props.anchor.closest('.asset-results')
  observer = new ResizeObserver(place)
  if (sidebar) {
    observer.observe(sidebar)
  }
  if (preview.value) {
    observer.observe(preview.value)
  }
  list?.addEventListener('scroll', place)
  window.addEventListener('resize', place)
  window.addEventListener('pointerdown', outside, true)
  window.addEventListener('keydown', escape, true)
  place()
  onDispose = () => list?.removeEventListener('scroll', place)
})
let onDispose: (() => void) | undefined
onBeforeUnmount(() => {
  observer?.disconnect()
  onDispose?.()
  window.removeEventListener('resize', place)
  window.removeEventListener('pointerdown', outside, true)
  window.removeEventListener('keydown', escape, true)
})
</script>

<style lang="less" scoped>
:where(.view--asset-quick-preview) {
  &.asset-preview {
    position: fixed;
    z-index: 90;
    display: grid;
    gap: 6px;
    grid-template-columns: minmax(0, 1fr);
    width: min(248px, calc(100vw - 16px));
    max-height: calc(100vh - 16px);
    padding: 10px;
    overflow: auto;
    overscroll-behavior: contain;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    box-shadow:
      0 12px 38px #0007,
      0 2px 6px #0004;
    color: var(--text);
    transition: top var(--motion-fast) var(--ease-out);
  }

  .preview-image {
    position: relative;
    width: 100%;
    padding: 0;
    overflow: hidden;
    border: 0;
    border-radius: 7px;
    background: repeating-conic-gradient(#303236 0 25%, #27292c 0 50%) 0 / 16px 16px;
    cursor: zoom-in;

    .media-img {
      width: 100%;
      height: min(154px, 40vh);
      object-fit: contain;
    }

    :where(.media-img).is-portrait {
      height: min(236px, 40vh);
    }

    :where(.vector-img, .lucide) {
      position: absolute;
      right: 7px;
      bottom: 7px;
      box-sizing: content-box;
      padding: 4px;
      border-radius: 5px;
      background: #1c1b20d1;
      color: white;
      opacity: 0;
      transition: opacity var(--motion-fast);
    }

    &:hover :where(.vector-img, .lucide),
    &:focus-visible :where(.vector-img, .lucide) {
      opacity: 1;
    }
  }

  .preview-name,
  .preview-meta,
  .section-footer {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .preview-name .emphasis-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    font-size: 13px;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .preview-name .control-btn {
    min-width: 22px;
    min-height: 22px;
    padding: 2px;
  }

  .preview-meta {
    flex-wrap: wrap;
    gap: 2px 8px;
    margin-bottom: 4px;
    font-size: 11px;
    color: var(--text-muted);
  }

  &.asset-preview .section-footer .control-btn {
    min-height: 28px;
    padding: 4px 8px;
    font-size: 12px;
  }

  .section-footer .icon-button {
    margin-left: auto;
  }

  &.asset-preview .section-footer .control-btn[aria-expanded] :where(.vector-img, .lucide) {
    transition: rotate var(--motion-fast) var(--ease-out);
  }

  &.asset-preview .section-footer .control-btn[aria-expanded='true'] :where(.vector-img, .lucide) {
    rotate: 180deg;
  }

  @media (prefers-reduced-motion: reduce) {
    &.asset-preview {
      transition: none;
    }
  }
}
</style>
