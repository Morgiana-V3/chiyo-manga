<script setup lang="ts">
import { useAnimatedDialog } from '../backdrop-close'
import { onMounted, ref } from 'vue'
const props = withDefaults(
  defineProps<{
    initialValue: string
    title?: string
    label?: string
    maxLength?: number
    allowEmpty?: boolean
  }>(),
  { title: '重命名作品', label: '作品名称', maxLength: 200 },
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
</script>
<template>
  <dialog
    ref="dialog"
    class="rename-dialog"
    :aria-label="title"
    @cancel.prevent="closeDialog()"
    @keydown.stop
  >
    <form @submit.prevent="closeDialog(() => emit('submit', name.trim()))">
      <h2>{{ title }}</h2>
      <label
        >{{ label
        }}<input
          ref="input"
          v-model="name"
          :maxlength="maxLength"
          spellcheck="false"
          :required="!allowEmpty"
      /></label>
      <footer>
        <button
          type="button"
          @click="closeDialog()"
        >
          取消</button
        ><button
          class="primary"
          :disabled="!allowEmpty && !name.trim()"
        >
          确定
        </button>
      </footer>
    </form>
  </dialog>
</template>
<style scoped lang="less">
.rename-dialog {
  width: min(360px, 90vw);
  background: var(--surface);
  color: var(--text);
  border: 1px solid var(--line);
  border-radius: 12px;
  padding: 20px;
}

h2 {
  font-size: 16px;
}

label {
  margin: 16px 0 22px;
}

footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

footer button {
  min-width: 72px;
}
</style>
