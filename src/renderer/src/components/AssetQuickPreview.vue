<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChevronDown, Maximize2, Pin, X } from 'lucide-vue-next'
import { assetUsages } from '../../../shared/asset-usage'
import { assetLabels, type Asset } from '../../../shared/model'
import { assetUrl, state } from '../editor'
import { openAssetTab, pinReference } from '../session'

const props = defineProps<{ asset: Asset; anchor: HTMLElement; viewId?: string; global: boolean }>()
const emit = defineEmits<{ close: []; insert: [] }>()
const preview = ref<HTMLElement>()
const position = ref<{ left: string; top: string }>()
const details = ref(false)
const count = computed(() =>
  state.value
    ? assetUsages(state.value.project, props.asset).filter((u) => !u.otherVersion).length
    : 0,
)
function close(restore = false) {
  if (restore && props.anchor.isConnected) props.anchor.focus({ preventScroll: true })
  emit('close')
}
function insert() {
  emit('insert')
  close()
}
function pin() {
  pinReference(props.asset.id, props.viewId || undefined)
  close()
}
function view() {
  openAssetTab(props.asset.id)
  close()
}

let observer: ResizeObserver | undefined
function place() {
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
function outside(event: PointerEvent) {
  const target = event.target
  if (!(target instanceof Element) || preview.value?.contains(target)) return
  if (target.closest('.asset-tile, .dock-resizer, dialog, [role="listbox"]')) return
  close()
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.isComposing || document.querySelector('dialog[open]')) return
  if (preview.value?.querySelector('[role="combobox"][aria-expanded="true"]')) return
  event.preventDefault()
  event.stopPropagation()
  close(true)
}
watch([() => props.anchor, () => props.asset.id], () => {
  details.value = false
  if (preview.value) preview.value.scrollTop = 0
  void nextTick(place)
})
onMounted(() => {
  const sidebar = props.anchor.closest('.workspace-left-dock')
  const list = props.anchor.closest('.asset-results')
  observer = new ResizeObserver(place)
  if (sidebar) observer.observe(sidebar)
  if (preview.value) observer.observe(preview.value)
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

<template>
  <section
    ref="preview"
    class="asset-preview"
    role="dialog"
    aria-label="素材预览"
    :style="position"
    @contextmenu.stop
  >
    <button
      type="button"
      class="preview-image"
      aria-label="大图查看"
      data-tooltip="大图查看"
      @click="view"
    >
      <img
        :src="assetUrl(asset.id)"
        :alt="asset.name"
        :class="{ portrait: asset.height > asset.width }"
        draggable="false"
      />
      <Maximize2 :size="15" />
    </button>
    <div class="preview-name">
      <strong :title="asset.name">{{ asset.name }}</strong>
      <button
        class="icon-button"
        aria-label="关闭素材预览"
        @click="close(true)"
      >
        <X :size="14" />
      </button>
    </div>
    <div class="preview-meta">
      <span>{{ global ? '全局素材' : '工作图' }} · {{ assetLabels[asset.kind] }}</span>
      <span>{{ asset.width }} × {{ asset.height }} px</span>
      <span>{{ count }} 处页内引用</span>
    </div>
    <footer>
      <button
        class="primary"
        :disabled="state?.busy"
        @click="insert"
      >
        放入画布
      </button>
      <button
        :aria-expanded="details"
        aria-label="素材详情"
        @click="details = !details"
      >
        详情<ChevronDown :size="13" />
      </button>
      <button
        class="icon-button"
        aria-label="钉住对照"
        data-tooltip="钉住对照"
        @click="pin"
      >
        <Pin :size="15" />
      </button>
    </footer>
    <slot v-if="details" />
  </section>
</template>

<style scoped lang="less">
.asset-preview {
  position: fixed;
  z-index: 90;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
  width: min(248px, calc(100vw - 16px));
  max-height: calc(100vh - 16px);
  padding: 10px;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: var(--surface);
  color: var(--text);
  box-shadow:
    0 12px 38px #0007,
    0 2px 6px #0004;
  overflow: auto;
  overscroll-behavior: contain;
  transition: top 140ms var(--ease-out);
}

.preview-image {
  position: relative;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 7px;
  overflow: hidden;
  background: repeating-conic-gradient(#303236 0 25%, #27292c 0 50%) 0 / 16px 16px;
  cursor: zoom-in;

  img {
    width: 100%;
    height: min(154px, 40vh);
    object-fit: contain;
  }

  .portrait {
    height: min(236px, 40vh);
  }

  svg {
    position: absolute;
    right: 7px;
    bottom: 7px;
    background: #1c1b20d1;
    color: white;
    border-radius: 5px;
    padding: 4px;
    box-sizing: content-box;
    opacity: 0;
  }

  &:hover svg,
  &:focus-visible svg {
    opacity: 1;
  }
}

.preview-name,
.preview-meta,
footer {
  display: flex;
  align-items: center;
  gap: 6px;
}

.preview-name strong {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-name button {
  min-height: 22px;
  min-width: 22px;
  padding: 2px;
}

.preview-meta {
  color: var(--text-muted);
  flex-wrap: wrap;
  font-size: 11px;
  gap: 2px 8px;
  margin-bottom: 4px;
}

.asset-preview footer button {
  min-height: 28px;
  padding: 4px 8px;
  font-size: 12px;
}

footer .icon-button {
  margin-left: auto;
}

.asset-preview footer button[aria-expanded='true'] svg {
  rotate: 180deg;
}

@media (prefers-reduced-motion: reduce) {
  .asset-preview {
    transition: none;
  }
}
</style>
