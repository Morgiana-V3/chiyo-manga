<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAnimatedDialog } from '../backdrop-close'

defineProps<{ name: string }>()
const emit = defineEmits<{ cancel: []; confirm: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('cancel'))
onMounted(() => dialog.value?.showModal())
</script>

<template>
  <dialog
    ref="dialog"
    class="confirm-dialog"
    aria-labelledby="delete-board-title"
    aria-describedby="delete-board-message"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <h2 id="delete-board-title">删除画布</h2>
    <p id="delete-board-message">删除「{{ name }}」及其中的画布元素？</p>
    <div class="button-row">
      <button
        autofocus
        @click="close()"
      >
        取消
      </button>
      <button
        class="danger"
        @click="close(() => emit('confirm'))"
      >
        删除画布
      </button>
    </div>
  </dialog>
</template>

<style scoped lang="less">
.confirm-dialog {
  width: min(380px, 90vw);
  padding: 22px;
  color: var(--text);
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: 10px;
}

.confirm-dialog h2 {
  font-size: 16px;
  margin-bottom: 12px;
}

.confirm-dialog p {
  line-height: 1.7;
  font-size: 13px;
  color: var(--text-muted);
  overflow-wrap: anywhere;
}

.button-row {
  justify-content: flex-end;
  margin: 22px 0 0;
  gap: 8px;
}

.button-row button {
  flex: none;
  min-width: 72px;
}

.button-row .danger {
  background: var(--danger-surface);
  color: var(--danger-text);
}

.button-row .danger:hover {
  background: #73424c;
}
</style>
