<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Layer } from '../../../shared/model'
import {
  fontWeight,
  mangaFonts,
  voiceTypes,
  voiceStyle,
  currentVoice,
  dialogueVoices,
  fontFamily,
} from '../../../shared/manga-fonts'
import { state, notice, patchSelected, run } from '../editor'
import AppSelect from './AppSelect.vue'
const props = defineProps<{ layer: Layer; pageId: string }>()
const local = ref<string[]>([])
const options = computed(() => {
  const list: { label: string; value: string }[] = [
    { label: '默认字体', value: '' },
    ...mangaFonts,
    ...(state.value?.project.fonts ?? []).map((f) => ({ value: f.id, label: f.name })),
    ...local.value.map((name) => ({ value: name, label: name })),
  ]
  if (props.layer.fontFamily && !list.some((o) => o.value === props.layer.fontFamily))
    list.push({ value: props.layer.fontFamily, label: props.layer.fontFamily })
  return list
})
async function localFonts() {
  const host = window as Window & { queryLocalFonts?: () => Promise<{ family: string }[]> }
  try {
    if (!host.queryLocalFonts) throw new Error()
    local.value = [...new Set((await host.queryLocalFonts()).map((f) => f.family))].sort((a, b) =>
      a.localeCompare(b),
    )
    notice.value = `已读取 ${local.value.length} 种本机字体`
  } catch {
    notice.value = '无法读取本机字体，可选用预设或导入字体文件。'
  }
}
function importFont() {
  const rev = state.value?.project.revision
  if (rev !== undefined)
    void run(async () => {
      state.value = await window.chiyo.importFont(props.pageId, props.layer.id, rev)
    })
}
function number(e: Event) {
  return (e.target as HTMLInputElement).valueAsNumber
}
</script>
<template>
  <div
    v-if="layer.kind === 'balloon'"
    class="type-voices"
    role="group"
    aria-label="按声音选择嵌字"
  >
    <button
      v-for="voice in voiceTypes"
      :key="voice"
      type="button"
      :title="dialogueVoices[voice].hint"
      :aria-pressed="currentVoice(layer) === voice"
      @click="patchSelected(voiceStyle(voice, layer.fontSize))"
    >
      <span
        :style="{
          fontFamily: fontFamily(dialogueVoices[voice].family),
          fontWeight: dialogueVoices[voice].weight,
          letterSpacing: dialogueVoices[voice].tracking + 'em',
        }"
        >{{ dialogueVoices[voice].sample }}</span
      >
      <small>{{ dialogueVoices[voice].name }}</small>
    </button>
  </div>
  <label
    >嵌字字体<AppSelect
      :model-value="layer.fontFamily ?? (layer.soundCurve?.face === 'song' ? 'narration-song' : '')"
      :options="options"
      @update:model-value="patchSelected({ fontFamily: $event || 'Microsoft YaHei' })"
  /></label>
  <div class="button-row">
    <button @click="localFonts">读取本机字体</button
    ><button @click="importFont">导入字体文件…</button>
  </div>
  <div class="field-grid">
    <label
      >字重<AppSelect
        :model-value="
          String(
            layer.soundCurve && !layer.fontFamily && !layer.fontWeight ? 700 : fontWeight(layer),
          )
        "
        :options="['400', '500', '700', '900'].map((value) => ({ value, label: value }))"
        @update:model-value="patchSelected({ fontWeight: Number($event) as Layer['fontWeight'] })"
    /></label>
    <label v-if="!layer.soundCurve"
      >字距 · px<input
        type="number"
        min="-4"
        max="40"
        step=".5"
        :value="layer.letterSpacing ?? 0"
        @change="patchSelected({ letterSpacing: number($event) })"
    /></label>
    <label v-if="!layer.soundCurve"
      >行距倍数<input
        type="number"
        min="1"
        max="2.4"
        step=".05"
        :value="layer.lineHeight ?? (layer.balloonStyle ? 1.35 : 1.4)"
        @change="patchSelected({ lineHeight: number($event) })"
    /></label>
  </div>
  <label v-if="!layer.soundCurve && layer.vertical"
    ><input
      type="checkbox"
      :checked="layer.tateChuYoko"
      @change="patchSelected({ tateChuYoko: !layer.tateChuYoko })"
    />纵中横 · 数字、短英文和双标点</label
  >
  <label v-if="!layer.soundCurve && layer.vertical"
    >竖排禁则<AppSelect
      :model-value="layer.verticalLanguage ?? 'basic'"
      :options="[
        { value: 'basic', label: '基础' },
        { value: 'zh', label: '中文' },
        { value: 'ja', label: '日文' },
      ]"
      @update:model-value="
        patchSelected({ verticalLanguage: $event as Layer['verticalLanguage'] })
      "
  /></label>
  <label v-if="!layer.soundCurve && layer.vertical"
    ><input
      type="checkbox"
      :checked="layer.verticalRuby"
      @change="patchSelected({ verticalRuby: !layer.verticalRuby })"
    />显示注音</label
  >
  <p
    v-if="!layer.soundCurve && layer.vertical && layer.verticalRuby"
    class="muted"
  >
    注音写法：｜漢字《かんじ》
  </p>
</template>
<style scoped lang="less">
.type-voices {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;

  button {
    padding: 6px 2px;
    height: auto;
    min-width: 0;
    display: grid;
    gap: 2px;
    justify-items: center;
    background: transparent;

    &[aria-pressed='true'] {
      background: var(--panel-raised, #35353b);
      box-shadow: inset 0 0 0 1px currentcolor;
    }
  }

  span {
    font-size: 16px;
    line-height: 1.35;
    white-space: nowrap;
  }

  small {
    font-size: 11px;
    opacity: 0.72;
  }
}
</style>
