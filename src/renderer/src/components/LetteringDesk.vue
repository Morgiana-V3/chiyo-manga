<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { state, page, execute, error, characterDesigns } from '../editor'
import { auditDialogue, pageLettering, speakerDesign } from '../../../shared/lettering'
import { isLayerLocked } from '../../../shared/layers'
import type { Page } from '../../../shared/model'
import StoryCoverage from './StoryCoverage.vue'
const coverageOpen = ref(false)
async function openCoverage() {
  if (await save()) coverageOpen.value = true
}
async function locateSource(id: string) {
  await execute({ type: 'page.select', id: pageId.value, layerId: id })
  if (!error.value) dialog.value?.close()
}
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const pages = computed(() => state.value!.project.pages)
const initialId = state.value!.project.id
const pageId = ref(page.value!.id)
const lineId = ref('')
const query = ref('')
const message = ref('')
const busy = ref(false)
const all = computed(() =>
  pages.value.map((p, i) => ({ p, number: i + 1, lines: pageLettering(p) })),
)
const current = computed(() => all.value.find((e) => e.p.id === pageId.value))
const selected = computed(() => current.value?.lines.find((e) => e.layer.id === lineId.value))
const quotes = computed(() =>
  current.value ? auditDialogue(current.value.p.story ?? '', current.value.lines) : [],
)
const extra = computed(() => {
  if (!quotes.value.length) return []
  const linked = new Set(quotes.value.flatMap((q) => q.layerIds))
  return (
    current.value?.lines.filter(
      (e) => e.kind === '对白' && e.parts.some((s) => s.trim()) && !linked.has(e.layer.id),
    ) ?? []
  )
})
const hits = computed(() => {
  const term = query.value.trim().toLocaleLowerCase()
  const books = term ? all.value : all.value.filter((b) => b.p.id === pageId.value)
  return books.flatMap((b) =>
    b.lines
      .filter(
        (l) =>
          !term ||
          [l.parts.join(''), l.speaker, l.panel?.name, b.p.name]
            .join(' ')
            .toLocaleLowerCase()
            .includes(term),
      )
      .map((line) => ({ line, p: b.p, number: b.number })),
  )
})
type Fields = { parts: string[]; speaker: string; design: string | null; order: number | null }
const original = ref<Fields>()
const fields = ref<Fields>()
const dirty = computed(() => JSON.stringify(original.value) !== JSON.stringify(fields.value))
const locked = computed(
  () =>
    !!(
      selected.value &&
      current.value &&
      isLayerLocked(current.value.p.layers, selected.value.layer)
    ),
)
function readLine() {
  const s = selected.value
  const data = s
    ? {
        parts: [...s.parts],
        speaker: s.speaker,
        design: speakerDesign(s.layer, state.value!.project.assets),
        order: s.layer.readingOrder ?? null,
      }
    : undefined
  original.value = data
  fields.value = data ? { ...data, parts: [...data.parts] } : undefined
  message.value = ''
}
function first(p: Page) {
  return all.value.find((b) => b.p.id === p.id)?.lines[0]?.layer.id ?? ''
}
async function save() {
  if (!dirty.value) return true
  if (busy.value || !fields.value || !original.value || locked.value) return false
  busy.value = true
  try {
    const after = {
      ...fields.value,
      speaker: fields.value.speaker.trim(),
      order: fields.value.order || null,
    }
    if (
      after.order !== null &&
      (!Number.isInteger(after.order) || after.order < 1 || after.order > 500)
    ) {
      message.value = '格内顺序应为 1 至 500 的整数'
      return false
    }
    await execute({
      type: 'lettering.edit',
      pageId: pageId.value,
      id: lineId.value,
      before: original.value,
      after,
    })
    if (error.value) {
      message.value = error.value
      return false
    }
    readLine()
    return true
  } finally {
    busy.value = false
  }
}
async function choose(id: string, line?: string) {
  if (!(await save())) return
  const p = pages.value.find((p) => p.id === id)
  if (!p) return
  pageId.value = id
  lineId.value = line ?? first(p)
  readLine()
}
function assign(value: string) {
  if (!fields.value) return
  fields.value.design = value || null
  const actor = state.value?.project.assets.find((a) => a.id === value)
  if (actor) fields.value.speaker = actor.name.replace(/\s*[-·]\s*设计稿$/u, '')
}
async function switchPage(event: Event) {
  const select = event.target as HTMLSelectElement
  await choose(select.value)
  select.value = pageId.value
}
async function leave() {
  if (await save()) dialog.value?.close()
}
async function locate() {
  if (!lineId.value || !(await save())) return
  await execute({ type: 'page.select', id: pageId.value, layerId: lineId.value })
  if (error.value) message.value = error.value
  else dialog.value?.close()
}
watch(
  () => state.value?.project.id,
  (id) => {
    if (id !== initialId) emit('close')
  },
)
watch(
  () => state.value?.project.revision,
  () => {
    if (!dirty.value && !busy.value) readLine()
  },
)
onMounted(() => {
  lineId.value = first(page.value!)
  readLine()
  dialog.value?.showModal()
})
</script>
<template>
  <dialog
    ref="dialog"
    class="lettering-desk"
    aria-label="整册台词校对"
    @keydown.stop
    @cancel.prevent="leave"
    @close.self="emit('close')"
  >
    <header>
      <h2>整册台词校对</h2>
      <button @click="leave">关闭</button>
    </header>
    <div class="lettering-nav">
      <label
        >画页<select
          :value="pageId"
          aria-label="校对画页"
          @change="switchPage"
        >
          <option
            v-for="(p, i) in pages"
            :key="p.id"
            :value="p.id"
          >
            第 {{ i + 1 }} 页 · {{ p.name }}
          </option>
        </select></label
      >
      <label
        >全书查找<input
          v-model="query"
          aria-label="全书查找"
          placeholder="台词、说话人或画格"
      /></label>
    </div>
    <div class="lettering-columns">
      <aside class="lettering-list">
        <button
          v-for="h in hits"
          :key="h.line.layer.id"
          :aria-pressed="lineId === h.line.layer.id"
          @click="choose(h.p.id, h.line.layer.id)"
        >
          <small
            >第 {{ h.number }} 页 · {{ h.line.panel?.name ?? '页上文字' }} ·
            {{ h.line.kind }}</small
          ><b>{{ h.line.speaker || h.line.layer.name }}</b
          ><span>{{ h.line.parts.filter(Boolean).join(' ／ ') || '空白' }}</span>
        </button>
        <p v-if="!hits.length">没有找到成页文字。</p>
      </aside>
      <section
        v-if="current"
        class="lettering-edit"
      >
        <button @click="openCoverage">原文改编对照…</button>
        <h3>原文引句</h3>
        <p v-if="!quotes.length">本页原文未标出引句。</p>
        <div
          v-for="(q, i) in quotes"
          :key="i"
          class="quote-row"
        >
          <span>“{{ q.text }}”</span
          ><button
            v-if="q.layerId"
            @click="choose(pageId, q.layerId)"
          >
            {{ q.status }}</button
          ><strong v-else>{{ q.status }}</strong>
        </div>
        <details v-if="extra.length">
          <summary>成页另有 {{ extra.length }} 处对白待对照</summary>
          <button
            v-for="e in extra"
            :key="e.layer.id"
            @click="choose(pageId, e.layer.id)"
          >
            {{ e.parts.join(' ／ ') }}
          </button>
        </details>
        <template v-if="selected && fields">
          <h3>{{ selected.panel?.name ?? '页上文字' }} · {{ selected.kind }}</h3>
          <label
            >说话人<input
              v-model="fields.speaker"
              maxlength="100"
              :disabled="locked"
          /></label>
          <label
            >说话人设计稿<select
              :disabled="locked"
              :value="fields.design ?? ''"
              @change="assign(($event.target as HTMLSelectElement).value)"
            >
              <option value="">未绑定</option>
              <option
                v-for="a in characterDesigns"
                :key="a.id"
                :value="a.id"
              >
                {{ a.name }}
              </option>
            </select></label
          >
          <label
            >格内顺序<input
              v-model.number="fields.order"
              type="number"
              min="1"
              max="500"
              placeholder="按图层顺序"
              :disabled="locked"
          /></label>
          <label
            v-for="(_, i) in fields.parts"
            :key="i"
            >{{ i === 0 ? '正文' : '连体气泡 ' + i
            }}<textarea
              v-model="fields.parts[i]"
              rows="2"
              maxlength="10000"
              :disabled="locked"
            />
          </label>
          <div class="lettering-actions">
            <button
              :disabled="!dirty || locked || busy"
              @click="save"
            >
              保存台词</button
            ><button
              v-if="dirty"
              @click="readLine"
            >
              还原输入</button
            ><button @click="locate">定位成页文字</button>
          </div>
          <p v-if="locked">图层已锁定。</p>
        </template>
        <p
          v-if="message"
          role="alert"
        >
          {{ message }}
        </p>
      </section>
    </div>
    <StoryCoverage
      v-if="coverageOpen && current"
      :page="current.p"
      @close="coverageOpen = false"
      @locate="locateSource"
    />
  </dialog>
</template>
<style scoped>
.lettering-desk {
  width: min(900px, 92vw);
  max-height: 88vh;
  padding: 18px;
}

.lettering-desk header,
.lettering-nav,
.lettering-actions,
.quote-row {
  display: flex;
  align-items: center;
  gap: 9px;
}

.lettering-desk h2 {
  margin: 0 auto 0 0;
}

.lettering-nav {
  margin: 14px 0;
  flex-wrap: wrap;
}

.lettering-nav label {
  flex: 1;
}

.lettering-columns {
  display: grid;
  grid-template-columns: minmax(180px, 42%) minmax(0, 1fr);
  gap: 16px;
}

.lettering-list,
.lettering-edit {
  overflow: auto;
  max-height: 62vh;
}

.lettering-list button {
  display: grid;
  text-align: left;
  justify-items: start;
  width: 100%;
  gap: 3px;
  padding: 8px;
}

.lettering-list small {
  opacity: 0.75;
}

.lettering-list span {
  white-space: pre-line;
}

.lettering-desk button[aria-pressed='true'] {
  background: #51424c;
  border-color: #b78d9f;
}

.lettering-edit label {
  display: grid;
  gap: 3px;
  margin: 7px 0;
}

.lettering-edit h3 {
  margin: 5px 0 8px;
}

.quote-row {
  justify-content: space-between;
  margin: 5px 0;
}

.quote-row strong {
  color: #e0aa88;
}
</style>
