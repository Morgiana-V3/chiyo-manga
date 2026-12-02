<script setup lang="ts">
import { ref } from 'vue'
import type { PsdPreview } from '../../../shared/model'
import { error, notifyUndo, run, state } from '../editor'

const preview = ref<PsdPreview>()
const working = ref(false)
async function choose() {
  if (working.value) {
    return
  }
  working.value = true
  try {
    await run(async () => {
      preview.value = (await window.chiyo.previewPsd()) ?? undefined
    })
  } finally {
    working.value = false
  }
}
async function importPage(mode: 'layers' | 'merged') {
  const current = preview.value
  if (!current || working.value) {
    return
  }
  working.value = true
  try {
    await run(async () => {
      state.value = await window.chiyo.importPsd(current.ticket, mode)
      preview.value = undefined
      notifyUndo('已导入「' + current.name + '」')
    })
  } finally {
    working.value = false
  }
}
defineExpose({ choose })
</script>

<template>
  <fieldset
    v-if="preview"
    class="psd-review"
    :disabled="working || state?.busy"
  >
    <legend>PSD 画稿</legend>
    <strong>{{ preview.name }}</strong>
    <span
      >{{ preview.width }} × {{ preview.height }} · {{ preview.dpi }} DPI ·
      {{ preview.layerCount }} 层</span
    >
    <p v-if="preview.warnings.length">
      保留图层时，下列效果需在原软件中合成。选择合成图可使用 PSD 中保存的成稿外观。
    </p>
    <ul v-if="preview.warnings.length">
      <li
        v-for="(warning, index) in preview.warnings"
        :key="index"
      >
        {{ warning.name }} · {{ warning.issues.join('、') }}
      </li>
    </ul>
    <div class="button-row">
      <button
        v-if="preview.canImportLayers"
        class="primary"
        @click="importPage('layers')"
      >
        保留像素层和分组
      </button>
      <button @click="importPage('merged')">导入合成图</button>
      <button @click="preview = undefined">取消</button>
    </div>
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
    </p>
  </fieldset>
</template>

<style scoped lang="less">
.psd-review {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
  padding: 12px;
  background: var(--surface);
  border: 1px solid var(--line);
}

.psd-review ul {
  max-height: 24vh;
  margin: 0;
  overflow: auto;
}
</style>
