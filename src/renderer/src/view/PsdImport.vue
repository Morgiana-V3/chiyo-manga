<template>
  <fieldset
    v-if="preview"
    class="view--psd-import psd-review field-group"
    :disabled="isWorking || state?.busy"
  >
    <legend>PSD 画稿</legend>
    <strong class="emphasis-text">{{ preview.name }}</strong>
    <span class="item-text"
      >{{ preview.width }} × {{ preview.height }} · {{ preview.dpi }} DPI ·
      {{ preview.layerCount }} 层</span
    >
    <p
      v-if="preview.warnings.length"
      class="desc-text"
    >
      保留图层时，下列效果需在原软件中合成。选择合成图可使用 PSD 中保存的成稿外观。
    </p>
    <ul
      v-if="preview.warnings.length"
      class="bullet-list"
    >
      <li
        v-for="(warning, index) in preview.warnings"
        :key="index"
        class="list-item"
      >
        {{ warning.name }} · {{ warning.issues.join('、') }}
      </li>
    </ul>
    <div class="button-row">
      <button
        v-if="preview.canImportLayers"
        class="primary control-btn"
        @click="importPage('layers')"
      >
        保留像素层和分组
      </button>
      <button
        class="control-btn"
        @click="importPage('merged')"
      >
        导入合成图
      </button>
      <button
        class="control-btn"
        @click="preview = undefined"
      >
        取消
      </button>
    </div>
    <p
      v-if="error"
      class="desc-text"
      role="alert"
    >
      {{ error }}
    </p>
  </fieldset>
</template>

<script lang="ts" setup>
/** 预览分层文件的画布和图层结构，确认导入范围与放置方式。 */
import { ref } from 'vue'

import type { PsdPreview } from '@/shared/model'
import {
  editorSession,
  error,
  state,
  editorFeedback,
  commandService,
} from '@/renderer/src/service/editor'

const preview = ref<PsdPreview>()
const isWorking = ref(false)
const choose = async () => {
  if (isWorking.value) {
    return
  }
  isWorking.value = true
  try {
    await commandService.run(async () => {
      preview.value = (await window.chiyo.previewPsd()) ?? undefined
    })
  } finally {
    isWorking.value = false
  }
}
const importPage = async (mode: 'layers' | 'merged') => {
  const current = preview.value
  if (!current || isWorking.value) {
    return
  }
  isWorking.value = true
  try {
    await commandService.run(async () => {
      editorSession.applyReply(await window.chiyo.importPsd(current.ticket, mode))
      preview.value = undefined
      editorFeedback.notifyUndo('已导入「' + current.name + '」')
    })
  } finally {
    isWorking.value = false
  }
}
defineExpose({ choose })
</script>

<style lang="less" scoped>
:where(.view--psd-import) {
  &.psd-review {
    display: grid;
    gap: 8px;
    padding: 12px;
    margin-bottom: 12px;
    border: 1px solid var(--line);
    background: var(--surface);
  }

  &.psd-review .bullet-list {
    max-height: 24vh;
    margin: 0;
    overflow: auto;
  }
}
</style>
