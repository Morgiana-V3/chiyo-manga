<template>
  <dialog
    ref="dialog"
    class="view--press-pdf-dialog workflow-dialog dialog-panel"
    aria-label="从定稿 CBZ 生成印刷 PDF"
    @keydown.stop
    @cancel.prevent="requestCancel"
  >
    <h2 class="section-title">从定稿 CBZ 生成印刷 PDF</h2>
    <p class="desc-text">{{ book.name }} · 共 {{ book.pages.length }} 页</p>
    <fieldset
      class="field-group"
      :disabled="isBusy"
    >
      <div class="field-grid">
        <label class="field-label"
          >四边出血 · mm<input
            v-model.number="settings.bleed"
            class="field-input"
            type="number"
            min="0"
            max="20"
            step="0.1"
        /></label>
        <label class="field-label"
          >装订方向<Dropdown
            v-model="direction"
            :options="
              [
                { value: 'rtl', label: '右装 · 从右向左' },
                { value: 'ltr', label: '左装 · 从左向右' },
              ] as const
            "
        /></label>
      </div>
      <label class="field-label"
        ><input
          v-model="settings.marks"
          class="field-input"
          type="checkbox"
        />添加裁切线</label
      >
    </fieldset>
    <p
      v-if="proof.outside?.length"
      class="desc-text"
      role="status"
    >
      墨迹超出净裁范围：{{ proof.outside.join('、') }}
    </p>
    <p
      v-else-if="proof.options"
      class="desc-text"
    >
      全部页面墨迹均在净裁范围内
    </p>
    <p
      v-if="proof.message || failure"
      class="desc-text"
      role="alert"
    >
      {{ proof.message || failure }}
    </p>
    <footer class="button-row section-footer">
      <button
        class="control-btn"
        :disabled="isBusy"
        @click="close()"
      >
        取消</button
      ><button
        class="primary control-btn"
        :disabled="!proof.options || isBusy || state?.busy"
        @click="submit"
      >
        {{ isBusy ? '正在导出…' : '导出 PDF…' }}
      </button>
    </footer>
  </dialog>
</template>

<script lang="ts" setup>
/** 收集印刷 PDF 的页面尺寸和输出设置，展示印刷检查结果并处理保存。 */
import { computed, onMounted, ref } from 'vue'

import { outcome } from '@/shared/outcome'
import { defaultBinding } from '@/shared/book/book-spreads'
import {
  defaultPrintSettings,
  pressGeometry,
  printSettings,
  type PressBook,
} from '@/shared/export/print-edition'
import { createCancelHandler, useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'
import { editorFeedback, state } from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{ book: PressBook; projectId: string; revision: number }>()
const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('close'))
const settings = ref({ ...defaultPrintSettings })
const direction = ref((state.value?.project.binding ?? defaultBinding).direction)
const isBusy = ref(false)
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
    return { message: outcome.fromIssue(cause, '无法生成印刷校样，请核对出稿设置。').message }
  }
})
const submit = async () => {
  if (!proof.value.options || isBusy.value || state.value?.busy) {
    return
  }
  isBusy.value = true
  failure.value = ''
  try {
    const path = await window.chiyo.exportPressPdf({
      projectId: props.projectId,
      revision: props.revision,
      ticket: props.book.ticket,
      options: { ...proof.value.options, direction: direction.value },
    })
    if (path) {
      editorFeedback.notify('已导出：' + path)
      close()
    }
  } catch (cause) {
    failure.value = outcome.fromIssue(cause, '无法生成印刷校样，请核对出稿设置。').message
  } finally {
    isBusy.value = false
  }
}
onMounted(() => dialog.value?.showModal())

const requestCancel = createCancelHandler(isBusy, close)
</script>
