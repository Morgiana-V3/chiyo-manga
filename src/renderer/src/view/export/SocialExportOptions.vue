<template>
  <div class="view--social-export-options social-options">
    <div class="preset">
      <strong class="emphasis-text">发布版式</strong>
      <Dropdown
        aria-label="发布版式"
        :model-value="settings.preset"
        :options="options"
        :disabled="disabled"
        @update:model-value="change"
      />
    </div>
    <p class="desc-text">{{ spec.tip }}</p>
    <div class="dimensions">
      <label
        v-if="isWidthVisible"
        class="field-label"
        >宽度（px）<input
          v-model.number="settings.width"
          class="field-input"
          type="number"
          min="320"
          max="2160"
          required
      /></label>
      <div
        v-else
        class="measure"
      >
        输出尺寸<strong class="emphasis-text"
          >{{ format.width }} × {{ format.fixed ? format.height : '自动' }} px</strong
        >
      </div>
      <template v-if="!format.fixed">
        <label class="field-label"
          >高度上限（px）<input
            v-model.number="settings.maxHeight"
            class="field-input"
            type="number"
            min="640"
            max="24000"
            required
        /></label>
        <label class="field-label"
          >页间距（px）<input
            v-model.number="settings.gap"
            class="field-input"
            type="number"
            min="0"
            max="500"
            required
        /></label>
      </template>
      <label
        v-if="format.fixed || settings.preset === 'weibo'"
        class="field-label"
        >每组最多（张）<input
          v-model.number="settings.perGroup"
          class="field-input"
          type="number"
          min="1"
          :max="format.groupLimit"
          required
      /></label>
    </div>
    <div
      v-if="isChapterMarks || (!format.fixed && hasFirstCover)"
      class="switches"
    >
      <label
        v-if="!format.fixed && hasFirstCover"
        class="field-label"
        ><input
          v-model="settings.cover"
          class="field-input"
          type="checkbox"
        />封面单独一张</label
      >
      <label
        v-if="isChapterMarks"
        class="field-label"
        ><input
          v-model="settings.chapters"
          class="field-input"
          type="checkbox"
        />{{ format.fixed ? '每章另起一组' : '每章另起一张' }}</label
      >
    </div>
    <details
      v-if="breakpoints.length"
      class="disclosure"
    >
      <summary class="disclosure-title">
        指定{{ format.fixed ? '分组' : '断图' }}位置{{ count ? ' · 已选 ' + count + ' 处' : '' }}
      </summary>
      <div class="reset">
        <span class="item-text"
          >选中页后另起一{{ format.fixed ? '组' : '张' }}，自动分段仍生效。</span
        >
        <button
          v-if="count"
          class="control-btn"
          type="button"
          @click="settings.after = []"
        >
          清空
        </button>
      </div>
      <div class="cuts">
        <button
          v-for="item in breakpoints"
          :key="item.id"
          class="control-btn"
          type="button"
          :aria-pressed="item.active"
          :title="item.name"
          @click="toggle(item.id)"
        >
          <b class="key-text">{{ item.label }}</b
          ><span class="item-text">{{ item.body }}</span>
        </button>
      </div>
    </details>
    <p
      v-if="plan"
      class="desc-text"
      role="status"
    >
      最长 {{ plan.tallest.toLocaleString() }} px。{{
        plan.groups > 1 ? '解压后每组一个文件夹，组内按文件名排序。' : '解压后按文件名顺序选图。'
      }}
      <span
        v-if="plan.reduced"
        class="item-text"
        >部分原稿已按高度缩小，两侧补白。</span
      >
    </p>
  </div>
</template>

<script lang="ts" setup>
/** 收集社交长图和图集的尺寸、分段及输出选项。 */
import { computed } from 'vue'

import type { publicationPages } from '@/shared/model'
import { folioLabel } from '@/shared/book/book-spreads'
import {
  socialFormat,
  socialModes,
  socialPreset,
  socialPresets,
  type SocialSettings,
  type SocialPlan,
} from '@/shared/export/social-edition'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

const props = defineProps<{
  sheets: ReturnType<typeof publicationPages>
  hasCover: boolean
  plan?: SocialPlan
  disabled: boolean
}>()
const settings = defineModel<SocialSettings>({ required: true })
const options = socialModes.map((value) => ({ value, label: socialPresets[value].name }))
const spec = computed(() => socialPresets[settings.value.preset])
const format = computed(() => socialFormat(settings.value))
const isWidthVisible = computed(() => ['strip', 'weibo'].includes(settings.value.preset))
const isChapterMarks = computed(() => props.sheets.slice(1).some((s) => s.page.chapter))
const hasFirstCover = computed(() => props.hasCover && props.sheets[0]?.start === 1)
const breakpoints = computed(() =>
  props.sheets.slice(0, -1).map(({ page, start, end }) => {
    let body = page.name
    if (props.hasCover) {
      body = start === 1 ? '封面' : '正文 ' + folioLabel(start - 1, end - 1).slice(1)
    }
    return {
      id: page.id,
      label: folioLabel(start, end),
      body,
      name: page.name,
      active: settings.value.after.includes(page.id),
    }
  }),
)
const count = computed(() => breakpoints.value.filter((b) => b.active).length)
const change = (preset: SocialSettings['preset']) => {
  if (settings.value.preset === preset) return
  const next = socialPreset(preset)
  if (format.value.fixed === socialFormat(next).fixed) {
    next.after = settings.value.after
  }
  settings.value = next
}
const toggle = (id: string) => {
  const after = settings.value.after
  settings.value.after = after.includes(id) ? after.filter((p) => p !== id) : [...after, id]
}
</script>

<style lang="less" scoped>
:where(.view--social-export-options) {
  &.social-options {
    padding: 14px 0 6px;
    border-top: 1px solid var(--line);
    font-size: 13px;
  }

  .preset,
  .reset,
  .switches {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .preset {
    justify-content: space-between;
  }

  .preset .emphasis-text {
    white-space: nowrap;
  }

  .preset .app-select {
    min-width: 204px;
  }

  .desc-text,
  .reset {
    margin: 9px 0;
    font-size: 12px;
    color: var(--text-muted);
    line-height: 1.65;
  }

  .dimensions {
    display: grid;
    align-items: end;
    gap: 10px;
    grid-template-columns: repeat(auto-fit, minmax(105px, 1fr));
    margin: 14px 0 8px;
  }

  .field-label,
  .measure {
    min-width: 0;
    margin: 0;
  }

  .measure {
    font-size: 12px;
    color: var(--text-muted);
  }

  .measure .emphasis-text {
    display: block;
    font-size: 13px;
    color: var(--text);
    line-height: 34px;
    font-variant-numeric: tabular-nums;
  }

  .switches {
    flex-wrap: wrap;
    gap: 0 16px;
  }

  .switches .field-label {
    display: flex;
    flex-direction: row;
    align-items: center;
    min-height: 32px;
  }

  .disclosure-title {
    padding: 6px 0;
    cursor: pointer;
  }

  .reset {
    justify-content: space-between;
  }

  .reset .control-btn {
    min-height: 24px;
    padding: 2px 6px;
    font-size: 12px;
    white-space: nowrap;
  }

  .cuts {
    display: grid;
    gap: 4px;
    grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
    max-height: 158px;
    overflow: auto;
  }

  .cuts .control-btn {
    display: flex;
    flex-direction: column;
    gap: 0;
    padding: 5px;
    font-size: 12px;
    line-height: 1.55;
  }

  .cuts .control-btn[aria-pressed='true'] {
    border-color: var(--text);
    background: var(--control-hover);
    color: var(--text);
  }

  .cuts .control-btn[aria-pressed='true'] .key-text::before {
    content: '✓ ';
  }

  .cuts .item-text {
    max-width: 100%;
    overflow: hidden;
    font-size: 11px;
    color: var(--text-muted);
    white-space: nowrap;
    text-overflow: ellipsis;
  }
}
</style>
