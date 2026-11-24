<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { error, execute, page, state } from '../editor'
import ContinuityDesk from './ContinuityDesk.vue'
import { continuityAudit, inspectPage, type Finding } from '../preflight'
import StoryCoverage from './StoryCoverage.vue'
const coverage = ref<Finding>()
async function locateStory(id: string) {
  if (!page.value) return
  await execute({ type: 'page.select', id: page.value.id, layerId: id })
  if (!error.value) dialog.value?.close()
}
import PageProof from './PageProof.vue'

const emit = defineEmits<{ close: []; export: [] }>()
const dialog = ref<HTMLDialogElement>()
const rows = ref<{ id: string; name: string; number: number; items: Finding[] }[]>([])
const phase = ref<'reading' | 'ready'>('reading')
const filter = ref<'all' | Finding['group']>('action')
const proof = ref<Finding>()
const opening = ref(false)
const continuityOpen = ref(false)
let sequence = 0
const signature = computed(() =>
  JSON.stringify([
    state.value?.project.id,
    state.value?.project.pages,
    state.value?.project.assets.map((a) => [a.id, a.name, a.sha256, a.kind, a.referenceViews]),
  ]),
)
const total = computed(() => state.value?.project.pages.length ?? 0)
const buckets = computed(() =>
  rows.value.reduce(
    (counts, r) => {
      for (const f of r.items) counts[f.group]++
      return counts
    },
    { action: 0, unreviewed: 0, match: 0, hidden: 0 },
  ),
)
const shown = computed(() =>
  rows.value
    .map((row) => ({
      ...row,
      items: row.items.filter((f) => filter.value === 'all' || filter.value === f.group),
    }))
    .filter((r) => r.items.length),
)

async function scan() {
  const current = ++sequence
  const project = state.value?.project
  rows.value = []
  phase.value = 'reading'
  if (!project) return
  const continuity = continuityAudit(project)
  for (const [i, p] of project.pages.entries()) {
    const items = await inspectPage(p, project.assets, continuity)
    if (current !== sequence) return
    rows.value.push({ id: p.id, name: p.name, number: i + 1, items })
  }
  phase.value = 'ready'
}
watch(signature, scan, { immediate: true })
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  sequence++
})
async function locate(id: string, item: Finding) {
  if (opening.value) return
  opening.value = true
  try {
    await execute({ type: 'page.select', id, layerId: item.layerId })
    await nextTick()
    if (error.value || page.value?.id !== id) return
    if (item.story) coverage.value = item
    else if (item.continuity) continuityOpen.value = true
    else if (item.proofId || item.referenceId) proof.value = item
    else dialog.value?.close()
  } finally {
    opening.value = false
  }
}
</script>
<template>
  <dialog
    ref="dialog"
    class="book-preflight"
    aria-label="整册出稿检查"
    @keydown.stop
    @close.self="emit('close')"
  >
    <header>
      <h2>整册出稿检查</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <p role="status">
      {{ phase === 'reading' ? '正在检查' : '已检查' }} {{ rows.length }} / {{ total }} 页
    </p>
    <nav aria-label="检查结果筛选">
      <button
        v-for="tab in [
          ['action', '待处理', buckets.action],
          ['unreviewed', '待确认', buckets.unreviewed],
          ['match', '该处符合', buckets.match],
          ['hidden', '本格不可见', buckets.hidden],
          ['all', '全部', buckets.action + buckets.unreviewed + buckets.match + buckets.hidden],
        ] as const"
        :key="tab[0]"
        :aria-pressed="filter === tab[0]"
        @click="filter = tab[0]"
      >
        {{ tab[1] }}（{{ tab[2] }}）
      </button>
    </nav>
    <section
      class="preflight-results"
      aria-label="逐页检查结果"
    >
      <p v-if="!shown.length && phase === 'ready'">当前筛选下没有记录。</p>
      <section
        v-for="r in shown"
        :key="r.id"
      >
        <h3>第 {{ r.number }} 页 · {{ r.name }}</h3>
        <button
          v-for="item in r.items"
          :key="
            [
              item.title,
              item.layerId,
              item.proofId,
              item.referenceId,
              item.storyId,
              item.detail,
            ].join('/')
          "
          :disabled="opening || state?.busy"
          @click="locate(r.id, item)"
        >
          <strong>{{ item.title }}</strong
          ><span>{{ item.detail }}</span>
        </button>
      </section>
    </section>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
    <footer>
      <button
        :disabled="phase === 'reading'"
        @click="scan"
      >
        重新检查</button
      ><button
        :disabled="phase === 'reading' || state?.busy"
        @click="emit('export')"
      >
        导出整册 CBZ…
      </button>
    </footer>
    <ContinuityDesk
      v-if="continuityOpen"
      @close="continuityOpen = false"
    />
    <StoryCoverage
      v-if="coverage && page"
      :page="page"
      :initial-id="coverage.storyId"
      @close="coverage = undefined"
      @locate="locateStory"
    />
    <PageProof
      v-if="proof"
      :initial-proof-id="proof.proofId"
      :initial-reference-id="proof.referenceId"
      :initial-feature-id="proof.featureId"
      :initial-panel-id="proof.layerId"
      @close="proof = undefined"
    />
  </dialog>
</template>
<style scoped lang="less">
.book-preflight {
  width: min(720px, 88vw);
  max-height: 86vh;
  padding: 20px;
  color: #eee;
  background: #25262b;
  border: 1px solid #55515a;
  border-radius: 10px;
}

.book-preflight::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
nav,
footer {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

header {
  justify-content: space-between;
}

h2,
h3 {
  margin: 0;
}

h3 {
  font-size: 14px;
  padding: 14px 0 6px;
}

nav button[aria-pressed='true'] {
  background: #55445e;
  border-color: #b895c4;
}

.preflight-results {
  overflow: auto;
  max-height: 46vh;
  min-height: 90px;
  margin: 10px 0;
}

.preflight-results button {
  display: grid;
  grid-template-columns: minmax(140px, 42%) 1fr;
  width: 100%;
  text-align: left;
  gap: 12px;
  margin: 3px 0;
  padding: 8px;
}

.preflight-results span {
  color: #d4ccd5;
  overflow-wrap: anywhere;
}

footer {
  justify-content: flex-end;
}
</style>
