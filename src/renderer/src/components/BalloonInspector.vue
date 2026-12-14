<script setup lang="ts">
import { computed, inject } from 'vue'
import { composition, openCompositionEditor } from '../board/composition-context'
import TailAnchorEditor from './TailAnchorEditor.vue'
import type { Layer } from '../../../shared/model'
import { defaultTail, outlineNodes } from '../../../shared/balloon-geometry'
import { inkBalloons, type InkBalloon } from '../../../shared/ink-balloons'
import { dialogueStyles, dialoguePath } from '../../../shared/lettering'
import AppSelect from './AppSelect.vue'
import { isLayerLocked } from '../../../shared/layers'
import { execute, page, patchSelected, state, error, notice } from '../editor'
import { balloonOverflows, dialogueAlign } from '../../../shared/text-layout'
import { balloonFit, canFitBalloon } from '../../../shared/balloon-fit'
import LetteringInk from './LetteringInk.vue'
import { letteringHalo, speakerBalloons } from '../../../shared/manga-fonts'
import { ensureFont } from '../font-loader'
import { layoutBalloonText } from '../balloon-text'
const props = defineProps<{ layer: Layer; itemId: string }>()
const speakers = computed(() => [
  ...new Set(
    state.value?.project.pages.flatMap((p) =>
      p.layers.flatMap((l) => (l.kind === 'balloon' && l.speaker ? [l.speaker] : [])),
    ),
  ),
])
async function sync() {
  if (!page.value || !state.value) return
  const source = props.layer
  const font = state.value.project.fonts?.find((f) => f.id === source.fontFamily)
  const pageId = page.value.id
  const revision = state.value.project.revision
  try {
    if (font) await ensureFont(font)
  } catch {
    error.value = '字体加载失败，请重新导入'
    return
  }
  await execute({ type: 'dialogue.sync-speaker-style', pageId, id: source.id }, revision)
  if (error.value) return
  const overflow = speakerBalloons(state.value.project, source)
    .filter(({ layer }) => balloonOverflows(layer, layoutBalloonText))
    .map(({ page, layer }) => page.name + ' · ' + (layer.text.slice(0, 14) || layer.name))
  notice.value = `已更新 ${state.value.updatedBalloons ?? 0} 个气泡。 ${overflow.length ? '仍溢出：' + overflow.join('、') : '对白均可容纳。'}`
}
const partners = computed(() =>
  (page.value?.layers ?? [])
    .filter(
      (l) =>
        l.kind === 'balloon' &&
        l.id !== props.layer.id &&
        !l.lobes?.length &&
        !isLayerLocked(page.value!.layers, l),
    )
    .map((l) => ({ value: l.id, label: l.text.slice(0, 16) || l.name })),
)
const fit = computed(() => balloonFit(props.layer, layoutBalloonText))
const overflow = computed(() => balloonOverflows(props.layer, layoutBalloonText))
const openEditor = inject(openCompositionEditor)
async function editNodes() {
  await openEditor?.(props.itemId)
  if (composition.itemId === props.itemId) composition.tool = 'nodes'
}
function style(value: Layer['balloonStyle'], ink: InkBalloon | null = null): void {
  const tails = props.layer.tails ?? [defaultTail()]
  patchSelected({
    balloonStyle: value,
    balloonInk: ink,
    ...(props.layer.balloonStyle === 'borderless' &&
    value !== 'borderless' &&
    letteringHalo(props.layer.stroke) === '#171717' &&
    letteringHalo(props.layer.fill) === '#171717'
      ? { stroke: '#171717' }
      : {}),
    tails: value === 'caption' || value === 'borderless' ? [] : tails,
    outline: outlineNodes({ ...props.layer, balloonStyle: value, outline: undefined }),
    strokeWidth: value === 'borderless' ? 0 : props.layer.strokeWidth || 2,
    textPadding: props.layer.textPadding ?? 14,
    autoFit: props.layer.autoFit ?? true,
  })
}
function lobeText(index: number, event: Event): void {
  const lobes = JSON.parse(JSON.stringify(props.layer.lobes ?? [])) as NonNullable<Layer['lobes']>
  lobes[index].text = (event.target as HTMLTextAreaElement).value
  patchSelected({ lobes })
}
function tailWidth(index: number, event: Event): void {
  const tails = JSON.parse(JSON.stringify(props.layer.tails ?? [])) as NonNullable<Layer['tails']>
  tails[index].width = Number((event.target as HTMLInputElement).value)
  patchSelected({ tails })
}
</script>
<template>
  <div class="balloon-settings">
    <button
      v-if="canFitBalloon(layer)"
      class="full-width"
      :disabled="!fit"
      :title="fit ? '保留字号、断句和尾尖，收紧多余空白' : '当前气泡已贴合，或需先处理溢出'"
      @click="fit && patchSelected(fit)"
    >
      贴合文字
      <span v-if="fit"> · {{ Math.round(fit.width!) }} × {{ Math.round(fit.height!) }}</span>
    </button>
    <div
      v-if="layer.vertical && layer.balloonStyle"
      class="segmented"
      role="group"
      aria-label="竖排位置"
    >
      <button
        v-for="(name, align) in { top: '顶对齐', center: '整段居中', columns: '逐列居中' }"
        :key="align"
        type="button"
        :aria-pressed="dialogueAlign(layer) === align"
        @click="patchSelected({ dialogueAlign: align })"
      >
        {{ name }}
      </button>
    </div>
    <label
      >说话人<input
        :value="layer.speaker"
        maxlength="100"
        @change="patchSelected({ speaker: ($event.target as HTMLInputElement).value.trim() })"
    /></label>
    <AppSelect
      v-if="speakers.length"
      aria-label="已有说话人"
      :model-value="layer.speaker ?? ''"
      :options="speakers.map((s) => ({ value: s, label: s }))"
      @update:model-value="patchSelected({ speaker: $event })"
    />
    <button
      v-if="layer.speaker"
      @click="sync"
    >
      同步角色样式到整话
    </button>
    <label v-if="partners.length && !layer.lobes?.length"
      >组成连体泡<AppSelect
        model-value=""
        :options="partners"
        @update:model-value="
          page && execute({ type: 'balloon.merge', pageId: page.id, id: layer.id, otherId: $event })
        "
    /></label>
    <div class="section-heading subsection"><h3>气泡样式</h3></div>
    <details
      class="ink-presets"
      :open="!!layer.balloonInk"
    >
      <summary>
        V5 原稿轮廓 <small v-if="layer.balloonInk">{{ inkBalloons[layer.balloonInk].name }}</small>
      </summary>
      <div class="balloon-presets">
        <button
          v-for="(sample, key) in inkBalloons"
          :key="key"
          :title="sample.name"
          :aria-pressed="key === layer.balloonInk"
          :class="{ active: key === layer.balloonInk }"
          @click="style(sample.base, key)"
        >
          <svg
            viewBox="-40 -30 1080 1060"
            aria-hidden="true"
          >
            <polygon
              :points="sample.contour.map(([x, y]) => [x * 1000, y * 1000].join(',')).join(' ')"
              fill="none"
              stroke="currentColor"
              stroke-width="27"
              stroke-linejoin="round"
              :stroke-dasharray="sample.base === 'whisper' ? '70 60' : undefined"
            />
          </svg>
          {{ sample.name }}
        </button>
      </div>
      <small>来自 V5 空白气泡。画面里已有气泡时，可选「只排字」保留画稿原线。</small>
      <button
        class="full-width"
        @click="style('borderless')"
      >
        只排字
      </button>
    </details>
    <div class="balloon-presets">
      <button
        v-for="(label, key) in dialogueStyles"
        :key="key"
        :class="{ active: !layer.balloonInk && layer.balloonStyle === key }"
        :title="label"
        @click="style(key)"
      >
        <svg
          viewBox="-8 -8 116 86"
          aria-hidden="true"
        >
          <path
            v-if="key !== 'borderless'"
            :d="
              dialoguePath({
                ...layer,
                width: 100,
                height: 70,
                balloonStyle: key,
                balloonInk: null,
                tails: [],
                lobes: [],
                outline: undefined,
              })
            "
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            :stroke-dasharray="key === 'whisper' ? '5 4' : undefined"
          />
          <text
            v-else
            x="50"
            y="46"
            text-anchor="middle"
            font-size="28"
            fill="currentColor"
          >
            心声
          </text></svg
        >{{ label }}
      </button>
    </div>
    <LetteringInk
      v-if="layer.balloonStyle === 'borderless'"
      :layer="layer"
      @patch="patchSelected"
    />
    <template v-if="layer.balloonStyle">
      <button
        class="full-width"
        @click="editNodes"
      >
        编辑轮廓与尾巴 · N
      </button>
      <p class="muted">白点调整轮廓或尾尖，金色点控制尾巴弯曲。</p>
      <div
        v-for="(tail, index) in layer.tails ?? []"
        :key="index"
        class="balloon-tail-row"
      >
        <label
          >尾巴 {{ index + 1 }} 宽度<input
            type="range"
            min="0.02"
            max="0.6"
            step="0.01"
            :value="tail.width"
            @change="tailWidth(index, $event)"
        /></label>
        <button @click="patchSelected({ tails: layer.tails?.filter((_, i) => i !== index) })">
          移除
        </button>
        <TailAnchorEditor
          :layer="layer"
          :index="index"
        />
      </div>
      <div class="button-row">
        <button
          v-if="layer.balloonStyle !== 'borderless'"
          :disabled="(layer.tails?.length ?? 0) >= 4"
          @click="patchSelected({ tails: [...(layer.tails ?? []), defaultTail()] })"
        >
          添加尾巴
        </button>
        <button
          :disabled="(layer.lobes?.length ?? 0) >= 3"
          @click="
            patchSelected({
              lobes: [
                ...(layer.lobes ?? []),
                { x: 0.55, y: 0.55, width: 0.9, height: 0.85, text: '接着说…' },
              ],
            })
          "
        >
          添加连体气泡
        </button>
      </div>
      <div
        v-for="(lobe, index) in layer.lobes ?? []"
        :key="index"
      >
        <label
          >连体对白 {{ index + 1
          }}<textarea
            :value="lobe.text"
            rows="2"
            @change="lobeText(index, $event)"
          />
        </label>
        <button @click="patchSelected({ lobes: layer.lobes?.filter((_, i) => i !== index) })">
          移除此连体
        </button>
      </div>
      <label
        >文字边距 · px<input
          type="number"
          min="0"
          max="100"
          :value="layer.textPadding ?? 14"
          @change="
            patchSelected({ textPadding: Number(($event.target as HTMLInputElement).value) })
          "
      /></label>
      <label
        ><input
          type="checkbox"
          :checked="layer.autoFit !== false"
          @change="patchSelected({ autoFit: ($event.target as HTMLInputElement).checked })"
        />自动缩小字号以容纳对白</label
      >
      <label>
        <input
          type="checkbox"
          :checked="layer.balanceDialogue"
          @change="patchSelected({ balanceDialogue: !layer.balanceDialogue })"
        />
        均衡换行，保留手动断句
      </label>
      <p
        v-if="overflow"
        role="status"
        class="text-overflow-warning"
      >
        对白超出气泡：请扩大气泡或精简文字。导出会裁掉溢出部分，原文仍保留。
      </p>
    </template>
    <p
      v-else
      class="muted"
    >
      当前保留旧版气泡。选择样式后可编辑轮廓与尾巴。
    </p>
  </div>
</template>
<style scoped lang="less">
.ink-presets {
  margin: 0 0 10px;
}

.ink-presets summary {
  font-size: 13px;
  cursor: pointer;
  padding: 5px 0;
}

.ink-presets small {
  color: var(--text-muted);
  line-height: 1.6;
}

.ink-presets button {
  margin-top: 4px;
}

.balloon-presets {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-bottom: 10px;
}

.balloon-presets button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  padding: 6px;
}

.balloon-presets svg {
  width: 55px;
  height: 40px;
}

.ink-presets .balloon-presets svg {
  width: 32px;
  height: 42px;
}

.balloon-tail-row {
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  gap: 8px;
}

.balloon-tail-row label {
  flex: 1;
  min-width: 0;
}

.text-overflow-warning {
  color: #e9b269;
  font-size: 12px;
}
</style>
