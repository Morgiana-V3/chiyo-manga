<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Asset } from '../../../shared/model'
import { readingShots } from '../../../shared/continuity'
import { featureTargets } from '../../../shared/design-features'
import { isLayerLocked } from '../../../shared/layers'
import { state, execute, error } from '../editor'
import { renderPrintPage } from '../print-page'
const props = defineProps<{ asset: Asset }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const pageId = ref(state.value!.project.activePageId)
const busy = ref(false)
const message = ref('')
const pages = computed(() => state.value!.project.pages)
const candidates = computed(() => {
  const project = state.value!.project
  const bound = new Set(
    project.pages.flatMap((page) => featureTargets(page, [props.asset]).map((t) => t.panel?.id)),
  )
  return readingShots(project).filter((s) => !bound.has(s.panel.id))
})
const page = computed(() => pages.value.find((p) => p.id === pageId.value))
const shots = computed(() => candidates.value.filter((s) => s.page.id === pageId.value))
const counts = computed(() => {
  const n = new Map<string, number>()
  for (const s of candidates.value) n.set(s.page.id, (n.get(s.page.id) ?? 0) + 1)
  return n
})
const images = ref<Record<string, string>>({})
const failed = ref('')
let sequence = 0
const drawingKey = computed(() =>
  JSON.stringify([
    page.value?.id,
    page.value?.width,
    page.value?.height,
    page.value?.printRenderer,
    page.value?.layers,
    shots.value.map((s) => s.panel.id),
  ]),
)
async function loadImages() {
  const token = ++sequence
  const entries = shots.value
  images.value = {}
  failed.value = ''
  try {
    for (const s of entries) {
      const url = await renderPrintPage(s.page, s.panel, 'sample-final')
      if (token !== sequence) return
      images.value = { ...images.value, [s.panel.id]: url }
    }
  } catch (e) {
    if (token === sequence) failed.value = String(e)
  }
}
watch(drawingKey, loadImages, { immediate: true })
async function bind(id: string) {
  const s = shots.value.find((s) => s.panel.id === id)
  if (!s || !images.value[id] || busy.value) return
  busy.value = true
  try {
    await execute({
      type: 'panel.bind-design',
      pageId: s.page.id,
      panelId: id,
      referenceId: props.asset.id,
    })
    message.value = error.value || s.label + ' 已绑定，已列入特征巡检。'
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  sequence++
})
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="查找未绑定画格"
    class="unbound"
    @close.self="emit('close')"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>查找未绑定画格 · {{ asset.name }}</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <label
      >画页<select
        v-model="pageId"
        aria-label="未绑定画页"
        @change="message = ''"
      >
        <option
          v-for="(p, i) in pages"
          :key="p.id"
          :value="p.id"
        >
          第 {{ i + 1 }} 页 · {{ p.name }}（{{ counts.get(p.id) ?? 0 }}）
        </option>
      </select></label
    >
    <p>点选能看见这份设计的画格，绑定后即可逐项核对。</p>
    <p
      v-if="message"
      role="status"
    >
      {{ message }}
    </p>
    <p
      v-if="failed"
      role="alert"
    >
      {{ failed }} <button @click="loadImages">重新读取</button>
    </p>
    <p v-if="!shots.length">本页所有出稿画格已绑定这份设计。</p>
    <div class="unbound-grid">
      <button
        v-for="s in shots"
        :key="s.panel.id"
        :disabled="busy || !images[s.panel.id] || isLayerLocked(s.page.layers, s.panel)"
        :aria-label="'绑定 ' + s.label"
        @click="bind(s.panel.id)"
      >
        <img
          v-if="images[s.panel.id]"
          :src="images[s.panel.id]"
          alt="出稿画格"
        /><span v-else>读取中…</span><strong>{{ s.panel.name }}</strong
        ><small>{{ isLayerLocked(s.page.layers, s.panel) ? '画格已锁定' : '绑定此格' }}</small>
      </button>
    </div>
  </dialog>
</template>
<style scoped>
.unbound {
  width: min(760px, 93vw);
  max-height: 85vh;
  overflow: auto;
  padding: 18px;
}

.unbound-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(175px, 1fr));
  gap: 8px;
}

.unbound-grid button {
  display: grid;
  gap: 4px;
  text-align: left;
}

.unbound-grid img {
  width: 100%;
  height: 145px;
  object-fit: contain;
  background: #eee;
}
</style>
