<template>
  <dialog
    ref="dialog"
    class="component--confirm-dialog confirm-dialog dialog-panel"
    aria-labelledby="confirm-title"
    aria-describedby="confirm-message"
    @cancel.prevent="close()"
    @keydown.stop
  >
    <h2
      id="confirm-title"
      class="section-title"
    >
      {{ title }}
    </h2>
    <p
      id="confirm-message"
      class="desc-text"
    >
      {{ message }}
    </p>
    <div class="button-row">
      <button
        class="control-btn"
        autofocus
        @click="close()"
      >
        取消
      </button>
      <button
        class="danger control-btn"
        @click="confirm"
      >
        {{ action }}
      </button>
    </div>
  </dialog>
</template>

<script lang="ts" setup>
/** 显示需要二次确认的操作，区分确认、取消和关闭并管理键盘焦点。 */
import { onMounted, ref } from 'vue'

import { useAnimatedDialog } from '@/renderer/src/lib/backdrop-close'

defineProps<{ title: string; message: string; action: string }>()
const emit = defineEmits<{ cancel: []; confirm: [] }>()
const dialog = ref<HTMLDialogElement>()
const close = useAnimatedDialog(dialog, () => emit('cancel'))
const confirm = () => close(() => emit('confirm'))
onMounted(() => dialog.value?.showModal())
</script>

<style lang="less" scoped>
:where(.component--confirm-dialog) {
  &.confirm-dialog {
    width: min(380px, 90vw);
    max-height: 85vh;
    padding: 22px;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 10px;
    background: var(--surface);
    color: var(--text);
  }

  &.confirm-dialog .section-title {
    margin-bottom: 12px;
    font-size: 16px;
    overflow-wrap: anywhere;
  }

  &.confirm-dialog .desc-text {
    font-size: 13px;
    color: var(--text-muted);
    line-height: 1.7;
    overflow-wrap: anywhere;
    user-select: text;
  }

  .button-row {
    justify-content: flex-end;
    gap: 8px;
    margin: 22px 0 0;
  }

  .button-row .control-btn {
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
}
</style>
