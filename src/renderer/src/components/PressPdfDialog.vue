<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { defaultBinding } from '../../../shared/book-spreads'
import {
  defaultPrintSettings,
  pressGeometry,
  printSettings,
  type PressBook,
} from '../../../shared/print-edition'
import { useAnimatedDialog } from '../backdrop-close'
import { state, notice } from '../editor'
import AppSelect from './AppSelect.vue'

const props = defineProps<{ book: PressBook; projectId: string; revision: number }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const settings = ref({ ...defaultPrintSettings })
const direction = ref((state.value?.project.binding ?? defaultBinding).direction)
const busy = ref(false)
const failure = ref('')
const proof = computed(() => {
  if (
    state.value?.project.id !== props.projectId ||
    state.value.project.revision !== props.revision
  ) {
    return { message: '工程已修改，请关闭并重新选择定稿 CBZ' }
  }
  const options = printSettings.safeParse(settings.value)
  if (!options.success) {
    return { message: '出血宽度须在 0 至 20 mm 之间' }
  }
  try {
    const outside = props.book.pages.flatMap((page, index) =>
      pressGeometry(page, options.data).outside ? ['P' + (index + 1)] : [],
    )
    return { outside, options: options.data }
  } catch (cause) {
    return { message: cause instanceof Error ? cause.message : String(cause) }
  }
})
async function submit() {
  if (!proof.value.options || busy.value || state.value?.busy) {
    return
  }
  busy.value = true
  failure.value = ''
  try {
    const path = await window.chiyo.exportPressPdf(
      props.projectId,
      props.revision,
      props.book.ticket,
      { ...proof.value.options, direction: direction.value },
    )
    if (path) {
      notice.value = '已导出：' + path
      close()
    }
  } catch (cause) {
    failure.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}
onMounted(() => dialog.value?.showModal())
</script>
<template>
  <dialog
    ref="dialog"
    class="workflow-dialog"
    aria-label="从定稿 CBZ 生成印刷 PDF"
    @keydown.stop
    @cancel.prevent="!busy && close()"
  >
    <h2>从定稿 CBZ 生成印刷 PDF</h2>
    <p>{{ book.name }} · 共 {{ book.pages.length }} 页</p>
    <fieldset :disabled="busy">
      <div class="field-grid">
        <label
          >四边出血 · mm<input
            v-model.number="settings.bleed"
            type="number"
            min="0"
            max="20"
            step="0.1"
        /></label>
        <label
          >装订方向<AppSelect
            v-model="direction"
            :options="
              [
                { value: 'rtl', label: '右装 · 从右向左' },
                { value: 'ltr', label: '左装 · 从左向右' },
              ] as const
            "
        /></label>
      </div>
      <label
        ><input
          v-model="settings.marks"
          type="checkbox"
        />添加裁切线</label
      >
    </fieldset>
    <p
      v-if="proof.outside?.length"
      role="status"
    >
      墨迹超出净裁范围：{{ proof.outside.join('、') }}
    </p>
    <p v-else-if="proof.options">全部页面墨迹均在净裁范围内</p>
    <p
      v-if="proof.message || failure"
      role="alert"
    >
      {{ proof.message || failure }}
    </p>
    <footer class="button-row">
      <button
        :disabled="busy"
        @click="close()"
      >
        取消</button
      ><button
        class="primary"
        :disabled="!proof.options || busy || state?.busy"
        @click="submit"
      >
        {{ busy ? '正在导出…' : '导出 PDF…' }}
      </button>
    </footer>
  </dialog>
</template>
