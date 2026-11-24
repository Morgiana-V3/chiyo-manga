<script setup lang="ts">
import { ref } from 'vue'
import { Plus, Ellipsis } from 'lucide-vue-next'
import { artworkLayers } from '../../../shared/layers'
import type { Page } from '../../../shared/model'
import { state, page, execute } from '../editor'
import { openMenu } from '../context-menu'
import PanelClips from './PanelClips.vue'
import LayerArtwork from './LayerArtwork.vue'

type Side = 'before' | 'after'
const dragged = ref('')
const target = ref<{ id: string; side: Side }>()
function addPage(source: Page, side?: Side) {
  if (!state.value) return
  const { width, height, dpi, margin } = source
  void execute({
    type: 'page.add',
    anchor: side ? { id: source.id, side } : undefined,
    page: {
      id: crypto.randomUUID(),
      name: side ? '未命名页' : `第 ${state.value.project.pages.length + 1} 页`,
      width,
      height,
      dpi,
      margin,
      printRenderer: 'software-v1',
      layers: [],
    },
  })
}
function move(id: string, to: string, side: Side) {
  return execute({ type: 'page.move', id, anchor: { id: to, side } })
}
function options(event: MouseEvent, entry: Page) {
  if (!state.value) return
  const { pages } = state.value.project
  const at = pages.findIndex((p) => p.id === entry.id)
  const busy = state.value.busy
  openMenu(event, [
    {
      label: '在此页前插入空白页',
      disabled: busy || pages.length >= 100,
      run: () => addPage(entry, 'before'),
    },
    {
      label: '在此页后插入空白页',
      disabled: busy || pages.length >= 100,
      run: () => addPage(entry, 'after'),
    },
    {
      label: '向前移一页',
      disabled: busy || at <= 0,
      run: () => move(entry.id, pages[at - 1].id, 'before'),
    },
    {
      label: '向后移一页',
      disabled: busy || at >= pages.length - 1,
      run: () => move(entry.id, pages[at + 1].id, 'after'),
    },
  ])
}
function dragStart(event: DragEvent, id: string) {
  if (!event.dataTransfer || state.value?.busy) return
  dragged.value = id
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('application/x-chiyo-page', id)
}
function over(event: DragEvent, id: string) {
  if (!dragged.value || dragged.value === id || state.value?.busy) {
    target.value = undefined
    return
  }
  event.preventDefault()
  const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
  target.value = { id, side: event.clientX < box.left + box.width / 2 ? 'before' : 'after' }
}
function clearDrag() {
  dragged.value = ''
  target.value = undefined
}
function drop(event: DragEvent, id: string) {
  if (target.value?.id === id && dragged.value && !state.value?.busy) {
    event.preventDefault()
    void move(dragged.value, id, target.value.side)
  }
  clearDrag()
}
</script>
<template>
  <section
    v-if="state && page"
    class="pages-section"
  >
    <div class="section-heading">
      <h2>页面</h2>
      <div class="page-actions">
        <button
          class="icon-button"
          aria-label="页面操作"
          title="插页与调整页序"
          @click="options($event, page)"
        >
          <Ellipsis :size="16" />
        </button>
        <button
          class="icon-button"
          aria-label="添加页面"
          title="在末尾添加页面"
          :disabled="state.busy || state.project.pages.length >= 100"
          @click="addPage(page)"
        >
          <Plus :size="16" />
        </button>
      </div>
    </div>
    <div class="page-strip">
      <button
        v-for="(entry, index) in state.project.pages"
        :key="entry.id"
        class="page-tile"
        :class="{ active: entry.id === page.id }"
        :data-drop="target?.id === entry.id ? target.side : undefined"
        :title="`第 ${index + 1} 页 · ${entry.name}`"
        :aria-current="entry.id === page.id ? 'page' : undefined"
        :draggable="!state.busy"
        @click="execute({ type: 'page.select', id: entry.id })"
        @contextmenu="options($event, entry)"
        @dragstart="dragStart($event, entry.id)"
        @dragover="over($event, entry.id)"
        @drop="drop($event, entry.id)"
        @dragend="clearDrag"
      >
        <svg
          :viewBox="`0 0 ${entry.width} ${entry.height}`"
          aria-hidden="true"
        >
          <rect
            :width="entry.width"
            :height="entry.height"
            fill="white"
          />
          <PanelClips
            :panels="entry.layers.filter((item) => item.kind === 'panel')"
            prefix="thumb-clip-"
          />
          <LayerArtwork
            :layers="artworkLayers(entry.layers, 'final')"
            clip-prefix="thumb-clip-"
          />
        </svg>
        <span>{{ entry.name }}</span>
      </button>
    </div>
  </section>
</template>
<style scoped lang="less">
.page-actions {
  display: flex;
  gap: 4px;
}

.page-tile[data-drop='before'] {
  box-shadow: -3px 0 #cf8ca5;
}

.page-tile[data-drop='after'] {
  box-shadow: 3px 0 #cf8ca5;
}
</style>
