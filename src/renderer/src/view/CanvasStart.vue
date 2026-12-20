<template>
  <div class="view--canvas-start canvas-start">
    <div
      class="start-strip"
      aria-hidden="true"
    >
      <div
        v-for="(frame, index) in strip"
        :key="frame.id + ':' + index"
        class="ink-frame"
      >
        <StarterArt :frame="frame" />
      </div>
      <svg
        class="marks vector-img"
        viewBox="0 0 480 140"
        fill="none"
      >
        <path
          d="M-9 0h-9m18-9v-9M489 0h9m-18-9v-9M-9 140h-9m18 9v9m489-18h9m-18 9v9"
          stroke="currentColor"
        />
        <path
          d="M399 95q0 17-12 18 12 1 12 19 1-18 13-19-12-1-13-18Zm-15-9q0 8-6 9 6 0 6 9 0-9 6-9-6-1-6-9Z"
          fill="#fff"
        />
      </svg>
    </div>
    <div
      class="start-actions"
      role="group"
      aria-label="画布起点"
    >
      <button
        class="primary control-btn"
        :disabled="state?.busy || (isAtLimit && !firstSheet)"
        @click="startPage"
      >
        <PanelsTopLeft :size="17" />{{ firstSheet ? '开始构图' : '新建页面草稿' }}
      </button>
      <button
        class="control-btn"
        :disabled="state?.busy || isAtLimit || atBookLimit || !pages.some(isAdoptedPage)"
        @click="workspaceService.openStoryBatch"
      >
        <ScrollText :size="17" />剧本分镜
      </button>
      <button
        class="control-btn"
        :disabled="state?.busy"
        @click="emit('import')"
      >
        <ImagePlus :size="17" />导入图片
      </button>
    </div>
    <div class="start-more">
      <span class="item-text">可直接拖入图片</span>
      <button
        class="ghost control-btn"
        data-shortcut="Ctrl+O"
        data-tooltip="打开其他工程"
        :disabled="state?.busy"
        @click="documentService.dispatchFileCommand('open')"
      >
        <FolderOpen :size="15" />打开工程
      </button>
      <button
        class="ghost control-btn"
        data-shortcut="Ctrl+Shift+O"
        data-tooltip="查看最近打开或保存的工程"
        :disabled="state?.busy"
        @click="editorDialog.openRecent()"
      >
        <History :size="15" />最近工程
      </button>
      <button
        class="ghost shuffle-strip control-btn"
        type="button"
        aria-label="更换画布插图"
        data-tooltip="更换画布插图"
        @click="emit('shuffle')"
      >
        <Shuffle :size="14" />
      </button>
    </div>
  </div>
</template>

<script lang="ts" setup>
/** 在空画布提供新建构图、剧本分镜、导入和最近工程入口，按可用宽度安排示例。 */
import { computed } from 'vue'
import { FolderOpen, History, ImagePlus, PanelsTopLeft, ScrollText, Shuffle } from 'lucide-vue-next'

import {
  isAdoptedPage,
  isBlankPage,
  maxPageVersions,
  maxBookPages,
  adoptedPages,
} from '@/shared/model'
import { editorDialog, state, documentService } from '@/renderer/src/service/editor'
import { workspaceService } from '@/renderer/src/store/workspace'
import type { Frame } from '@/renderer/src/service/starter-art'

import StarterArt from './StarterArt.vue'

defineProps<{ strip: Frame[] }>()
const emit = defineEmits<{ create: []; import: []; shuffle: [] }>()
const pages = computed(() => state.value?.project.pages ?? [])
const firstSheet = computed(() => {
  const [sheet] = pages.value
  if (
    pages.value.length === 1 &&
    isBlankPage(sheet) &&
    !workspaceService.getPagePlacement(sheet.id)
  ) {
    return sheet
  }
  return undefined
})
const isAtLimit = computed(() => pages.value.length >= maxPageVersions)
const atBookLimit = computed(
  () => state.value && adoptedPages(state.value.project).length >= maxBookPages,
)
const startPage = () => {
  if (firstSheet.value) {
    void workspaceService.locateComposition({ pageId: firstSheet.value.id })
  } else {
    emit('create')
  }
}
</script>

<style lang="less" scoped>
:where(.view--canvas-start) {
  &.canvas-start {
    // 窄窗口只给正在显示的侧栏预留空间。
    --strip-width: 484px;
    --start-rail: 70px;
    --start-inset: clamp(
      calc(var(--agent-width) / 2),
      calc(2 * (var(--agent-width) + 100px) + var(--strip-width) + var(--start-rail) - 100%),
      calc(var(--agent-width) + 24px)
    );
    --safe-right: min(var(--start-inset), max(var(--board-right-inset, 0px), 100% - 510px));

    position: absolute;
    inset: 18px var(--safe-right) 58px var(--start-rail);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    container-type: inline-size;
    pointer-events: none;
    user-select: none;
  }

  .start-strip {
    position: relative;
    width: min(76%, var(--strip-width));
    aspect-ratio: 24 / 7;
    margin-bottom: 38px;
    color: #88818e;
  }

  .start-strip .marks {
    position: absolute;
    inset: 0;
    width: 100%;
    overflow: visible;
  }

  .ink-frame {
    position: absolute;
    inset-block: 0;
    overflow: hidden;
    background: #ffe9e9;
    animation: canvas-start-print-frame 360ms var(--ease-out) backwards;
  }

  .ink-frame .starter-art {
    mix-blend-mode: multiply;
  }

  .ink-frame:first-child {
    left: 0;
    width: 44%;
    clip-path: polygon(0 0, 100% 0, 82% 100%, 0 100%);
  }

  .ink-frame:nth-child(2) {
    left: 37.4%;
    width: 34%;
    background: #fffaf6;
    clip-path: polygon(23% 0, 100% 0, 77% 100%, 0 100%);
    animation-delay: 55ms;
  }

  .ink-frame:nth-child(3) {
    right: 0;
    width: 35.2%;
    background: var(--accent);
    clip-path: polygon(22% 0, 100% 0, 100% 100%, 0 100%);
    animation-delay: 110ms;
  }

  .ink-frame:nth-child(3)::after {
    content: '';
    position: absolute;
    inset: 0;
    background: radial-gradient(#351d3550 0.7px, transparent 1px) 0 0 / 4px 4px;
    mask-image: linear-gradient(50deg, #000, transparent 85%);
  }

  .start-actions {
    display: grid;
    gap: 12px;
    grid-template-columns: repeat(3, 1fr);
    max-width: 100%;
  }

  .start-actions .control-btn {
    gap: 9px;
    min-height: 40px;
    padding: 0 21px;
    border-radius: 9px;
    font-size: 14px;
    font-weight: 500;
    transition:
      var(--button-transition),
      transform var(--motion-fast) var(--ease-out);
  }

  &.canvas-start .control-btn {
    white-space: nowrap;
    pointer-events: auto;
  }

  .start-actions .control-btn:where(:enabled):hover {
    transform: translateY(-2px);
  }

  .start-actions .control-btn:where(:enabled):active {
    transform: translateY(0);
  }

  .start-more {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px;
    margin-top: 13px;
    color: var(--text-muted);
  }

  .start-more .item-text {
    padding-right: 16px;
    border-right: 1px solid var(--line-strong);
    line-height: 1;
  }

  .start-more .shuffle-strip {
    width: 28px;
    min-width: 28px;
    padding: 0;
  }

  .start-more .control-btn:hover {
    color: var(--text);
  }

  @container (width < 400px) {
    .start-more .item-text {
      display: none;
    }
  }

  @container (width < 460px) {
    .start-actions {
      gap: 6px;
    }

    .start-actions .control-btn {
      gap: 5px;
      padding: 0 10px;
      font-size: 12px;
    }
  }

  @container (width < 326px) {
    .start-actions {
      grid-template-columns: 1fr;
      width: min(82%, 250px);
    }
  }

  @media (height < 580px) {
    .start-strip {
      max-height: 66px;
      margin-bottom: 17px;
    }

    .start-actions .control-btn {
      min-height: 33px;
    }

    .start-more {
      margin-top: 6px;
    }
  }
}

@keyframes canvas-start-print-frame {
  from {
    opacity: 0;
    transform: translateY(8px);
  }
}
</style>
