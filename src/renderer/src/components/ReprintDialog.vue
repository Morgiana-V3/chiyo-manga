<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { state } from '../editor'
import type { ReprintPage } from '../../../shared/model'
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const busy = ref(false)
const message = ref('')
const result = ref<{ file: string; pages: ReprintPage[] }>()
const label = { retained: '沿用定稿', changed: '改页重绘', new: '新增页' }
async function publish() {
  const p = state.value?.project
  if (!p || busy.value) return
  busy.value = true
  message.value = ''
  result.value = undefined
  try {
    result.value = (await window.chiyo.exportReprint(p.id, p.revision)) ?? undefined
  } catch (e) {
    message.value = String(e)
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    aria-label="续版出稿"
    class="reprint"
    @close.self="emit('close')"
    @cancel="busy && $event.preventDefault()"
    @keydown.stop
  >
    <header class="section-heading">
      <h2>续版出稿</h2>
      <button
        :disabled="busy"
        @click="dialog?.close()"
      >
        关闭
      </button>
    </header>
    <p>
      选择旧工程和当时出版的原色 CBZ。千代按画页标识和图层、素材核对，在新册中沿用已定稿的
      PNG。新增和修改的画页按当前工程出稿。
    </p>
    <button
      :disabled="busy"
      @click="publish"
    >
      选择旧版并出稿…
    </button>
    <p
      v-if="busy"
      role="status"
    >
      正在核对画页与出版文件…
    </p>
    <p
      v-if="message"
      role="alert"
    >
      {{ message }}
    </p>
    <template v-if="result">
      <p role="status">已保存 {{ result.file }}</p>
      <table>
        <thead>
          <tr>
            <th>新页</th>
            <th>画页</th>
            <th>旧页</th>
            <th>出稿结果</th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="r in result.pages"
            :key="r.number"
          >
            <td>{{ r.number }}</td>
            <td>{{ r.name }}</td>
            <td>{{ r.previous ?? '—' }}</td>
            <td>
              {{ label[r.result]
              }}<small v-if="r.differingPixels"
                >旧渲染有 {{ r.differingPixels.toLocaleString() }} 个像素相差一级，已用原稿</small
              >
            </td>
          </tr>
        </tbody>
      </table></template
    >
  </dialog>
</template>
<style scoped>
.reprint {
  width: min(620px, 93vw);
  max-height: 85vh;
  overflow: auto;
  padding: 18px;
}

.reprint table {
  width: 100%;
  border-collapse: collapse;
}

.reprint th,
.reprint td {
  text-align: left;
  padding: 5px 7px;
  border-bottom: 1px solid #555;
}

.reprint small {
  display: block;
}

.reprint p {
  overflow-wrap: anywhere;
}
</style>
