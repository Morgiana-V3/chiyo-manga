<template>
  <Teleport :to="canvas">
    <g
      class="view--canvas-lettering"
      data-editor-only="true"
      :transform="`translate(${layer.x} ${layer.y}) rotate(${layer.rotation} ${layer.width / 2} ${layer.height / 2})`"
    >
      <rect
        ref="anchor"
        fill="none"
        :stroke="layer.kind === 'text' || layer.balloonStyle === 'borderless' ? '#868686' : 'none'"
        :x="edit.lobe === undefined ? 0 : box.x"
        :y="edit.lobe === undefined ? 0 : box.y"
        :stroke-width="1 / zoom"
        :stroke-dasharray="`${4 / zoom} ${3 / zoom}`"
        :width="edit.lobe === undefined ? layer.width : box.usableWidth"
        :height="edit.lobe === undefined ? layer.height : box.usableHeight"
        pointer-events="none"
      />
      <foreignObject
        v-if="isInline"
        :x="box.x"
        :y="box.y"
        :width="Math.max(box.size, box.usableWidth)"
        :height="box.inputHeight"
      >
        <textarea
          ref="input"
          v-model="edit.text"
          class="canvas-dialogue-input memo-input"
          :aria-label="'原地编辑' + label"
          :placeholder="'输入' + label"
          maxlength="10000"
          spellcheck="false"
          :style="{
            fontFamily: fontFamily(layer.fontFamily),
            fontWeight: fontWeight(layer),
            fontSize: box.size + 'px',
            lineHeight: box.lineHeight + 'px',
            letterSpacing: (layer.letterSpacing ?? 0) + 'px',
            paddingBlockStart: box.blockPadding + 'px',
            textAlign: box.align,
            writingMode: edit.vertical ? 'vertical-rl' : 'horizontal-tb',
            color: layer.stroke,
          }"
          @keydown="keydown"
          @keyup.stop
          @pointerdown.stop
          @pointerup.stop
          @pointermove.stop
          @dblclick.stop
          @click.stop
          @contextmenu.stop
          @wheel.stop
          @blur="finish({ isCommitRequested: true, step: 0, isFocusReturned: false })"
        />
      </foreignObject>
    </g>
  </Teleport>
  <Teleport
    v-if="toolbar"
    :to="toolbar"
  >
    <div
      class="view--canvas-lettering composition-controls lettering-bar"
      role="toolbar"
      aria-label="排字"
      @pointerdown.prevent
      @wheel.stop
    >
      <template v-if="position >= 0 && count > 1">
        <button
          class="control-btn"
          aria-label="上一处文字"
          data-tooltip="上一处文字"
          data-shortcut="Shift+Tab"
          @click="finish({ isCommitRequested: true, step: -1 })"
        >
          <ChevronLeft :size="15" />
        </button>
        <span class="lettering-counter item-text">{{ position + 1 }} / {{ count }}</span>
        <button
          class="control-btn"
          aria-label="下一处文字"
          data-tooltip="下一处文字"
          data-shortcut="Tab"
          @click="finish({ isCommitRequested: true, step: 1 })"
        >
          <ChevronRight :size="15" />
        </button>
      </template>
      <textarea
        v-if="!isInline"
        ref="input"
        v-model="edit.text"
        class="lettering-input memo-input"
        :aria-label="'编辑' + label"
        :placeholder="'输入' + label"
        rows="2"
        maxlength="10000"
        spellcheck="false"
        @pointerdown.stop
        @keydown="keydown"
        @blur="finish({ isCommitRequested: true, step: 0, isFocusReturned: false })"
      />
      <button
        class="control-btn"
        :aria-pressed="isInline"
        aria-label="原地编辑"
        :data-tooltip="isInline ? '在工具栏输入，查看排版' : '在纸面原地编辑'"
        @click="switchInput"
      >
        <SquarePen :size="15" />
      </button>
      <span class="board-bar-divider item-text" />
      <button
        class="text-control control-btn"
        :aria-label="edit.vertical ? '切换横排' : '切换竖排'"
        :data-tooltip="edit.vertical ? '切换横排' : '切换竖排'"
        @click="edit.vertical = !edit.vertical"
      >
        {{ edit.vertical ? '竖排' : '横排' }}
      </button>
      <button
        v-if="layer.kind === 'balloon'"
        class="control-btn"
        :aria-pressed="!!edit.balanceDialogue"
        aria-label="均衡排版"
        data-tooltip="均衡换行，保留手动断句"
        @click="toggleBalance"
      >
        <AlignCenter :size="15" />
      </button>
      <button
        v-if="canFitBalloon(edit.layer)"
        class="control-btn"
        :aria-pressed="!!edit.fit"
        aria-label="气泡贴合文字"
        :data-tooltip="edit.fit ? '恢复原框大小' : '收紧气泡，保留字号和断句'"
        @click="edit.fit = !edit.fit"
      >
        <Shrink :size="15" />
      </button>
      <button
        class="control-btn"
        aria-label="减小字号"
        :disabled="edit.fontSize <= 8"
        @click="changeSize(-1)"
      >
        <Minus :size="14" />
      </button>
      <span
        class="lettering-size item-text"
        :title="'字号 ' + edit.fontSize + ' px'"
        >{{ edit.fontSize }}</span
      >
      <button
        class="control-btn"
        aria-label="增大字号"
        :disabled="edit.fontSize >= 300"
        @click="changeSize(1)"
      >
        <Plus :size="14" />
      </button>
      <span
        v-if="box.overflow"
        class="lettering-warning item-text"
        role="status"
        >文字溢出</span
      >
      <span
        v-else-if="box.size < edit.fontSize"
        class="lettering-scaled item-text"
        role="status"
        >已缩至 {{ box.size }} px</span
      >
      <span class="board-bar-divider item-text" />
      <button
        class="control-btn"
        aria-label="取消排字"
        data-tooltip="取消"
        data-shortcut="Esc"
        @click="finish({ isCommitRequested: false })"
      >
        <X :size="16" />
      </button>
      <button
        class="finish-composition control-btn"
        aria-label="完成排字"
        data-tooltip="完成"
        data-shortcut="Ctrl+Enter"
        @click="finish({ isCommitRequested: true })"
      >
        <Check :size="16" />
      </button>
    </div>
  </Teleport>
</template>

<script lang="ts" setup>
/** 在画布构图内编辑气泡和台词，按画格定位相关文字层。 */
import { computed, inject, nextTick, onMounted, ref } from 'vue'
import {
  AlignCenter,
  Shrink,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  SquarePen,
  X,
} from 'lucide-vue-next'

import { fontFamily, fontWeight } from '@/shared/manga-fonts'
import { layoutBalloonText } from '@/renderer/src/service/balloon-text'
import { dialogueAlign } from '@/shared/text-layout'
import { canFitBalloon } from '@/shared/balloon-fit'
import { editedLettering, type LetteringEdit } from '@/renderer/src/service/page-lettering'
import { revealPaperArea } from '@/renderer/src/store/composition-context'

const edit = defineModel<LetteringEdit>({ required: true })
const props = defineProps<{
  canvas: SVGSVGElement
  toolbar?: HTMLElement
  position: number
  count: number
  zoom: number
}>()
const emit = defineEmits<{
  finish: [commit: boolean, step?: number, returnFocus?: boolean]
}>()
const input = ref<HTMLTextAreaElement>()
const anchor = ref<SVGRectElement>()
const reveal = inject(revealPaperArea)
const layer = computed(() =>
  edit.value.fit
    ? editedLettering({ layer: edit.value.layer, edit: edit.value })
    : edit.value.layer,
)
const label = computed(() => (layer.value.kind === 'balloon' ? '对白' : '文字'))
const isInline = computed(() => !props.toolbar || edit.value.inline)
const box = computed(() => {
  const { lobe, text, fontSize, vertical: isVertical } = edit.value
  const target = layer.value
  const part = lobe === undefined ? undefined : target.lobes?.[lobe]
  const layout = layoutBalloonText({
    layer: {
      ...target,
      fontSize,
      vertical: isVertical,
      balanceDialogue: edit.value.balanceDialogue,
    },
    width: (part?.width ?? 1) * target.width,
    height: (part?.height ?? 1) * target.height,
    text,
  })
  const allowance = isVertical ? Math.min(layout.top, layout.size * 0.3) : 0
  const extent = isVertical ? layout.usableWidth : layout.usableHeight
  const isCentered = target.kind === 'balloon'
  return {
    ...layout,
    x: (part?.x ?? 0) * target.width + layout.left,
    y: (part?.y ?? 0) * target.height + layout.top - allowance,
    inputHeight: Math.max(layout.size * 1.4, layout.usableHeight + 2 * allowance),
    blockPadding: isCentered
      ? Math.max(0, (extent - layout.lines.length * layout.lineHeight) / 2)
      : 0,
    align:
      isCentered && (!isVertical || dialogueAlign(target) !== 'top')
        ? ('center' as const)
        : ('start' as const),
  }
})

const focus = ({ isSelectionRequested = false }: { isSelectionRequested?: boolean } = {}) => {
  input.value?.focus({ preventScroll: true })
  if (isSelectionRequested) {
    input.value?.select()
  }
}
onMounted(() => {
  focus({ isSelectionRequested: true })
  if (anchor.value) {
    reveal?.(anchor.value.getBoundingClientRect())
  }
})
let isSwitching = false
const switchInput = async () => {
  isSwitching = true
  const start = input.value?.selectionStart ?? 0
  const end = input.value?.selectionEnd ?? 0
  edit.value.inline = !edit.value.inline
  await nextTick()
  focus()
  input.value?.setSelectionRange(start, end)
  isSwitching = false
}
const finish = ({
  isCommitRequested,
  step = 0,
  isFocusReturned = true,
}: {
  isCommitRequested: boolean
  step?: number
  isFocusReturned?: boolean
}) => {
  if (isSwitching) return
  // 最后一次输入法合成结束之前，外部点击可能已到达。
  const text = input.value?.value ?? edit.value.text
  edit.value.text = text
  const isEmpty = edit.value.creating && !text.trim()
  const isEmptyBalloonPreserved = isFocusReturned && layer.value.kind === 'balloon'
  emit('finish', isCommitRequested && (!isEmpty || isEmptyBalloonPreserved), step, isFocusReturned)
}
const keydown = (event: KeyboardEvent) => {
  const isModified = event.ctrlKey || event.metaKey
  if (isModified && event.key.toLowerCase() === 's') return
  event.stopPropagation()
  if (event.isComposing || event.keyCode === 229) return
  if (event.key === 'Escape' || (isModified && event.key === 'Enter')) {
    event.preventDefault()
    finish({ isCommitRequested: event.key === 'Enter' })
  } else if (event.key === 'Tab' && props.count > 1 && props.position >= 0) {
    event.preventDefault()
    finish({ isCommitRequested: true, step: event.shiftKey ? -1 : 1 })
  }
}
const changeSize = (step: number) => {
  edit.value.fontSize = Math.max(8, Math.min(300, edit.value.fontSize + step))
}
const toggleBalance = () => {
  edit.value.balanceDialogue = !edit.value.balanceDialogue
  if (isInline.value) {
    void switchInput()
  }
}
</script>

<style lang="less" scoped>
:where(.view--canvas-lettering) {
  .canvas-dialogue-input,
  .lettering-input {
    scrollbar-width: none;
    border: 0;
    box-shadow: none;
    outline: none;
    line-break: strict;
    resize: none;
  }

  .canvas-dialogue-input {
    display: block;
    box-sizing: border-box;
    width: 100%;
    height: 100%;
    padding: 0;
    border-radius: 0;
    background: transparent;
    text-shadow: 0 0 2px #fff;
  }

  .canvas-dialogue-input::selection {
    background: #48484f;
    color: white;
    text-shadow: none;
  }

  .lettering-input::selection {
    background: #595963;
    color: white;
  }

  &.lettering-bar {
    font-size: 12px;
    font-variant-numeric: tabular-nums;
  }

  .lettering-input {
    width: clamp(155px, 33cqw, 340px);
    height: 44px;
    min-height: 0;
    padding: 3px 9px;
    margin-inline: 4px;
    background: var(--surface-raised);
    font-size: 14px;
    line-height: 19px;
  }

  .lettering-size {
    min-width: 24px;
    text-align: center;
  }

  .lettering-warning,
  .lettering-scaled,
  .lettering-counter {
    color: var(--text-muted);
    white-space: nowrap;
  }

  .lettering-warning {
    color: var(--warn, #ebbb7b);
  }

  &.lettering-bar .finish-composition {
    background: var(--surface-raised);
    color: var(--text);
  }

  @container (width < 730px) {
    .lettering-input {
      width: clamp(140px, 26cqw, 210px);
    }
  }
}
</style>
