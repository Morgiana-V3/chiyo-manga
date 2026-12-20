<template>
  <div
    v-if="layer.kind === 'balloon'"
    class="view--font-inspector type-voices"
    role="group"
    aria-label="按声音选择嵌字"
  >
    <button
      v-for="voice in voiceTypes"
      :key="voice"
      class="control-btn"
      type="button"
      :title="dialogueVoices[voice].hint"
      :aria-pressed="currentVoice(layer) === voice"
      @click="layerService.patchSelected(voiceStyle(voice, layer.fontSize))"
    >
      <span
        class="item-text"
        :style="{
          fontFamily: fontFamily(dialogueVoices[voice].family),
          fontWeight: dialogueVoices[voice].weight,
          letterSpacing: dialogueVoices[voice].tracking + 'em',
        }"
        >{{ dialogueVoices[voice].sample }}</span
      >
      <small class="tip-text">{{ dialogueVoices[voice].name }}</small>
    </button>
  </div>
  <label class="view--font-inspector field-label"
    >嵌字字体<Dropdown
      :model-value="layer.fontFamily ?? (layer.soundCurve?.face === 'song' ? 'narration-song' : '')"
      :options="options"
      @update:model-value="layerService.patchSelected({ fontFamily: $event || 'Microsoft YaHei' })"
  /></label>
  <div class="view--font-inspector button-row">
    <button
      class="control-btn"
      @click="localFonts"
    >
      读取本机字体</button
    ><button
      class="control-btn"
      @click="importFont"
    >
      导入字体文件…
    </button>
  </div>
  <div class="view--font-inspector field-grid">
    <label class="field-label"
      >字重<Dropdown
        :model-value="
          String(
            layer.soundCurve && !layer.fontFamily && !layer.fontWeight ? 700 : fontWeight(layer),
          )
        "
        :options="['400', '500', '700', '900'].map((value) => ({ value, label: value }))"
        @update:model-value="
          layerService.patchSelected({ fontWeight: Number($event) as Layer['fontWeight'] })
        "
    /></label>
    <label
      v-if="!layer.soundCurve"
      class="field-label"
      >字距 · px<input
        class="field-input"
        type="number"
        min="-4"
        max="40"
        step=".5"
        :value="layer.letterSpacing ?? 0"
        @change="layerService.patchSelected({ letterSpacing: number($event) })"
    /></label>
    <label
      v-if="!layer.soundCurve"
      class="field-label"
      >行距倍数<input
        class="field-input"
        type="number"
        min="1"
        max="2.4"
        step=".05"
        :value="layer.lineHeight ?? (layer.balloonStyle ? 1.35 : 1.4)"
        @change="layerService.patchSelected({ lineHeight: number($event) })"
    /></label>
  </div>
  <label
    v-if="!layer.soundCurve && layer.vertical"
    class="view--font-inspector field-label"
    ><input
      class="field-input"
      type="checkbox"
      :checked="layer.tateChuYoko"
      @change="layerService.patchSelected({ tateChuYoko: !layer.tateChuYoko })"
    />纵中横 · 数字、短英文和双标点</label
  >
  <label
    v-if="!layer.soundCurve && layer.vertical"
    class="view--font-inspector field-label"
    >竖排禁则<Dropdown
      :model-value="layer.verticalLanguage ?? 'basic'"
      :options="[
        { value: 'basic', label: '基础' },
        { value: 'zh', label: '中文' },
        { value: 'ja', label: '日文' },
      ]"
      @update:model-value="
        layerService.patchSelected({ verticalLanguage: $event as Layer['verticalLanguage'] })
      "
  /></label>
  <label
    v-if="!layer.soundCurve && layer.vertical"
    class="view--font-inspector field-label"
    ><input
      class="field-input"
      type="checkbox"
      :checked="layer.verticalRuby"
      @change="layerService.patchSelected({ verticalRuby: !layer.verticalRuby })"
    />显示注音</label
  >
  <p
    v-if="!layer.soundCurve && layer.vertical && layer.verticalRuby"
    class="view--font-inspector muted desc-text"
  >
    注音写法：｜漢字《かんじ》
  </p>
</template>

<script lang="ts" setup>
/** 提供工程字体选择、导入与排字参数调整，标明缺失的字体资源。 */
import { computed, ref } from 'vue'

import type { Layer } from '@/shared/model'
import {
  fontWeight,
  mangaFonts,
  voiceTypes,
  voiceStyle,
  currentVoice,
  dialogueVoices,
  fontFamily,
} from '@/shared/lettering/manga-fonts'
import {
  editorFeedback,
  editorSession,
  state,
  layerService,
  commandService,
} from '@/renderer/src/service/editor'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{ layer: Layer; pageId: string }>()
const local = ref<string[]>([])
const options = computed(() => {
  const list: { label: string; value: string }[] = [
    { label: '默认字体', value: '' },
    ...mangaFonts,
    ...(state.value?.project.fonts ?? []).map((f) => ({ value: f.id, label: f.name })),
    ...local.value.map((name) => ({ value: name, label: name })),
  ]
  if (props.layer.fontFamily && !list.some((o) => o.value === props.layer.fontFamily)) {
    list.push({ value: props.layer.fontFamily, label: props.layer.fontFamily })
  }
  return list
})
const localFonts = async () => {
  const host = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
  if (!host.queryLocalFonts) {
    editorFeedback.notify('当前设备无法读取本机字体，可选用预设或导入字体文件。')
    return
  }
  try {
    local.value = [...new Set((await host.queryLocalFonts()).map((f) => f.family))].sort((a, b) =>
      a.localeCompare(b),
    )
    editorFeedback.notify(`已读取 ${local.value.length} 种本机字体`)
  } catch {
    editorFeedback.notify('无法读取本机字体，可选用预设或导入字体文件。')
  }
}
const importFont = () => {
  const rev = state.value?.project.revision
  if (rev !== undefined) {
    void commandService.run(async () => {
      editorSession.applyReply(await window.chiyo.importFont(props.pageId, props.layer.id, rev))
    })
  }
}
const number = (e: Event) => {
  return (e.target as HTMLInputElement).valueAsNumber
}
</script>

<style lang="less" scoped>
:where(.view--font-inspector) {
  &.type-voices {
    display: grid;
    gap: 4px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-column: 1 / -1;

    .control-btn {
      display: grid;
      gap: 2px;
      justify-items: center;
      min-width: 0;
      height: auto;
      padding: 6px 2px;
      background: transparent;

      &[aria-pressed='true'] {
        background: var(--surface-raised);
        box-shadow: inset 0 0 0 1px currentcolor;
      }
    }

    .item-text {
      font-size: 16px;
      line-height: 1.35;
      white-space: nowrap;
    }

    .tip-text {
      font-size: 11px;
      opacity: 0.72;
    }
  }
}
</style>
