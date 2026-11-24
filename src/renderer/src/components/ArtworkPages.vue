<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { artworkPages } from '../../../shared/artwork-pages'
import { isReference } from '../../../shared/draft-studio'
import { isBlankPage } from '../../../shared/model'
import { assetUrl, error, execute, importAssets, page, state } from '../editor'

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const anchor = page.value!
const projectId = state.value!.project.id
const paper = ref<'source' | 'page'>('source')
const useBlank = ref(isBlankPage(anchor))
const ids = ref<string[]>([])
const busy = ref(false)
const works = computed(() => {
  const project = state.value!.project
  return project.assets.filter((a) => !isReference(project, a))
})
const plan = computed(() => {
  try {
    return {
      action: artworkPages(state.value!.project, anchor.id, ids.value, paper.value, useBlank.value),
    }
  } catch (e) {
    return { message: e instanceof Error ? e.message : String(e) }
  }
})
const message = ref('')
async function loadFiles() {
  if (busy.value) return
  busy.value = true
  const existing = new Set(works.value.map((a) => a.id))
  try {
    await importAssets('artwork', undefined, 'work')
    message.value = error.value
    ids.value.push(...works.value.filter((a) => !existing.has(a.id)).map((a) => a.id))
  } finally {
    busy.value = false
  }
}
function move(index: number, by: number) {
  const [id] = ids.value.splice(index, 1)
  ids.value.splice(index + by, 0, id)
}
async function insert() {
  const action = plan.value.action
  if (!action || busy.value || state.value?.project.id !== projectId) return
  busy.value = true
  try {
    await execute(action)
    if (error.value) message.value = error.value
    else emit('close')
  } finally {
    busy.value = false
  }
}
watch(
  () => state.value?.project.id,
  (id) => {
    if (id !== projectId) emit('close')
  },
)
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="已有画稿组页"
    @close="emit('close')"
    @keydown.stop
  >
    <header>
      <h2>已有画稿组页</h2>
      <button @click="dialog?.close()">关闭</button>
    </header>
    <fieldset :disabled="busy || state?.busy">
      <button @click="loadFiles">导入画稿文件…</button>
      <p>每张画稿单独成页，原画层默认锁定。可在上方添加对白、拟声字或修正层。</p>
      <div
        v-if="works.length"
        class="works"
      >
        <label
          v-for="a in works"
          :key="a.id"
        >
          <input
            v-model="ids"
            type="checkbox"
            :value="a.id"
          />
          <img
            :src="assetUrl(a.id)"
            alt=""
            loading="lazy"
          />
          <span>{{ a.name }} · {{ a.width }} × {{ a.height }}</span>
        </label>
      </div>
      <label
        >页面尺寸
        <select v-model="paper">
          <option value="source">按原图像素建页</option>
          <option value="page">沿用当前纸张，等比缩小并居中</option>
        </select>
      </label>
      <label v-if="isBlankPage(anchor)"
        ><input
          v-model="useBlank"
          type="checkbox"
        />从当前空白页开始</label
      >
      <p v-else>插入「{{ anchor.name }}」之后</p>
      <ol
        v-if="ids.length"
        aria-label="成页顺序"
      >
        <li
          v-for="(id, index) in ids"
          :key="id"
        >
          <span>{{ works.find((a) => a.id === id)?.name }}</span>
          <button
            :disabled="index === 0"
            @click="move(index, -1)"
          >
            前移
          </button>
          <button
            :disabled="index === ids.length - 1"
            @click="move(index, 1)"
          >
            后移
          </button>
        </li>
      </ol>
      <p
        v-if="message || (ids.length && plan.message)"
        role="alert"
      >
        {{ message || plan.message }}
      </p>
      <button
        class="primary"
        :disabled="!plan.action"
        @click="insert"
      >
        插入 {{ ids.length }} 页
      </button>
    </fieldset>
  </dialog>
</template>
<style scoped lang="less">
dialog {
  width: min(580px, 90vw);
  max-height: 85vh;
  overflow: auto;
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 8px;
  background: #25262b;
}

dialog::backdrop {
  background: rgb(0 0 0 / 65%);
}

header,
label,
li {
  display: flex;
  align-items: center;
  gap: 8px;
}

header {
  justify-content: space-between;
}

h2 {
  font-size: 17px;
}

fieldset {
  display: grid;
  gap: 10px;
  padding: 0;
  border: 0;
}

p {
  margin: 0;
}

.works,
ol {
  max-height: 24vh;
  overflow: auto;
}

.works label,
li {
  padding-block: 4px;
}

ol {
  counter-reset: sheet;
  padding: 0;
  margin: 0;
}

li::before {
  counter-increment: sheet;
  content: counter(sheet) '.';
}

li span {
  flex: 1;
}

img {
  width: 38px;
  height: 44px;
  object-fit: contain;
}
</style>
