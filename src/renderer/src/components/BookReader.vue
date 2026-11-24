<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { bookSpreads, defaultBinding, type BookBinding } from '../../../shared/book-spreads'
import { state, page, execute, error } from '../editor'
import { renderPrintPage } from '../print-page'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const projectId = state.value!.project.id
const pages = computed(() => state.value!.project.pages)
const binding = computed(() => state.value!.project.binding ?? defaultBinding)
const spreads = computed(() => bookSpreads(pages.value.length, binding.value))
const anchor = ref(page.value!.id)
const index = computed(() => {
  const i = pages.value.findIndex((p) => p.id === anchor.value)
  return Math.max(
    0,
    spreads.value.findIndex((pair) => pair.includes(i)),
  )
})
const slots = computed(() =>
  spreads.value[index.value].map((n) => (n === null ? null : { n, page: pages.value[n] })),
)
const images = ref<Record<string, string>>({})
const message = ref('')
const setting = ref(false)
const cache = new Map<string, string>()
let sequence = 0
function turn(by: number) {
  const pair = spreads.value[index.value + by]
  if (!pair) return
  const first = Math.min(...pair.filter((n): n is number => n !== null))
  anchor.value = pages.value[first].id
}
async function configure(patch: Partial<BookBinding>) {
  if (setting.value) return
  setting.value = true
  try {
    await execute({ type: 'project.binding', binding: { ...binding.value, ...patch } })
    if (error.value) message.value = error.value
  } finally {
    setting.value = false
  }
}
function key(event: KeyboardEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLSelectElement)
    return
  const sign = binding.value.direction === 'rtl' ? -1 : 1
  const offsets: Record<string, number> = {
    PageDown: 1,
    PageUp: -1,
    ArrowRight: sign,
    ArrowLeft: -sign,
  }
  const offset = offsets[event.key]
  if (!offset) return
  event.preventDefault()
  turn(offset)
}
const paper = computed(() => {
  const sizes = slots.value.map((s) =>
    s ? [s.page.width / s.page.dpi, s.page.height / s.page.dpi] : [0, 0],
  )
  const w = Math.max(...sizes.map((s) => s[0]))
  const h = Math.max(...sizes.map((s) => s[1]))
  return sizes.map(([x]) => ({ width: 'min(' + (50 * x) / w + 'cqw, ' + (100 * x) / h + 'cqh)' }))
})
const signature = computed(() =>
  JSON.stringify([
    slots.value.map((s) => s?.page ?? null),
    state.value?.project.assets.map((a) => [a.id, a.sha256]),
  ]),
)
watch(
  signature,
  async () => {
    const seq = ++sequence
    const next: Record<string, string> = {}
    const assets = state.value!.project.assets.map((a) => a.sha256)
    message.value = ''
    images.value = {}
    try {
      for (const item of slots.value) {
        if (!item) continue
        const p = item.page
        const k = JSON.stringify([p, assets])
        let url = cache.get(k)
        if (!url) url = await renderPrintPage(p)
        if (seq !== sequence) return
        cache.delete(k)
        cache.set(k, url)
        if (cache.size > 4) cache.delete(cache.keys().next().value!)
        next[p.id] = url
      }
      images.value = next
    } catch (e) {
      if (seq === sequence) message.value = '无法读取成页：' + String(e)
    }
  },
  { immediate: true },
)
async function edit(id: string) {
  await execute({ type: 'page.select', id })
  if (error.value) message.value = error.value
  else dialog.value?.close()
}
watch(
  () => state.value?.project.id,
  (id) => {
    if (id !== projectId) emit('close')
  },
)
onMounted(() => dialog.value?.showModal())
onUnmounted(() => {
  sequence++
  cache.clear()
})
</script>

<template>
  <dialog
    ref="dialog"
    aria-label="对页试读"
    class="book-reader"
    @close.self="emit('close')"
    @keydown.stop="key"
  >
    <header>
      <h2>对页试读</h2>
      <label
        >装订<select
          aria-label="装订方向"
          :value="binding.direction"
          :disabled="setting"
          @change="
            configure({
              direction: ($event.target as HTMLSelectElement).value as BookBinding['direction'],
            })
          "
        >
          <option value="rtl">右装 · 从右向左读</option>
          <option value="ltr">左装 · 从左向右读</option>
        </select></label
      >
      <label
        ><input
          type="checkbox"
          :checked="binding.firstSingle"
          :disabled="setting"
          @change="configure({ firstSingle: ($event.target as HTMLInputElement).checked })"
        />首页单独显示</label
      >
      <button @click="dialog?.close()">关闭</button>
    </header>
    <div
      class="reader-stage"
      aria-label="装订成页"
    >
      <div
        v-for="(s, i) in slots"
        :key="i"
        class="reader-slot"
        :class="i ? 'right' : 'left'"
      >
        <button
          v-if="s && images[s.page.id]"
          class="reader-paper"
          :style="paper[i]"
          :aria-label="'编辑第 ' + (s.n + 1) + ' 页'"
          :title="s.page.name + ' · 点击编辑'"
          @click="edit(s.page.id)"
        >
          <img
            :src="images[s.page.id]"
            :alt="'第 ' + (s.n + 1) + ' 页 · ' + s.page.name"
          />
        </button>
      </div>
      <p
        v-if="message || !Object.keys(images).length"
        role="status"
      >
        {{ message || '正在读取成页…' }}
      </p>
    </div>
    <footer>
      <button
        :disabled="index === 0"
        @click="turn(-1)"
      >
        上一组
      </button>
      <select
        v-model="anchor"
        aria-label="跳转到画页"
      >
        <option
          v-for="(p, i) in pages"
          :key="p.id"
          :value="p.id"
        >
          第 {{ i + 1 }} 页 · {{ p.name }}
        </option>
      </select>
      <span>{{ index + 1 }} / {{ spreads.length }} 组</span>
      <button
        :disabled="index + 1 >= spreads.length"
        @click="turn(1)"
      >
        下一组
      </button>
    </footer>
  </dialog>
</template>
<style scoped>
.book-reader {
  width: min(1240px, 96vw);
  max-width: 96vw;
  height: min(920px, 93vh);
  padding: 0;
}

.book-reader[open] {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
}

.book-reader header,
.book-reader footer,
.book-reader label {
  display: flex;
  align-items: center;
  gap: 10px;
}

.book-reader header,
.book-reader footer {
  padding: 10px 15px;
  flex-wrap: wrap;
}

.book-reader label {
  flex-direction: row;
  white-space: nowrap;
}

.book-reader select {
  width: auto;
  max-width: min(54vw, 28rem);
}

.book-reader input[type='checkbox'] {
  width: auto;
  margin: 0;
}

.book-reader header h2 {
  margin: 0 auto 0 0;
}

.book-reader footer {
  justify-content: center;
}

.reader-stage {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  container-type: size;
  background: #363333;
  overflow: hidden;
}

.reader-slot {
  display: flex;
  align-items: center;
  min-width: 0;
}

.reader-slot.left {
  justify-content: flex-end;
}

.reader-slot.right {
  justify-content: flex-start;
}

.reader-paper {
  display: block;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: white;
  cursor: zoom-in;
}

.reader-paper img {
  display: block;
  width: 100%;
  height: auto;
}

.reader-stage p {
  position: absolute;
  inset: 40% 8% auto;
  text-align: center;
  color: white;
}
</style>
