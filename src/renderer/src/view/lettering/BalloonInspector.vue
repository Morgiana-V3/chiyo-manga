<template>
  <div class="view--balloon-inspector balloon-settings">
    <button
      v-if="canFitBalloon(layer)"
      class="full-width control-btn"
      :disabled="!fit"
      :title="fit ? '保留字号、断句和尾尖，收紧多余空白' : '当前气泡已贴合，或需先处理溢出'"
      @click="fitBalloon"
    >
      贴合文字
      <span
        v-if="fit"
        class="item-text"
      >
        · {{ Math.round(fit.width!) }} × {{ Math.round(fit.height!) }}</span
      >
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
        class="control-btn"
        type="button"
        :aria-pressed="dialogueAlign(layer) === align"
        @click="layerService.patchSelected({ dialogueAlign: align })"
      >
        {{ name }}
      </button>
    </div>
    <label class="field-label"
      >说话人<input
        class="field-input"
        :value="layer.speaker"
        maxlength="100"
        @change="
          layerService.patchSelected({ speaker: ($event.target as HTMLInputElement).value.trim() })
        "
    /></label>
    <Dropdown
      v-if="speakers.length"
      aria-label="已有说话人"
      :model-value="layer.speaker ?? ''"
      :options="speakers.map((s) => ({ value: s, label: s }))"
      @update:model-value="layerService.patchSelected({ speaker: $event })"
    />
    <button
      v-if="layer.speaker"
      class="control-btn"
      @click="sync"
    >
      同步角色样式到整话
    </button>
    <label
      v-if="partners.length && !layer.lobes?.length"
      class="field-label"
      >组成连体泡<Dropdown
        model-value=""
        :options="partners"
        @update:model-value="mergeBalloon"
    /></label>
    <div class="section-heading subsection"><h3 class="subsection-title">气泡样式</h3></div>
    <details
      class="ink-presets disclosure"
      :open="!!layer.balloonInk"
    >
      <summary class="disclosure-title">
        V5 原稿轮廓
        <small
          v-if="layer.balloonInk"
          class="tip-text"
          >{{ inkBalloons[layer.balloonInk].name }}</small
        >
      </summary>
      <div class="balloon-presets">
        <button
          v-for="(sample, key) in inkBalloons"
          :key="key"
          class="toggle-option control-btn"
          :title="sample.name"
          :aria-pressed="key === layer.balloonInk"
          :class="{ 'is-active': key === layer.balloonInk }"
          @click="style(sample.base, key)"
        >
          <svg
            class="vector-img"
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
      <small class="tip-text"
        >来自 V5 空白气泡。画面里已有气泡时，可选「只排字」保留画稿原线。</small
      >
      <button
        class="full-width control-btn"
        @click="style('borderless')"
      >
        只排字
      </button>
    </details>
    <div class="balloon-presets">
      <button
        v-for="(label, key) in dialogueStyles"
        :key="key"
        class="toggle-option control-btn"
        :class="{ 'is-active': !layer.balloonInk && layer.balloonStyle === key }"
        :title="label"
        @click="style(key)"
      >
        <svg
          class="vector-img"
          viewBox="-8 -8 116 86"
          aria-hidden="true"
        >
          <path
            v-if="key !== 'borderless'"
            :d="
              dialoguePath({
                layer: {
                  ...layer,
                  width: 100,
                  height: 70,
                  balloonStyle: key,
                  balloonInk: null,
                  tails: [],
                  lobes: [],
                  outline: undefined,
                },
              })
            "
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            :stroke-dasharray="key === 'whisper' ? '5 4' : undefined"
          />
          <text
            v-else
            class="vector-text"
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
      @patch="layerService.patchSelected"
    />
    <template v-if="layer.balloonStyle">
      <button
        class="full-width control-btn"
        @click="editNodes"
      >
        编辑轮廓与尾巴 · N
      </button>
      <p class="muted desc-text">白点调整轮廓或尾尖，金色点控制尾巴弯曲。</p>
      <div
        v-for="(tail, index) in layer.tails ?? []"
        :key="index"
        class="balloon-tail-row"
      >
        <label class="field-label"
          >尾巴 {{ index + 1 }} 宽度<input
            class="field-input"
            type="range"
            min="0.02"
            max="0.6"
            step="0.01"
            :value="tail.width"
            @change="tailWidth(index, $event)"
        /></label>
        <button
          class="control-btn"
          @click="removeTail(index)"
        >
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
          class="control-btn"
          :disabled="(layer.tails?.length ?? 0) >= 4"
          @click="appendTail"
        >
          添加尾巴
        </button>
        <button
          class="control-btn"
          :disabled="(layer.lobes?.length ?? 0) >= 3"
          @click="appendLobe"
        >
          添加连体气泡
        </button>
      </div>
      <div
        v-for="(lobe, index) in layer.lobes ?? []"
        :key="index"
      >
        <label class="field-label"
          >连体对白 {{ index + 1
          }}<textarea
            class="memo-input"
            :value="lobe.text"
            rows="2"
            @change="lobeText(index, $event)"
          />
        </label>
        <button
          class="control-btn"
          @click="removeLobe(index)"
        >
          移除此连体
        </button>
      </div>
      <label class="field-label"
        >文字边距 · px<input
          class="field-input"
          type="number"
          min="0"
          max="100"
          :value="layer.textPadding ?? 14"
          @change="
            layerService.patchSelected({
              textPadding: Number(($event.target as HTMLInputElement).value),
            })
          "
      /></label>
      <label class="field-label"
        ><input
          class="field-input"
          type="checkbox"
          :checked="layer.autoFit !== false"
          @change="
            layerService.patchSelected({ autoFit: ($event.target as HTMLInputElement).checked })
          "
        />自动缩小字号以容纳对白</label
      >
      <label class="field-label">
        <input
          class="field-input"
          type="checkbox"
          :checked="layer.balanceDialogue"
          @change="layerService.patchSelected({ balanceDialogue: !layer.balanceDialogue })"
        />
        均衡换行，保留手动断句
      </label>
      <p
        v-if="isOverflow"
        role="status"
        class="text-overflow-warning desc-text"
      >
        对白超出气泡：请扩大气泡或精简文字。导出会裁掉溢出部分，原文仍保留。
      </p>
    </template>
    <p
      v-else
      class="muted desc-text"
    >
      当前保留旧版气泡。选择样式后可编辑轮廓与尾巴。
    </p>
  </div>
</template>

<script lang="ts" setup>
/** 编辑气泡外形、边框与尾巴参数，关联纸面上的说话人位置。 */
import { computed, inject } from 'vue'

import {
  compositionService,
  composition,
  openCompositionEditor,
} from '@/renderer/src/store/composition-context'
import type { Layer } from '@/shared/model'
import { defaultTail, outlineNodes } from '@/shared/lettering/balloon-geometry'
import { inkBalloons, type InkBalloon } from '@/shared/lettering/ink-balloons'
import { dialogueStyles, dialoguePath } from '@/shared/lettering/dialogue'
import { isLayerLocked } from '@/shared/layer/layers'
import {
  editorFeedback,
  page,
  state,
  commandService,
  layerService,
} from '@/renderer/src/service/editor'
import { balloonOverflows, dialogueAlign } from '@/shared/lettering/text-layout'
import { balloonFit, canFitBalloon } from '@/shared/lettering/balloon-fit'
import { letteringHalo, speakerBalloons } from '@/shared/lettering/manga-fonts'
import { fontLoader, layoutBalloonText } from '@/renderer/src/service/lettering'
import Dropdown from '@/renderer/src/component/Dropdown.vue'

import TailAnchorEditor from './TailAnchorEditor.vue'
import LetteringInk from './LetteringInk.vue'

const props = defineProps<{ layer: Layer; itemId: string }>()
const speakers = computed(() => [
  ...new Set(
    state.value?.project.pages.flatMap((p) =>
      p.layers.flatMap((l) => (l.kind === 'balloon' && l.speaker ? [l.speaker] : [])),
    ),
  ),
])
const sync = async () => {
  if (!page.value || !state.value) return
  const source = props.layer
  const font = state.value.project.fonts?.find((f) => f.id === source.fontFamily)
  const pageId = page.value.id
  const revision = state.value.project.revision
  try {
    if (font) {
      await fontLoader.ensureFont(font)
    }
  } catch {
    editorFeedback.reportError('字体加载失败，请重新导入')
    return
  }
  const operationResult = await commandService.execute(
    { type: 'dialogue.sync-speaker-style', pageId, id: source.id },
    revision,
  )
  if (!operationResult.success) return
  const overflow = speakerBalloons(state.value.project, source)
    .filter(({ layer }) => balloonOverflows(layer, layoutBalloonText))
    .map(({ page, layer }) => page.name + ' · ' + (layer.text.slice(0, 14) || layer.name))
  editorFeedback.notify(
    `已更新 ${state.value.updatedBalloons ?? 0} 个气泡。 ${overflow.length ? '仍溢出：' + overflow.join('、') : '对白均可容纳。'}`,
  )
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
const fit = computed(() => balloonFit({ layer: props.layer, layout: layoutBalloonText }))
const isOverflow = computed(() => balloonOverflows(props.layer, layoutBalloonText))
const openEditor = inject(openCompositionEditor)
const editNodes = async () => {
  await openEditor?.(props.itemId)
  if (composition.itemId === props.itemId) {
    compositionService.selectTool('nodes')
  }
}
const style = (value: Layer['balloonStyle'], ink: InkBalloon | null = null): void => {
  const tails = props.layer.tails ?? [defaultTail()]
  layerService.patchSelected({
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
const lobeText = (index: number, event: Event): void => {
  const lobes = JSON.parse(JSON.stringify(props.layer.lobes ?? [])) as NonNullable<Layer['lobes']>
  lobes[index].text = (event.target as HTMLTextAreaElement).value
  layerService.patchSelected({ lobes })
}
const tailWidth = (index: number, event: Event): void => {
  const tails = JSON.parse(JSON.stringify(props.layer.tails ?? [])) as NonNullable<Layer['tails']>
  tails[index].width = Number((event.target as HTMLInputElement).value)
  layerService.patchSelected({ tails })
}

const fitBalloon = () => {
  if (fit.value) {
    layerService.patchSelected(fit.value)
  }
}

const mergeBalloon = (otherId: string) => {
  if (!page.value) return
  return commandService.execute({
    type: 'balloon.merge',
    pageId: page.value.id,
    id: props.layer.id,
    otherId,
  })
}

const appendLobe = () => {
  layerService.patchSelected({
    lobes: [
      ...(props.layer.lobes ?? []),
      { x: 0.55, y: 0.55, width: 0.9, height: 0.85, text: '接着说…' },
    ],
  })
}

const removeTail = (index: number) =>
  layerService.patchSelected({
    tails: props.layer.tails?.filter((_, position) => position !== index),
  })

const removeLobe = (index: number) =>
  layerService.patchSelected({
    lobes: props.layer.lobes?.filter((_, position) => position !== index),
  })

const appendTail = () =>
  layerService.patchSelected({ tails: [...(props.layer.tails ?? []), defaultTail()] })
</script>

<style lang="less" scoped>
:where(.view--balloon-inspector) {
  .ink-presets {
    margin: 0 0 10px;
  }

  .ink-presets .disclosure-title {
    padding: 5px 0;
    font-size: 13px;
    cursor: pointer;
  }

  .ink-presets .tip-text {
    color: var(--text-muted);
    line-height: 1.6;
  }

  .ink-presets .control-btn {
    margin-top: 4px;
  }

  .balloon-presets {
    display: grid;
    gap: 6px;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    margin-bottom: 10px;
  }

  .balloon-presets .control-btn {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    padding: 6px;
  }

  .balloon-presets :where(.vector-img, .lucide) {
    width: 55px;
    height: 40px;
  }

  .ink-presets .balloon-presets :where(.vector-img, .lucide) {
    width: 32px;
    height: 42px;
  }

  .balloon-tail-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }

  .balloon-tail-row .field-label {
    flex: 1;
    min-width: 0;
  }

  .text-overflow-warning {
    font-size: 12px;
    color: #e9b269;
  }
}
</style>
