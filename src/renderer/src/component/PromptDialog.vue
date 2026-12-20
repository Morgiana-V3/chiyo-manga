<template>
  <dialog
    ref="dialog"
    class="component--prompt-dialog rename-dialog dialog-panel"
    :aria-label="title"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <form @submit.prevent="submit">
      <h2 class="section-title">{{ title }}</h2>
      <label class="field-label"
        >{{ label
        }}<input
          ref="input"
          v-model="name"
          class="field-input"
          :maxlength="maxLength"
          spellcheck="false"
          :required="!allowEmpty"
      /></label>
      <footer class="section-footer">
        <button
          class="control-btn"
          type="button"
          @click="closeDialog()"
        >
          取消</button
        ><button
          class="primary control-btn"
          :disabled="!allowEmpty && !name.trim()"
        >
          确定
        </button>
      </footer>
    </form>
  </dialog>
</template>

<script lang="ts" setup>
/** 收集单行文本，按调用者的标题、初值和校验要求提交或取消输入。 */
import { onMounted, ref } from 'vue'

import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

const props = withDefaults(
  defineProps<{
    initialValue: string
    title: string
    label: string
    maxLength?: number
    allowEmpty?: boolean
  }>(),
  { maxLength: 200 },
)
const emit = defineEmits<{ close: []; submit: [value: string] }>()
const dialog = ref<HTMLDialogElement>()
const closeDialog = useAnimatedDialog(dialog, () => emit('close'))
const input = ref<HTMLInputElement>()
const name = ref(props.initialValue)
onMounted(() => {
  dialog.value?.showModal()
  input.value?.select()
})
const submit = () => {
  const value = name.value.trim()
  if (!props.allowEmpty && !value) return
  closeDialog(() => emit('submit', value))
}
</script>

<style lang="less" scoped>
:where(.component--prompt-dialog) {
  &.rename-dialog {
    width: min(360px, 90vw);
    padding: 20px;
    border: 1px solid var(--line);
    border-radius: 12px;
    background: var(--surface);
    color: var(--text);
  }

  .section-title {
    font-size: 16px;
  }

  .field-label {
    margin: 16px 0 22px;
  }

  .section-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  .section-footer .control-btn {
    min-width: 72px;
  }
}
</style>
