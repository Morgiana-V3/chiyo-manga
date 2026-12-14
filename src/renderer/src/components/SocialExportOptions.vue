<script setup lang="ts">
import { computed } from 'vue'
import type { publicationPages } from '../../../shared/model'
import { folioLabel } from '../../../shared/book-spreads'
import {
  socialFormat,
  socialModes,
  socialPreset,
  socialPresets,
  type SocialSettings,
  type SocialPlan,
} from '../../../shared/social-edition'
import AppSelect from './AppSelect.vue'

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
const showWidth = computed(() => ['strip', 'weibo'].includes(settings.value.preset))
const chapterMarks = computed(() => props.sheets.slice(1).some((s) => s.page.chapter))
const hasFirstCover = computed(() => props.hasCover && props.sheets[0]?.start === 1)
const breakpoints = computed(() =>
  props.sheets.slice(0, -1).map(({ page, start, end }) => {
    let body = page.name
    if (props.hasCover)
      body = start === 1 ? '封面' : '正文 ' + folioLabel(start - 1, end - 1).slice(1)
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
function change(preset: SocialSettings['preset']) {
  if (settings.value.preset === preset) return
  const next = socialPreset(preset)
  if (format.value.fixed === socialFormat(next).fixed) next.after = settings.value.after
  settings.value = next
}
function toggle(id: string) {
  const after = settings.value.after
  settings.value.after = after.includes(id) ? after.filter((p) => p !== id) : [...after, id]
}
</script>

<template>
  <div class="social-options">
    <div class="preset">
      <strong>发布版式</strong>
      <AppSelect
        aria-label="发布版式"
        :model-value="settings.preset"
        :options="options"
        :disabled="disabled"
        @update:model-value="change"
      />
    </div>
    <p>{{ spec.tip }}</p>
    <div class="dimensions">
      <label v-if="showWidth"
        >宽度（px）<input
          v-model.number="settings.width"
          type="number"
          min="320"
          max="2160"
          required
      /></label>
      <div
        v-else
        class="measure"
      >
        输出尺寸<strong>{{ format.width }} × {{ format.fixed ? format.height : '自动' }} px</strong>
      </div>
      <template v-if="!format.fixed">
        <label
          >高度上限（px）<input
            v-model.number="settings.maxHeight"
            type="number"
            min="640"
            max="24000"
            required
        /></label>
        <label
          >页间距（px）<input
            v-model.number="settings.gap"
            type="number"
            min="0"
            max="500"
            required
        /></label>
      </template>
      <label v-if="format.fixed || settings.preset === 'weibo'"
        >每组最多（张）<input
          v-model.number="settings.perGroup"
          type="number"
          min="1"
          :max="format.groupLimit"
          required
      /></label>
    </div>
    <div
      v-if="chapterMarks || (!format.fixed && hasFirstCover)"
      class="switches"
    >
      <label v-if="!format.fixed && hasFirstCover"
        ><input
          v-model="settings.cover"
          type="checkbox"
        />封面单独一张</label
      >
      <label v-if="chapterMarks"
        ><input
          v-model="settings.chapters"
          type="checkbox"
        />{{ format.fixed ? '每章另起一组' : '每章另起一张' }}</label
      >
    </div>
    <details v-if="breakpoints.length">
      <summary>
        指定{{ format.fixed ? '分组' : '断图' }}位置{{ count ? ' · 已选 ' + count + ' 处' : '' }}
      </summary>
      <div class="reset">
        <span>选中页后另起一{{ format.fixed ? '组' : '张' }}，自动分段仍生效。</span>
        <button
          v-if="count"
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
          type="button"
          :aria-pressed="item.active"
          :title="item.name"
          @click="toggle(item.id)"
        >
          <b>{{ item.label }}</b
          ><span>{{ item.body }}</span>
        </button>
      </div>
    </details>
    <p
      v-if="plan"
      role="status"
    >
      最长 {{ plan.tallest.toLocaleString() }} px。{{
        plan.groups > 1 ? '解压后每组一个文件夹，组内按文件名排序。' : '解压后按文件名顺序选图。'
      }}
      <span v-if="plan.reduced">部分原稿已按高度缩小，两侧补白。</span>
    </p>
  </div>
</template>

<style scoped lang="less">
.social-options {
  border-top: 1px solid var(--line);
  padding: 14px 0 6px;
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

.preset strong {
  white-space: nowrap;
}

.preset .app-select {
  min-width: 204px;
}

p,
.reset {
  color: var(--text-muted);
  font-size: 12px;
  line-height: 1.65;
  margin: 9px 0;
}

.dimensions {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(105px, 1fr));
  align-items: end;
  gap: 10px;
  margin: 14px 0 8px;
}

label,
.measure {
  min-width: 0;
  margin: 0;
}

.measure {
  color: var(--text-muted);
  font-size: 12px;
}

.measure strong {
  display: block;
  color: var(--text);
  font-size: 13px;
  line-height: 34px;
  font-variant-numeric: tabular-nums;
}

.switches {
  flex-wrap: wrap;
  gap: 0 16px;
}

.switches label {
  display: flex;
  align-items: center;
  flex-direction: row;
  min-height: 32px;
}

summary {
  cursor: pointer;
  padding: 6px 0;
}

.reset {
  justify-content: space-between;
}

.reset button {
  font-size: 12px;
  white-space: nowrap;
  min-height: 24px;
  padding: 2px 6px;
}

.cuts {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
  gap: 4px;
  max-height: 158px;
  overflow: auto;
}

.cuts button {
  display: flex;
  flex-direction: column;
  gap: 0;
  font-size: 12px;
  line-height: 1.55;
  padding: 5px;
}

.cuts button[aria-pressed='true'] {
  color: var(--text);
  border-color: var(--text);
  background: var(--control-hover);
}

.cuts button[aria-pressed='true'] b::before {
  content: '✓ ';
}

.cuts span {
  font-size: 11px;
  color: var(--text-muted);
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
